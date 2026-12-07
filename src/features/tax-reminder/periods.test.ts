import { describe, expect, it } from 'vitest';
import {
  activeTaxFilingPeriod,
  formatTaxDueLabel,
  isTaxFilingOverdue,
  isTaxPeriodId,
  resolveTaxFilingReminder,
  taxFilingPeriod,
} from './periods';

describe('taxFilingPeriod', () => {
  it('Q1–Q3: notice từ ngày 1 tháng hạn nộp cùng năm', () => {
    expect(taxFilingPeriod(2026, 1)).toMatchObject({
      id: '2026-Q1',
      label: 'Quý I/2026',
      noticeStartYmd: '2026-04-01',
      dueYmd: '2026-04-30',
    });
    expect(taxFilingPeriod(2026, 2)).toMatchObject({
      id: '2026-Q2',
      noticeStartYmd: '2026-07-01',
      dueYmd: '2026-07-31',
    });
    expect(taxFilingPeriod(2026, 3)).toMatchObject({
      id: '2026-Q3',
      noticeStartYmd: '2026-10-01',
      dueYmd: '2026-10-31',
    });
  });

  it('Q4: hạn sang năm sau, notice từ 01/01 năm sau', () => {
    expect(taxFilingPeriod(2026, 4)).toMatchObject({
      id: '2026-Q4',
      label: 'Quý IV/2026',
      noticeStartYmd: '2027-01-01',
      dueYmd: '2027-01-31',
    });
  });
});

describe('activeTaxFilingPeriod', () => {
  it('chọn đúng kỳ theo tháng VN', () => {
    expect(activeTaxFilingPeriod({ year: 2026, month: 3, day: 31 }).id).toBe('2025-Q4');
    expect(activeTaxFilingPeriod({ year: 2026, month: 4, day: 1 }).id).toBe('2026-Q1');
    expect(activeTaxFilingPeriod({ year: 2026, month: 6, day: 30 }).id).toBe('2026-Q1');
    expect(activeTaxFilingPeriod({ year: 2026, month: 7, day: 1 }).id).toBe('2026-Q2');
    expect(activeTaxFilingPeriod({ year: 2026, month: 10, day: 1 }).id).toBe('2026-Q3');
    expect(activeTaxFilingPeriod({ year: 2027, month: 1, day: 1 }).id).toBe('2026-Q4');
    expect(activeTaxFilingPeriod({ year: 2027, month: 1, day: 31 }).id).toBe('2026-Q4');
  });
});

describe('resolveTaxFilingReminder', () => {
  // 2026-04-15 10:00 VN
  const april = Date.parse('2026-04-15T03:00:00.000Z');
  // 2026-05-02 10:00 VN — quá hạn Q1 nhưng chưa tới cửa sổ Q2
  const may = Date.parse('2026-05-02T03:00:00.000Z');

  it('hiện banner khi chưa đánh dấu kỳ', () => {
    const reminder = resolveTaxFilingReminder(null, april);
    expect(reminder?.period.id).toBe('2026-Q1');
    expect(reminder?.dueLabel).toBe('30/04/2026');
    expect(reminder?.overdue).toBe(false);
  });

  it('ẩn khi đã đánh dấu đúng kỳ', () => {
    expect(resolveTaxFilingReminder('2026-Q1', april)).toBeNull();
  });

  it('vẫn hiện nếu đánh dấu kỳ cũ', () => {
    expect(resolveTaxFilingReminder('2025-Q4', april)?.period.id).toBe('2026-Q1');
  });

  it('đánh overdue sau hạn nộp', () => {
    expect(resolveTaxFilingReminder(null, may)?.overdue).toBe(true);
  });
});

describe('helpers', () => {
  it('isTaxPeriodId và format due', () => {
    expect(isTaxPeriodId('2026-Q1')).toBe(true);
    expect(isTaxPeriodId('2026-Q5')).toBe(false);
    expect(formatTaxDueLabel('2026-04-30')).toBe('30/04/2026');
    expect(isTaxFilingOverdue(taxFilingPeriod(2026, 1), '2026-04-30')).toBe(false);
    expect(isTaxFilingOverdue(taxFilingPeriod(2026, 1), '2026-05-01')).toBe(true);
  });
});
