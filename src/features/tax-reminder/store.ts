import { eq } from 'drizzle-orm';
import type { AppDb } from '../../lib/db/client';
import { siteSettings } from '../../lib/db/schema';
import { isTaxPeriodId, type TaxFilingPeriod } from './periods';

/** Key riêng — không gắn SETTING_KEYS form Cài đặt website. */
export const TAX_FILED_PERIOD_KEY = 'tax_filed_period';

export async function getTaxFiledPeriod(db: AppDb): Promise<string | null> {
  const rows = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, TAX_FILED_PERIOD_KEY))
    .limit(1);
  const value = rows[0]?.value?.trim() ?? '';
  return isTaxPeriodId(value) ? value : null;
}

export async function markTaxPeriodFiled(
  db: AppDb,
  periodId: TaxFilingPeriod['id'],
  now = Date.now(),
): Promise<void> {
  await db
    .insert(siteSettings)
    .values({ key: TAX_FILED_PERIOD_KEY, value: periodId, updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: periodId, updatedAt: now },
    });
}
