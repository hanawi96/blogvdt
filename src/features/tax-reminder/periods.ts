import { vnTodayParts, vnYmd, type VnDayParts } from '../../lib/datetime';

export type TaxQuarter = 1 | 2 | 3 | 4;

/** Kỳ kê khai thuế GTGT/TNCN theo quý — id ổn định để đánh dấu đã khai. */
export type TaxFilingPeriod = {
  id: `${number}-Q${TaxQuarter}`;
  year: number;
  quarter: TaxQuarter;
  label: string;
  /** YYYY-MM-DD — bắt đầu hiện banner (ngày 1 tháng hạn nộp). */
  noticeStartYmd: string;
  /** YYYY-MM-DD — hạn nộp thông thường. */
  dueYmd: string;
};

const QUARTER_LABEL: Record<TaxQuarter, string> = {
  1: 'Quý I',
  2: 'Quý II',
  3: 'Quý III',
  4: 'Quý IV',
};

const PERIOD_ID_RE = /^(\d{4})-Q([1-4])$/;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

export function isTaxPeriodId(value: string): value is TaxFilingPeriod['id'] {
  return PERIOD_ID_RE.test(value);
}

export function taxFilingPeriod(year: number, quarter: TaxQuarter): TaxFilingPeriod {
  const id = `${year}-Q${quarter}` as TaxFilingPeriod['id'];
  const label = `${QUARTER_LABEL[quarter]}/${year}`;
  if (quarter === 1) {
    return { id, year, quarter, label, noticeStartYmd: ymd(year, 4, 1), dueYmd: ymd(year, 4, 30) };
  }
  if (quarter === 2) {
    return { id, year, quarter, label, noticeStartYmd: ymd(year, 7, 1), dueYmd: ymd(year, 7, 31) };
  }
  if (quarter === 3) {
    return { id, year, quarter, label, noticeStartYmd: ymd(year, 10, 1), dueYmd: ymd(year, 10, 31) };
  }
  return { id, year, quarter, label, noticeStartYmd: ymd(year + 1, 1, 1), dueYmd: ymd(year + 1, 1, 31) };
}

/**
 * Kỳ đang trong cửa sổ nhắc theo lịch VN.
 * Jan–Mar → Q4 năm trước; Apr–Jun → Q1; Jul–Sep → Q2; Oct–Dec → Q3.
 */
export function activeTaxFilingPeriod(parts: VnDayParts = vnTodayParts()): TaxFilingPeriod {
  const { year, month } = parts;
  if (month <= 3) return taxFilingPeriod(year - 1, 4);
  if (month <= 6) return taxFilingPeriod(year, 1);
  if (month <= 9) return taxFilingPeriod(year, 2);
  return taxFilingPeriod(year, 3);
}

export function formatTaxDueLabel(dueYmd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dueYmd);
  if (!match) return dueYmd;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function isTaxFilingOverdue(period: TaxFilingPeriod, todayYmd = vnYmd(vnTodayParts())): boolean {
  return todayYmd > period.dueYmd;
}

export type TaxFilingReminder = {
  period: TaxFilingPeriod;
  overdue: boolean;
  dueLabel: string;
};

/** null nếu kỳ hiện tại đã đánh dấu khai xong. */
export function resolveTaxFilingReminder(filedPeriodId: string | null, now = Date.now()): TaxFilingReminder | null {
  const parts = vnTodayParts(now);
  const period = activeTaxFilingPeriod(parts);
  if (filedPeriodId === period.id) return null;
  const todayYmd = vnYmd(parts);
  return {
    period,
    overdue: isTaxFilingOverdue(period, todayYmd),
    dueLabel: formatTaxDueLabel(period.dueYmd),
  };
}
