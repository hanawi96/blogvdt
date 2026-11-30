import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  OVERVIEW_DAYS,
  aggregateByBuckets,
  alignSeriesLength,
  averageValue,
  buildChartBuckets,
  buildGrainSeries,
  cancelRate,
  chartEmptyHint,
  chartGrainFor,
  chartGrainForDays,
  chartLegend,
  dayWindows,
  grainUnitLabel,
  kpiTitle,
  describeDelta,
  fillDailySeries,
  mergeLeastProducts,
  mergeTopProducts,
  overviewWindows,
  percentChange,
  periodRange,
  readChartRange,
  readPeriod,
  todayHourWindows,
  weekStartYmd,
} from './metrics';

describe('kỳ thống kê', () => {
  it('chỉ nhận 7, 30, 90 ngày và mặc định 7', () => {
    expect(readPeriod('7')).toBe(7);
    expect(readPeriod('90')).toBe(90);
    expect(readPeriod('15')).toBe(7);
    expect(readPeriod(null)).toBe(7);
    expect(readPeriod('abc')).toBe(7);
  });

  it('kỳ biểu đồ nhận today, 7, 30, 60, 90 và mặc định 7', () => {
    expect(readChartRange('today')).toBe('today');
    expect(readChartRange('7')).toBe('7');
    expect(readChartRange('30')).toBe('30');
    expect(readChartRange('60')).toBe('60');
    expect(readChartRange('90')).toBe('90');
    expect(readChartRange('15')).toBe('7');
    expect(readChartRange(null)).toBe('7');
  });

  it('kỳ trước liền kề và cùng độ dài kỳ hiện tại', () => {
    const now = 1_000 * DAY_MS;
    expect(periodRange(30, now)).toEqual({ start: now - 30 * DAY_MS, previousStart: now - 60 * DAY_MS });
  });

  it('cửa sổ overview 7 ngày lịch VN liền kề kỳ trước', () => {
    const now = Date.parse('2026-11-13T15:00:00+07:00');
    const win = overviewWindows(now);
    expect(OVERVIEW_DAYS).toBe(7);
    expect(win.currentDays).toEqual([
      '2026-11-07',
      '2026-11-08',
      '2026-11-09',
      '2026-11-10',
      '2026-11-11',
      '2026-11-12',
      '2026-11-13',
    ]);
    expect(win.previousDays).toEqual([
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
      '2026-11-03',
      '2026-11-04',
      '2026-11-05',
      '2026-11-06',
    ]);
    expect(win.currentStart).toBe(Date.parse('2026-11-07T00:00:00+07:00'));
    expect(win.previousStart).toBe(Date.parse('2026-10-31T00:00:00+07:00'));
  });

  it('cửa sổ 30 ngày lịch VN liền kề kỳ trước', () => {
    const now = Date.parse('2026-11-13T15:00:00+07:00');
    const win = dayWindows(30, now);
    expect(win.currentDays).toHaveLength(30);
    expect(win.previousDays).toHaveLength(30);
    expect(win.currentDays[0]).toBe('2026-10-15');
    expect(win.currentDays[29]).toBe('2026-11-13');
    expect(win.previousDays[0]).toBe('2026-09-15');
    expect(win.previousDays[29]).toBe('2026-10-14');
    expect(win.currentStart).toBe(Date.parse('2026-10-15T00:00:00+07:00'));
    expect(win.previousStart).toBe(Date.parse('2026-09-15T00:00:00+07:00'));
  });

  it('cửa sổ 60 và 90 ngày lịch VN liền kề kỳ trước', () => {
    const now = Date.parse('2026-11-13T15:00:00+07:00');
    const win60 = dayWindows(60, now);
    expect(win60.currentDays).toHaveLength(60);
    expect(win60.previousDays).toHaveLength(60);
    expect(win60.currentDays[0]).toBe('2026-09-15');
    expect(win60.currentDays[59]).toBe('2026-11-13');
    expect(win60.previousDays[0]).toBe('2026-07-17');
    expect(win60.previousDays[59]).toBe('2026-09-14');
    expect(win60.currentStart).toBe(Date.parse('2026-09-15T00:00:00+07:00'));
    expect(win60.previousStart).toBe(Date.parse('2026-07-17T00:00:00+07:00'));

    const win90 = dayWindows(90, now);
    expect(win90.currentDays).toHaveLength(90);
    expect(win90.previousDays).toHaveLength(90);
    expect(win90.currentDays[0]).toBe('2026-08-16');
    expect(win90.currentDays[89]).toBe('2026-11-13');
    expect(win90.previousDays[0]).toBe('2026-05-18');
    expect(win90.previousDays[89]).toBe('2026-08-15');
    expect(win90.currentStart).toBe(Date.parse('2026-08-16T00:00:00+07:00'));
    expect(win90.previousStart).toBe(Date.parse('2026-05-18T00:00:00+07:00'));
  });

  it('cửa sổ hôm nay theo giờ VN so với hôm qua', () => {
    const now = Date.parse('2026-11-13T15:00:00+07:00');
    const win = todayHourWindows(now);
    expect(win.currentDay).toBe('2026-11-13');
    expect(win.previousDay).toBe('2026-11-12');
    expect(win.hours).toHaveLength(24);
    expect(win.hours[0]).toBe('00');
    expect(win.hours[23]).toBe('23');
    expect(win.labels[0]).toBe('0h');
    expect(win.labels[15]).toBe('15h');
    expect(win.currentStart).toBe(Date.parse('2026-11-13T00:00:00+07:00'));
    expect(win.previousStart).toBe(Date.parse('2026-11-12T00:00:00+07:00'));
    expect(chartLegend('today')).toEqual({ current: 'Hôm nay', previous: 'Hôm qua' });
    expect(chartEmptyHint('today')).toBe('Chưa có đơn hôm nay.');
    expect(chartEmptyHint('7')).toContain('7 ngày');
    expect(chartEmptyHint('30')).toContain('30 ngày');
    expect(chartEmptyHint('60')).toContain('60 ngày');
    expect(chartEmptyHint('90')).toContain('90 ngày');
    expect(chartLegend('60')).toEqual({ current: '60 ngày gần nhất', previous: '60 ngày trước đó' });
    expect(chartLegend('90')).toEqual({ current: '90 ngày gần nhất', previous: '90 ngày trước đó' });
    expect(kpiTitle('today')).toBe('Chỉ số hôm nay');
    expect(kpiTitle('7')).toBe('Chỉ số 7 ngày gần nhất');
    expect(kpiTitle('30')).toBe('Chỉ số 30 ngày gần nhất');
    expect(kpiTitle('60')).toBe('Chỉ số 60 ngày gần nhất');
    expect(kpiTitle('90')).toBe('Chỉ số 90 ngày gần nhất');
  });

  it('điền 0 cho ngày thiếu trong series', () => {
    expect(fillDailySeries(['2026-11-01', '2026-11-02', '2026-11-03'], [{ day: '2026-11-02', value: 4 }])).toEqual([
      0, 4, 0,
    ]);
  });
});

describe('adaptive chart grain', () => {
  it('chọn grain theo số ngày và theo ChartRange', () => {
    expect(chartGrainForDays(7)).toBe('day');
    expect(chartGrainForDays(60)).toBe('day');
    expect(chartGrainForDays(90)).toBe('week');
    expect(chartGrainForDays(180)).toBe('week');
    expect(chartGrainForDays(365)).toBe('month');
    expect(chartGrainForDays(730)).toBe('month');
    expect(chartGrainForDays(731)).toBe('quarter');
    expect(chartGrainForDays(1825)).toBe('quarter');
    expect(chartGrainFor('today')).toBe('hour');
    expect(chartGrainFor('60')).toBe('day');
    expect(chartGrainFor('90')).toBe('week');
    expect(grainUnitLabel('week')).toBe('tuần');
    expect(grainUnitLabel('quarter')).toBe('quý');
  });

  it('weekStartYmd lấy Thứ Hai đầu tuần', () => {
    expect(weekStartYmd('2026-11-13')).toBe('2026-11-09'); // Thứ Sáu → T2 09/11
    expect(weekStartYmd('2026-11-09')).toBe('2026-11-09');
    expect(weekStartYmd('2026-11-08')).toBe('2026-11-02'); // Chủ nhật → T2 trước
  });

  it('gom tuần Mon–Sun và cộng giá trị trong bucket', () => {
    const days = ['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-16'];
    const buckets = buildChartBuckets(days, 'week');
    expect(buckets).toHaveLength(2);
    expect(buckets[0]?.key).toBe('2026-11-09');
    expect(buckets[0]?.label).toBe('09/11');
    expect(buckets[0]?.days).toEqual(['2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12', '2026-11-13']);
    expect(buckets[1]?.key).toBe('2026-11-16');
    expect(buckets[1]?.days).toEqual(['2026-11-16']);
    expect(
      aggregateByBuckets(buckets, [
        { day: '2026-11-09', value: 1 },
        { day: '2026-11-13', value: 4 },
        { day: '2026-11-16', value: 10 },
      ]),
    ).toEqual([5, 10]);
  });

  it('gom tháng và quý với nhãn phù hợp', () => {
    const days = ['2026-08-31', '2026-09-01', '2026-10-15', '2026-11-01'];
    const months = buildChartBuckets(days, 'month');
    expect(months.map((b) => b.label)).toEqual(['08/2026', '09/2026', '10/2026', '11/2026']);
    const quarters = buildChartBuckets(['2026-01-01', '2026-04-01', '2026-07-01', '2026-10-01'], 'quarter');
    expect(quarters.map((b) => b.label)).toEqual(['Q1/2026', 'Q2/2026', 'Q3/2026', 'Q4/2026']);
  });

  it('90 ngày → ~13–14 bucket tuần; căn kỳ trước cùng độ dài', () => {
    const now = Date.parse('2026-11-13T15:00:00+07:00');
    const win = dayWindows(90, now);
    const rows = win.currentDays.map((day, index) => ({ day, value: index === win.currentDays.length - 1 ? 7 : 0 }));
    const series = buildGrainSeries(win.currentDays, win.previousDays, rows, 'week');
    expect(series.labels.length).toBeGreaterThanOrEqual(13);
    expect(series.labels.length).toBeLessThanOrEqual(14);
    expect(series.current).toHaveLength(series.labels.length);
    expect(series.previous).toHaveLength(series.labels.length);
    expect(series.current.at(-1)).toBe(7);
    expect(alignSeriesLength([1, 2, 3], 5)).toEqual([1, 2, 3, 0, 0]);
    expect(alignSeriesLength([1, 2, 3, 4], 2)).toEqual([1, 2]);
  });
});

describe('chỉ số', () => {
  it('tính % thay đổi, kể cả khi kỳ trước bằng 0', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(50, 100)).toBe(-50);
    expect(percentChange(0, 0)).toBe(0);
    expect(percentChange(5, 0)).toBeNull();
  });

  it('trung bình và tỉ lệ hủy không chia cho 0', () => {
    expect(averageValue(300000, 2)).toBe(150000);
    expect(averageValue(0, 0)).toBe(0);
    expect(cancelRate(1, 3)).toBe(25);
    expect(cancelRate(0, 0)).toBe(0);
  });

  it('mô tả thay đổi và đảo màu cho chỉ số tăng là xấu', () => {
    expect(describeDelta(20)).toEqual({ text: '+20% so với kỳ trước', tone: 'good' });
    expect(describeDelta(-10)).toEqual({ text: '−10% so với kỳ trước', tone: 'bad' });
    expect(describeDelta(20, true).tone).toBe('bad');
    expect(describeDelta(0).tone).toBe('flat');
    expect(describeDelta(null).tone).toBe('flat');
  });
});

describe('top sản phẩm', () => {
  const parts = [
    [
      { productId: 1, sold: 2 },
      { productId: 2, sold: 5 },
      { productId: null, sold: 9 },
    ],
    [
      { productId: 1, sold: 4 },
      { productId: 3, sold: 6 },
      { productId: 4, sold: 0 },
      { productId: 5, sold: 1 },
    ],
  ] as const;

  it('gộp đơn một mẫu và nhiều mẫu, bỏ sản phẩm đã xóa, hòa thì id nhỏ trước', () => {
    expect(mergeTopProducts(parts, 3)).toEqual([
      { productId: 1, sold: 6 },
      { productId: 3, sold: 6 },
      { productId: 2, sold: 5 },
    ]);
  });

  it('top bán ít nhất: sold > 0, tăng dần, hòa thì id nhỏ trước', () => {
    expect(mergeLeastProducts(parts, 3)).toEqual([
      { productId: 5, sold: 1 },
      { productId: 2, sold: 5 },
      { productId: 1, sold: 6 },
    ]);
  });
});
