import { eq, sql } from 'drizzle-orm';
import type { AppDb } from '../../lib/db/client';
import { orderItems, orders } from '../../lib/db/schema';

/** Chuẩn hóa tìm kiếm: thường hóa, bỏ dấu, đ→d, chỉ giữ chữ/số. */
export function foldSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export type OrderFtsSource = {
  code: string;
  customerName: string;
  phone: string;
  productName: string;
  note: string | null;
  internalNote: string | null;
  items?: ReadonlyArray<{ productName: string; note: string | null }>;
};

/** Gộp các trường đang được ô tìm đơn quét (đã fold). */
export function buildOrderFtsBody(source: OrderFtsSource): string {
  const parts = [
    source.code,
    source.customerName,
    source.phone,
    source.productName,
    source.note ?? '',
    source.internalNote ?? '',
  ];
  for (const item of source.items ?? []) {
    parts.push(item.productName, item.note ?? '');
  }
  return foldSearchText(parts.join(' '));
}

/**
 * Câu MATCH FTS5 an toàn: token đã fold (a-z0-9), AND + prefix.
 * VD: "Dang anh" → `dang* anh*`
 */
export function orderFtsMatchQuery(query: string): string | null {
  const folded = foldSearchText(query);
  if (!folded) return null;
  const tokens = folded.split(' ').filter(Boolean).slice(0, 12);
  if (tokens.length === 0) return null;
  return tokens.map((token) => `${token}*`).join(' ');
}

export function orderFtsMatchSql(matchQuery: string) {
  return sql`${orders.id} in (select rowid from orders_fts where orders_fts match ${matchQuery})`;
}

export async function removeOrderFts(db: AppDb, orderId: number): Promise<void> {
  await db.run(sql`DELETE FROM orders_fts WHERE rowid = ${orderId}`);
}

export async function syncOrderFts(db: AppDb, orderId: number): Promise<void> {
  const row = (
    await db
      .select({
        code: orders.code,
        customerName: orders.customerName,
        phone: orders.phone,
        productName: orders.productName,
        note: orders.note,
        internalNote: orders.internalNote,
      })
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1)
  )[0];
  if (!row) {
    await removeOrderFts(db, orderId);
    return;
  }
  const items = await db
    .select({ productName: orderItems.productName, note: orderItems.note })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));
  const body = buildOrderFtsBody({ ...row, items });
  await db.run(sql`DELETE FROM orders_fts WHERE rowid = ${orderId}`);
  await db.run(sql`INSERT INTO orders_fts(rowid, body) VALUES (${orderId}, ${body})`);
}

/** Đồng bộ nhiều đơn (đổi SĐT hồ sơ khách, backfill). */
export async function syncOrdersFts(db: AppDb, orderIds: readonly number[]): Promise<void> {
  for (const orderId of orderIds) {
    await syncOrderFts(db, orderId);
  }
}
