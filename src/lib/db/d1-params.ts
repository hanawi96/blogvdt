import { sql, type SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

/** D1: tối đa 100 bound params / câu. */
export const D1_MAX_BOUND_PARAMS = 100;

/** Chia mảng để mỗi chunk × columnsPerRow ≤ ngân sách param (mặc định chừa 20 cho WHERE khác). */
export function d1Chunks<T>(values: readonly T[], columnsPerRow: number, budget = D1_MAX_BOUND_PARAMS - 20): T[][] {
  const size = Math.max(1, Math.floor(budget / Math.max(1, columnsPerRow)));
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size) as T[]);
  return chunks;
}

/**
 * `column IN (SELECT value FROM json_each(?))` — 1 bound param thay vì N.
 * Dùng khi danh sách id có thể lớn (export HĐĐT/SPX tới 100 đơn).
 */
export function d1JsonEachIn(column: AnySQLiteColumn, ids: readonly number[]): SQL {
  return sql`${column} in (select value from json_each(${JSON.stringify(ids)}))`;
}
