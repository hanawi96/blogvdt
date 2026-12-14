import * as XLSX from 'xlsx';
import type { AddressSelectRow } from '../address/parse';
import { matchComposedAddress } from '../address/parse';
import { remainingAfterDeposit } from './staff';
import { vnTodayParts } from '../../lib/datetime';
import { formatShipLabel, isShipLaterFuture } from './staff';

export const SPX_SHEET_NAME = 'Tạo đơn (địa chỉ mới)';

/** Giới hạn độ dài cột *Tên sản phẩm theo SPX (mỗi Unicode code point = 1 ký tự). */
export const SPX_PRODUCT_NAME_MAX = 256;

export const SPX_HEADERS = [
  '*Mã đơn hàng',
  '*Tên người nhận',
  '*Số điện thoại',
  '*Tỉnh/Thành Phố',
  '*Xã/Phường',
  '*Địa chỉ chi tiết',
  'Lưu ý về địa chỉ',
  'Mã bưu chính',
  '*Tên sản phẩm',
  'Số lượng (Thông tin bắt buộc khi chọn Giao hàng một phần & Thu COD)',
  'Giá tiền (Thông tin bắt buộc khi chọn Giao hàng một phần & Thu COD)',
  '*Tổng cân nặng bưu gửi (KG)',
  'Chiều dài (CM)',
  'Chiều rộng (CM)',
  'Chiều cao (CM)',
  'Mã khách hàng',
  '*Giá trị đơn hàng',
  '*Giao hàng một phần (Y/N)',
  '*Cho phép thử hàng (Y/N)',
  '*Cho xem hàng, không cho thử (Y/N)',
  'Thu phí từ chối nhận hàng (Y/N)',
  'Phí từ chối nhận hàng cần thu',
  '*Thu COD (Y/N)',
  'Số tiền COD',
  'bưu gửi giá trị cao (Y/N)',
  '*Hình thức thanh Toán',
  'Lưu ý giao hàng',
  'Nhắc nhở điền đúng số tiền COD',
  'Đơn chỉ hoàn thành nếu ở dưới hiện "Đủ điều kiện"',
] as const;

export const SPX_PRODUCT_NAME_CELL = SPX_HEADERS.indexOf('*Tên sản phẩm');
export const SPX_ORDER_CODE_CELL = SPX_HEADERS.indexOf('*Mã đơn hàng');

export type SpxLongNameMode = 'ask' | 'allow' | 'skip';

export type SpxOverLimitName = {
  orderId: number;
  code: string;
  length: number;
};

/** Đếm ký tự Unicode (mỗi code point = 1; gồm *, [, ], ★, chữ có dấu…). */
export function spxCharCount(text: string): number {
  return Array.from(text).length;
}

export function readSpxLongNameMode(value: FormDataEntryValue | null | undefined): SpxLongNameMode {
  if (value === 'allow' || value === 'skip') return value;
  return 'ask';
}

const DEFAULT_WEIGHT_KG = 0.5;
const DEFAULT_LENGTH_CM = 15;
const DEFAULT_WIDTH_CM = 10;
const DEFAULT_HEIGHT_CM = 5;

export type SpxExportLine = {
  productName: string;
  quantity: number;
  optionLabel: string | null;
  note: string | null;
};

export type SpxExportOrder = {
  id: number;
  code: string;
  customerName: string;
  phone: string;
  address: string;
  /** Lưu ý đơn (hiện LƯU Ý TỔNG + cột Lưu ý giao hàng). */
  note: string | null;
  status: string;
  fulfillStatus: string | null;
  /** zalo | facebook | tiktok | web — tiền tố nguồn ở đầu tên SP. */
  source: string | null;
  /** 1 = khách không nhận — bỏ qua khi export SPX. */
  refused: number;
  /** 1 = quà tặng — tiền tố [QUÀ TẶNG] trên tên SP. */
  gift: number;
  shipOn: number | null;
  totalPrice: number;
  payState: string | null;
  depositAmount: number;
  compensation: number;
  productName: string;
  quantity: number;
  optionLabel: string | null;
  lines: SpxExportLine[];
};

/** Tiền tố nguồn khách — đứng đầu cột tên SP khi export SPX. */
export const SPX_SOURCE_PREFIX: Record<string, string> = {
  facebook: '[FB]',
  zalo: '[ZL]',
  web: '[WEB]',
  tiktok: '[TIKTOK]',
};

export type SpxCod = { collect: 'Y' | 'N'; amount: number };

/** COD: cọc → còn lại; đã CK / gửi bù → 0; còn lại thu đủ total. */
export function spxCodForOrder(order: {
  totalPrice: number;
  payState: string | null;
  depositAmount: number;
  compensation: number;
}): SpxCod {
  if (order.compensation === 1 || order.payState === 'paid') return { collect: 'N', amount: 0 };
  if (order.payState === 'deposit') {
    const amount = remainingAfterDeposit(order.totalPrice, order.depositAmount);
    return amount > 0 ? { collect: 'Y', amount } : { collect: 'N', amount: 0 };
  }
  return { collect: 'Y', amount: Math.max(0, order.totalPrice) };
}

export function resolveSpxAddress(
  rows: readonly AddressSelectRow[],
  composed: string,
): { provinceName: string; wardName: string; line: string } | null {
  const matched = matchComposedAddress(rows, composed);
  if (!matched) return null;
  for (const [provinceCode, provinceName, wards] of rows) {
    if (provinceCode !== matched.provinceCode) continue;
    for (const [wardCode, wardName] of wards) {
      if (wardCode !== matched.wardCode) continue;
      return { provinceName, wardName, line: matched.line };
    }
  }
  return null;
}

const BO_DAU_MARK = '********';
const BO_DAU_NAME_RE = /bó\s*dâu/i;

/** Dòng SP là bó dâu — ưu tiên nổi trên phiếu SPX khi đóng hàng. */
export function isBoDauProductName(name: string): boolean {
  return BO_DAU_NAME_RE.test(name);
}

/** Khớp mẫu SPX: [NGUỒN][★CÓ BÓ DÂU★?][QUÀ TẶNG?][HÀNG GỬI LẠI?][VÒNG DÂU TẰM] - [SP -- Size: …] --- [LƯU Ý TỔNG: …] */
export function formatSpxProductName(
  order: Pick<SpxExportOrder, 'productName' | 'quantity' | 'optionLabel' | 'note' | 'lines' | 'fulfillStatus' | 'source'> & {
    gift?: number;
  },
): string {
  const lines =
    order.lines.length > 0
      ? order.lines
      : [{ productName: order.productName, quantity: order.quantity, optionLabel: order.optionLabel, note: null }];
  const ranked = [...lines].sort((a, b) => Number(isBoDauProductName(b.productName)) - Number(isBoDauProductName(a.productName)));
  const hasBoDau = ranked.some((line) => isBoDauProductName(line.productName));
  const parts = ranked.map((line) => {
    const size = line.optionLabel ? ` -- Size: ${line.optionLabel}` : '';
    const lineNote = line.note?.trim();
    const notePart = lineNote ? ` - LƯU Ý: ${lineNote}` : '';
    const body = `${line.productName}${size} - Số lượng: ${line.quantity}${notePart}`;
    if (!isBoDauProductName(line.productName)) return `[${body}]`;
    return `[${BO_DAU_MARK} ${body} ${BO_DAU_MARK}]`;
  });
  const sourcePrefix = order.source ? (SPX_SOURCE_PREFIX[order.source] ?? '') : '';
  const boDauPrefix = hasBoDau ? '[★CÓ BÓ DÂU★]' : '';
  const giftPrefix = order.gift === 1 ? '[QUÀ TẶNG]' : '';
  const brand = '[VÒNG DÂU TẰM]';
  const reshipPrefix = order.fulfillStatus === 'reship' ? '[HÀNG GỬI LẠI]' : '';
  const prefix = `${sourcePrefix}${boDauPrefix}${giftPrefix}${reshipPrefix}${brand}`;
  let text = `${prefix} - ${parts.join(' ----- ')}`;
  const orderNote = order.note?.trim();
  if (orderNote) text += ` --- [LƯU Ý TỔNG: ${orderNote}]`;
  return text;
}

export type SpxMappedRow = {
  orderId: number;
  cells: (string | number)[];
};

export type SpxMapResult = {
  rows: SpxMappedRow[];
  skipped: { orderId: number; code: string; reason: string }[];
};

export function listSpxOverLimitProductNames(
  rows: readonly SpxMappedRow[],
  max = SPX_PRODUCT_NAME_MAX,
): SpxOverLimitName[] {
  const out: SpxOverLimitName[] = [];
  for (const row of rows) {
    const name = String(row.cells[SPX_PRODUCT_NAME_CELL] ?? '');
    const length = spxCharCount(name);
    if (length <= max) continue;
    out.push({
      orderId: row.orderId,
      code: String(row.cells[SPX_ORDER_CODE_CELL] ?? ''),
      length,
    });
  }
  return out;
}

/** `skip`: chuyển đơn tên SP quá dài sang skipped; `allow`: giữ nguyên. */
export function applySpxLongNameMode(mapped: SpxMapResult, mode: 'allow' | 'skip'): SpxMapResult {
  if (mode === 'allow') return mapped;
  const over = listSpxOverLimitProductNames(mapped.rows);
  if (over.length === 0) return mapped;
  const drop = new Set(over.map((item) => item.orderId));
  return {
    rows: mapped.rows.filter((row) => !drop.has(row.orderId)),
    skipped: [
      ...mapped.skipped,
      ...over.map((item) => ({
        orderId: item.orderId,
        code: item.code,
        reason: `Tên sản phẩm vượt ${SPX_PRODUCT_NAME_MAX} ký tự (${item.length}).`,
      })),
    ],
  };
}

export function mapOrdersToSpxRows(
  orders: SpxExportOrder[],
  addressRows: readonly AddressSelectRow[],
  now = Date.now(),
): SpxMapResult {
  const rows: SpxMappedRow[] = [];
  const skipped: SpxMapResult['skipped'] = [];
  for (const order of orders) {
    if (order.status === 'completed' || order.status === 'cancelled') {
      skipped.push({ orderId: order.id, code: order.code, reason: 'Đơn đã kết thúc.' });
      continue;
    }
    if (order.refused === 1) {
      skipped.push({ orderId: order.id, code: order.code, reason: 'Khách không nhận hàng.' });
      continue;
    }
    if (isShipLaterFuture(order.shipOn, now)) {
      const day = order.shipOn != null ? formatShipLabel(order.shipOn) : '';
      skipped.push({
        orderId: order.id,
        code: order.code,
        reason: day ? `Chưa đến ngày gửi sau (${day}).` : 'Chưa đến ngày gửi sau.',
      });
      continue;
    }
    const address = resolveSpxAddress(addressRows, order.address);
    if (!address) {
      skipped.push({ orderId: order.id, code: order.code, reason: 'Địa chỉ không khớp tỉnh/xã.' });
      continue;
    }
    const cod = spxCodForOrder(order);
    const deliveryNote = order.note?.trim() ?? '';
    rows.push({
      orderId: order.id,
      cells: [
        order.code,
        order.customerName,
        order.phone,
        address.provinceName,
        address.wardName,
        address.line,
        '',
        '',
        formatSpxProductName(order),
        '',
        '',
        DEFAULT_WEIGHT_KG,
        DEFAULT_LENGTH_CM,
        DEFAULT_WIDTH_CM,
        DEFAULT_HEIGHT_CM,
        '',
        order.totalPrice,
        'N',
        'Y',
        'Y',
        '',
        '',
        cod.collect,
        cod.collect === 'Y' ? cod.amount : '',
        '',
        'Người gửi trả',
        deliveryNote,
        '',
        '',
      ],
    });
  }
  return { rows, skipped };
}

export function buildSpxWorkbookBytes(mappedRows: SpxMappedRow[]): Uint8Array {
  const aoa: (string | number)[][] = [Array.from(SPX_HEADERS), ...mappedRows.map((row) => row.cells)];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, SPX_SHEET_NAME);
  const raw = XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as number[];
  return new Uint8Array(raw);
}

export function spxExportFilename(orderCount: number, now = Date.now()): string {
  const today = vnTodayParts(now);
  const ymd = `${today.year}${String(today.month).padStart(2, '0')}${String(today.day).padStart(2, '0')}`;
  return `SPX_DonHang_${ymd}_${orderCount}don.xlsx`;
}

export function spxExportObjectKey(filename: string, now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `exports/spx/${year}/${month}/${crypto.randomUUID()}-${filename}`;
}
