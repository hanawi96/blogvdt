<script lang="ts">
  import { formatVnd } from '../../lib/money';

  type Props = {
    labels: string[];
    current: number[];
    previous: number[];
    /** count = số đơn; money = doanh thu VND */
    unit?: 'count' | 'money';
    label?: string;
    legendCurrent?: string;
    legendPrevious?: string;
  };

  let {
    labels,
    current,
    previous,
    unit = 'count',
    label = 'Biểu đồ',
    legendCurrent = 'Kỳ hiện tại',
    legendPrevious = 'Kỳ trước',
  }: Props = $props();

  let hover = $state<number | null>(null);

  const pad = $derived({
    top: 16,
    right: 12,
    bottom: 28,
    left: unit === 'money' ? 44 : 36,
  });
  const width = 640;
  const height = 220;
  const innerW = $derived(width - pad.left - pad.right);
  const innerH = height - pad.top - pad.bottom;

  // Trục Y gồm 0 và biên âm/dương — lợi nhuận có thể âm.
  const yMax = $derived(Math.max(0, ...current, ...previous, 1));
  const yMin = $derived(Math.min(0, ...current, ...previous));
  const ySpan = $derived(Math.max(1, yMax - yMin));
  const points = $derived.by(() => {
    const n = Math.max(labels.length, 1);
    const step = n <= 1 ? 0 : innerW / (n - 1);
    const map = (values: number[]) =>
      values.map((value, index) => {
        const x = pad.left + index * step;
        const y = pad.top + innerH - ((value - yMin) / ySpan) * innerH;
        return { x, y, value };
      });
    return { current: map(current), previous: map(previous), step };
  });

  /** Khi nhiều điểm, chỉ hiện một phần nhãn trục X để tránh chồng. */
  const labelStep = $derived.by(() => {
    const n = labels.length;
    if (n <= 8) return 1;
    if (n <= 16) return 2;
    if (n <= 24) return 3;
    return Math.ceil(n / 10);
  });

  /** Ẩn chấm khi dày — vẫn giữ line + hit/hover. */
  const showDots = $derived(labels.length <= 40 && (points.step === 0 || points.step >= 10));

  function showLabel(index: number): boolean {
    const last = labels.length - 1;
    return index === 0 || index === last || index % labelStep === 0;
  }

  function pathOf(pts: { x: number; y: number }[]): string {
    if (pts.length === 0) return '';
    return pts.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
  }

  function axisLabel(value: number): string {
    if (unit === 'count') return String(Math.round(value));
    const sign = value < 0 ? '−' : '';
    const abs = Math.abs(value);
    if (abs >= 1_000_000) {
      const tr = abs / 1_000_000;
      return `${sign}${Number.isInteger(tr) ? tr : tr.toFixed(1)}tr`;
    }
    if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`;
    return String(Math.round(value));
  }

  function tipValue(value: number): string {
    return unit === 'money' ? formatVnd(value) : String(value);
  }

  const grid = $derived(
    [0, 0.5, 1].map((t) => {
      const value = yMin + ySpan * t;
      return {
        y: pad.top + innerH - ((value - yMin) / ySpan) * innerH,
        label: axisLabel(value),
      };
    }),
  );

  const tipW = $derived(unit === 'money' ? 148 : 118);

  /** Tọa độ X trong hệ viewBox (đúng khi SVG scale width:100%). */
  function pointerSvgX(event: PointerEvent, svg: SVGSVGElement): number | null {
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    return pt.matrixTransform(ctm.inverse()).x;
  }

  /** Điểm gần nhất theo trục X — tránh hit-rect chồng nhau gây giật giữa 2 ngày. */
  function nearestIndex(svgX: number): number | null {
    const n = labels.length;
    if (n === 0) return null;
    if (n === 1 || points.step <= 0) return 0;
    const raw = (svgX - pad.left) / points.step;
    return Math.max(0, Math.min(n - 1, Math.round(raw)));
  }

  function onPlotPointerMove(event: PointerEvent) {
    const svg = (event.currentTarget as SVGRectElement).ownerSVGElement;
    if (!svg) return;
    const x = pointerSvgX(event, svg);
    if (x === null) return;
    const next = nearestIndex(x);
    if (next !== hover) hover = next;
  }

  function onPlotPointerLeave() {
    hover = null;
  }
</script>

<div class="trend-chart">
  <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
    {#each grid as line}
      <line class="trend-grid" x1={pad.left} x2={width - pad.right} y1={line.y} y2={line.y} />
      <text class="trend-axis" x={pad.left - 8} y={line.y + 4} text-anchor="end">{line.label}</text>
    {/each}

    <path class="trend-line is-prev" d={pathOf(points.previous)} fill="none" />
    <path class="trend-line is-cur" d={pathOf(points.current)} fill="none" />

    {#each points.current as pt, index}
      {#if showDots || hover === index}
        <circle
          class="trend-dot"
          class:is-active={hover === index}
          cx={pt.x}
          cy={pt.y}
          r={hover === index ? 4.5 : 3}
          role="presentation"
        />
      {/if}
      {#if showLabel(index)}
        <text class="trend-label" x={pt.x} y={height - 8} text-anchor="middle">{labels[index]}</text>
      {/if}
    {/each}

    {#if hover !== null && points.current[hover] && points.previous[hover]}
      {@const cur = points.current[hover]}
      {@const prev = points.previous[hover]}
      <g
        class="trend-tip"
        transform={`translate(${Math.min(cur.x + 8, width - tipW - 4)}, ${Math.max(pad.top, cur.y - 42)})`}
      >
        <rect width={tipW} height="38" rx="8" />
        <text x="10" y="15">{labels[hover]} · {tipValue(cur.value)}</text>
        <text x="10" y="30">Trước {tipValue(prev.value)}</text>
      </g>
    {/if}

    <rect
      class="trend-hit"
      x={pad.left}
      y={pad.top}
      width={innerW}
      height={innerH}
      onpointermove={onPlotPointerMove}
      onpointerleave={onPlotPointerLeave}
    />
  </svg>

  <ul class="trend-legend">
    <li><span class="trend-swatch is-cur"></span>{legendCurrent}</li>
    <li><span class="trend-swatch is-prev"></span>{legendPrevious}</li>
  </ul>
</div>
