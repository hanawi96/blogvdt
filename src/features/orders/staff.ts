import { CART_MAX_LINES, cartSummary } from '../cart/cart';
import { vnAddDays, vnTodayParts, vnTodayStartMs, vnYmd } from '../../lib/datetime';
import { requiresWeight, weightRequiredMessage, type WeightScale } from '../products/weight';
import type { FieldErrors } from '../../lib/validation/errors';
import { DEFAULT_PAYMENT_METHOD, isPaymentMethod, paymentLabel, type PaymentMethod } from './payment';
import { ORDER_HARD_MAX_QUANTITY, orderOptionLabel, readCustomer } from './order';

/** Lưu ý gắn từng dòng SP trong đơn (khác ghi chú khách/nội bộ cấp đơn). */
export const LINE_NOTE_MAX = 160;

/** Số ngày trước hạn nhận để tự gắn ưu tiên nếu chưa gửi hàng. */
export const RECEIVE_BY_PROMOTE_LEAD_DAYS = 4;

export type StaffPricedLine = {
  productId: number | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  optionLabel: string | null;
  note: string | null;
  lineTotal: number;
  /** Giá vốn ghi đè khi dòng tùy chỉnh (clone từ mẫu). */
  unitCost?: number;
};

export const STAFF_MAX_LINES = CART_MAX_LINES;

export type StaffProductChoice = {
  id: number;
  name: string;
  price: number;
  weightScale: WeightScale;
  active: boolean;
};

export type StaffLineInput = {
  slot: string;
  productId: string;
  weight: string;
  quantity: string;
  price?: string;
  name?: string;
  note?: string;
  /** true / '1' / 'on' → dòng tùy chỉnh, bắt buộc unitCost. */
  custom?: boolean | string;
  unitCost?: string;
};

export type StoredOrderLine = {
  productId: number | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  optionLabel: string | null;
  note: string | null;
  lineTotal: number;
  /** Giá vốn ghi đè khi dòng tùy chỉnh; thiếu = công thức mẫu. */
  unitCost?: number;
};

export type StaffOrderDraft = {
  customerName: string;
  phone: string;
  address: string;
  note: string;
  paymentMethod: PaymentMethod;
  lines: StaffPricedLine[];
  discountCode: string | null;
  orderTotal: string;
  discountExtra?: string;
  flags: StaffFlags;
};

const MONEY_MAX = 999_999_999;

export const ORDER_SOURCES = [
  { value: 'zalo', label: 'Zalo' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'web', label: 'Web' },
] as const;

export const PAY_STATES = [
  { value: 'cod', label: 'COD', paymentMethod: 'cod' },
  { value: 'paid', label: 'Đã CK', paymentMethod: 'bank' },
  { value: 'deposit', label: 'Cọc trước', paymentMethod: 'bank' },
] as const;

export type OrderSource = (typeof ORDER_SOURCES)[number]['value'];
export type PayState = (typeof PAY_STATES)[number]['value'];

export function isOrderSource(value: string): value is OrderSource {
  return ORDER_SOURCES.some((item) => item.value === value);
}

export type StaffFlags = {
  source: OrderSource;
  payState: PayState;
  paymentMethod: PaymentMethod;
  priority: boolean;
  compensation: boolean;
  lukewarm: boolean;
  gift: boolean;
  shipOn: number | null;
  /** Hạn muộn nhất khách nhận hàng (00:00 VN); null = không theo dõi. */
  receiveBy: number | null;
  shippingFee: number;
  /** Tiền cọc khi payState = deposit; doanh thu vẫn là totalPrice. */
  depositAmount: number;
};

export type StaffFlagForm = {
  payState: string;
  source: string;
  priority: boolean;
  compensation: boolean;
  lukewarm: boolean;
  gift: boolean;
  shipLater: boolean;
  shipOn: string;
  receiveBy: string;
  shippingFee: string;
  freeShip: boolean;
  depositAmount: string;
};

export function canEditOrderProducts(status: string): boolean {
  return status !== 'completed' && status !== 'cancelled';
}

export function readStaffLineInputs(form: FormData): StaffLineInput[] | null {
  const slots = texts(form, 'lineSlot');
  const productIds = texts(form, 'lineProduct');
  const weights = texts(form, 'lineWeight');
  const quantities = texts(form, 'lineQuantity');
  const prices = texts(form, 'linePrice');
  const names = texts(form, 'lineName');
  const notes = texts(form, 'lineNote');
  const customs = texts(form, 'lineCustom');
  const unitCosts = texts(form, 'lineUnitCost');
  if (slots.length === 0 || productIds.length !== slots.length || weights.length !== slots.length || quantities.length !== slots.length || names.length !== slots.length) return null;
  if (prices.length !== 0 && prices.length !== slots.length) return null;
  if (notes.length !== 0 && notes.length !== slots.length) return null;
  if (customs.length !== 0 && customs.length !== slots.length) return null;
  if (unitCosts.length !== 0 && unitCosts.length !== slots.length) return null;
  return slots.map((slot, index) => {
    const customRaw = customs[index] ?? '';
    const custom = customRaw === '1' || customRaw === 'on' ? '1' : '';
    return {
      slot,
      productId: productIds[index] ?? '',
      weight: weights[index] ?? '',
      quantity: quantities[index] ?? '',
      price: prices[index] ?? '',
      name: names[index] ?? '',
      note: notes[index] ?? '',
      ...(custom ? { custom, unitCost: unitCosts[index] ?? '' } : {}),
    };
  });
}

const LINE_NAME_MAX = 160;

// Tên gõ trên đơn chỉ lưu vào đơn. Không gửi thì giữ tên đã có.
function readLineName(raw: string | undefined, fallback: string): { ok: true; name: string } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, name: fallback };
  const name = raw.replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, error: 'Nhập tên sản phẩm.' };
  if (name.length > LINE_NAME_MAX) return { ok: false, error: 'Tên sản phẩm quá dài.' };
  return { ok: true, name };
}

// Không gõ đơn giá: dòng mới/đổi mẫu lấy giá đang bán; cùng mẫu (đổi SL hoặc cân) giữ giá đã chốt.
// Có gõ đơn giá thì dùng số đó, kể cả khi thấp hoặc cao hơn giá đang bán.
export function priceStaffLines(
  inputs: StaffLineInput[],
  catalog: ReadonlyArray<{ id: number; name: string; price: number; weightScale: WeightScale }>,
  stored: ReadonlyArray<StoredOrderLine>,
): { ok: true; lines: StaffPricedLine[] } | { ok: false; error: string } {
  if (inputs.length < 1) return { ok: false, error: 'Thêm ít nhất một sản phẩm.' };
  if (inputs.length > STAFF_MAX_LINES) return { ok: false, error: `Một đơn tối đa ${STAFF_MAX_LINES} mẫu.` };
  const used = new Set<number>();
  const lines: StaffPricedLine[] = [];
  for (const [index, input] of inputs.entries()) {
    const quantity = readQuantity(input.quantity);
    if (quantity === null) return lineError(index, `Số lượng là số nguyên từ 1 đến ${ORDER_HARD_MAX_QUANTITY}.`);
    const productId = readProductId(input.productId);
    if (productId === 'bad') return lineError(index, 'Chọn sản phẩm đang bán.');
    const weight = input.weight.trim();
    if (weight.length > 40) return lineError(index, 'Cân nặng không hợp lệ.');
    const note = readLineNote(input.note);
    if (note === 'bad') return lineError(index, `Lưu ý sản phẩm tối đa ${LINE_NOTE_MAX} ký tự.`);
    const custom = isCustomFlag(input.custom);
    const unitCost = readCustomUnitCost(input.unitCost, custom);
    if (unitCost === 'bad') return lineError(index, 'Dòng tùy chỉnh cần giá vốn từ 0 đến 99.999.999.');
    if (unitCost === 'required') return lineError(index, 'Dòng tùy chỉnh cần nhập giá vốn.');
    const storedLine = takeStored(stored, input.slot, used);
    if (storedLine && storedLine.productId === productId && (storedLine.optionLabel ?? '') === weight) {
      const named = readLineName(input.name, storedLine.productName);
      if (!named.ok) return lineError(index, named.error);
      const unitPrice = readUnitPrice(input.price, storedLine.unitPrice);
      if (unitPrice === 'bad') return lineError(index, 'Đơn giá là số từ 0 đến 99.999.999.');
      const lineTotal = lineAmount(unitPrice, quantity);
      if (lineTotal === null) return lineError(index, 'Đơn giá không hợp lệ.');
      // Giữ vốn tùy chỉnh đã lưu nếu request không gửi lại cờ custom (vd. sửa nhanh overlay).
      const keptCost =
        typeof unitCost === 'number'
          ? unitCost
          : !custom &&
              typeof storedLine.unitCost === 'number' &&
              Number.isInteger(storedLine.unitCost) &&
              storedLine.unitCost >= 0
            ? storedLine.unitCost
            : undefined;
      lines.push({
        productId: storedLine.productId,
        productName: named.name,
        unitPrice,
        quantity,
        optionLabel: storedLine.optionLabel,
        note,
        lineTotal,
        ...(typeof keptCost === 'number' ? { unitCost: keptCost } : {}),
      });
      continue;
    }
    if (productId === null) return lineError(index, 'Chọn sản phẩm đang bán.');
    const product = catalog.find((item) => item.id === productId);
    if (!product) return lineError(index, 'Chọn sản phẩm đang bán.');
    // Đơn nội bộ cho phép cân tùy chỉnh qua "Thêm cân"; thang none thì không nhận cân.
    if (requiresWeight(product.weightScale) && !weight) return lineError(index, weightRequiredMessage(product.weightScale));
    if (!requiresWeight(product.weightScale) && weight) return lineError(index, 'Cân nặng không hợp lệ.');
    const named = readLineName(input.name, storedLine?.productId === productId ? storedLine.productName : product.name);
    if (!named.ok) return lineError(index, named.error);
    // Cùng mẫu (đổi cân trên overlay): giữ giá đã chốt / giá tùy chỉnh — không kéo về giá catalog.
    const priceFallback =
      storedLine && storedLine.productId === productId ? storedLine.unitPrice : product.price;
    const unitPrice = readUnitPrice(input.price, priceFallback);
    if (unitPrice === 'bad') return lineError(index, 'Đơn giá là số từ 0 đến 99.999.999.');
    const lineTotal = lineAmount(unitPrice, quantity);
    if (lineTotal === null) return lineError(index, 'Đơn giá không hợp lệ.');
    const keptCost =
      typeof unitCost === 'number'
        ? unitCost
        : !custom &&
            storedLine &&
            storedLine.productId === productId &&
            typeof storedLine.unitCost === 'number' &&
            Number.isInteger(storedLine.unitCost) &&
            storedLine.unitCost >= 0
          ? storedLine.unitCost
          : undefined;
    lines.push({
      productId: product.id,
      productName: named.name,
      unitPrice,
      quantity,
      optionLabel: orderOptionLabel(weight),
      note,
      lineTotal,
      ...(typeof keptCost === 'number' ? { unitCost: keptCost } : {}),
    });
  }
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  if (subtotal > MONEY_MAX) return { ok: false, error: 'Tổng tiền quá lớn.' };
  return { ok: true, lines };
}

// Ô tổng để trống thì lấy tạm tính trừ mã và giảm thêm.
// Gõ tổng ≤ tạm tính: phần chênh là giảm (discountAmount = subtotal − total).
// Gõ tổng > tạm tính: cho phép (vd. thu nợ cũ); discountAmount = 0 — phần dư vào lợi nhuận qua totalPrice.
export function settleStaffTotal(
  subtotal: number,
  codeDiscount: number,
  rawTotal: string,
  rawExtra = '',
): { ok: true; totalPrice: number; discountAmount: number } | { ok: false; error: string } {
  const codePart = Math.min(Math.max(0, codeDiscount), subtotal);
  const room = subtotal - codePart;
  const totalText = rawTotal.trim().replace(/[.\s]/g, '');
  if (totalText) {
    if (!/^\d{1,9}$/.test(totalText)) return { ok: false, error: 'Tổng tiền là số từ 0 đến 999.999.999.' };
    const totalPrice = Number(totalText);
    if (!Number.isSafeInteger(totalPrice) || totalPrice > MONEY_MAX) return { ok: false, error: 'Tổng tiền quá lớn.' };
    // Cao hơn tạm tính: bỏ mã/giảm, giữ đúng số thu — lãi = total − giá vốn.
    if (totalPrice > subtotal) return { ok: true, totalPrice, discountAmount: 0 };
    if (totalPrice > room) return { ok: false, error: 'Tổng tiền lớn hơn số sau mã giảm giá.' };
    return { ok: true, totalPrice, discountAmount: subtotal - totalPrice };
  }
  const extraText = rawExtra.trim().replace(/[.\s]/g, '');
  if (extraText && !/^\d{1,8}$/.test(extraText)) return { ok: false, error: 'Giảm thêm là số từ 0 đến 99.999.999.' };
  const extra = extraText ? Number(extraText) : 0;
  if (!Number.isSafeInteger(extra) || extra < 0) return { ok: false, error: 'Giảm thêm là số từ 0 đến 99.999.999.' };
  const discountExtra = Math.min(extra, room);
  return { ok: true, totalPrice: room - discountExtra, discountAmount: codePart + discountExtra };
}

// Gửi bù thì không thu tiền và không giữ mã. Phí ship cộng sau giảm giá hàng. Miễn phí thì phí khách = 0.
export function applyStaffCollection(
  goodsPayable: number,
  discountAmount: number,
  discountCode: string | null,
  flags: { compensation: boolean; shippingFee: number },
): { ok: true; totalPrice: number; discountAmount: number; discountCode: string | null; shippingFee: number } | { ok: false; error: string } {
  if (flags.compensation) return { ok: true, totalPrice: 0, discountAmount: 0, discountCode: null, shippingFee: 0 };
  const fee = flags.shippingFee;
  if (!Number.isSafeInteger(goodsPayable) || !Number.isSafeInteger(fee) || goodsPayable < 0 || fee < 0) return { ok: false, error: 'Phí vận chuyển không hợp lệ.' };
  if (goodsPayable + fee > MONEY_MAX) return { ok: false, error: 'Tổng tiền quá lớn.' };
  return {
    ok: true,
    totalPrice: goodsPayable + fee,
    discountAmount,
    discountCode: discountAmount > 0 ? discountCode : null,
    shippingFee: fee,
  };
}

export function readStaffFlags(input: {
  payState: string;
  source: string;
  priority: string;
  compensation: string;
  lukewarm?: string;
  gift?: string;
  shipLater: string;
  shipOn: string;
  receiveBy?: string;
  shippingFee: string;
  freeShip: string;
  depositAmount?: string;
}): { ok: true; flags: StaffFlags } | { ok: false; error: string } {
  const pay = PAY_STATES.find((item) => item.value === input.payState.trim());
  if (!pay) return { ok: false, error: 'Chọn hình thức thanh toán.' };
  const source = ORDER_SOURCES.find((item) => item.value === input.source.trim());
  if (!source) return { ok: false, error: 'Chọn nguồn khách.' };
  const priority = checked(input.priority);
  const lukewarm = checked(input.lukewarm ?? '');
  const gift = checked(input.gift ?? '');
  const shipLater = checked(input.shipLater);
  if (priority && shipLater) return { ok: false, error: 'Đơn ưu tiên và gửi sau không chọn cùng lúc.' };
  if (priority && lukewarm) return { ok: false, error: 'Đơn ưu tiên và hời hợt không chọn cùng lúc.' };
  const shipOn = shipLater ? parseShipDay(input.shipOn) : null;
  if (shipLater && shipOn === null) return { ok: false, error: 'Chọn ngày dự kiến gửi.' };
  const receiveRaw = (input.receiveBy ?? '').trim();
  let receiveBy: number | null = null;
  if (receiveRaw) {
    receiveBy = parseShipDay(receiveRaw);
    if (receiveBy === null) return { ok: false, error: 'Ngày hạn nhận không hợp lệ.' };
  }
  const compensation = checked(input.compensation);
  if (compensation && pay.value === 'deposit') return { ok: false, error: 'Đơn gửi bù không dùng cọc trước.' };
  const freeShip = checked(input.freeShip);
  const shippingFee = compensation || freeShip ? 0 : readFee(input.shippingFee);
  if (shippingFee === 'bad') return { ok: false, error: 'Phí vận chuyển là số từ 0 đến 99.999.999.' };
  let depositAmount = 0;
  if (pay.value === 'deposit') {
    const raw = readFee(input.depositAmount ?? '');
    if (raw === 'bad' || raw <= 0) return { ok: false, error: 'Nhập số tiền cọc lớn hơn 0.' };
    depositAmount = raw;
  }
  return {
    ok: true,
    flags: {
      source: source.value,
      payState: pay.value,
      paymentMethod: pay.paymentMethod,
      priority,
      compensation,
      lukewarm,
      gift,
      shipOn,
      receiveBy,
      shippingFee,
      depositAmount,
    },
  };
}

/** Cọc phải nhỏ hơn tổng phải trả; doanh thu vẫn là totalPrice. */
export function validateOrderDeposit(payState: string, depositAmount: number, totalPrice: number): string | null {
  if (payState !== 'deposit') return depositAmount === 0 ? null : 'Chỉ nhập cọc khi chọn Cọc trước.';
  if (totalPrice <= 0) return 'Đơn không thu tiền thì không dùng cọc trước.';
  if (!Number.isSafeInteger(depositAmount) || depositAmount <= 0) return 'Nhập số tiền cọc lớn hơn 0.';
  if (depositAmount >= totalPrice) return 'Tiền cọc phải nhỏ hơn tổng đơn.';
  return null;
}

export function remainingAfterDeposit(totalPrice: number, depositAmount: number): number {
  if (!Number.isSafeInteger(totalPrice) || !Number.isSafeInteger(depositAmount)) return totalPrice;
  return Math.max(0, totalPrice - Math.max(0, depositAmount));
}

export function staffFlagForm(order: {
  payState: string | null;
  paymentMethod: string;
  source: string | null;
  priority: number;
  compensation: number;
  lukewarm?: number | null;
  gift?: number | null;
  shipOn: number | null;
  receiveBy?: number | null;
  shippingFee: number;
  shippingCost: number;
  depositAmount?: number | null;
}): StaffFlagForm {
  const payState = PAY_STATES.some((item) => item.value === order.payState)
    ? order.payState
    : order.paymentMethod === 'bank'
      ? 'paid'
      : 'cod';
  const deposit = order.depositAmount ?? 0;
  return {
    payState: payState ?? 'cod',
    source: order.source ?? '',
    priority: order.priority === 1,
    compensation: order.compensation === 1,
    lukewarm: order.lukewarm === 1,
    gift: order.gift === 1,
    shipLater: order.shipOn !== null,
    shipOn: order.shipOn === null ? '' : formatShipDay(order.shipOn),
    receiveBy: order.receiveBy == null ? '' : formatShipDay(order.receiveBy),
    shippingFee: order.shippingFee > 0 ? String(order.shippingFee) : '',
    freeShip: order.shippingFee === 0 && order.shippingCost > 0,
    depositAmount: deposit > 0 ? String(deposit) : '',
  };
}

export function sourceLabel(value: string | null): string {
  return ORDER_SOURCES.find((item) => item.value === value)?.label ?? '';
}

export function collectionLabel(payState: string | null, paymentMethod: string): string {
  return PAY_STATES.find((item) => item.value === payState)?.label ?? paymentLabel(paymentMethod);
}

export function formatShipDay(timestamp: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(timestamp));
}

export function formatShipLabel(timestamp: number): string {
  // Cố định dd/MM theo giờ VN — tránh phụ thuộc locale máy (vi-VN có thể ra 23-11).
  const day = formatShipDay(timestamp);
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** Đơn gửi sau còn chưa tới ngày (so với 00:00 hôm nay giờ VN). */
export function isShipLaterFuture(shipOn: number | null | undefined, now = Date.now()): boolean {
  if (shipOn == null) return false;
  return shipOn > vnTodayStartMs(now);
}

/** Badge list/detail: giữ chỗ hoặc đến hạn. */
export function shipLaterPill(
  shipOn: number,
  now = Date.now(),
): { tone: 'hold' | 'due'; label: string } {
  const day = formatShipLabel(shipOn);
  if (isShipLaterFuture(shipOn, now)) return { tone: 'hold', label: `Gửi sau ${day}` };
  return { tone: 'due', label: `Đến hạn ${day}` };
}

/** Mốc 00:00 VN: hạn nhận − lead ngày (tự ưu tiên từ ngày này). */
export function receiveByPromoteOnMs(receiveBy: number): number | null {
  if (!Number.isFinite(receiveBy)) return null;
  const day = formatShipDay(receiveBy);
  const [year, month, date] = day.split('-').map(Number);
  if (![year, month, date].every((value) => Number.isInteger(value) && value > 0)) return null;
  const promote = vnAddDays({ year: year!, month: month!, day: date! }, -RECEIVE_BY_PROMOTE_LEAD_DAYS);
  const ms = Date.parse(`${vnYmd(promote)}T00:00:00+07:00`);
  return Number.isFinite(ms) ? ms : null;
}

/** Đã tới/ngày mốc tự ưu tiên theo hạn nhận. */
export function isReceiveByPromoteDue(receiveBy: number | null | undefined, now = Date.now()): boolean {
  if (receiveBy == null) return false;
  const promoteOn = receiveByPromoteOnMs(receiveBy);
  if (promoteOn === null) return false;
  return vnTodayStartMs(now) >= promoteOn;
}

/** Badge list: hạn nhận hàng của khách. */
export function receiveByPill(
  receiveBy: number,
  now = Date.now(),
): { tone: 'hold' | 'due'; label: string } {
  const day = formatShipLabel(receiveBy);
  if (isReceiveByPromoteDue(receiveBy, now)) return { tone: 'due', label: `Nhận ≤ ${day}` };
  return { tone: 'hold', label: `Nhận ≤ ${day}` };
}

/** YYYY-MM-DD tối thiểu cho ô hạn nhận (hôm nay VN). */
export function receiveByMinYmd(now = Date.now()): string {
  return vnYmd(vnTodayParts(now));
}

export const STAFF_SHIP_DAY_PRESETS = [10, 15, 20, 25, 30, 45, 60] as const;

/** Chip chọn nhanh hạn nhận hàng (hiếm dùng — UI ẩn mặc định). */
export const STAFF_RECEIVE_BY_DAY_PRESETS = [7, 8, 9, 10] as const;

// Ngày dự kiến gửi = hôm nay (giờ VN) + N ngày, dạng YYYY-MM-DD cho input type=date.
export function staffShipDayAfter(days: number, now = Date.now()): string {
  if (!Number.isInteger(days) || days < 1) return formatShipDay(now);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(now));
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const day = Number(parts.find((part) => part.type === 'day')?.value);
  if (![year, month, day].every((value) => Number.isInteger(value) && value > 0)) return formatShipDay(now);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-${String(next.getUTCDate()).padStart(2, '0')}`;
}

export function capDiscount(subtotal: number, discountAmount: number): { discountAmount: number; totalPrice: number } {
  const discount = Math.min(Math.max(0, discountAmount), subtotal);
  return { discountAmount: discount, totalPrice: subtotal - discount };
}

// Preset giảm thêm để tổng phải trả về mốc 10.000 (vd 298k → giảm 8k/18k/28k).
export function staffExtraRoundPresets(room: number, count = 3, step = 10_000): number[] {
  if (!Number.isSafeInteger(room) || !Number.isSafeInteger(count) || count < 1 || step < 1 || room <= step) return [];
  let target = room % step === 0 ? room - step : Math.floor(room / step) * step;
  const out: number[] = [];
  while (out.length < count && target > 0) {
    const discount = room - target;
    if (discount > 0 && discount < room) out.push(discount);
    target -= step;
  }
  return out;
}

// Một mẫu lưu trên đơn. Từ hai mẫu thì đơn chỉ giữ tên tóm tắt, chi tiết nằm ở order_items — cùng cách với giỏ hàng.
export function staffOrderColumns(lines: StaffPricedLine[]): {
  productId: number | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  optionLabel: string | null;
  subtotal: number;
} {
  const subtotal = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const line = lines[0];
  if (lines.length === 1 && line) {
    return {
      productId: line.productId,
      productName: line.productName,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      optionLabel: line.optionLabel,
      subtotal,
    };
  }
  return {
    productId: null,
    productName: cartSummary(lines.map((item) => item.productName)),
    unitPrice: 0,
    quantity: lines.reduce((sum, item) => sum + item.quantity, 0),
    optionLabel: null,
    subtotal,
  };
}

export function orderLineSources(order: {
  productId: number | null;
  productName: string;
  unitPrice: number;
  quantity: number;
  optionLabel: string | null;
  subtotal: number | null;
  totalPrice: number;
  discountAmount: number;
  items: StoredOrderLine[];
}): StoredOrderLine[] {
  if (order.items.length > 0) return order.items;
  return [
    {
      productId: order.productId,
      productName: order.productName,
      unitPrice: order.unitPrice,
      quantity: order.quantity,
      optionLabel: order.optionLabel,
      note: null,
      lineTotal: order.subtotal ?? order.totalPrice + order.discountAmount,
    },
  ];
}

function readLineNote(raw: string | undefined): string | null | 'bad' {
  const note = (raw ?? '').replace(/\s+/g, ' ').trim();
  if (!note) return null;
  if (note.length > LINE_NOTE_MAX) return 'bad';
  return note;
}

export function parseStaffCustomer(input: {
  customerName: string;
  phone: string;
  address: string;
  note: string;
  paymentMethod: string;
}): { ok: true; value: Omit<StaffOrderDraft, 'lines' | 'discountCode' | 'orderTotal' | 'flags'> } | { ok: false; errors: FieldErrors } {
  const customer = readCustomer(input);
  const errors: FieldErrors = { ...customer.errors };
  const paymentRaw = input.paymentMethod.trim();
  if (paymentRaw && !isPaymentMethod(paymentRaw)) errors.paymentMethod = 'Chọn hình thức thanh toán.';
  if (Object.keys(errors).length > 0 || !customer.phone) return { ok: false, errors };
  return {
    ok: true,
    value: {
      customerName: customer.customerName,
      phone: customer.phone,
      address: customer.address,
      note: customer.note,
      paymentMethod: isPaymentMethod(paymentRaw) ? paymentRaw : DEFAULT_PAYMENT_METHOD,
    },
  };
}

function texts(form: FormData, name: string): string[] {
  return form.getAll(name).map((value) => (typeof value === 'string' ? value : ''));
}

function readQuantity(value: string): number | null {
  const text = value.trim();
  if (!/^\d{1,3}$/.test(text)) return null;
  const quantity = Number(text);
  return quantity >= 1 && quantity <= ORDER_HARD_MAX_QUANTITY ? quantity : null;
}

function readProductId(value: string): number | null | 'bad' {
  const text = value.trim();
  if (!text) return null;
  if (!/^\d{1,9}$/.test(text)) return 'bad';
  const id = Number(text);
  return Number.isSafeInteger(id) && id > 0 ? id : 'bad';
}

function takeStored(stored: ReadonlyArray<StoredOrderLine>, slot: string, used: Set<number>): StoredOrderLine | undefined {
  if (!/^\d+$/.test(slot.trim())) return undefined;
  const index = Number(slot);
  if (used.has(index)) return undefined;
  const line = stored[index];
  if (!line) return undefined;
  used.add(index);
  return line;
}

function readUnitPrice(raw: string | undefined, fallback: number): number | 'bad' {
  const text = (raw ?? '').trim().replace(/[.\s]/g, '');
  if (!text) return fallback;
  if (!/^\d{1,8}$/.test(text)) return 'bad';
  const price = Number(text);
  return Number.isSafeInteger(price) ? price : 'bad';
}

function isCustomFlag(value: boolean | string | undefined): boolean {
  return value === true || value === 'on' || value === '1';
}

/** Custom bắt buộc nhập vốn ≥ 0; không custom thì bỏ qua unitCost. */
function readCustomUnitCost(
  raw: string | undefined,
  custom: boolean,
): number | 'bad' | 'required' | undefined {
  if (!custom) return undefined;
  const text = (raw ?? '').trim().replace(/[.\s]/g, '');
  if (!text) return 'required';
  if (!/^\d{1,8}$/.test(text)) return 'bad';
  const cost = Number(text);
  return Number.isSafeInteger(cost) && cost >= 0 ? cost : 'bad';
}

function checked(value: string): boolean {
  return value === 'on' || value === '1';
}

function parseShipDay(value: string): number | null {
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const time = Date.parse(`${text}T00:00:00+07:00`);
  return Number.isFinite(time) ? time : null;
}

function readFee(raw: string): number | 'bad' {
  const text = raw.trim().replace(/[.\s]/g, '');
  if (!text) return 0;
  if (!/^\d{1,8}$/.test(text)) return 'bad';
  const fee = Number(text);
  return Number.isSafeInteger(fee) ? fee : 'bad';
}

function lineAmount(unitPrice: number, quantity: number): number | null {
  if (!Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 99_999_999) return null;
  const total = unitPrice * quantity;
  return Number.isSafeInteger(total) && total <= MONEY_MAX ? total : null;
}

function lineError(index: number, message: string): { ok: false; error: string } {
  return { ok: false, error: `Dòng ${index + 1}: ${message}` };
}
