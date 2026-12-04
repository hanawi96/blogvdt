import { describe, expect, it } from 'vitest';
import {
  canTransitionOrder,
  fulfillStatusOf,
  isOrderListFilter,
  isOrderQueueMode,
  isOrderStatus,
  orderCounts,
  orderShippedAgoLabel,
  orderShippedBadgeLabel,
  ORDER_QUEUE_MODES,
  ORDER_STATUSES,
} from './status';
import {
  extractTheTenNote,
  groupOrdersByCreatedDay,
  staffOrderFingerprint,
  orderAdminQuery,
  orderListDupPhones,
  orderListPayment,
  orderListSource,
  orderListStatus,
  orderListTag,
  orderMatchesTheTenTag,
  orderQueueModeOf,
  orderSearchTerm,
  ORDER_TAG_THE_TEN,
} from './orders';
import { isPaymentMethod } from './payment';
import { isOrderSource } from './staff';
import {
  formatOrderCode,
  isRecentDuplicate,
  isUniqueViolation,
  lineUnitPrice,
  normalizePhone,
  orderCreatedRange,
  orderDayKey,
  orderHandoffText,
  parseCartOrder,
  parseOrderSubmission,
  type CatalogProduct,
} from './order';

const catalog: CatalogProduct[] = [
  { id: 1, slug: 'vong-to-tam-tron', name: 'Vòng tơ tằm trơn', price: 150000, weightScale: 'none' },
  { id: 4, slug: 'khong-co-size', name: 'Vòng không size', price: 100000, weightScale: 'none' },
  { id: 7, slug: 'vong-cho-be', name: 'Vòng cho bé', price: 120000, weightScale: 'baby' },
  { id: 9, slug: 'mix-the-ten', name: 'Mix thẻ tên bé', price: 200000, weightScale: 'baby' },
];

const valid = {
  customerName: 'Lê Minh An',
  phone: '0901 000 099',
  address: '12 đường Mẫu, Quận 1',
  note: '',
  productSlug: 'vong-to-tam-tron',
  quantity: '2',
  company: '',
};

describe('đơn hàng', () => {
  it('chỉ nhận sáu trạng thái đã định', () => {
    expect(ORDER_STATUSES).toEqual(['new', 'confirmed', 'preparing', 'shipped', 'completed', 'cancelled']);
    expect(isOrderStatus('pending')).toBe(false);
  });

  it('suy ra trạng thái giao nhanh theo ảnh list', () => {
    expect(fulfillStatusOf({ status: 'new', fulfillStatus: null })).toBe('unshipped');
    expect(fulfillStatusOf({ status: 'shipped', fulfillStatus: null })).toBe('shipped');
    expect(fulfillStatusOf({ status: 'preparing', fulfillStatus: 'reship' })).toBe('reship');
    expect(fulfillStatusOf({ status: 'completed', fulfillStatus: null })).toBeNull();
  });

  it('nhãn đã gửi theo thời gian tương đối', () => {
    const now = Date.parse('2026-11-10T12:00:00+07:00');
    expect(orderShippedAgoLabel(null, now)).toBe('Đã gửi hàng');
    expect(orderShippedAgoLabel(now - 30_000, now)).toBe('Vừa xong');
    expect(orderShippedAgoLabel(now - 23 * 60_000, now)).toBe('23 phút trước');
    expect(orderShippedAgoLabel(now - 3 * 60 * 60_000, now)).toBe('3 giờ trước');
  });

  it('badge tra SĐT gắn ngày gửi theo lịch VN', () => {
    expect(orderShippedBadgeLabel(null)).toBe('Đã gửi hàng');
    const label = orderShippedBadgeLabel(Date.parse('2026-11-21T14:30:00+07:00'));
    expect(label.startsWith('Đã gửi hàng · ')).toBe(true);
    expect(label).toMatch(/21[/.-]11/);
  });

  it('bộ lọc list chỉ nhận trạng thái giao hàng', () => {
    expect(isOrderListFilter('unshipped')).toBe(true);
    expect(isOrderListFilter('later')).toBe(true);
    expect(isOrderListFilter('lukewarm')).toBe(true);
    expect(isOrderListFilter('ship_issue')).toBe(true);
    expect(isOrderListFilter('refused')).toBe(true);
    expect(isOrderListFilter('new')).toBe(false);
    expect(orderListStatus(null)).toBe('unshipped');
    expect(orderListStatus(undefined)).toBe('unshipped');
    expect(orderListStatus('all')).toBe('');
    expect(orderListStatus('')).toBe('');
    expect(orderListStatus('shipped')).toBe('shipped');
    expect(orderListStatus('lukewarm')).toBe('lukewarm');
    expect(orderListStatus('reship')).toBe('reship');
    expect(orderListStatus('ship_issue')).toBe('ship_issue');
    expect(orderListStatus('refused')).toBe('refused');
    expect(orderListStatus('processing')).toBe('processing');
    expect(orderListStatus('new')).toBe('unshipped');
  });

  it('select dưới mã đơn nhận đủ chế độ hàng đợi', () => {
    expect(ORDER_QUEUE_MODES).toEqual([
      'unshipped',
      'shipped',
      'ship_issue',
      'reship',
      'refused',
      'later',
      'lukewarm',
    ]);
    expect(isOrderQueueMode('later')).toBe(true);
    expect(isOrderQueueMode('refused')).toBe(true);
    expect(isOrderQueueMode('ship_issue')).toBe(true);
    expect(isOrderQueueMode('priority')).toBe(false);
    const base = {
      status: 'new',
      fulfillStatus: null as string | null,
      lukewarm: 0,
      refused: 0,
      shipIssue: 0,
      shipOn: null as number | null,
    };
    expect(orderQueueModeOf(base)).toBe('unshipped');
    expect(orderQueueModeOf({ ...base, lukewarm: 1 })).toBe('lukewarm');
    expect(orderQueueModeOf({ ...base, fulfillStatus: 'shipped', status: 'shipped' })).toBe('shipped');
    expect(
      orderQueueModeOf({ ...base, fulfillStatus: 'shipped', status: 'shipped', shipIssue: 1 }),
    ).toBe('ship_issue');
    expect(orderQueueModeOf({ ...base, fulfillStatus: 'reship' })).toBe('reship');
    expect(orderQueueModeOf({ ...base, fulfillStatus: 'shipped', status: 'shipped', refused: 1 })).toBe('refused');
    expect(
      orderQueueModeOf({
        ...base,
        fulfillStatus: 'shipped',
        status: 'shipped',
        refused: 1,
        shipIssue: 1,
      }),
    ).toBe('refused');
    const future = Date.parse('2099-01-01T00:00:00+07:00');
    expect(orderQueueModeOf({ ...base, shipOn: future })).toBe('later');
  });

  it('có ô tìm và không chỉ định status → mặc định tất cả trạng thái', () => {
    expect(orderListStatus(null, '0886815229')).toBe('');
    expect(orderListStatus(undefined, 'VD20261119-0001')).toBe('');
    expect(orderListStatus(null, '  ')).toBe('unshipped');
    expect(orderListStatus('unshipped', '0886815229')).toBe('unshipped');
    expect(orderListStatus('shipped', '0886815229')).toBe('shipped');
  });

  it('có lọc ngày và không chỉ định status → mặc định tất cả trạng thái', () => {
    expect(orderListStatus(null, { from: '2025-11-21', to: '2025-11-21' })).toBe('');
    expect(orderListStatus(undefined, { from: '2025-11-01', to: '2025-11-30' })).toBe('');
    expect(orderListStatus(null, { from: 'bad', to: 'bad' })).toBe('unshipped');
    expect(orderListStatus('unshipped', { from: '2025-11-21', to: '2025-11-21' })).toBe('unshipped');
    expect(orderListStatus('shipped', { from: '2025-11-21', to: '2025-11-21' })).toBe('shipped');
    expect(orderListStatus(null, { query: '0886815229', from: '2025-11-21', to: '2025-11-21' })).toBe('');
  });

  it('bộ lọc list chỉ nhận nguồn khách hợp lệ', () => {
    expect(isOrderSource('zalo')).toBe(true);
    expect(isOrderSource('web')).toBe(true);
    expect(isOrderSource('instagram')).toBe(false);
    expect(orderListSource('facebook')).toBe('facebook');
    expect(orderListSource('tiktok')).toBe('tiktok');
    expect(orderListSource(null)).toBe('');
    expect(orderListSource('other')).toBe('');
  });

  it('bộ lọc list chỉ nhận thanh toán COD hoặc chuyển khoản', () => {
    expect(isPaymentMethod('cod')).toBe(true);
    expect(isPaymentMethod('bank')).toBe(true);
    expect(isPaymentMethod('momo')).toBe(false);
    expect(orderListPayment('cod')).toBe('cod');
    expect(orderListPayment('bank')).toBe('bank');
    expect(orderListPayment(null)).toBe('');
    expect(orderListPayment('paid')).toBe('');
  });

  it('bộ lọc thẻ tên chỉ nhận tag the-ten', () => {
    expect(orderListTag(ORDER_TAG_THE_TEN)).toBe('the-ten');
    expect(orderListTag('other')).toBe('');
    expect(orderListTag(null)).toBe('');
    expect(orderAdminQuery({ tag: ORDER_TAG_THE_TEN })).toContain('tag=the-ten');
    expect(orderAdminQuery({ status: 'ship_issue' })).toContain('status=ship_issue');
    expect(orderAdminQuery({})).not.toContain('tag=');
  });

  it('bộ lọc SĐT trùng nhận dup=1', () => {
    expect(orderListDupPhones('1')).toBe(true);
    expect(orderListDupPhones('true')).toBe(true);
    expect(orderListDupPhones('')).toBe(false);
    expect(orderListDupPhones(null)).toBe(false);
    expect(orderAdminQuery({ status: 'unshipped', dup: true })).toContain('dup=1');
  });

  it('ô tìm: chuỗi số ≥8 là SĐT; còn lại là text (mã/tên/SP/lưu ý)', () => {
    expect(orderSearchTerm('0886 815 229')).toEqual({ text: '', phone: '0886815229' });
    expect(orderSearchTerm('thẻ tên')).toEqual({ text: 'thẻ tên', phone: '' });
    expect(orderSearchTerm('VD20261119-0001')).toEqual({ text: 'VD20261119-0001', phone: '' });
  });

  it('khớp thẻ tên theo tên SP hoặc lưu ý chứa thẻ', () => {
    expect(
      orderMatchesTheTenTag({
        productName: 'Vòng mix thẻ tên bé',
        note: null,
        items: [],
      }),
    ).toBe(true);
    expect(
      orderMatchesTheTenTag({
        productName: 'Vòng trơn',
        note: 'Khách muốn thẻ',
        items: [],
      }),
    ).toBe(true);
    expect(
      orderMatchesTheTenTag({
        productName: 'Vòng trơn',
        note: null,
        items: [{ productName: 'Mix charm', note: 'kèm thẻ' }],
      }),
    ).toBe(true);
    expect(
      orderMatchesTheTenTag({
        productName: 'Vòng trơn',
        note: 'Giao giờ hành chính',
        items: [{ productName: 'Mix charm', note: null }],
      }),
    ).toBe(false);
  });

  it('extractTheTenNote lấy phần trước dấu phẩy khi có chữ thẻ', () => {
    expect(extractTheTenNote('thẻ tròn Minh Thư')).toBe('thẻ tròn Minh Thư');
    expect(extractTheTenNote('thẻ ngựa S1 - Tuệ An, bỏ bi bạc')).toBe('thẻ ngựa S1 - Tuệ An');
    expect(extractTheTenNote('thẻ: Bé Na')).toBe('thẻ: Bé Na');
    expect(extractTheTenNote('Giao buổi chiều')).toBeNull();
    expect(extractTheTenNote('')).toBeNull();
  });

  it('nhóm đơn theo ngày đặt Việt Nam, ngày xa nhất trước', () => {
    const nov8 = Date.parse('2026-11-08T10:00:00+07:00');
    const nov9a = Date.parse('2026-11-09T08:00:00+07:00');
    const nov9b = Date.parse('2026-11-09T22:00:00+07:00');
    const buckets = groupOrdersByCreatedDay([
      { id: 1, createdAt: nov8 },
      { id: 2, createdAt: nov9a },
      { id: 3, createdAt: nov9b },
    ]);
    expect(buckets.map((item) => item.day)).toEqual(['2026-11-08', '2026-11-09']);
    expect(buckets[0]).toMatchObject({ label: '8/11', count: 1, ids: [1], lukewarmIds: [] });
    expect(buckets[1]).toMatchObject({ label: '9/11', count: 2, ids: [2, 3], lukewarmIds: [] });
  });

  it('giới hạn ids mỗi ngày khi nhóm chọn nhanh', () => {
    const day = Date.parse('2026-11-03T12:00:00+07:00');
    const rows = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, createdAt: day }));
    const buckets = groupOrdersByCreatedDay(rows, 3);
    expect(buckets).toHaveLength(1);
    expect(buckets[0]?.count).toBe(5);
    expect(buckets[0]?.ids).toEqual([1, 2, 3]);
  });

  it('vân tay đơn nhân viên ổn định theo thứ tự dòng và bắt khác SL/giá', () => {
    const lines = [
      { productId: 2, productName: 'B', quantity: 1, optionLabel: '3kg', unitPrice: 59_000 },
      { productId: 1, productName: 'A', quantity: 2, optionLabel: null, unitPrice: 100_000 },
    ];
    const a = staffOrderFingerprint({ totalPrice: 259_000, lines });
    const b = staffOrderFingerprint({ totalPrice: 259_000, lines: [lines[1]!, lines[0]!] });
    expect(a).toBe(b);
    expect(staffOrderFingerprint({ totalPrice: 259_000, lines: [{ ...lines[0]!, quantity: 2 }] })).not.toBe(a);
  });

  it('chip ngày bỏ hời hợt khỏi ids chọn nhanh', () => {
    const day = Date.parse('2026-11-09T10:00:00+07:00');
    const buckets = groupOrdersByCreatedDay([
      { id: 1, createdAt: day, lukewarm: 0 },
      { id: 2, createdAt: day, lukewarm: 1 },
      { id: 3, createdAt: day, lukewarm: 0 },
    ]);
    expect(buckets[0]).toMatchObject({ count: 3, ids: [1, 3], lukewarmIds: [2] });
    const include = groupOrdersByCreatedDay(
      [
        { id: 2, createdAt: day, lukewarm: 1 },
        { id: 4, createdAt: day, lukewarm: 1 },
      ],
      100,
      { selectLukewarm: true },
    );
    expect(include[0]).toMatchObject({ count: 2, ids: [2, 4], lukewarmIds: [] });
  });

  it('chuẩn hóa số điện thoại và lập mã theo ngày Việt Nam', () => {
    expect(normalizePhone('+84 901 000 099')).toBe('0901000099');
    expect(normalizePhone('0364044255')).toBe('0364044255');
    expect(normalizePhone('0386 190 596')).toBe('0386190596');
    expect(normalizePhone('+84386190596')).toBe('0386190596');
    expect(normalizePhone('84386190596')).toBe('0386190596');
    expect(normalizePhone('84386 190 596')).toBe('0386190596');
    expect(normalizePhone('+84 0386 190 596')).toBe('0386190596');
    expect(normalizePhone('386 190 596')).toBe('0386190596');
    expect(normalizePhone('386190596')).toBe('0386190596');
    expect(normalizePhone('0798 676 347')).toBe('0798676347');
    expect(normalizePhone('06137105057')).toBeNull();
    expect(normalizePhone('05673017045')).toBeNull();
    expect(normalizePhone('123')).toBeNull();
    expect(normalizePhone('123456789')).toBeNull();
    expect(orderDayKey(Date.UTC(2026, 9, 13, 17, 0, 0))).toBe('20261014');
    expect(formatOrderCode('20261014', 42)).toBe('VD20261014-0042');
  });

  it('tính tổng tiền khi đơn hợp lệ', () => {
    const parsed = parseOrderSubmission(valid, catalog);
    expect(parsed.ok && parsed.draft.totalPrice).toBe(300000);
    expect(parsed.ok && parsed.draft.phone).toBe('0901000099');
  });

  it('áp giảm combo khi đủ số lượng (server tính lại, không tin client)', () => {
    const offers = new Map([
      [1, [{ buyQty: 2, discountType: 'percent' as const, discountValue: 10 }]],
    ]);
    expect(lineUnitPrice(catalog[0]!, 1, '', offers)).toBe(150000);
    expect(lineUnitPrice(catalog[0]!, 2, '', offers)).toBe(135000);
    const one = parseOrderSubmission({ ...valid, quantity: '1' }, catalog, offers);
    expect(one.ok && one.draft.unitPrice).toBe(150000);
    const two = parseOrderSubmission({ ...valid, quantity: '2' }, catalog, offers);
    expect(two.ok && two.draft.unitPrice).toBe(135000);
    expect(two.ok && two.draft.totalPrice).toBe(270000);
    const cart = parseCartOrder(
      {
        ...valid,
        company: '',
        lines: [{ slug: 'vong-to-tam-tron', quantity: 2, weight: '', note: '' }],
      },
      catalog,
      offers,
    );
    expect(cart.ok && cart.single?.unitPrice).toBe(135000);
  });

  it('áp giảm bán kèm khi giỏ có vòng chính + addon khớp', () => {
    const bundles = [
      {
        primaryId: 1,
        addonIds: [4],
        discountType: 'amount' as const,
        discountValue: 20000,
      },
    ];
    const withAddon = parseCartOrder(
      {
        ...valid,
        company: '',
        lines: [
          { slug: 'vong-to-tam-tron', quantity: 1, weight: '', note: '' },
          { slug: 'khong-co-size', quantity: 1, weight: '', note: '' },
        ],
      },
      catalog,
      undefined,
      bundles,
    );
    expect(withAddon.ok && withAddon.cart?.totalPrice).toBe(150000 + 80000);
    const addonOnly = parseCartOrder(
      {
        ...valid,
        company: '',
        lines: [{ slug: 'khong-co-size', quantity: 1, weight: '', note: '' }],
      },
      catalog,
      undefined,
      bundles,
    );
    expect(addonOnly.ok && addonOnly.single?.totalPrice).toBe(100000);
  });

  it('đặt trực tiếp: bắt buộc cân nặng hợp lệ theo thang và lưu vào đơn', () => {
    const base = { ...valid, productSlug: 'vong-cho-be' };
    const missing = parseOrderSubmission(base, catalog);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.weight).toBeTruthy();
    expect(parseOrderSubmission({ ...base, weight: '99kg' }, catalog).ok).toBe(false);
    const good = parseOrderSubmission({ ...base, weight: '5kg' }, catalog);
    expect(good.ok && good.draft.optionLabel).toBe('5kg');
    const stray = parseOrderSubmission({ ...valid, weight: '5kg' }, catalog);
    expect(stray.ok).toBe(false);
  });

  it('hình thức thanh toán: mặc định khi nhận hàng, nhận chuyển khoản, từ chối giá trị lạ', () => {
    const none = parseOrderSubmission(valid, catalog);
    expect(none.ok && none.draft.paymentMethod).toBe('cod');
    const bank = parseOrderSubmission({ ...valid, paymentMethod: 'bank' }, catalog);
    expect(bank.ok && bank.draft.paymentMethod).toBe('bank');
    const bad = parseOrderSubmission({ ...valid, paymentMethod: 'the-tin-dung' }, catalog);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.paymentMethod).toBeTruthy();
    const text = orderHandoffText({
      code: 'VD20261014-0003',
      customerName: 'Lê Minh An',
      phone: '0901000099',
      address: '12 đường Mẫu',
      productName: 'Vòng tơ tằm trơn',
      optionLabel: null,
      quantity: 1,
      unitPrice: 150000,
      totalPrice: 150000,
      note: null,
      internalNote: null,
      paymentMethod: 'bank',
    });
    expect(text).toContain('Thanh toán: Chuyển khoản ngân hàng');
  });

  it('báo từng trường khi thiếu số điện thoại hoặc số lượng sai', () => {
    const parsed = parseOrderSubmission({ ...valid, phone: '', quantity: '0' }, catalog);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors.phone).toBeTruthy();
      expect(parsed.errors.quantity).toBeTruthy();
    }
  });

  it('chặn ô ẩn và đơn trùng trong 10 phút', () => {
    const blocked = parseOrderSubmission({ ...valid, company: 'bot' }, catalog);
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.blocked).toBe(true);
    const now = 1_000_000;
    expect(isRecentDuplicate(now - 9 * 60 * 1000, now)).toBe(true);
    expect(isRecentDuplicate(now - 10 * 60 * 1000, now)).toBe(false);
  });

  it('chỉ cho chuyển trạng thái theo thứ tự xử lý hoặc hủy', () => {
    expect(canTransitionOrder('new', 'confirmed')).toBe(true);
    expect(canTransitionOrder('new', 'completed')).toBe(false);
    expect(canTransitionOrder('shipped', 'completed')).toBe(true);
    expect(canTransitionOrder('completed', 'cancelled')).toBe(false);
    expect(canTransitionOrder('cancelled', 'new')).toBe(false);
    expect(orderCounts([{ status: 'new', value: 2 }, { status: 'preparing', value: 1 }, { status: 'completed', value: 3 }])).toEqual({
      all: 6,
      incoming: 2,
      processing: 1,
      completed: 3,
    });
  });

  it('lọc ngày theo lịch Việt Nam và sao chép giá lúc đặt', () => {
    expect(orderCreatedRange('2026-10-14', '2026-10-14')).toEqual({
      start: Date.parse('2026-10-14T00:00:00+07:00'),
      end: Date.parse('2026-10-15T00:00:00+07:00'),
      invalid: false,
    });
    expect(orderCreatedRange('2026-10-15', '2026-10-14').invalid).toBe(true);
    const text = orderHandoffText({
      code: 'VD20261014-0001',
      customerName: 'Lê Minh An',
      phone: '0901000099',
      address: '12 đường Mẫu',
      productName: 'Vòng tơ tằm trơn',
      optionLabel: 'Size vừa',
      quantity: 2,
      unitPrice: 150000,
      totalPrice: 300000,
      note: null,
      internalNote: 'Giao buổi chiều',
    });
    expect(text).toContain('Đơn giá: 150.000');
    expect(text).toContain('Ghi chú nội bộ: Giao buổi chiều');
    expect(text).not.toContain('Đã thanh toán');
    const many = orderHandoffText({
      code: 'VD20261014-0002',
      customerName: 'Lê Minh An',
      phone: '0901000099',
      address: '12 đường Mẫu',
      productName: 'Vòng tơ tằm trơn + 1 mẫu',
      optionLabel: null,
      quantity: 3,
      unitPrice: 0,
      totalPrice: 480000,
      note: null,
      internalNote: null,
      items: [
        { productName: 'Vòng tơ tằm trơn', optionLabel: 'Size vừa', quantity: 2, lineTotal: 300000 },
        { productName: 'Vòng không size', optionLabel: null, quantity: 1, lineTotal: 180000 },
      ],
    });
    expect(many).toContain('- Vòng tơ tằm trơn (Size vừa) × 2');
    expect(many).not.toContain('Đơn giá:');
  });

  it('nhận ra mã đơn trùng khi lỗi D1 bị Drizzle bọc lại', () => {
    const d1Error = new Error('D1_ERROR: UNIQUE constraint failed: orders.code: SQLITE_CONSTRAINT');
    const wrapped = new Error('Failed query: insert into "orders" ...', { cause: d1Error });
    expect(isUniqueViolation(wrapped)).toBe(true);
    expect(isUniqueViolation(new Error('Failed query', { cause: new Error('no such table: orders') }))).toBe(false);
    expect(isUniqueViolation('UNIQUE constraint failed')).toBe(false);
  });

  it('tính một đơn cho nhiều mẫu và giữ đơn một mẫu', () => {
    const parsed = parseCartOrder(
      {
        ...valid,
        lines: [
          { slug: 'vong-to-tam-tron', quantity: 2, weight: '', note: '' },
          { slug: 'khong-co-size', quantity: 1, weight: '', note: '' },
        ],
      },
      catalog,
    );
    expect(parsed.ok && parsed.cart?.totalPrice).toBe(400000);
    expect(parsed.ok && parsed.cart?.productName).toBe('Vòng tơ tằm trơn, Vòng không size');
    expect(parsed.ok && parsed.single).toBeNull();
    const single = parseCartOrder({ ...valid, lines: [{ slug: 'khong-co-size', quantity: 1, weight: '', note: '' }] }, catalog);
    expect(single.ok && single.single?.totalPrice).toBe(100000);
    expect(single.ok && single.cart).toBeNull();
  });

  it('giỏ hàng: lưu hình thức thanh toán cho đơn một mẫu và nhiều mẫu, từ chối giá trị lạ', () => {
    const two = [
      { slug: 'vong-to-tam-tron', quantity: 1, weight: '', note: '' },
      { slug: 'khong-co-size', quantity: 1, weight: '', note: '' },
    ];
    const bankMany = parseCartOrder({ ...valid, paymentMethod: 'bank', lines: two }, catalog);
    expect(bankMany.ok && bankMany.cart?.paymentMethod).toBe('bank');
    const bankOne = parseCartOrder({ ...valid, paymentMethod: 'bank', lines: [two[1]!] }, catalog);
    expect(bankOne.ok && bankOne.single?.paymentMethod).toBe('bank');
    const byDefault = parseCartOrder({ ...valid, lines: two }, catalog);
    expect(byDefault.ok && byDefault.cart?.paymentMethod).toBe('cod');
    const bad = parseCartOrder({ ...valid, paymentMethod: 'khac', lines: two }, catalog);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.paymentMethod).toBeTruthy();
  });

  it('bắt buộc cân nặng hợp lệ và ghép vào nhãn đơn khi danh mục cần', () => {
    const missing = parseCartOrder({ ...valid, lines: [{ slug: 'vong-cho-be', quantity: 1, weight: '', note: '' }] }, catalog);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.weight0).toBeTruthy();

    const bad = parseCartOrder({ ...valid, lines: [{ slug: 'vong-cho-be', quantity: 1, weight: '99kg', note: '' }] }, catalog);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.weight0).toBeTruthy();

    const good = parseCartOrder({ ...valid, lines: [{ slug: 'vong-cho-be', quantity: 1, weight: 'Chưa sinh', note: '' }] }, catalog);
    expect(good.ok && good.single?.optionLabel).toBe('3kg');
  });

  it('SP thẻ tên: bắt buộc tên in thẻ khi mua ngay và khi gửi giỏ', () => {
    const missing = parseOrderSubmission({ ...valid, productSlug: 'mix-the-ten', weight: '5kg' }, catalog);
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.tagName).toBeTruthy();

    const good = parseOrderSubmission({ ...valid, productSlug: 'mix-the-ten', weight: '5kg', tagName: 'Minh An' }, catalog);
    expect(good.ok && good.draft.lineNote).toBe('thẻ: Minh An');

    const cartMissing = parseCartOrder(
      { ...valid, lines: [{ slug: 'mix-the-ten', quantity: 1, weight: '5kg', note: '' }] },
      catalog,
    );
    expect(cartMissing.ok).toBe(false);
    if (!cartMissing.ok) expect(cartMissing.errors.note0).toBeTruthy();

    const cartGood = parseCartOrder(
      { ...valid, lines: [{ slug: 'mix-the-ten', quantity: 1, weight: '5kg', note: 'Bé Na' }] },
      catalog,
    );
    expect(cartGood.ok && cartGood.single?.lineNote).toBe('thẻ: Bé Na');

    const optional = parseCartOrder(
      { ...valid, lines: [{ slug: 'khong-co-size', quantity: 1, weight: '', note: 'làm dây rút ngắn' }] },
      catalog,
    );
    expect(optional.ok && optional.single?.lineNote).toBe('làm dây rút ngắn');
  });
});
