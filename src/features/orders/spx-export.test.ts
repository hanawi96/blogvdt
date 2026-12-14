import { describe, expect, it } from 'vitest';
import type { AddressSelectRow } from '../address/parse';
import {
  applySpxLongNameMode,
  formatSpxProductName,
  listSpxOverLimitProductNames,
  mapOrdersToSpxRows,
  SPX_PRODUCT_NAME_CELL,
  SPX_PRODUCT_NAME_MAX,
  spxCharCount,
  spxCodForOrder,
  spxExportFilename,
  type SpxExportOrder,
  type SpxMappedRow,
} from './spx-export';

const addressRows: AddressSelectRow[] = [
  [
    '79',
    'Thành phố Hồ Chí Minh',
    [
      ['26734', 'Phường Cát Lái'],
      ['26737', 'Phường Thạnh Mỹ Lợi'],
    ],
  ],
  ['01', 'Thành phố Hà Nội', [['10001', 'Phường Chương Mỹ']]],
];

function sample(partial: Partial<SpxExportOrder> & Pick<SpxExportOrder, 'id' | 'code'>): SpxExportOrder {
  return {
    customerName: 'Nguyễn A',
    phone: '0901000000',
    address: '910/10 nguyễn thị định, Phường Cát Lái, Thành phố Hồ Chí Minh',
    note: null,
    status: 'confirmed',
    fulfillStatus: null,
    source: 'web',
    refused: 0,
    gift: 0,
    shipOn: null,
    totalPrice: 200000,
    payState: 'cod',
    depositAmount: 0,
    compensation: 0,
    productName: 'Trơn mix 2 bi bạc',
    quantity: 1,
    optionLabel: '3kg',
    lines: [],
    ...partial,
  };
}

describe('spxCodForOrder', () => {
  it('COD thường thu đủ total', () => {
    expect(spxCodForOrder({ totalPrice: 128000, payState: 'cod', depositAmount: 0, compensation: 0 })).toEqual({
      collect: 'Y',
      amount: 128000,
    });
  });

  it('cọc trước: Thu COD = Y, số tiền = còn lại', () => {
    expect(spxCodForOrder({ totalPrice: 550000, payState: 'deposit', depositAmount: 50000, compensation: 0 })).toEqual({
      collect: 'Y',
      amount: 500000,
    });
  });

  it('đã chuyển khoản / gửi bù không thu COD', () => {
    expect(spxCodForOrder({ totalPrice: 200000, payState: 'paid', depositAmount: 0, compensation: 0 })).toEqual({
      collect: 'N',
      amount: 0,
    });
    expect(spxCodForOrder({ totalPrice: 200000, payState: 'cod', depositAmount: 0, compensation: 1 })).toEqual({
      collect: 'N',
      amount: 0,
    });
  });
});

describe('mapOrdersToSpxRows', () => {
  it('map đơn hợp lệ và bỏ đơn địa chỉ lỗi / đã kết thúc', () => {
    const result = mapOrdersToSpxRows(
      [
        sample({ id: 1, code: 'DH1' }),
        sample({ id: 2, code: 'DH2', address: 'địa chỉ cũ không chuẩn' }),
        sample({ id: 3, code: 'DH3', status: 'cancelled' }),
        sample({
          id: 4,
          code: 'DH4',
          payState: 'deposit',
          depositAmount: 50000,
          totalPrice: 250000,
          address: 'Ngõ 3, Phường Chương Mỹ, Thành phố Hà Nội',
        }),
      ],
      addressRows,
    );
    expect(result.rows).toHaveLength(2);
    expect(result.skipped.map((item) => item.code)).toEqual(['DH2', 'DH3']);
    expect(result.rows[0]?.cells[0]).toBe('DH1');
    expect(result.rows[0]?.cells[3]).toBe('Thành phố Hồ Chí Minh');
    expect(result.rows[0]?.cells[4]).toBe('Phường Cát Lái');
    expect(result.rows[0]?.cells[5]).toBe('910/10 nguyễn thị định');
    expect(result.rows[0]?.cells[22]).toBe('Y');
    expect(result.rows[0]?.cells[23]).toBe(200000);
    expect(result.rows[1]?.cells[22]).toBe('Y');
    expect(result.rows[1]?.cells[23]).toBe(200000);
  });

  it('format tên sản phẩm nhiều dòng', () => {
    expect(
      formatSpxProductName({
        productName: 'fallback',
        quantity: 1,
        optionLabel: null,
        note: null,
        fulfillStatus: null,
        source: 'web',
        lines: [
          { productName: 'Trơn co giãn', quantity: 1, optionLabel: '4kg', note: null },
          { productName: 'Vòng trơn cổ điển dây đỏ', quantity: 1, optionLabel: '4kg', note: null },
        ],
      }),
    ).toBe(
      '[WEB][VÒNG DÂU TẰM] - [Trơn co giãn -- Size: 4kg - Số lượng: 1] ----- [Vòng trơn cổ điển dây đỏ -- Size: 4kg - Số lượng: 1]',
    );
  });

  it('đơn chờ gửi lại thêm tiền tố HÀNG GỬI LẠI sau nguồn', () => {
    expect(
      formatSpxProductName({
        productName: 'Trơn mix 2 bi bạc',
        quantity: 1,
        optionLabel: '3kg',
        note: null,
        fulfillStatus: 'reship',
        source: 'facebook',
        lines: [],
      }),
    ).toBe('[FB][HÀNG GỬI LẠI][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]');
  });

  it('đơn quà tặng thêm tiền tố QUÀ TẶNG', () => {
    expect(
      formatSpxProductName({
        productName: 'Trơn mix 2 bi bạc',
        quantity: 1,
        optionLabel: '3kg',
        note: null,
        fulfillStatus: null,
        source: 'zalo',
        gift: 1,
        lines: [],
      }),
    ).toBe('[ZL][QUÀ TẶNG][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]');
  });

  it('tiền tố nguồn FB / ZL / WEB / TIKTOK đứng đầu', () => {
    const base = {
      productName: 'Trơn mix 2 bi bạc',
      quantity: 1,
      optionLabel: '3kg' as string | null,
      note: null as string | null,
      fulfillStatus: null as string | null,
      lines: [] as [],
    };
    expect(formatSpxProductName({ ...base, source: 'facebook' })).toBe(
      '[FB][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
    expect(formatSpxProductName({ ...base, source: 'zalo' })).toBe(
      '[ZL][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
    expect(formatSpxProductName({ ...base, source: 'web' })).toBe(
      '[WEB][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
    expect(formatSpxProductName({ ...base, source: 'tiktok' })).toBe(
      '[TIKTOK][VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
    expect(formatSpxProductName({ ...base, source: null })).toBe(
      '[VÒNG DÂU TẰM] - [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
  });

  it('ghép LƯU Ý dòng SP và LƯU Ý TỔNG như mẫu chuẩn', () => {
    expect(
      formatSpxProductName({
        productName: 'fallback',
        quantity: 1,
        optionLabel: null,
        note: 'Giao hàng buổi chiều',
        fulfillStatus: null,
        source: 'zalo',
        lines: [
          {
            productName: 'Vòng mix sole bạc 3ly charm ngựa + thẻ tên bé',
            quantity: 1,
            optionLabel: '3kg',
            note: 'thẻ tròn Cá, làm dây rút ngắn',
          },
        ],
      }),
    ).toBe(
      '[ZL][VÒNG DÂU TẰM] - [Vòng mix sole bạc 3ly charm ngựa + thẻ tên bé -- Size: 3kg - Số lượng: 1 - LƯU Ý: thẻ tròn Cá, làm dây rút ngắn] --- [LƯU Ý TỔNG: Giao hàng buổi chiều]',
    );
  });

  it('bó dâu: tiền tố ★CÓ BÓ DÂU★, đưa lên đầu, bọc ********', () => {
    expect(
      formatSpxProductName({
        productName: 'fallback',
        quantity: 1,
        optionLabel: null,
        note: null,
        fulfillStatus: null,
        source: 'zalo',
        lines: [
          { productName: 'Trơn mix 2 bi bạc', quantity: 1, optionLabel: '3kg', note: null },
          { productName: 'Bó dâu 9 CÀNH', quantity: 2, optionLabel: null, note: null },
        ],
      }),
    ).toBe(
      '[ZL][★CÓ BÓ DÂU★][VÒNG DÂU TẰM] - [******** Bó dâu 9 CÀNH - Số lượng: 2 ********] ----- [Trơn mix 2 bi bạc -- Size: 3kg - Số lượng: 1]',
    );
  });

  it('map cột Lưu ý giao hàng từ note đơn', () => {
    const result = mapOrdersToSpxRows(
      [sample({ id: 1, code: 'DH1', note: 'Giao hàng buổi chiều' })],
      addressRows,
    );
    expect(result.rows[0]?.cells[26]).toBe('Giao hàng buổi chiều');
  });

  it('bỏ qua đơn gửi sau còn chưa tới ngày', () => {
    const now = Date.parse('2026-11-10T12:00:00+07:00');
    const result = mapOrdersToSpxRows(
      [
        sample({ id: 1, code: 'DH1' }),
        sample({
          id: 2,
          code: 'DH2',
          shipOn: Date.parse('2026-12-23T00:00:00+07:00'),
        }),
        sample({
          id: 3,
          code: 'DH3',
          shipOn: Date.parse('2026-11-10T00:00:00+07:00'),
        }),
      ],
      addressRows,
      now,
    );
    expect(result.rows.map((row) => row.cells[0])).toEqual(['DH1', 'DH3']);
    expect(result.skipped).toEqual([
      { orderId: 2, code: 'DH2', reason: 'Chưa đến ngày gửi sau (23/12).' },
    ]);
  });

  it('spxExportFilename theo ngày VN', () => {
    expect(spxExportFilename(14, Date.parse('2026-11-09T03:00:00.000Z'))).toBe('SPX_DonHang_20261109_14don.xlsx');
  });

  it('spxCharCount: mỗi ký tự *, [, ★, chữ có dấu = 1', () => {
    const sampleName = '[ZL][★CÓ BÓ DÂU★][VÒNG DÂU TẰM] - [******** ';
    expect(spxCharCount(sampleName)).toBe(Array.from(sampleName).length);
    expect(spxCharCount('*')).toBe(1);
    expect(spxCharCount('[')).toBe(1);
    expect(spxCharCount('★')).toBe(1);
    expect(spxCharCount('Â')).toBe(1);
  });

  it('list/skip đơn tên SP vượt 256 ký tự', () => {
    const longName = 'x'.repeat(SPX_PRODUCT_NAME_MAX + 1);
    const shortRow: SpxMappedRow = {
      orderId: 1,
      cells: Array.from({ length: SPX_PRODUCT_NAME_CELL + 1 }, (_, i) => (i === 0 ? 'DH1' : i === SPX_PRODUCT_NAME_CELL ? 'ngắn' : '')),
    };
    const longRow: SpxMappedRow = {
      orderId: 2,
      cells: Array.from({ length: SPX_PRODUCT_NAME_CELL + 1 }, (_, i) => (i === 0 ? 'DH2' : i === SPX_PRODUCT_NAME_CELL ? longName : '')),
    };
    expect(listSpxOverLimitProductNames([shortRow, longRow])).toEqual([
      { orderId: 2, code: 'DH2', length: SPX_PRODUCT_NAME_MAX + 1 },
    ]);
    const skipped = applySpxLongNameMode({ rows: [shortRow, longRow], skipped: [] }, 'skip');
    expect(skipped.rows.map((row) => row.orderId)).toEqual([1]);
    expect(skipped.skipped).toEqual([
      { orderId: 2, code: 'DH2', reason: `Tên sản phẩm vượt ${SPX_PRODUCT_NAME_MAX} ký tự (${SPX_PRODUCT_NAME_MAX + 1}).` },
    ]);
    expect(applySpxLongNameMode({ rows: [shortRow, longRow], skipped: [] }, 'allow').rows).toHaveLength(2);
  });
});
