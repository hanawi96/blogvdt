import { and, eq, ne, type SQL } from 'drizzle-orm';
import { orders } from '../../lib/db/schema';

/**
 * Đơn được tính thống kê / doanh thu / lãi / SL bán:
 * không hủy, không «gửi bù», không «khách không nhận».
 */
export function orderCountedInStats(...extra: (SQL | undefined)[]): SQL {
  return and(ne(orders.status, 'cancelled'), eq(orders.compensation, 0), eq(orders.refused, 0), ...extra)!;
}
