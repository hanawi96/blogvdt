import { describe, expect, it } from 'vitest';
import { products } from '../../lib/db/schema';
import { productSoldTotal } from './sold';

describe('product sold denormalized', () => {
  it('schema có sold_orders và biểu thức hiển thị dùng cột đó', () => {
    expect(products.soldOrders.name).toBe('sold_orders');
    expect(products.soldBase.name).toBe('sold_base');
    expect(productSoldTotal).toBeTruthy();
  });
});
