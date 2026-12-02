import { describe, expect, it } from 'vitest';
import {
  baseCustomerShippingFee,
  DEFAULT_CUSTOMER_SHIPPING_FEE,
  normalizeCustomerShippingFee,
  productShipBadge,
  qualifiesFreeShip,
  resolveCustomerShippingFee,
  shipGroupOf,
} from './customer-fee';

describe('shipGroupOf', () => {
  it('nhận diện bạc / bán kèm / vòng', () => {
    expect(shipGroupOf('bi-charm-bac')).toBe('silver');
    expect(shipGroupOf('san-pham-ban-kem')).toBe('addon');
    expect(shipGroupOf('vong-dau-tam')).toBe('bracelet');
    expect(shipGroupOf('')).toBe('other');
  });
});

describe('qualifiesFreeShip', () => {
  it('miễn khi vòng ≥ 100k không bạc', () => {
    expect(qualifiesFreeShip([{ group: 'bracelet', lineTotal: 100_000 }])).toBe(true);
    expect(qualifiesFreeShip([{ group: 'bracelet', lineTotal: 99_999 }])).toBe(false);
  });

  it('miễn khi vòng < 100k kèm bán kèm', () => {
    expect(
      qualifiesFreeShip([
        { group: 'bracelet', lineTotal: 50_000 },
        { group: 'addon', lineTotal: 30_000 },
      ]),
    ).toBe(true);
  });

  it('có bạc thì luôn tính ship', () => {
    expect(
      qualifiesFreeShip([
        { group: 'bracelet', lineTotal: 150_000 },
        { group: 'silver', lineTotal: 50_000 },
      ]),
    ).toBe(false);
  });
});

describe('productShipBadge', () => {
  it('badge theo giá vòng', () => {
    expect(productShipBadge(100_000, 'vong')).toBe('free');
    expect(productShipBadge(50_000, 'vong')).toBe('with-addon');
    expect(productShipBadge(50_000, 'bi-charm-bac')).toBe('none');
  });
});

describe('resolveCustomerShippingFee', () => {
  it('áp dụng baseFee hoặc miễn', () => {
    expect(resolveCustomerShippingFee({ lines: [{ group: 'bracelet', lineTotal: 150_000 }], baseFee: 19_000 })).toEqual({
      free: true,
      fee: 0,
    });
    expect(resolveCustomerShippingFee({ lines: [{ group: 'bracelet', lineTotal: 50_000 }], baseFee: 19_000 })).toEqual({
      free: false,
      fee: 19_000,
    });
    expect(resolveCustomerShippingFee({ lines: [{ group: 'silver', lineTotal: 200_000 }], baseFee: 19_000 })).toEqual({
      free: false,
      fee: 19_000,
    });
  });
});

describe('baseCustomerShippingFee / normalize', () => {
  it('dùng số cấu hình độc lập vốn ship; mặc định 16.000 khi không hợp lệ', () => {
    expect(baseCustomerShippingFee(16_000)).toBe(16_000);
    expect(baseCustomerShippingFee(0)).toBe(0);
    expect(normalizeCustomerShippingFee(-1)).toBe(DEFAULT_CUSTOMER_SHIPPING_FEE);
    expect(DEFAULT_CUSTOMER_SHIPPING_FEE).toBe(16_000);
  });
});
