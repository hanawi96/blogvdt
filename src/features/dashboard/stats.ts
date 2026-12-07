import { and, count, eq, gte, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';

import type { AppDb } from '../../lib/db/client';
import { routes } from '../../lib/routes';
import { media, orderItems, orders, posts, products } from '../../lib/db/schema';
import { provinceLabel } from '../address/provinces';
import { adSpendFor, listAllAdSpend, type AdRow } from '../costs/ads';
import { notTrashed } from '../posts/visibility';
import { sourceLabel } from '../orders/staff';
import {
  DAY_CHART_RANGES,
  OVERVIEW_DAYS,
  WIDEST_DAY_RANGE,
  averageValue,
  buildGrainSeries,
  chartGrainFor,
  chartLegend,
  dayChartDays,
  dayWindows,
  describeDelta,
  fillDailySeries,
  mergeLeastProducts,
  mergeTopProducts,
  percentChange,
  todayHourWindows,
  type ChartRange,
  type ChartSeries,
  type DashboardBreakdown,
  type DashboardKpi,
  type DashboardRankItem,
  type DashboardTopProduct,
  type DayChartGrain,
  type DayChartRange,
} from './metrics';

const TOP_PRODUCTS = 10;

const num = (expression: ReturnType<typeof sql>) => sql<number>`coalesce(${expression}, 0)`.mapWith(Number);

/** Ngày lịch VN từ created_at (ms). */
const dayVn = sql<string>`strftime('%Y-%m-%d', ${orders.createdAt} / 1000, 'unixepoch', '+7 hours')`;
/** Giờ 00–23 theo lịch VN. */
const hourVn = sql<string>`strftime('%H', ${orders.createdAt} / 1000, 'unixepoch', '+7 hours')`;

/** Không hủy, không gửi bù, không khách không nhận — mọi KPI/biểu đồ/top bán. */
const statsOk = sql`${orders.status} <> 'cancelled' AND ${orders.compensation} = 0 AND ${orders.refused} = 0`;
/** Đơn từng gửi (theo shipped_at): còn tính cả khách không nhận để đo tỷ lệ giao thành công. */
const deliveryBase = sql`${orders.status} <> 'cancelled' AND ${orders.compensation} = 0 AND ${orders.shippedAt} is not null`;
/** Hàng đợi «Chờ gửi lại» đang mở. */
const reshipOpen = sql`${orders.fulfillStatus} = 'reship' AND ${orders.status} <> 'cancelled' AND ${orders.status} <> 'completed' AND ${orders.compensation} = 0`;
/** Hàng đợi «Hời hợt» đang mở (chưa gửi xong / chưa kết thúc). */
const lukewarmOpen = sql`${orders.lukewarm} = 1 AND ${orders.status} <> 'cancelled' AND ${orders.status} <> 'completed' AND ${orders.compensation} = 0 AND (${orders.fulfillStatus} is null or ${orders.fulfillStatus} = 'unshipped')`;
/** Hàng đợi «Sự cố giao» đang mở (đã gửi, chưa không nhận / chưa kết thúc). */
const shipIssueOpen = sql`${orders.shipIssue} = 1 AND ${orders.refused} = 0 AND ${orders.status} <> 'cancelled' AND ${orders.status} <> 'completed' AND ${orders.compensation} = 0 AND (${orders.fulfillStatus} = 'shipped' or (${orders.fulfillStatus} is null and ${orders.status} = 'shipped'))`;
const costed = sql`${orders.costGoods} is not null and ${orders.costExtra} is not null`;
const profitExpr = sql`${orders.totalPrice} - ${orders.costGoods} - ${orders.costExtra} - coalesce(${orders.shippingCost}, 0)`;

async function loadPosts(db: AppDb) {
  const rows = await db
    .select({
      total: count(),
      published: num(sql`sum(case when ${posts.status} = 'published' then 1 else 0 end)`),
      drafts: num(sql`sum(case when ${posts.status} = 'draft' then 1 else 0 end)`),
    })
    .from(posts)
    .where(notTrashed());
  const row = rows[0];
  return { total: row?.total ?? 0, published: row?.published ?? 0, drafts: row?.drafts ?? 0 };
}

/**
 * SL SP đã bán trong kỳ: cộng quantity từ order_items + đơn legacy (không có dòng items).
 * Cùng phạm vi statsOk (không hủy, không gửi bù) — khớp top sản phẩm / soldQty catalog.
 */
async function loadPeriodSold(db: AppDb, currentStart: number, previousStart: number) {
  const inCurrent = sql`${orders.createdAt} >= ${currentStart}`;
  const inPrevious = sql`${orders.createdAt} < ${currentStart}`;
  const legacyOnly = sql`not exists (select 1 from order_items where order_items.order_id = ${orders.id})`;
  const [legacyRows, lineRows] = await Promise.all([
    db
      .select({
        cur: num(sql`sum(case when ${inCurrent} and ${statsOk} then ${orders.quantity} else 0 end)`),
        prev: num(sql`sum(case when ${inPrevious} and ${statsOk} then ${orders.quantity} else 0 end)`),
      })
      .from(orders)
      .where(and(gte(orders.createdAt, previousStart), legacyOnly)),
    db
      .select({
        cur: num(sql`sum(case when ${inCurrent} and ${statsOk} then ${orderItems.quantity} else 0 end)`),
        prev: num(sql`sum(case when ${inPrevious} and ${statsOk} then ${orderItems.quantity} else 0 end)`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(gte(orders.createdAt, previousStart)),
  ]);
  const legacy = legacyRows[0];
  const lines = lineRows[0];
  return {
    curSold: (legacy?.cur ?? 0) + (lines?.cur ?? 0),
    prevSold: (legacy?.prev ?? 0) + (lines?.prev ?? 0),
  };
}

/** KPI kỳ hiện tại + kỳ trước trong một query trên cửa sổ 2 kỳ. */
async function loadPeriodKpi(db: AppDb, currentStart: number, previousStart: number) {
  const inCurrent = sql`${orders.createdAt} >= ${currentStart}`;
  const inPrevious = sql`${orders.createdAt} < ${currentStart}`;
  const shipCurrent = sql`${orders.shippedAt} >= ${currentStart}`;
  const shipPrevious = sql`${orders.shippedAt} is not null and ${orders.shippedAt} < ${currentStart} and ${orders.shippedAt} >= ${previousStart}`;
  const [rows, sold, delivery] = await Promise.all([
    db
      .select({
        curOrders: num(sql`sum(case when ${inCurrent} and ${statsOk} then 1 else 0 end)`),
        curRevenue: num(sql`sum(case when ${inCurrent} and ${statsOk} then ${orders.totalPrice} else 0 end)`),
        curProfit: num(sql`sum(case when ${inCurrent} and ${statsOk} and ${costed} then ${profitExpr} else 0 end)`),
        curCosted: num(sql`sum(case when ${inCurrent} and ${statsOk} and ${costed} then 1 else 0 end)`),
        prevOrders: num(sql`sum(case when ${inPrevious} and ${statsOk} then 1 else 0 end)`),
        prevRevenue: num(sql`sum(case when ${inPrevious} and ${statsOk} then ${orders.totalPrice} else 0 end)`),
        prevProfit: num(sql`sum(case when ${inPrevious} and ${statsOk} and ${costed} then ${profitExpr} else 0 end)`),
        prevCosted: num(sql`sum(case when ${inPrevious} and ${statsOk} and ${costed} then 1 else 0 end)`),
      })
      .from(orders)
      .where(gte(orders.createdAt, previousStart)),
    loadPeriodSold(db, currentStart, previousStart),
    db
      .select({
        curShipped: num(sql`sum(case when ${shipCurrent} and ${deliveryBase} then 1 else 0 end)`),
        curRefused: num(sql`sum(case when ${shipCurrent} and ${deliveryBase} and ${orders.refused} = 1 then 1 else 0 end)`),
        prevShipped: num(sql`sum(case when ${shipPrevious} and ${deliveryBase} then 1 else 0 end)`),
        prevRefused: num(sql`sum(case when ${shipPrevious} and ${deliveryBase} and ${orders.refused} = 1 then 1 else 0 end)`),
        openReship: num(sql`sum(case when ${reshipOpen} then 1 else 0 end)`),
        openLukewarm: num(sql`sum(case when ${lukewarmOpen} then 1 else 0 end)`),
        openShipIssue: num(sql`sum(case when ${shipIssueOpen} then 1 else 0 end)`),
      })
      .from(orders)
      .where(
        or(
          and(isNotNull(orders.shippedAt), gte(orders.shippedAt, previousStart)),
          eq(orders.fulfillStatus, 'reship'),
          eq(orders.lukewarm, 1),
          eq(orders.shipIssue, 1),
        ),
      ),
  ]);
  const row = rows[0];
  const del = delivery[0];
  return {
    curOrders: row?.curOrders ?? 0,
    curRevenue: row?.curRevenue ?? 0,
    curProfit: row?.curProfit ?? 0,
    curCosted: row?.curCosted ?? 0,
    curSold: sold.curSold,
    prevOrders: row?.prevOrders ?? 0,
    prevRevenue: row?.prevRevenue ?? 0,
    prevProfit: row?.prevProfit ?? 0,
    prevCosted: row?.prevCosted ?? 0,
    prevSold: sold.prevSold,
    curShipped: del?.curShipped ?? 0,
    curRefused: del?.curRefused ?? 0,
    prevShipped: del?.prevShipped ?? 0,
    prevRefused: del?.prevRefused ?? 0,
    openReship: del?.openReship ?? 0,
    openLukewarm: del?.openLukewarm ?? 0,
    openShipIssue: del?.openShipIssue ?? 0,
  };
}

/** Một query: số đơn + doanh thu + lãi ròng theo ngày. */
async function loadDailySeries(db: AppDb, previousStart: number) {
  return db
    .select({
      day: dayVn,
      orders: num(sql`sum(case when ${statsOk} then 1 else 0 end)`),
      revenue: num(sql`sum(case when ${statsOk} then ${orders.totalPrice} else 0 end)`),
      profit: num(sql`sum(case when ${statsOk} and ${costed} then ${profitExpr} else 0 end)`),
    })
    .from(orders)
    .where(gte(orders.createdAt, previousStart))
    .groupBy(dayVn);
}

/** Số SP đã bán theo ngày: order_items + đơn legacy (cùng công thức KPI sold). */
async function loadDailySoldSeries(db: AppDb, previousStart: number): Promise<{ day: string; value: number }[]> {
  const legacyOnly = sql`not exists (select 1 from order_items where order_items.order_id = ${orders.id})`;
  const [legacyRows, lineRows] = await Promise.all([
    db
      .select({
        day: dayVn,
        sold: num(sql`sum(case when ${statsOk} then ${orders.quantity} else 0 end)`),
      })
      .from(orders)
      .where(and(gte(orders.createdAt, previousStart), legacyOnly))
      .groupBy(dayVn),
    db
      .select({
        day: dayVn,
        sold: num(sql`sum(case when ${statsOk} then ${orderItems.quantity} else 0 end)`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(gte(orders.createdAt, previousStart))
      .groupBy(dayVn),
  ]);
  return mergeKeyedTotals(
    legacyRows.map((row) => ({ key: row.day, value: row.sold })),
    lineRows.map((row) => ({ key: row.day, value: row.sold })),
  ).map((row) => ({ day: row.key, value: row.value }));
}

/** Số đơn + doanh thu + lãi theo giờ (VN) trong cửa sổ hôm qua → hôm nay. */
async function loadHourlySeries(db: AppDb, previousStart: number) {
  return db
    .select({
      day: dayVn,
      hour: hourVn,
      orders: num(sql`sum(case when ${statsOk} then 1 else 0 end)`),
      revenue: num(sql`sum(case when ${statsOk} then ${orders.totalPrice} else 0 end)`),
      profit: num(sql`sum(case when ${statsOk} and ${costed} then ${profitExpr} else 0 end)`),
    })
    .from(orders)
    .where(gte(orders.createdAt, previousStart))
    .groupBy(dayVn, hourVn);
}

/** Số SP đã bán theo giờ (VN). */
async function loadHourlySoldSeries(
  db: AppDb,
  previousStart: number,
): Promise<{ day: string; hour: string; value: number }[]> {
  const legacyOnly = sql`not exists (select 1 from order_items where order_items.order_id = ${orders.id})`;
  const [legacyRows, lineRows] = await Promise.all([
    db
      .select({
        day: dayVn,
        hour: hourVn,
        sold: num(sql`sum(case when ${statsOk} then ${orders.quantity} else 0 end)`),
      })
      .from(orders)
      .where(and(gte(orders.createdAt, previousStart), legacyOnly))
      .groupBy(dayVn, hourVn),
    db
      .select({
        day: dayVn,
        hour: hourVn,
        sold: num(sql`sum(case when ${statsOk} then ${orderItems.quantity} else 0 end)`),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(gte(orders.createdAt, previousStart))
      .groupBy(dayVn, hourVn),
  ]);
  return mergeKeyedTotals(
    legacyRows.map((row) => ({ key: `${row.day}\0${row.hour}`, value: row.sold })),
    lineRows.map((row) => ({ key: `${row.day}\0${row.hour}`, value: row.sold })),
  ).map((row) => {
    const [day = '', hour = ''] = row.key.split('\0');
    return { day, hour, value: row.value };
  });
}

function mergeKeyedTotals(
  left: { key: string; value: number }[],
  right: { key: string; value: number }[],
): { key: string; value: number }[] {
  const map = new Map<string, number>();
  for (const row of left) map.set(row.key, (map.get(row.key) ?? 0) + row.value);
  for (const row of right) map.set(row.key, (map.get(row.key) ?? 0) + row.value);
  return [...map.entries()].map(([key, value]) => ({ key, value }));
}

function buildDayChart(
  range: DayChartRange,
  windows: ReturnType<typeof dayWindows>,
  seriesRows: Awaited<ReturnType<typeof loadDailySeries>>,
  soldRows: { day: string; value: number }[],
): ChartSeries {
  const grain = chartGrainFor(range) as DayChartGrain;
  const orderRows = seriesRows.map((row) => ({ day: row.day, value: row.orders }));
  const revenueRows = seriesRows.map((row) => ({ day: row.day, value: row.revenue }));
  const profitRows = seriesRows.map((row) => ({ day: row.day, value: row.profit }));
  const orders = buildGrainSeries(windows.currentDays, windows.previousDays, orderRows, grain);
  const revenue = buildGrainSeries(windows.currentDays, windows.previousDays, revenueRows, grain);
  const profit = buildGrainSeries(windows.currentDays, windows.previousDays, profitRows, grain);
  const sold = buildGrainSeries(windows.currentDays, windows.previousDays, soldRows, grain);
  return {
    labels: orders.labels,
    orders: { current: orders.current, previous: orders.previous },
    revenue: { current: revenue.current, previous: revenue.previous },
    profit: { current: profit.current, previous: profit.previous },
    sold: { current: sold.current, previous: sold.previous },
    legend: chartLegend(range),
    grain,
  };
}

function buildTodayChart(
  windows: ReturnType<typeof todayHourWindows>,
  seriesRows: Awaited<ReturnType<typeof loadHourlySeries>>,
  soldRows: { day: string; hour: string; value: number }[],
): ChartSeries {
  const currentOrders = seriesRows
    .filter((row) => row.day === windows.currentDay)
    .map((row) => ({ day: row.hour, value: row.orders }));
  const previousOrders = seriesRows
    .filter((row) => row.day === windows.previousDay)
    .map((row) => ({ day: row.hour, value: row.orders }));
  const currentRevenue = seriesRows
    .filter((row) => row.day === windows.currentDay)
    .map((row) => ({ day: row.hour, value: row.revenue }));
  const previousRevenue = seriesRows
    .filter((row) => row.day === windows.previousDay)
    .map((row) => ({ day: row.hour, value: row.revenue }));
  const currentProfit = seriesRows
    .filter((row) => row.day === windows.currentDay)
    .map((row) => ({ day: row.hour, value: row.profit }));
  const previousProfit = seriesRows
    .filter((row) => row.day === windows.previousDay)
    .map((row) => ({ day: row.hour, value: row.profit }));
  const currentSold = soldRows
    .filter((row) => row.day === windows.currentDay)
    .map((row) => ({ day: row.hour, value: row.value }));
  const previousSold = soldRows
    .filter((row) => row.day === windows.previousDay)
    .map((row) => ({ day: row.hour, value: row.value }));
  return {
    labels: windows.labels,
    orders: {
      current: fillDailySeries(windows.hours, currentOrders),
      previous: fillDailySeries(windows.hours, previousOrders),
    },
    revenue: {
      current: fillDailySeries(windows.hours, currentRevenue),
      previous: fillDailySeries(windows.hours, previousRevenue),
    },
    profit: {
      current: fillDailySeries(windows.hours, currentProfit),
      previous: fillDailySeries(windows.hours, previousProfit),
    },
    sold: {
      current: fillDailySeries(windows.hours, currentSold),
      previous: fillDailySeries(windows.hours, previousSold),
    },
    legend: chartLegend('today'),
    grain: 'hour',
  };
}

/** Tất cả tỉnh có đơn trong kỳ (sort số đơn desc) — UI preview top 5 rồi expand. */
async function loadProvinces(db: AppDb, start: number) {
  const rows = await db
    .select({
      provinceCode: orders.provinceCode,
      ordersCount: num(sql`sum(case when ${statsOk} then 1 else 0 end)`),
      revenue: num(sql`sum(case when ${statsOk} then ${orders.totalPrice} else 0 end)`),
    })
    .from(orders)
    .where(gte(orders.createdAt, start))
    .groupBy(orders.provinceCode)
    .orderBy(sql`sum(case when ${statsOk} then 1 else 0 end) desc`);
  return rows
    .filter((row) => row.ordersCount > 0)
    .map(
      (row): DashboardRankItem => ({
        name: provinceLabel(row.provinceCode),
        orders: row.ordersCount,
        revenue: row.revenue,
      }),
    );
}

async function loadBySource(db: AppDb, start: number): Promise<DashboardRankItem[]> {
  const rows = await db
    .select({
      source: orders.source,
      ordersCount: num(sql`sum(case when ${statsOk} then 1 else 0 end)`),
      revenue: num(sql`sum(case when ${statsOk} then ${orders.totalPrice} else 0 end)`),
    })
    .from(orders)
    .where(gte(orders.createdAt, start))
    .groupBy(orders.source)
    .orderBy(sql`sum(case when ${statsOk} then 1 else 0 end) desc`);
  return rows
    .filter((row) => row.ordersCount > 0)
    .map((row) => ({
      name: sourceLabel(row.source) || 'Khác',
      orders: row.ordersCount,
      revenue: row.revenue,
    }));
}

async function loadSoldParts(db: AppDb, start: number) {
  const inRange = and(
    gte(orders.createdAt, start),
    eq(orders.compensation, 0),
    eq(orders.refused, 0),
    ne(orders.status, 'cancelled'),
  );
  const legacyOnly = sql`not exists (select 1 from order_items where order_items.order_id = ${orders.id})`;
  return Promise.all([
    db
      .select({ productId: orders.productId, sold: num(sql`sum(${orders.quantity})`) })
      .from(orders)
      .where(and(inRange, isNotNull(orders.productId), legacyOnly))
      .groupBy(orders.productId),
    db
      .select({ productId: orderItems.productId, sold: num(sql`sum(${orderItems.quantity})`) })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(and(inRange, isNotNull(orderItems.productId)))
      .groupBy(orderItems.productId),
  ]);
}

async function loadProductRanks(
  db: AppDb,
  start: number,
): Promise<{ topProducts: DashboardTopProduct[]; leastProducts: DashboardTopProduct[] }> {
  const parts = await loadSoldParts(db, start);
  const best = mergeTopProducts(parts, TOP_PRODUCTS);
  const least = mergeLeastProducts(parts, TOP_PRODUCTS);
  const ids = [...new Set([...best, ...least].map((item) => item.productId))];
  if (ids.length === 0) return { topProducts: [], leastProducts: [] };
  const details = await db
    .select({
      id: products.id,
      name: products.name,
      coverKey: media.r2Key,
      cardKey: media.cardR2Key,
      thumbKey: media.thumbR2Key,
      coverAlt: media.altText,
    })
    .from(products)
    .leftJoin(media, eq(products.coverMediaId, media.id))
    .where(inArray(products.id, ids));
  const byId = new Map(details.map((row) => [row.id, row]));
  const toView = (ranked: { productId: number; sold: number }[]): DashboardTopProduct[] =>
    ranked.flatMap((item) => {
      const row = byId.get(item.productId);
      if (!row) return [];
      const key = row.thumbKey || row.cardKey || row.coverKey || null;
      return [
        {
          productId: item.productId,
          name: row.name,
          sold: item.sold,
          imageUrl: key ? routes.media(key) : null,
          imageAlt: row.coverAlt || row.name,
        },
      ];
    });
  return { topProducts: toView(best), leastProducts: toView(least) };
}

async function loadBreakdown(db: AppDb, start: number): Promise<DashboardBreakdown> {
  const [provinces, sources, productRanks] = await Promise.all([
    loadProvinces(db, start),
    loadBySource(db, start),
    loadProductRanks(db, start),
  ]);
  return { provinces, sources, topProducts: productRanks.topProducts, leastProducts: productRanks.leastProducts };
}

function periodAdSpend(
  rows: ReadonlyArray<Pick<AdRow, 'kind' | 'day' | 'amount'>>,
  currentDays: readonly string[],
  previousDays: readonly string[],
): { current: number; previous: number } {
  return {
    current: adSpendFor(currentDays, rows),
    previous: adSpendFor(previousDays, rows),
  };
}

function buildKpi(
  raw: Awaited<ReturnType<typeof loadPeriodKpi>>,
  ads: { current: number; previous: number },
): DashboardKpi {
  const delivered = Math.max(0, raw.curShipped - raw.curRefused);
  const avgProfit = averageValue(raw.curProfit, raw.curCosted);
  const prevAvgProfit = averageValue(raw.prevProfit, raw.prevCosted);
  return {
    orders: raw.curOrders,
    revenue: raw.curRevenue,
    profit: raw.curProfit,
    sold: raw.curSold,
    costedOrders: raw.curCosted,
    avgProfit,
    adSpend: ads.current,
    delivery: {
      shipped: raw.curShipped,
      refused: raw.curRefused,
      delivered,
      reship: raw.openReship,
      lukewarm: raw.openLukewarm,
      shipIssue: raw.openShipIssue,
    },
    deltas: {
      orders: describeDelta(percentChange(raw.curOrders, raw.prevOrders)),
      revenue: describeDelta(percentChange(raw.curRevenue, raw.prevRevenue)),
      profit: describeDelta(percentChange(raw.curProfit, raw.prevProfit)),
      avgProfit: describeDelta(percentChange(avgProfit, prevAvgProfit)),
      adSpend: describeDelta(percentChange(ads.current, ads.previous), true),
      sold: describeDelta(percentChange(raw.curSold, raw.prevSold)),
    },
  };
}

export async function getDashboardOverview(db: AppDb, options: { admin: boolean; now?: number }) {
  const now = options.now ?? Date.now();
  const winToday = todayHourWindows(now);
  /** Cùng nguồn cửa sổ cho KPI / chart / breakdown; series ngày nạp một lần từ kỳ rộng nhất. */
  const dayWins = Object.fromEntries(
    DAY_CHART_RANGES.map((range) => [range, dayWindows(dayChartDays(range), now)]),
  ) as Record<DayChartRange, ReturnType<typeof dayWindows>>;
  const widestKey = String(WIDEST_DAY_RANGE) as DayChartRange;
  const widestPreviousStart = dayWins[widestKey].previousStart;

  if (!options.admin) {
    const postStats = await loadPosts(db);
    return {
      admin: false as const,
      posts: postStats,
    };
  }

  const [
    kpiToday,
    kpi7,
    kpi30,
    kpi60,
    kpi90,
    adRows,
    dailyRows,
    dailySoldRows,
    hourlyRows,
    hourlySoldRows,
    breakdownToday,
    breakdown7,
    breakdown30,
    breakdown60,
    breakdown90,
  ] = await Promise.all([
    loadPeriodKpi(db, winToday.currentStart, winToday.previousStart),
    loadPeriodKpi(db, dayWins['7'].currentStart, dayWins['7'].previousStart),
    loadPeriodKpi(db, dayWins['30'].currentStart, dayWins['30'].previousStart),
    loadPeriodKpi(db, dayWins['60'].currentStart, dayWins['60'].previousStart),
    loadPeriodKpi(db, dayWins['90'].currentStart, dayWins['90'].previousStart),
    listAllAdSpend(db),
    loadDailySeries(db, widestPreviousStart),
    loadDailySoldSeries(db, widestPreviousStart),
    loadHourlySeries(db, winToday.previousStart),
    loadHourlySoldSeries(db, winToday.previousStart),
    loadBreakdown(db, winToday.currentStart),
    loadBreakdown(db, dayWins['7'].currentStart),
    loadBreakdown(db, dayWins['30'].currentStart),
    loadBreakdown(db, dayWins['60'].currentStart),
    loadBreakdown(db, dayWins['90'].currentStart),
  ]);

  const adsToday = periodAdSpend(adRows, [winToday.currentDay], [winToday.previousDay]);
  const ads7 = periodAdSpend(adRows, dayWins['7'].currentDays, dayWins['7'].previousDays);
  const ads30 = periodAdSpend(adRows, dayWins['30'].currentDays, dayWins['30'].previousDays);
  const ads60 = periodAdSpend(adRows, dayWins['60'].currentDays, dayWins['60'].previousDays);
  const ads90 = periodAdSpend(adRows, dayWins['90'].currentDays, dayWins['90'].previousDays);

  return {
    admin: true as const,
    days: OVERVIEW_DAYS,
    kpis: {
      today: buildKpi(kpiToday, adsToday),
      '7': buildKpi(kpi7, ads7),
      '30': buildKpi(kpi30, ads30),
      '60': buildKpi(kpi60, ads60),
      '90': buildKpi(kpi90, ads90),
    } satisfies Record<ChartRange, DashboardKpi>,
    charts: {
      today: buildTodayChart(winToday, hourlyRows, hourlySoldRows),
      '7': buildDayChart('7', dayWins['7'], dailyRows, dailySoldRows),
      '30': buildDayChart('30', dayWins['30'], dailyRows, dailySoldRows),
      '60': buildDayChart('60', dayWins['60'], dailyRows, dailySoldRows),
      '90': buildDayChart('90', dayWins['90'], dailyRows, dailySoldRows),
    } satisfies Record<ChartRange, ChartSeries>,
    breakdowns: {
      today: breakdownToday,
      '7': breakdown7,
      '30': breakdown30,
      '60': breakdown60,
      '90': breakdown90,
    } satisfies Record<ChartRange, DashboardBreakdown>,
  };
}

/** Alias cũ — trang admin gọi getDashboardOverview. */
export const getDashboard = getDashboardOverview;
