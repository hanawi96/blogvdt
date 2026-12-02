import { eq } from 'drizzle-orm';
import type { AppDb } from '../../lib/db/client';
import { siteSettings } from '../../lib/db/schema';
import { parseMaterialPrice } from '../materials/costing';

/** Nhóm tính phí ship khách trả (admin + đặt hàng công khai). */
export type ShipGroup = 'bracelet' | 'silver' | 'addon' | 'other';

export const FREE_SHIP_BRACELET_MIN = 100_000;
export const FREE_SHIP_WITH_ADDON_LABEL = 'Miễn ship khi mua kèm bó dâu để giường';

/** Phí ship thu khách mặc định khi chưa cấu hình trong site_settings. */
export const DEFAULT_CUSTOMER_SHIPPING_FEE = 16_000;
export const CUSTOMER_SHIPPING_FEE_KEY = 'customer_shipping_fee';
export const CUSTOMER_SHIPPING_FEE_MAX = 10_000_000;

const SILVER_SLUG = 'bi-charm-bac';
/** Danh mục sản phẩm bán kèm (bó dâu…): slug cố định dùng ship + catalog. */
export const ADDON_CATEGORY_SLUG = 'san-pham-ban-kem';
const ADDON_SLUG = ADDON_CATEGORY_SLUG;

export type ShipFeeLine = { group: ShipGroup; lineTotal: number };
/** Badge trên thẻ SP: miễn hẳn / gợi ý mua kèm bán kèm / không hiện. */
export type ProductShipBadge = 'free' | 'with-addon' | 'none';

export function foldShipSlug(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]+/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Bi/charm bạc và bán kèm theo slug; mọi danh mục còn lại (vòng) thuộc bracelet. */
export function shipGroupOf(categorySlug: string | null | undefined): ShipGroup {
  const slug = foldShipSlug(categorySlug ?? '');
  if (!slug) return 'other';
  if (slug === SILVER_SLUG) return 'silver';
  if (slug === ADDON_SLUG) return 'addon';
  return 'bracelet';
}

/**
 * Miễn ship khi:
 * - có vòng ≥ 100.000 đ (không có bi/charm bạc), hoặc
 * - có vòng < 100.000 đ kèm ít nhất một sản phẩm bán kèm.
 * Có bi/charm bạc thì luôn tính ship.
 */
export function qualifiesFreeShip(lines: ReadonlyArray<ShipFeeLine>): boolean {
  if (lines.length === 0) return false;
  if (lines.some((line) => line.group === 'silver')) return false;
  const braceletTotal = lines.filter((line) => line.group === 'bracelet').reduce((sum, line) => sum + line.lineTotal, 0);
  if (braceletTotal >= FREE_SHIP_BRACELET_MIN) return true;
  const hasAddon = lines.some((line) => line.group === 'addon');
  return braceletTotal > 0 && braceletTotal < FREE_SHIP_BRACELET_MIN && hasAddon;
}

/** Badge thẻ SP: 1 sản phẩm × 1 cái có đủ điều kiện miễn ship khi đặt riêng. */
export function productQualifiesFreeShip(price: number, categorySlug: string | null | undefined): boolean {
  return productShipBadge(price, categorySlug) === 'free';
}

/**
 * - vòng ≥ 100k → miễn ship
 * - vòng < 100k → gợi ý mua kèm bán kèm (bó dâu…)
 * - bạc / bán kèm / khác → không badge
 */
export function productShipBadge(price: number, categorySlug: string | null | undefined): ProductShipBadge {
  if (!Number.isSafeInteger(price) || price <= 0) return 'none';
  const group = shipGroupOf(categorySlug);
  if (group !== 'bracelet') return 'none';
  if (price >= FREE_SHIP_BRACELET_MIN) return 'free';
  return 'with-addon';
}

/** Chuẩn hóa số phí ship thu khách (đồng). */
export function normalizeCustomerShippingFee(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0 || value > CUSTOMER_SHIPPING_FEE_MAX) {
    return DEFAULT_CUSTOMER_SHIPPING_FEE;
  }
  return value;
}

/** Đọc phí ship thu khách từ cấu hình (độc lập vốn ship ở chi phí đơn). */
export async function loadCustomerShippingFee(db: AppDb): Promise<number> {
  const rows = await db
    .select({ value: siteSettings.value })
    .from(siteSettings)
    .where(eq(siteSettings.key, CUSTOMER_SHIPPING_FEE_KEY))
    .limit(1);
  if (!rows[0]) return DEFAULT_CUSTOMER_SHIPPING_FEE;
  const parsed = parseMaterialPrice(rows[0].value);
  return parsed == null ? DEFAULT_CUSTOMER_SHIPPING_FEE : normalizeCustomerShippingFee(parsed);
}

/** Alias đồng bộ với tên cũ — nhận số đã load, không còn lấy từ danh sách chi phí. */
export function baseCustomerShippingFee(configuredFee: number): number {
  return normalizeCustomerShippingFee(configuredFee);
}

export async function saveCustomerShippingFee(
  db: AppDb,
  raw: string,
  now = Date.now(),
): Promise<{ ok: true; fee: number } | { ok: false; error: string }> {
  const parsed = parseMaterialPrice(raw.trim());
  if (parsed == null) return { ok: false, error: 'Phí ship thu khách không hợp lệ.' };
  if (parsed > CUSTOMER_SHIPPING_FEE_MAX) return { ok: false, error: 'Phí ship thu khách quá lớn.' };
  await db
    .insert(siteSettings)
    .values({ key: CUSTOMER_SHIPPING_FEE_KEY, value: String(parsed), updatedAt: now })
    .onConflictDoUpdate({
      target: siteSettings.key,
      set: { value: String(parsed), updatedAt: now },
    });
  return { ok: true, fee: parsed };
}

export function resolveCustomerShippingFee(input: {
  lines: ReadonlyArray<ShipFeeLine>;
  baseFee: number;
}): { free: boolean; fee: number } {
  const free = qualifiesFreeShip(input.lines);
  const base = Number.isSafeInteger(input.baseFee) && input.baseFee > 0 ? input.baseFee : 0;
  return { free, fee: free ? 0 : base };
}
