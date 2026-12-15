import { inArray, sql } from 'drizzle-orm';
import type { AppDb } from '../../lib/db/client';
import { orderItems, orders, products } from '../../lib/db/schema';

/**
 * Lượt bán hiển thị = sold_base (chỉnh tay / lịch sử) + sold_orders (đơn hợp lệ trên D1).
 * sold_orders được đồng bộ khi tạo/sửa/xóa/hủy/không nhận/gửi bù — không query lại orders mỗi trang.
 */
export const productSoldTotal = sql<number>`(coalesce(${products.soldBase}, 0) + coalesce(${products.soldOrders}, 0))`;

/** Product id gắn trên header đơn hoặc dòng order_items. */
export async function productIdsForOrders(db: AppDb, orderIds: number[]): Promise<number[]> {
  const ids = [...new Set(orderIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (ids.length === 0) return [];
  const [header, lines] = await Promise.all([
    db.select({ productId: orders.productId }).from(orders).where(inArray(orders.id, ids)),
    db.select({ productId: orderItems.productId }).from(orderItems).where(inArray(orderItems.orderId, ids)),
  ]);
  const productIds = new Set<number>();
  for (const row of header) {
    if (row.productId != null && row.productId > 0) productIds.add(row.productId);
  }
  for (const row of lines) {
    if (row.productId != null && row.productId > 0) productIds.add(row.productId);
  }
  return [...productIds];
}

/**
 * Tính lại sold_orders từ orders/order_items (cùng quy tắc stats: không hủy, không gửi bù, không không nhận).
 * Đơn có order_items chỉ đếm dòng items; đơn legacy đếm orders.quantity.
 */
export async function recomputeSoldOrders(db: AppDb, productIds: number[]): Promise<void> {
  const unique = [...new Set(productIds.filter((id) => Number.isInteger(id) && id > 0))];
  if (unique.length === 0) return;
  await db
    .update(products)
    .set({
      soldOrders: sql`(
        coalesce((
          select sum(o.quantity) from orders o
          where o.product_id = ${products.id}
            and o.status <> 'cancelled' and o.compensation = 0 and o.refused = 0
            and not exists (select 1 from order_items i where i.order_id = o.id)
        ), 0)
        + coalesce((
          select sum(i.quantity) from order_items i
          inner join orders o2 on o2.id = i.order_id
          where i.product_id = ${products.id}
            and o2.status <> 'cancelled' and o2.compensation = 0 and o2.refused = 0
        ), 0)
      )`,
    })
    .where(inArray(products.id, unique));
}

/** Đồng bộ sold_orders cho mọi SP liên quan các đơn (đọc id trước khi xóa đơn). */
export async function syncSoldOrdersForOrderIds(db: AppDb, orderIds: number[]): Promise<void> {
  const productIds = await productIdsForOrders(db, orderIds);
  await recomputeSoldOrders(db, productIds);
}
