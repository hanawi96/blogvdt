import { vnAddDays, vnTodayParts, vnYmd, type VnDayParts } from '../../lib/datetime';

export const OVERVIEW_DAYS = 7;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Giữ helper kỳ cũ cho test; KPI overview cố định 7 ngày. */
export const DASHBOARD_PERIODS = [7, 30, 90] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];
export const DEFAULT_PERIOD: DashboardPeriod = 7;

/** Kỳ lọc biểu đồ xu hướng trên tổng quan. */
export const CHART_RANGES = ['today', '7', '30', '60', '90'] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
/** Kỳ theo ngày lịch VN (không gồm «hôm nay» theo giờ). */
export const DAY_CHART_RANGES = ['7', '30', '60', '90'] as const;
export type DayChartRange = (typeof DAY_CHART_RANGES)[number];
export type DayWindowDays = 7 | 30 | 60 | 90;
export const DEFAULT_CHART_RANGE: ChartRange = '7';
/** Cửa sổ ngày rộng nhất — một query series đủ cho mọi kỳ ngày + kỳ trước. */
export const WIDEST_DAY_RANGE: DayWindowDays = 90;
export const CHART_RANGE_OPTIONS: ReadonlyArray<{ value: ChartRange; label: string }> = [
  { value: 'today', label: 'Hôm nay' },
  { value: '7', label: '7 ngày' },
  { value: '30', label: '30 ngày' },
  { value: '60', label: '60 ngày' },
  { value: '90', label: '90 ngày' },
];

export function dayChartDays(range: DayChartRange): DayWindowDays {
  return Number(range) as DayWindowDays;
}

export function readPeriod(value: string | null): DashboardPeriod {
  const days = Number(value);
  return DASHBOARD_PERIODS.find((period) => period === days) ?? DEFAULT_PERIOD;
}

export function readChartRange(value: string | null): ChartRange {
  return CHART_RANGES.find((range) => range === value) ?? DEFAULT_CHART_RANGE;
}

export function periodRange(days: DashboardPeriod, now: number): { start: number; previousStart: number } {
  const start = now - days * DAY_MS;
  return { start, previousStart: start - days * DAY_MS };
}

function dayList(from: VnDayParts, count: number): string[] {
  return Array.from({ length: count }, (_, index) => vnYmd(vnAddDays(from, index)));
}

function vnMidnight(parts: VnDayParts): number {
  return Date.parse(`${vnYmd(parts)}T00:00:00+07:00`);
}

const HOURS_24 = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'));

/** N ngày lịch VN gần nhất (gồm hôm nay) vs N ngày liền trước. */
export function dayWindows(
  days: DayWindowDays,
  now = Date.now(),
): {
  currentStart: number;
  previousStart: number;
  currentDays: string[];
  previousDays: string[];
} {
  const today = vnTodayParts(now);
  const currentFrom = vnAddDays(today, -(days - 1));
  const previousTo = vnAddDays(currentFrom, -1);
  const previousFrom = vnAddDays(previousTo, -(days - 1));
  return {
    currentStart: vnMidnight(currentFrom),
    previousStart: vnMidnight(previousFrom),
    currentDays: dayList(currentFrom, days),
    previousDays: dayList(previousFrom, days),
  };
}

/** 7 ngày lịch VN gần nhất — dùng cho KPI/top danh sách. */
export function overviewWindows(now = Date.now()) {
  return dayWindows(OVERVIEW_DAYS, now);
}

/** Hôm nay theo giờ VN vs hôm qua (24 mốc 00–23). */
export function todayHourWindows(now = Date.now()): {
  currentStart: number;
  previousStart: number;
  currentDay: string;
  previousDay: string;
  hours: string[];
  labels: string[];
} {
  const today = vnTodayParts(now);
  const yesterday = vnAddDays(today, -1);
  return {
    currentStart: vnMidnight(today),
    previousStart: vnMidnight(yesterday),
    currentDay: vnYmd(today),
    previousDay: vnYmd(yesterday),
    hours: HOURS_24,
    labels: HOURS_24.map((hour) => `${Number(hour)}h`),
  };
}

export function chartLegend(range: ChartRange): { current: string; previous: string } {
  if (range === 'today') return { current: 'Hôm nay', previous: 'Hôm qua' };
  return { current: `${range} ngày gần nhất`, previous: `${range} ngày trước đó` };
}

/** Độ chi tiết trục X — kỳ dài thì grain thô hơn để còn ~12–45 điểm. */
export type ChartGrain = 'hour' | 'day' | 'week' | 'month' | 'quarter';
export type DayChartGrain = Exclude<ChartGrain, 'hour'>;

/** Ngưỡng số ngày → grain (mở rộng được 180 / 1–5 năm). */
export function chartGrainForDays(days: number): DayChartGrain {
  if (days <= 60) return 'day';
  if (days <= 180) return 'week';
  if (days <= 730) return 'month';
  return 'quarter';
}

export function chartGrainFor(range: ChartRange): ChartGrain {
  if (range === 'today') return 'hour';
  return chartGrainForDays(Number(range));
}

const GRAIN_UNIT_VI: Record<ChartGrain, string> = {
  hour: 'giờ',
  day: 'ngày',
  week: 'tuần',
  month: 'tháng',
  quarter: 'quý',
};

export function grainUnitLabel(grain: ChartGrain): string {
  return GRAIN_UNIT_VI[grain];
}

export type ChartBucket = {
  key: string;
  label: string;
  days: string[];
};

function parseChartYmd(value: string): VnDayParts | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function dayAxisLabel(ymd: string): string {
  const parts = parseChartYmd(ymd);
  if (!parts) return ymd;
  return `${pad2(parts.day)}/${pad2(parts.month)}`;
}

/** Thứ Hai đầu tuần (lịch Gregorian / ISO-like Mon–Sun) của một ngày YYYY-MM-DD. */
export function weekStartYmd(ymd: string): string {
  const parts = parseChartYmd(ymd);
  if (!parts) return ymd;
  const dow = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
  const offset = (dow + 6) % 7;
  return vnYmd(vnAddDays(parts, -offset));
}

function dayBucketKey(ymd: string, grain: DayChartGrain): string {
  if (grain === 'day') return ymd;
  if (grain === 'week') return weekStartYmd(ymd);
  const parts = parseChartYmd(ymd);
  if (!parts) return ymd;
  if (grain === 'month') return `${parts.year}-${pad2(parts.month)}`;
  const quarter = Math.ceil(parts.month / 3);
  return `${parts.year}-Q${quarter}`;
}

function bucketAxisLabel(key: string, grain: DayChartGrain, firstDay: string): string {
  if (grain === 'day' || grain === 'week') return dayAxisLabel(grain === 'week' ? key : firstDay);
  if (grain === 'month') {
    const year = key.slice(0, 4);
    const month = key.slice(5, 7);
    return `${month}/${year}`;
  }
  const year = key.slice(0, 4);
  const q = key.slice(6);
  return `Q${q}/${year}`;
}

/** Gom danh sách ngày liên tiếp thành bucket theo grain (giữ thứ tự thời gian). */
export function buildChartBuckets(days: readonly string[], grain: DayChartGrain): ChartBucket[] {
  if (days.length === 0) return [];
  if (grain === 'day') {
    return days.map((day) => ({ key: day, label: dayAxisLabel(day), days: [day] }));
  }
  const buckets: ChartBucket[] = [];
  for (const day of days) {
    const key = dayBucketKey(day, grain);
    const last = buckets[buckets.length - 1];
    if (last && last.key === key) {
      last.days.push(day);
      continue;
    }
    buckets.push({ key, label: bucketAxisLabel(key, grain, day), days: [day] });
  }
  return buckets;
}

/** Cộng giá trị theo ngày vào từng bucket. */
export function aggregateByBuckets(
  buckets: readonly ChartBucket[],
  rows: ReadonlyArray<{ day: string; value: number }>,
): number[] {
  const map = new Map(rows.map((row) => [row.day, row.value]));
  return buckets.map((bucket) => bucket.days.reduce((sum, day) => sum + (map.get(day) ?? 0), 0));
}

/** Cắt/pad series kỳ trước về đúng số bucket kỳ hiện tại (khớp theo thứ tự). */
export function alignSeriesLength(values: readonly number[], length: number): number[] {
  if (values.length === length) return [...values];
  if (values.length > length) return values.slice(0, length);
  return [...values, ...Array.from({ length: length - values.length }, () => 0)];
}

/**
 * Dựng nhãn + series hiện tại/kỳ trước từ danh sách ngày và grain.
 * Kỳ trước căn theo index bucket (cùng độ dài với kỳ hiện tại).
 */
export function buildGrainSeries(
  currentDays: readonly string[],
  previousDays: readonly string[],
  rows: ReadonlyArray<{ day: string; value: number }>,
  grain: DayChartGrain,
): { labels: string[]; current: number[]; previous: number[] } {
  const currentBuckets = buildChartBuckets(currentDays, grain);
  const previousBuckets = buildChartBuckets(previousDays, grain);
  const current = aggregateByBuckets(currentBuckets, rows);
  const previous = alignSeriesLength(aggregateByBuckets(previousBuckets, rows), current.length);
  return {
    labels: currentBuckets.map((bucket) => bucket.label),
    current,
    previous,
  };
}

export type ChartSeries = {
  labels: string[];
  orders: { current: number[]; previous: number[] };
  revenue: { current: number[]; previous: number[] };
  /** Lãi ròng theo kỳ — chỉ đơn đã có đủ chi phí (cùng công thức KPI). */
  profit: { current: number[]; previous: number[] };
  /** Số sản phẩm đã bán (order_items + đơn legacy), cùng phạm vi KPI sold. */
  sold: { current: number[]; previous: number[] };
  legend: { current: string; previous: string };
  grain: ChartGrain;
};

export type DashboardRankItem = {
  name: string;
  orders: number;
  revenue: number;
};

export type DashboardTopProduct = {
  productId: number;
  name: string;
  sold: number;
  imageUrl: string | null;
  imageAlt: string;
};

/** Top tỉnh / nguồn / sản phẩm theo cùng kỳ lọc biểu đồ. */
export type DashboardBreakdown = {
  provinces: DashboardRankItem[];
  sources: DashboardRankItem[];
  topProducts: DashboardTopProduct[];
  /** Top SP bán ít nhất trong kỳ (sold > 0), cùng công thức với topProducts. */
  leastProducts: DashboardTopProduct[];
};

export function chartEmptyHint(range: ChartRange): string {
  if (range === 'today') return 'Chưa có đơn hôm nay.';
  return `Chưa có đơn trong ${range} ngày gần nhất.`;
}

export function kpiTitle(range: ChartRange): string {
  if (range === 'today') return 'Chỉ số hôm nay';
  return `Chỉ số ${range} ngày gần nhất`;
}

export type DashboardDeliveryKpi = {
  shipped: number;
  refused: number;
  delivered: number;
  /** Hàng đợi hiện tại: fulfill = reship, chưa kết thúc. */
  reship: number;
  /** Hàng đợi hiện tại: cờ lukewarm, chưa gửi / chưa kết thúc. */
  lukewarm: number;
  /** Hàng đợi hiện tại: sự cố giao (ship báo về), chưa kết thúc. */
  shipIssue: number;
};

export type DashboardKpi = {
  orders: number;
  revenue: number;
  profit: number;
  /** Tổng số lượng SP đã bán (dòng đơn + đơn legacy), cùng phạm vi KPI. */
  sold: number;
  costedOrders: number;
  /** Lãi ròng TB / đơn đã có đủ chi phí (cùng mẫu số với POS). */
  avgProfit: number;
  /** Chi phí quảng cáo theo ngày lịch VN trong kỳ (cùng công thức PnL). */
  adSpend: number;
  /** Theo `shipped_at` trong kỳ: đã gửi / không nhận / giao thành công. */
  delivery: DashboardDeliveryKpi;
  deltas: {
    orders: { text: string; tone: DeltaTone };
    revenue: { text: string; tone: DeltaTone };
    profit: { text: string; tone: DeltaTone };
    avgProfit: { text: string; tone: DeltaTone };
    /** Tăng chi phí ads = xấu (invert). */
    adSpend: { text: string; tone: DeltaTone };
    sold: { text: string; tone: DeltaTone };
  };
};

export function dayChartLabels(days: readonly string[]): string[] {
  return days.map((day) => dayAxisLabel(day));
}

/** Điền 0 cho khóa thiếu; giữ đúng thứ tự `keys`. */
export function fillDailySeries(
  keys: readonly string[],
  rows: ReadonlyArray<{ day: string; value: number }>,
): number[] {
  const map = new Map(rows.map((row) => [row.day, row.value]));
  return keys.map((key) => map.get(key) ?? 0);
}

export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return Math.round(((current - previous) / previous) * 100);
}

export function averageValue(value: number, orders: number): number {
  return orders > 0 ? Math.round(value / orders) : 0;
}

export function cancelRate(cancelled: number, orders: number): number {
  const total = cancelled + orders;
  return total > 0 ? Math.round((cancelled / total) * 100) : 0;
}

export type DeltaTone = 'good' | 'bad' | 'flat';

export function describeDelta(change: number | null, invert = false): { text: string; tone: DeltaTone } {
  if (change === null) return { text: 'Kỳ trước chưa có', tone: 'flat' };
  if (change === 0) return { text: 'Không đổi so với kỳ trước', tone: 'flat' };
  const up = change > 0;
  const text = `${up ? '+' : '−'}${Math.abs(change)}% so với kỳ trước`;
  return { text, tone: up !== invert ? 'good' : 'bad' };
}

function aggregateSoldProducts(
  parts: ReadonlyArray<ReadonlyArray<{ productId: number | null; sold: number }>>,
): { productId: number; sold: number }[] {
  const totals = new Map<number, number>();
  for (const part of parts) {
    for (const row of part) {
      if (row.productId === null || row.sold <= 0) continue;
      totals.set(row.productId, (totals.get(row.productId) ?? 0) + row.sold);
    }
  }
  return [...totals.entries()].map(([productId, sold]) => ({ productId, sold }));
}

export function mergeTopProducts(
  parts: ReadonlyArray<ReadonlyArray<{ productId: number | null; sold: number }>>,
  limit: number,
): { productId: number; sold: number }[] {
  return aggregateSoldProducts(parts)
    .sort((a, b) => b.sold - a.sold || a.productId - b.productId)
    .slice(0, limit);
}

/** Top SP bán ít nhất (sold > 0), hòa thì id nhỏ trước. */
export function mergeLeastProducts(
  parts: ReadonlyArray<ReadonlyArray<{ productId: number | null; sold: number }>>,
  limit: number,
): { productId: number; sold: number }[] {
  return aggregateSoldProducts(parts)
    .sort((a, b) => a.sold - b.sold || a.productId - b.productId)
    .slice(0, limit);
}
