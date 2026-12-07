<script lang="ts">
  import {
    CHART_RANGE_OPTIONS,
    DEFAULT_CHART_RANGE,
    chartEmptyHint,
    grainUnitLabel,
    kpiTitle,
    type ChartRange,
    type ChartSeries,
    type DashboardBreakdown,
    type DashboardKpi,
  } from '../../features/dashboard/metrics';
  import { orderAdminQuery } from '../../features/orders/orders';
  import { formatVnd } from '../../lib/money';
  import { routes } from '../../lib/routes';
  import OrdersTrendChart from './OrdersTrendChart.svelte';

  const lukewarmOrdersHref = orderAdminQuery({ status: 'lukewarm' });
  const reshipOrdersHref = orderAdminQuery({ status: 'reship' });
  const shipIssueOrdersHref = orderAdminQuery({ status: 'ship_issue' });
  const refusedOrdersHref = orderAdminQuery({ status: 'refused' });
  const shippedOrdersHref = orderAdminQuery({ status: 'shipped' });
  const adSpendHref = `${routes.adminCosts}?tab=ads`;

  type Props = {
    kpis: Record<ChartRange, DashboardKpi>;
    charts: Record<ChartRange, ChartSeries>;
    breakdowns: Record<ChartRange, DashboardBreakdown>;
  };

  let { kpis, charts, breakdowns }: Props = $props();

  const PROVINCE_PREVIEW = 5;

  let range = $state<ChartRange>(DEFAULT_CHART_RANGE);
  let volumeTab = $state<'orders' | 'sold'>('orders');
  let moneyTab = $state<'revenue' | 'profit'>('revenue');
  let provincesExpanded = $state(false);

  const kpi = $derived(kpis[range]);
  const active = $derived(charts[range]);
  const breakdown = $derived(breakdowns[range]);
  const emptyHint = $derived(chartEmptyHint(range));
  const title = $derived(kpiTitle(range));
  const grainUnit = $derived(grainUnitLabel(active.grain));
  const volumeTitle = $derived(
    volumeTab === 'orders' ? `Đơn hàng theo ${grainUnit}` : `Sản phẩm đã bán theo ${grainUnit}`,
  );
  const volumeSeries = $derived(volumeTab === 'orders' ? active.orders : active.sold);
  const moneyTitle = $derived(
    moneyTab === 'revenue' ? `Doanh thu theo ${grainUnit}` : `Lợi nhuận theo ${grainUnit}`,
  );
  const moneySeries = $derived(moneyTab === 'revenue' ? active.revenue : active.profit);
  const volumeLabel = $derived(`${volumeTitle}: ${active.legend.current} so với ${active.legend.previous}`);
  const moneyLabel = $derived(`${moneyTitle}: ${active.legend.current} so với ${active.legend.previous}`);
  const profitDelta = $derived(
    kpi.costedOrders < kpi.orders
      ? `Trên ${kpi.costedOrders}/${kpi.orders} đơn có chi phí`
      : kpi.deltas.profit.text,
  );
  const avgProfitDelta = $derived.by(() => {
    if (kpi.costedOrders === 0) {
      return kpi.orders === 0
        ? kpi.deltas.avgProfit
        : { text: 'Chưa đủ giá vốn để tính', tone: 'flat' as const };
    }
    if (kpi.costedOrders < kpi.orders) {
      return {
        text: `Trên ${kpi.costedOrders}/${kpi.orders} đơn có chi phí`,
        tone: kpi.deltas.avgProfit.tone,
      };
    }
    return kpi.deltas.avgProfit;
  });
  const deliveryShare = $derived.by(() => {
    const shipped = kpi.delivery.shipped;
    if (shipped <= 0) {
      return { refused: '—', delivered: '—' };
    }
    const refusedPct = Math.round((kpi.delivery.refused / shipped) * 100);
    const deliveredPct = Math.round((kpi.delivery.delivered / shipped) * 100);
    return {
      refused: `${refusedPct}% đơn đã gửi`,
      delivered: `${deliveredPct}% đơn đã gửi`,
    };
  });

  const provinceMax = $derived(Math.max(1, ...breakdown.provinces.map((item) => item.orders)));
  const sourceMax = $derived(Math.max(1, ...breakdown.sources.map((item) => item.orders)));
  const topMax = $derived(Math.max(1, ...breakdown.topProducts.map((item) => item.sold)));
  const leastMax = $derived(Math.max(1, ...breakdown.leastProducts.map((item) => item.sold)));
  const canExpandProvinces = $derived(breakdown.provinces.length > PROVINCE_PREVIEW);
  const visibleProvinces = $derived(
    provincesExpanded ? breakdown.provinces : breakdown.provinces.slice(0, PROVINCE_PREVIEW),
  );
  const provinceTitle = $derived(
    provincesExpanded || !canExpandProvinces
      ? `Tỉnh / thành phố (${breakdown.provinces.length})`
      : `Top ${PROVINCE_PREVIEW} tỉnh / thành phố`,
  );

  $effect(() => {
    range;
    provincesExpanded = false;
  });

  function barWidth(value: number, max: number): string {
    return `${Math.max(4, Math.round((value / max) * 100))}%`;
  }

  /** Tỷ lệ đơn của tỉnh / nguồn so với tổng đơn kỳ đang chọn. */
  function orderSharePct(orders: number, totalOrders: number): string {
    if (totalOrders <= 0) return '—';
    return `${Math.round((orders / totalOrders) * 100)}%`;
  }
</script>

<div class="dash-trends">
  <section aria-labelledby="dash-kpi-title">
    <div class="dash-card-head">
      <h2 id="dash-kpi-title">{title}</h2>
      <div class="dash-periods" role="group" aria-label="Kỳ thống kê">
        {#each CHART_RANGE_OPTIONS as option}
          <button
            type="button"
            class="chip"
            aria-pressed={range === option.value}
            aria-current={range === option.value ? 'true' : undefined}
            onclick={() => (range = option.value)}
          >
            {option.label}
          </button>
        {/each}
      </div>
    </div>
    <ul class="dash-kpis dash-kpis-6">
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Số đơn</p>
        <p class="dash-kpi-value">{kpi.orders}</p>
        <p class="dash-delta" data-tone={kpi.deltas.orders.tone}>{kpi.deltas.orders.text}</p>
      </li>
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Doanh thu</p>
        <p class="dash-kpi-value">{formatVnd(kpi.revenue)}</p>
        <p class="dash-delta" data-tone={kpi.deltas.revenue.tone}>{kpi.deltas.revenue.text}</p>
      </li>
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Lãi ròng</p>
        <p class="dash-kpi-value">{formatVnd(kpi.profit)}</p>
        <p class="dash-delta" data-tone={kpi.deltas.profit.tone}>{profitDelta}</p>
      </li>
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Lãi trung bình / đơn</p>
        <p class="dash-kpi-value">{formatVnd(kpi.avgProfit)}</p>
        <p class="dash-delta" data-tone={avgProfitDelta.tone}>{avgProfitDelta.text}</p>
      </li>
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={adSpendHref} title="Xem / chỉnh chi phí quảng cáo">
          <p class="dash-kpi-label">Tiền quảng cáo</p>
          <p class="dash-kpi-value">{formatVnd(kpi.adSpend)}</p>
          <p class="dash-delta" data-tone={kpi.deltas.adSpend.tone}>{kpi.deltas.adSpend.text}</p>
        </a>
      </li>
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Số sản phẩm đã bán</p>
        <p class="dash-kpi-value">{kpi.sold.toLocaleString('vi-VN')}</p>
        <p class="dash-delta" data-tone={kpi.deltas.sold.tone}>{kpi.deltas.sold.text}</p>
      </li>
    </ul>
    <ul class="dash-kpis dash-kpis-delivery mt-3" aria-label="Giao hàng và hàng đợi">
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={shippedOrdersHref} title="Xem đơn đã gửi hàng">
          <p class="dash-kpi-label">Đã gửi hàng</p>
          <p class="dash-kpi-value">{kpi.delivery.shipped.toLocaleString('vi-VN')}</p>
          <p class="dash-delta">Theo ngày gửi</p>
        </a>
      </li>
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={refusedOrdersHref} title="Xem đơn khách không nhận">
          <p class="dash-kpi-label">Khách không nhận</p>
          <p class="dash-kpi-value">{kpi.delivery.refused.toLocaleString('vi-VN')}</p>
          <p class="dash-delta">{deliveryShare.refused}</p>
        </a>
      </li>
      <li class="dash-card dash-kpi">
        <p class="dash-kpi-label">Giao thành công</p>
        <p class="dash-kpi-value">{kpi.delivery.delivered.toLocaleString('vi-VN')}</p>
        <p class="dash-delta">{deliveryShare.delivered}</p>
      </li>
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={shipIssueOrdersHref} title="Xem đơn sự cố giao">
          <p class="dash-kpi-label">Sự cố giao</p>
          <p class="dash-kpi-value">{kpi.delivery.shipIssue.toLocaleString('vi-VN')}</p>
          <p class="dash-delta">Hàng đợi hiện tại · bấm để lọc</p>
        </a>
      </li>
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={reshipOrdersHref} title="Xem đơn chờ gửi lại">
          <p class="dash-kpi-label">Chờ gửi lại</p>
          <p class="dash-kpi-value">{kpi.delivery.reship.toLocaleString('vi-VN')}</p>
          <p class="dash-delta">Hàng đợi hiện tại · bấm để lọc</p>
        </a>
      </li>
      <li>
        <a class="dash-card dash-kpi dash-kpi-link" href={lukewarmOrdersHref} title="Xem đơn hời hợt">
          <p class="dash-kpi-label">Hời hợt</p>
          <p class="dash-kpi-value">{kpi.delivery.lukewarm.toLocaleString('vi-VN')}</p>
          <p class="dash-delta">Hàng đợi hiện tại · bấm để lọc</p>
        </a>
      </li>
    </ul>
  </section>

  <div class="dash-split">
    <section class="dash-card" aria-labelledby="dash-chart-volume">
      <div class="dash-card-head">
        <h2 id="dash-chart-volume" class="sr-only">{volumeTitle}</h2>
        <div class="dash-periods" role="tablist" aria-label="Đơn hàng hoặc sản phẩm đã bán">
          <button
            type="button"
            class="chip"
            role="tab"
            aria-selected={volumeTab === 'orders'}
            aria-current={volumeTab === 'orders' ? 'true' : undefined}
            aria-controls="dash-volume-panel"
            id="dash-tab-orders"
            onclick={() => (volumeTab = 'orders')}
          >
            Đơn hàng
          </button>
          <button
            type="button"
            class="chip"
            role="tab"
            aria-selected={volumeTab === 'sold'}
            aria-current={volumeTab === 'sold' ? 'true' : undefined}
            aria-controls="dash-volume-panel"
            id="dash-tab-sold"
            onclick={() => (volumeTab = 'sold')}
          >
            Sản phẩm đã bán
          </button>
        </div>
      </div>
      <div id="dash-volume-panel" role="tabpanel" aria-labelledby={volumeTab === 'orders' ? 'dash-tab-orders' : 'dash-tab-sold'}>
        <OrdersTrendChart
          labels={active.labels}
          current={volumeSeries.current}
          previous={volumeSeries.previous}
          unit="count"
          label={volumeLabel}
          legendCurrent={active.legend.current}
          legendPrevious={active.legend.previous}
        />
      </div>
    </section>
    <section class="dash-card" aria-labelledby="dash-chart-money">
      <div class="dash-card-head">
        <h2 id="dash-chart-money" class="sr-only">{moneyTitle}</h2>
        <div class="dash-periods" role="tablist" aria-label="Doanh thu hoặc lợi nhuận">
          <button
            type="button"
            class="chip"
            role="tab"
            aria-selected={moneyTab === 'revenue'}
            aria-current={moneyTab === 'revenue' ? 'true' : undefined}
            aria-controls="dash-money-panel"
            id="dash-tab-revenue"
            onclick={() => (moneyTab = 'revenue')}
          >
            Doanh thu
          </button>
          <button
            type="button"
            class="chip"
            role="tab"
            aria-selected={moneyTab === 'profit'}
            aria-current={moneyTab === 'profit' ? 'true' : undefined}
            aria-controls="dash-money-panel"
            id="dash-tab-profit"
            onclick={() => (moneyTab = 'profit')}
          >
            Lợi nhuận
          </button>
        </div>
      </div>
      <div id="dash-money-panel" role="tabpanel" aria-labelledby={moneyTab === 'revenue' ? 'dash-tab-revenue' : 'dash-tab-profit'}>
        <OrdersTrendChart
          labels={active.labels}
          current={moneySeries.current}
          previous={moneySeries.previous}
          unit="money"
          label={moneyLabel}
          legendCurrent={active.legend.current}
          legendPrevious={active.legend.previous}
        />
      </div>
    </section>
  </div>

  <div class="dash-split">
    <section class="dash-card" aria-labelledby="dash-prov-title">
      <h2 id="dash-prov-title">{provinceTitle}</h2>
      {#if breakdown.provinces.length === 0}
        <p class="text-muted">{emptyHint}</p>
      {:else}
        <ol class="dash-rank" class:is-expanded={provincesExpanded && canExpandProvinces}>
          {#each visibleProvinces as item}
            <li>
              <div class="dash-rank-row">
                <span class="dash-rank-name">{item.name}</span>
                <span class="dash-rank-meta">{item.orders} đơn ({orderSharePct(item.orders, kpi.orders)}) · {formatVnd(item.revenue)}</span>
              </div>
              <div class="dash-bar" aria-hidden="true">
                <span style={`width: ${barWidth(item.orders, provinceMax)}`}></span>
              </div>
            </li>
          {/each}
        </ol>
        {#if canExpandProvinces}
          <button
            type="button"
            class="dash-rank-more"
            aria-expanded={provincesExpanded}
            onclick={() => (provincesExpanded = !provincesExpanded)}
          >
            {provincesExpanded
              ? 'Thu gọn'
              : `Xem tất cả (${breakdown.provinces.length})`}
          </button>
        {/if}
      {/if}
    </section>

    <section class="dash-card" aria-labelledby="dash-source-title">
      <h2 id="dash-source-title">Theo nguồn khách</h2>
      {#if breakdown.sources.length === 0}
        <p class="text-muted">{emptyHint}</p>
      {:else}
        <ol class="dash-rank">
          {#each breakdown.sources as item}
            <li>
              <div class="dash-rank-row">
                <span class="dash-rank-name">{item.name}</span>
                <span class="dash-rank-meta">{item.orders} đơn ({orderSharePct(item.orders, kpi.orders)}) · {formatVnd(item.revenue)}</span>
              </div>
              <div class="dash-bar" aria-hidden="true">
                <span style={`width: ${barWidth(item.orders, sourceMax)}`}></span>
              </div>
            </li>
          {/each}
        </ol>
      {/if}
    </section>
  </div>

  <section class="dash-card" aria-labelledby="dash-products-title">
    <div class="dash-card-head">
      <h2 id="dash-products-title">Sản phẩm theo số lượng bán</h2>
      <a href={routes.adminProducts}>Sản phẩm</a>
    </div>
    {#if breakdown.topProducts.length === 0 && breakdown.leastProducts.length === 0}
      <p class="text-muted">{emptyHint}</p>
    {:else}
      <div class="dash-products-split">
        <div class="dash-products-col" aria-labelledby="dash-top-title">
          <div class="dash-products-col-head">
            <h3 id="dash-top-title">Top 10 bán chạy</h3>
            <span class="dash-products-col-hint">Nhiều → ít</span>
          </div>
          {#if breakdown.topProducts.length === 0}
            <p class="text-muted">{emptyHint}</p>
          {:else}
            <ol class="dash-rank dash-top-products">
              {#each breakdown.topProducts as item}
                <li>
                  <div class="dash-rank-row dash-top-row">
                    <a class="dash-top-product" href={routes.adminProduct(item.productId)}>
                      {#if item.imageUrl}
                        <img
                          class="product-thumb"
                          src={item.imageUrl}
                          alt={item.imageAlt}
                          width="44"
                          height="44"
                          loading="lazy"
                          decoding="async"
                        />
                      {:else}
                        <span class="product-thumb is-empty" aria-hidden="true"></span>
                      {/if}
                      <span class="dash-rank-name">{item.name}</span>
                    </a>
                    <strong class="dash-rank-meta">{item.sold} chiếc</strong>
                  </div>
                  <div class="dash-bar" aria-hidden="true">
                    <span style={`width: ${barWidth(item.sold, topMax)}`}></span>
                  </div>
                </li>
              {/each}
            </ol>
          {/if}
        </div>
        <div class="dash-products-col" aria-labelledby="dash-least-title">
          <div class="dash-products-col-head">
            <h3 id="dash-least-title">Top 10 bán ít nhất</h3>
            <span class="dash-products-col-hint">Ít → nhiều</span>
          </div>
          {#if breakdown.leastProducts.length === 0}
            <p class="text-muted">{emptyHint}</p>
          {:else}
            <ol class="dash-rank dash-top-products">
              {#each breakdown.leastProducts as item}
                <li>
                  <div class="dash-rank-row dash-top-row">
                    <a class="dash-top-product" href={routes.adminProduct(item.productId)}>
                      {#if item.imageUrl}
                        <img
                          class="product-thumb"
                          src={item.imageUrl}
                          alt={item.imageAlt}
                          width="44"
                          height="44"
                          loading="lazy"
                          decoding="async"
                        />
                      {:else}
                        <span class="product-thumb is-empty" aria-hidden="true"></span>
                      {/if}
                      <span class="dash-rank-name">{item.name}</span>
                    </a>
                    <strong class="dash-rank-meta">{item.sold} chiếc</strong>
                  </div>
                  <div class="dash-bar" aria-hidden="true">
                    <span class="is-least" style={`width: ${barWidth(item.sold, leastMax)}`}></span>
                  </div>
                </li>
              {/each}
            </ol>
          {/if}
        </div>
      </div>
    {/if}
  </section>
</div>
