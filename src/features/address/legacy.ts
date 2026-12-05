import { foldAddressText, type AddressSelectRow } from './parse';

export type LegacySuggestion = {
  /** Địa chỉ 3 cấp cũ. Rỗng nếu dòng là xã mới. */
  oldText: string;
  newText: string;
  provinceCode: string;
  wardCode: string;
  /** Xóm, thôn, số nhà tách khỏi câu tìm. Rỗng thì giữ ô số nhà đang có. */
  line: string;
};

export type LegacySearchDebug = {
  raw: string;
  tokens: string[];
  line: string;
  compact: string;
  itemCount: number;
  top: { score: number; oldText: string; newText: string }[];
  reason?: string;
};

export type LegacySearchResult = {
  items: LegacySuggestion[];
  more: boolean;
  debug: LegacySearchDebug;
};

type Entry = {
  kind: 'old' | 'current';
  wardTokens: readonly string[];
  districtTokens: readonly string[];
  /** Tỉnh theo key cũ (3 cấp). */
  provinceTokens: readonly string[];
  /**
   * Tỉnh đơn vị mới sau sáp nhập — chat hay ghi tỉnh mới (vd. An Giang)
   * trong khi bản ghi cũ vẫn là Kiên Giang.
   */
  altProvinceTokens: readonly string[];
  oldText: string;
  newText: string;
  provinceCode: string;
  wardCode: string;
};

/**
 * Token dính chữ / viết tắt chat → tách thành token khớp địa chỉ 2 cấp.
 * Tỉnh cũ (sau sáp nhập 2025) map sang tỉnh mới còn trong danh mục.
 */
const ALIAS_TOKENS: Readonly<Record<string, readonly string[]>> = {
  // —— TP trung ương ——
  hcm: ['ho', 'chi', 'minh'],
  tphcm: ['ho', 'chi', 'minh'],
  saigon: ['ho', 'chi', 'minh'],
  sg: ['ho', 'chi', 'minh'],
  hn: ['ha', 'noi'],
  hanoi: ['ha', 'noi'],
  dn: ['da', 'nang'],
  danang: ['da', 'nang'],
  hp: ['hai', 'phong'],
  haiphong: ['hai', 'phong'],
  ct: ['can', 'tho'],
  cantho: ['can', 'tho'],
  hue: ['hue'],
  tphue: ['hue'],
  tth: ['hue'],
  // Mã ngắn an toàn (≥3 ký tự hoặc ít trùng âm tiết) — mã 2 chữ xử lý ở SHORT_PROVINCE_CODES.
  dnai: ['dong', 'nai'],
  bdinh: ['gia', 'lai'],
  hnam: ['ninh', 'binh'],
  qnam: ['da', 'nang'],
  qng: ['quang', 'ngai'],
  tnh: ['tay', 'ninh'],
  dno: ['lam', 'dong'],
  bth: ['lam', 'dong'],
  hag: ['tuyen', 'quang'],
  haug: ['can', 'tho'],
  brvt: ['ho', 'chi', 'minh'],

  // —— Tỉnh hiện tại (dính chữ) ——
  angiang: ['an', 'giang'],
  bacninh: ['bac', 'ninh'],
  camau: ['ca', 'mau'],
  caobang: ['cao', 'bang'],
  daklak: ['dak', 'lak'],
  dienbien: ['dien', 'bien'],
  dongnai: ['dong', 'nai'],
  dongthap: ['dong', 'thap'],
  gialai: ['gia', 'lai'],
  hatinh: ['ha', 'tinh'],
  hungyen: ['hung', 'yen'],
  khanhhoa: ['khanh', 'hoa'],
  laichau: ['lai', 'chau'],
  lamdong: ['lam', 'dong'],
  langson: ['lang', 'son'],
  laocai: ['lao', 'cai'],
  nghean: ['nghe', 'an'],
  ninhbinh: ['ninh', 'binh'],
  phutho: ['phu', 'tho'],
  quangngai: ['quang', 'ngai'],
  quangninh: ['quang', 'ninh'],
  quangtri: ['quang', 'tri'],
  sonla: ['son', 'la'],
  tayninh: ['tay', 'ninh'],
  thainguyen: ['thai', 'nguyen'],
  thanhhoa: ['thanh', 'hoa'],
  tuyenquang: ['tuyen', 'quang'],
  vinhlong: ['vinh', 'long'],

  // —— Tỉnh cũ → tỉnh mới (NQ 202/2025, dạng dính chữ) ——
  kiengiang: ['an', 'giang'],
  bacgiang: ['bac', 'ninh'],
  baclieu: ['ca', 'mau'],
  phuyen: ['dak', 'lak'],
  binhphuoc: ['dong', 'nai'],
  tiengiang: ['dong', 'thap'],
  binhdinh: ['gia', 'lai'],
  thaibinh: ['hung', 'yen'],
  ninhthuan: ['khanh', 'hoa'],
  daknong: ['lam', 'dong'],
  binhthuan: ['lam', 'dong'],
  yenbai: ['lao', 'cai'],
  hanam: ['ninh', 'binh'],
  namdinh: ['ninh', 'binh'],
  vinhphuc: ['phu', 'tho'],
  hoabinh: ['phu', 'tho'],
  kontum: ['quang', 'ngai'],
  quangbinh: ['quang', 'tri'],
  quangnam: ['da', 'nang'],
  longan: ['tay', 'ninh'],
  backan: ['thai', 'nguyen'],
  hagiang: ['tuyen', 'quang'],
  haiduong: ['hai', 'phong'],
  soctrang: ['can', 'tho'],
  haugiang: ['can', 'tho'],
  bentre: ['vinh', 'long'],
  travinh: ['vinh', 'long'],
  binhduong: ['ho', 'chi', 'minh'],
  bariavungtau: ['ho', 'chi', 'minh'],
  vungtau: ['vung', 'tau'],

  // —— Địa danh / quận cũ hay dính chữ ——
  langbiang: ['lang', 'biang'],
  dalat: ['da', 'lat'],
  tpdalat: ['da', 'lat'],
  nhatrang: ['nha', 'trang'],
  phuquoc: ['phu', 'quoc'],
  buonmathuot: ['buon', 'ma', 'thuot'],
  bmt: ['buon', 'ma', 'thuot'],
  thudautmot: ['thu', 'dau', 'mot'],
  tdm: ['thu', 'dau', 'mot'],
  govap: ['go', 'vap'],
  binhthanh: ['binh', 'thanh'],
  thuduc: ['thu', 'duc'],
  binhtan: ['binh', 'tan'],
  phunhuan: ['phu', 'nhuan'],
  tanbinh: ['tan', 'binh'],
  tanphu: ['tan', 'phu'],
  hocmon: ['hoc', 'mon'],
  binhchanh: ['binh', 'chanh'],
  cangio: ['can', 'gio'],
  nhabe: ['nha', 'be'],
  quan1: ['quan', '1'],
  quan2: ['quan', '2'],
  quan3: ['quan', '3'],
  quan4: ['quan', '4'],
  quan5: ['quan', '5'],
  quan6: ['quan', '6'],
  quan7: ['quan', '7'],
  quan8: ['quan', '8'],
  quan9: ['quan', '9'],
  quan10: ['quan', '10'],
  quan11: ['quan', '11'],
  quan12: ['quan', '12'],

  // —— Viết tắt / dính chữ hay gặp trong chat ——
  tpct: ['can', 'tho'],
  eana: ['ea', 'na'],
};

/** Typo hẹp cao nguyên / tên dễ viết sai (so khớp token, không thay query). */
const SOFT_TOKEN_EQ: Readonly<Record<string, readonly string[]>> = {
  than: ['thanh'],
  thanh: ['than'],
  // «đứt hòa» → đức hòa (token ngắn <5 không qua edit-distance).
  dut: ['duc'],
  duc: ['dut'],
};

/**
 * Mã viết tắt 2–4 ký tự — CHỈ khi cả cụm tỉnh là một token («tỉnh tb», «bd»).
 * Không đưa vào ALIAS_TOKENS (tránh «đắk lạ» bị nuốt vì alias `la`).
 */
const SHORT_PROVINCE_CODES: Readonly<Record<string, readonly string[]>> = {
  ag: ['an', 'giang'],
  kg: ['an', 'giang'],
  bn: ['bac', 'ninh'],
  bg: ['bac', 'ninh'],
  cb: ['cao', 'bang'],
  cm: ['ca', 'mau'],
  bl: ['ca', 'mau'],
  db: ['dien', 'bien'],
  dl: ['dak', 'lak'],
  py: ['dak', 'lak'],
  dnai: ['dong', 'nai'],
  bp: ['dong', 'nai'],
  dt: ['dong', 'thap'],
  tg: ['dong', 'thap'],
  gl: ['gia', 'lai'],
  bdinh: ['gia', 'lai'],
  ht: ['ha', 'tinh'],
  hy: ['hung', 'yen'],
  tb: ['hung', 'yen'],
  kh: ['khanh', 'hoa'],
  nt: ['khanh', 'hoa'],
  lb: ['lai', 'chau'],
  lc: ['lao', 'cai'],
  yb: ['lao', 'cai'],
  ld: ['lam', 'dong'],
  dno: ['lam', 'dong'],
  bth: ['lam', 'dong'],
  ls: ['lang', 'son'],
  na: ['nghe', 'an'],
  nb: ['ninh', 'binh'],
  hnam: ['ninh', 'binh'],
  nd: ['ninh', 'binh'],
  pt: ['phu', 'tho'],
  vp: ['phu', 'tho'],
  hb: ['phu', 'tho'],
  qn: ['quang', 'ninh'],
  qng: ['quang', 'ngai'],
  kt: ['quang', 'ngai'],
  qt: ['quang', 'tri'],
  qb: ['quang', 'tri'],
  qnam: ['da', 'nang'],
  sl: ['son', 'la'],
  th: ['thanh', 'hoa'],
  tn: ['thai', 'nguyen'],
  bk: ['thai', 'nguyen'],
  tnh: ['tay', 'ninh'],
  la: ['tay', 'ninh'],
  tq: ['tuyen', 'quang'],
  hag: ['tuyen', 'quang'],
  vl: ['vinh', 'long'],
  bt: ['vinh', 'long'],
  tv: ['vinh', 'long'],
  hn: ['ha', 'noi'],
  hp: ['hai', 'phong'],
  hd: ['hai', 'phong'],
  ct: ['can', 'tho'],
  st: ['can', 'tho'],
  haug: ['can', 'tho'],
  tpct: ['can', 'tho'],
  hcm: ['ho', 'chi', 'minh'],
  sg: ['ho', 'chi', 'minh'],
  bd: ['ho', 'chi', 'minh'],
  brvt: ['ho', 'chi', 'minh'],
  dn: ['da', 'nang'],
  hue: ['hue'],
  tth: ['hue'],
};

/**
 * Cụm tỉnh cũ (nhiều từ, đã fold) → token tỉnh mới.
 * Khác ALIAS_TOKENS (một token dính): «thai binh» / «kien giang» ghi có dấu cách.
 */
const LEGACY_PROVINCE_BARE: Readonly<Record<string, readonly string[]>> = {
  'thai binh': ['hung', 'yen'],
  'kien giang': ['an', 'giang'],
  'bac giang': ['bac', 'ninh'],
  'bac lieu': ['ca', 'mau'],
  'phu yen': ['dak', 'lak'],
  'binh phuoc': ['dong', 'nai'],
  'tien giang': ['dong', 'thap'],
  'binh dinh': ['gia', 'lai'],
  'ninh thuan': ['khanh', 'hoa'],
  'dak nong': ['lam', 'dong'],
  'binh thuan': ['lam', 'dong'],
  'yen bai': ['lao', 'cai'],
  'ha nam': ['ninh', 'binh'],
  'nam dinh': ['ninh', 'binh'],
  'vinh phuc': ['phu', 'tho'],
  'hoa binh': ['phu', 'tho'],
  'kon tum': ['quang', 'ngai'],
  'quang binh': ['quang', 'tri'],
  'quang nam': ['da', 'nang'],
  'long an': ['tay', 'ninh'],
  'bac kan': ['thai', 'nguyen'],
  'ha giang': ['tuyen', 'quang'],
  'hai duong': ['hai', 'phong'],
  'soc trang': ['can', 'tho'],
  'hau giang': ['can', 'tho'],
  'ben tre': ['vinh', 'long'],
  'tra vinh': ['vinh', 'long'],
  'binh duong': ['ho', 'chi', 'minh'],
  'ba ria vung tau': ['ho', 'chi', 'minh'],
  'ba ria - vung tau': ['ho', 'chi', 'minh'],
  'vung tau': ['ho', 'chi', 'minh'],
};

/** Đổi mã/cụm tỉnh cũ → tỉnh mới; chỉ gọi trên token tỉnh (không đụng tên xã). */
function resolveProvinceTokens(tokens: readonly string[]): string[] {
  if (tokens.length === 0) return [];
  if (tokens.length === 1) {
    const short = SHORT_PROVINCE_CODES[tokens[0]!];
    if (short) return [...short];
  }
  const bare = tokens.join(' ');
  const mapped = LEGACY_PROVINCE_BARE[bare];
  return mapped ? [...mapped] : [...tokens];
}

/** Số gợi ý tối đa; ưu tiên đủ (exact + tên dài hơn chứa query). */
const LIMIT = 20;
/** Giữ chỗ cho xã/phường dài hơn khi query là tiền tố (vd «long thành» → «long thành bắc»). */
const EXPANSION_RESERVE = 8;

let cachedRows: readonly AddressSelectRow[] | null = null;
let cachedMapping: Readonly<Record<string, string>> | null = null;
let cachedEntries: Entry[] | null = null;
let cachedPlaceSplits: ReadonlyMap<string, readonly string[]> | null = null;

/** Bỏ gạch ngang và dấu nháy để «Cam Ly - Đà Lạt» khớp «Cam Ly-Đà Lạt». */
function loose(value: string): string {
  return foldAddressText(value)
    .replace(/[-–—'’']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripWard(text: string): string {
  return text.replace(/^(?:phuong|xa|thi tran|thi xa)\s+/, '').trim();
}

function stripDistrict(text: string): string {
  return text.replace(/^(?:huyen|quan|thi xa|thanh pho|thi tran)\s+/, '').trim();
}

function stripProvince(text: string): string {
  return text.replace(/^(?:tinh|thanh pho|tp)\s+/, '').trim();
}

function wordTokens(text: string): string[] {
  return text
    .split(' ')
    .map((token) => token.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, ''))
    .filter((token) => token.length > 0);
}

function displayName(value: string): string {
  return value.replace(/\p{L}+/gu, (word) => word.charAt(0).toLocaleUpperCase('vi') + word.slice(1));
}

/**
 * Tách khóa cũ theo chữ «tỉnh / huyện / quận», không cắt mọi dấu gạch.
 * «Phan Rang-Tháp Chàm» và «Bà Rịa - Vũng Tàu» vẫn nằm trong một cấp.
 */
function splitOldKey(key: string): { ward: string; district: string; province: string } | null {
  const raw = key.trim();
  const lower = raw.toLowerCase();
  const provAt = Math.max(lower.lastIndexOf('-tỉnh '), lower.lastIndexOf('-thành phố '));
  if (provAt < 1) return null;
  const province = raw.slice(provAt + 1).trim();
  const head = raw.slice(0, provAt);
  const headLower = head.toLowerCase();
  const distAt = Math.max(
    headLower.lastIndexOf('-huyện '),
    headLower.lastIndexOf('-quận '),
    headLower.lastIndexOf('-thị xã '),
    headLower.lastIndexOf('-thành phố '),
    headLower.lastIndexOf('-thị trấn '),
  );
  if (distAt < 1) return null;
  const district = head.slice(distAt + 1).trim();
  const ward = head.slice(0, distAt).trim();
  if (!ward || !district || !province) return null;
  return { ward, district, province };
}

function splitNewValue(value: string): { ward: string; province: string } | null {
  const raw = value.trim();
  const lower = raw.toLowerCase();
  const at = Math.max(lower.lastIndexOf('-tỉnh '), lower.lastIndexOf('-thành phố '));
  if (at < 1) return null;
  const ward = raw.slice(0, at).trim();
  const province = raw.slice(at + 1).trim();
  if (!ward || !province) return null;
  return { ward, province };
}

function buildWardLookup(rows: readonly AddressSelectRow[]): Map<string, { provinceCode: string; wardCode: string } | 'ambiguous'> {
  const lookup = new Map<string, { provinceCode: string; wardCode: string } | 'ambiguous'>();
  for (const [provinceCode, provinceName, wards] of rows) {
    const provinceBare = stripProvince(loose(provinceName));
    for (const [wardCode, wardName] of wards) {
      const key = `${stripWard(loose(wardName))}|${provinceBare}`;
      const hit = { provinceCode, wardCode };
      const prev = lookup.get(key);
      if (!prev) lookup.set(key, hit);
      else if (prev !== 'ambiguous' && (prev.provinceCode !== hit.provinceCode || prev.wardCode !== hit.wardCode)) {
        lookup.set(key, 'ambiguous');
      }
    }
  }
  return lookup;
}

function entriesFrom(rows: readonly AddressSelectRow[], mapping: Readonly<Record<string, string>>): Entry[] {
  const lookup = buildWardLookup(rows);
  const entries: Entry[] = [];
  const seenCurrent = new Set<string>();

  for (const [provinceCode, provinceName, wards] of rows) {
    const provinceTokens = wordTokens(stripProvince(loose(provinceName)));
    for (const [wardCode, wardName] of wards) {
      const id = `${provinceCode}:${wardCode}`;
      if (seenCurrent.has(id)) continue;
      seenCurrent.add(id);
      entries.push({
        kind: 'current',
        wardTokens: wordTokens(stripWard(loose(wardName))),
        districtTokens: [],
        provinceTokens,
        altProvinceTokens: [],
        oldText: '',
        newText: `${wardName} · ${provinceName}`,
        provinceCode,
        wardCode,
      });
    }
  }

  for (const [key, value] of Object.entries(mapping)) {
    const oldParts = splitOldKey(key);
    const next = splitNewValue(value);
    if (!oldParts || !next) continue;
    const resolved = lookup.get(`${stripWard(loose(next.ward))}|${stripProvince(loose(next.province))}`);
    if (!resolved || resolved === 'ambiguous') continue;
    const oldProvinceTokens = wordTokens(stripProvince(loose(oldParts.province)));
    const newProvinceTokens = wordTokens(stripProvince(loose(next.province)));
    const sameProvince =
      oldProvinceTokens.length === newProvinceTokens.length &&
      oldProvinceTokens.every((token, index) => token === newProvinceTokens[index]);
    entries.push({
      kind: 'old',
      wardTokens: wordTokens(stripWard(loose(oldParts.ward))),
      districtTokens: wordTokens(stripDistrict(loose(oldParts.district))),
      provinceTokens: oldProvinceTokens,
      altProvinceTokens: sameProvince ? [] : newProvinceTokens,
      oldText: `${displayName(oldParts.ward)} · ${displayName(oldParts.district)} · ${displayName(oldParts.province)}`,
      newText: `${next.ward} · ${next.province}`,
      provinceCode: resolved.provinceCode,
      wardCode: resolved.wardCode,
    });
  }

  return entries;
}

function indexEntries(rows: readonly AddressSelectRow[], mapping: Readonly<Record<string, string>>): Entry[] {
  if (cachedEntries && cachedRows === rows && cachedMapping === mapping) return cachedEntries;
  cachedRows = rows;
  cachedMapping = mapping;
  cachedEntries = entriesFrom(rows, mapping);
  cachedPlaceSplits = buildPlaceCompactSplits(cachedEntries);
  return cachedEntries;
}

export function legacyCoverage(
  rows: readonly AddressSelectRow[],
  mapping: Readonly<Record<string, string>>,
): { old: number; current: number } {
  const entries = indexEntries(rows, mapping);
  let old = 0;
  let current = 0;
  for (const entry of entries) {
    if (entry.kind === 'old') old += 1;
    else current += 1;
  }
  return { old, current };
}

type PreparedQuery = {
  tokens: string[];
  line: string;
  provinceBares: ReadonlySet<string>;
};

/** «đắklắk» → dak+lak; «dakla» (cắt 1–2 ký tự) nếu chỉ khớp một tỉnh. */
function buildProvinceCompactAliases(provinceBares: ReadonlySet<string>): Map<string, readonly string[]> {
  const map = new Map<string, readonly string[]>();
  const prefixes = new Map<string, readonly string[] | null>();
  for (const bare of provinceBares) {
    const parts = wordTokens(bare);
    if (parts.length < 2) continue;
    const compact = parts.join('');
    if (compact.length < 4) continue;
    if (ALIAS_TOKENS[compact] || map.has(compact)) continue;
    map.set(compact, parts);
    for (let cut = 1; cut <= 2; cut += 1) {
      if (compact.length - cut < 5) continue;
      const prefix = compact.slice(0, compact.length - cut);
      if (ALIAS_TOKENS[prefix] || map.has(prefix)) continue;
      prefixes.set(prefix, prefixes.has(prefix) ? null : parts);
    }
  }
  for (const [prefix, parts] of prefixes) {
    if (parts) map.set(prefix, parts);
  }
  return map;
}

/**
 * Bong bóng chat cắt đuôi tỉnh: «đắk lạ» / «đắk lắ» → dak lak
 * khi đúng một tỉnh có cùng số từ và từ cuối là tiền tố (≥ 2 ký tự).
 */
function repairTruncatedProvince(tokens: readonly string[], provinceBares: ReadonlySet<string>): string[] {
  const out = [...tokens];
  let best: { start: number; parts: string[] } | null = null;
  for (const bare of provinceBares) {
    const parts = wordTokens(bare);
    if (parts.length < 2 || parts.length > out.length) continue;
    const start = out.length - parts.length;
    let ok = true;
    let truncated = false;
    for (let i = 0; i < parts.length; i += 1) {
      const query = out[start + i]!;
      const part = parts[i]!;
      if (query === part) continue;
      if (i === parts.length - 1 && part.startsWith(query) && query.length >= 2 && query.length < part.length) {
        truncated = true;
        continue;
      }
      ok = false;
      break;
    }
    if (!ok || !truncated) continue;
    if (best) return [...tokens];
    best = { start, parts };
  }
  if (!best) return out;
  return [...out.slice(0, best.start), ...best.parts];
}

/** «pongdrang» → pong+drang, «krongbuk» → krong+buk khi cụm dính đúng một cách tách. */
function buildPlaceCompactSplits(entries: readonly Entry[]): Map<string, readonly string[]> {
  const seen = new Map<string, readonly string[] | null>();
  const add = (parts: readonly string[]) => {
    if (parts.length < 2 || parts.length > 3) return;
    const compact = parts.join('');
    if (ALIAS_TOKENS[compact]) return;
    // Cao nguyên ea/cu/krong: «eana» (4 ký tự) vẫn tách; chỗ khác giữ sàn 6.
    const highland = parts[0] === 'ea' || parts[0] === 'cu' || parts[0] === 'krong';
    if (compact.length < (highland ? 4 : 6)) return;
    const prev = seen.get(compact);
    if (prev === undefined) seen.set(compact, parts);
    else if (prev && prev.join(' ') !== parts.join(' ')) seen.set(compact, null);
  };
  for (const entry of entries) {
    add(entry.wardTokens);
    add(entry.districtTokens);
  }
  const out = new Map<string, readonly string[]>();
  for (const [compact, parts] of seen) {
    if (parts) out.set(compact, parts);
  }
  return out;
}

function expandAlias(
  token: string,
  provinceCompacts?: ReadonlyMap<string, readonly string[]>,
  placeSplits?: ReadonlyMap<string, readonly string[]>,
): readonly string[] {
  if (ALIAS_TOKENS[token]) return ALIAS_TOKENS[token];
  const fromProvince = provinceCompacts?.get(token);
  if (fromProvince) return fromProvince;
  const fromPlace = placeSplits?.get(token);
  if (fromPlace) return fromPlace;
  // Typo thiếu/thừa 1 ký tự trên tên dính: «pongdran» → pong+drang.
  // Chỉ insert/delete (|len| lệch 1) — không thay thế cùng dài (tránh nguyen ≈ ngayen).
  if (placeSplits && token.length >= 6) {
    let best: { parts: readonly string[]; cost: number } | null = null;
    let ambiguous = false;
    for (const [compact, parts] of placeSplits) {
      if (Math.abs(token.length - compact.length) !== 1) continue;
      const cost = tokenMatchCost(token, compact);
      if (cost !== 1) continue;
      if (!best || cost < best.cost) {
        best = { parts, cost };
        ambiguous = false;
      } else if (parts.join(' ') !== best.parts.join(' ')) {
        ambiguous = true;
      }
    }
    if (best && !ambiguous) return best.parts;
  }
  return [token];
}

/** Trừ điểm mỗi bước edit khi khớp soft — exact luôn thắng. */
const FUZZY_COST_PER_EDIT = 40;

function maxAllowedTokenDistance(leftLen: number, rightLen: number): number {
  const maxLen = Math.max(leftLen, rightLen);
  const delta = Math.abs(leftLen - rightLen);
  if (maxLen >= 8 && delta <= 2) return 2;
  if (maxLen >= 5 && delta <= 1) return 1;
  return 0;
}

/** Levenshtein có trần; trả -1 nếu chắc chắn vượt maxDist. */
function tokenEditDistance(a: string, b: string, maxDist: number): number {
  if (a === b) return 0;
  if (maxDist <= 0) return -1;
  const aLen = a.length;
  const bLen = b.length;
  if (Math.abs(aLen - bLen) > maxDist) return -1;
  if (!aLen) return bLen <= maxDist ? bLen : -1;
  if (!bLen) return aLen <= maxDist ? aLen : -1;

  let prev = Array.from({ length: bLen + 1 }, (_, j) => j);
  let curr = Array.from({ length: bLen + 1 }, () => 0);
  for (let i = 1; i <= aLen; i += 1) {
    curr[0] = i;
    let rowMin = curr[0]!;
    const aCh = a[i - 1]!;
    for (let j = 1; j <= bLen; j += 1) {
      const cost = aCh === b[j - 1] ? 0 : 1;
      const value = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost);
      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > maxDist) return -1;
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  const dist = prev[bLen]!;
  return dist <= maxDist ? dist : -1;
}

/**
 * 0 = exact / SOFT_TOKEN_EQ; 1–2 = soft typo; Infinity = không khớp.
 * Token ngắn (<5) không soft; cùng ký tự đầu khi soft.
 */
function tokenMatchCost(left: string, right: string): number {
  if (left === right) return 0;
  const soft = SOFT_TOKEN_EQ[left];
  if (soft?.includes(right)) return 0;
  if (!left || !right || left[0] !== right[0]) return Number.POSITIVE_INFINITY;
  const allowed = maxAllowedTokenDistance(left.length, right.length);
  if (allowed === 0) return Number.POSITIVE_INFINITY;
  const dist = tokenEditDistance(left, right, allowed);
  if (dist < 0) return Number.POSITIVE_INFINITY;
  return dist;
}

function tokensEqual(left: string, right: string): boolean {
  return Number.isFinite(tokenMatchCost(left, right));
}

function tokensIncludeCost(hay: readonly string[], needle: string): number {
  let best = Number.POSITIVE_INFINITY;
  for (const token of hay) {
    const cost = tokenMatchCost(token, needle);
    if (cost < best) best = cost;
  }
  return best;
}

function tokensInclude(hay: readonly string[], needle: string): boolean {
  return Number.isFinite(tokensIncludeCost(hay, needle));
}

/**
 * Sửa typo nhãn hành chính hay gặp trong chat (tình→tỉnh, huyên→huyện…).
 * Chỉ khi đứng như từ riêng trước tên chỗ — tránh đụng tên đường hiếm.
 */
const ASCII_ADMIN_LABELS: Readonly<Record<string, string>> = {
  xa: 'xã',
  phuong: 'phường',
  quan: 'quận',
  huyen: 'huyện',
  tinh: 'tỉnh',
  'thanh pho': 'thành phố',
  'thi tran': 'thị trấn',
};

/**
 * Sửa typo/không dấu của nhãn hành chính.
 * - tình→tỉnh (sai dấu, mọi vị trí từ riêng)
 * - xa/phuong/quan/huyen/tinh không dấu: đầu câu hoặc sau phẩy / giữa các cấp
 */
function repairAdminLabelTypos(text: string): string {
  let out = String(text || '');
  out = out.replace(/(^|[^\p{L}0-9])(?:tình|tỉnhh|tinhh)(?=$|[^\p{L}0-9])/giu, '$1tỉnh');
  out = out.replace(/(^|[^\p{L}0-9])(?:huyên|huyểnn|huyeen)(?=$|[^\p{L}0-9])/giu, '$1huyện');
  out = out.replace(/(^|[^\p{L}0-9])(?:quạn|quaận|quaan)(?=$|[^\p{L}0-9])/giu, '$1quận');
  out = out.replace(/(^|[^\p{L}0-9])(?:phưởng|phuờng|phuongg)(?=$|[^\p{L}0-9])/giu, '$1phường');
  out = out.replace(/(^|[^\p{L}0-9])(?:thị\s*trân|thitrấn)(?=$|[^\p{L}0-9])/giu, '$1thị trấn');
  out = out.replace(/(^|[^\p{L}0-9])(?:thành\s*phô)(?=$|[^\p{L}0-9])/giu, '$1thành phố');
  // Không dấu đứng đầu cụm hoặc giữa các cấp: «xa trang viet huyen me linh».
  out = out.replace(
    /(^|[,;\n]\s*|\s+)(xa|phuong|quan|huyen|tinh|thanh\s+pho|thi\s+tran)\b(?=\s+\p{L})/giu,
    (full, pre: string, label: string) => {
      const key = label.toLowerCase().replace(/\s+/g, ' ');
      const fixed = ASCII_ADMIN_LABELS[key];
      return fixed ? `${pre}${fixed}` : full;
    },
  );
  return out;
}

/**
 * p5 / P.5 / ph 14 → Phường N; Q8 / q.8 → Quận N.
 * P.Tân / Q.Tân / X.Tráng / H.Mê / TT. / TX. / TP. — mở nhãn đầy đủ trước khi đổi dấu chấm thành phẩy.
 * Quận 1–12 mà chưa có tỉnh → thêm TP.HCM (quận số hầu hết thuộc HCM).
 */
function expandWardDistrictShortcuts(text: string): string {
  let out = String(text || '');
  // Không mở khi dính chữ liền trước (tránh «ấp» + «p5» kiểu biên ASCII \b).
  out = out.replace(/(^|[^0-9\p{L}])(?:q|quận)\.?\s*(\d{1,2})(?=$|[^0-9])/giu, '$1Quận $2');
  out = out.replace(/(^|[^0-9\p{L}])(?:p|ph|phường)\.?\s*(\d{1,2})(?=$|[^0-9])/giu, '$1Phường $2');
  // P.Tân / X.tráng / H.mê / … — bắt buộc dấu . hoặc / (tránh nuốt «pơngdran», chữ đơn «h»).
  out = out.replace(/(^|[^0-9\p{L}])(?:p|ph)[./]\s*(?=\p{L})/giu, '$1Phường ');
  out = out.replace(/(^|[^0-9\p{L}])q[./]\s*(?=\p{L})/giu, '$1Quận ');
  out = out.replace(/(^|[^0-9\p{L}])x[./]\s*(?=\p{L})/giu, '$1Xã ');
  out = out.replace(/(^|[^0-9\p{L}])h[./]\s*(?=\p{L})/giu, '$1Huyện ');
  out = out.replace(/(^|[^0-9\p{L}])tt[./]\s*(?=\p{L})/giu, '$1Thị trấn ');
  out = out.replace(/(^|[^0-9\p{L}])tx[./]\s*(?=\p{L})/giu, '$1Thị xã ');
  out = out.replace(/(^|[^0-9\p{L}])tp[./]\s*(?=\p{L})/giu, '$1Thành phố ');
  const folded = loose(out);
  const hasNumberedDistrict = /\bquan\s+(?:[1-9]|1[0-2])\b/.test(folded);
  const hasProvince =
    /\b(?:tinh|thanh pho|tp|tpct|hcm|tphcm|sai gon|sg|ho chi minh|ha noi|da nang|hai phong|can tho|hue)\b/.test(
      folded,
    ) || /\b(?:tỉnh|thành phố)\b/i.test(out);
  if (hasNumberedDistrict && !hasProvince) {
    out = `${out.replace(/[,\s]+$/g, '')}, Thành phố Hồ Chí Minh`;
  }
  return out;
}

/** SĐT VN trong chat: 0944887829 / 0944.887.829 / 0944 887 829. */
const CHAT_PHONE_RE = /(?:\+?84|0)(?:[.\s-]?\d){8,10}/;
function stripChatPhones(text: string): string {
  return text.replace(/(?:^|[\s,;:\-])(?:\+?84|0)(?:[.\s-]?\d){8,10}(?=[\s,;:\-|]|$)/g, ' ');
}

/** Chuẩn hóa tin chat: bỏ SĐT/tên đầu, đổi «A - B - C» thành dấu phẩy, tách ghi chú (...). */
function normalizeChatAddressQuery(raw: string): { text: string; notes: string[] } {
  const source = String(raw || '').replace(/\u00a0/g, ' ');
  const chatMeta = CHAT_PHONE_RE.test(source) || source.includes('|');
  let text = source;
  const notes: string[] = [];
  text = text.replace(/\(([^)]{2,120})\)/g, (_, note: string) => {
    notes.push(note.trim());
    return ', ';
  });
  if (text.includes('|')) text = text.slice(text.lastIndexOf('|') + 1);
  text = stripChatPhones(text);
  // Chỉ bỏ họ tên đầu khi tin có SĐT hoặc dấu | — tránh nuốt «xã Tân…,».
  if (chatMeta) {
    text = text.replace(
      /^(?!.*(?:phuong|xa|huyen|quan|tinh|thanh pho|tp|thi tran|thi xa)\b)\p{L}+(?:\s+\p{L}+){0,3}\s*,\s*/iu,
      '',
    );
  }
  text = text.replace(/\s*[-–—]\s*/g, ', ');
  text = stripChatPhones(text);
  text = repairAdminLabelTypos(text);
  // Mở P./Q. trước khi «Âu Cơ .P.Tân» bị tách thành «P, Tân».
  text = expandWardDistrictShortcuts(text);
  // «Sơn.Ngũ Lão» / «Lão . Thuỷ» → phẩy; không đụng số nhà (12.5) hay P.5 đã mở.
  text = text.replace(/(?<=\p{L})\s*\.\s*(?=\p{L})/gu, ', ');
  // «Móng Cái 1. Quảng Ninh» — dấu chấm sau số phường/xã.
  text = text.replace(/(?<=\d)\s*\.\s*(?=\p{L})/gu, ', ');
  text = text
    .replace(/^(?:đc|dc|địa\s*chỉ|dia\s*chi|ở)\s*[:：-]?\s*/i, '')
    // Nhãn SĐT còn sót: «… tphcm đt» / «… dt» — không dùng \b (đ không thuộc \w).
    .replace(/(^|[^\p{L}0-9])(?:đt|dt|sđt|sdt)(?=$|[^\p{L}0-9])/giu, '$1')
    // «tinh long an cũ» — bỏ «cũ» (địa giới cũ), không đưa vào token.
    .replace(/(^|[^\p{L}0-9])(?:cũ|cu)(?=$|[^\p{L}0-9])/giu, '$1')
    .replace(/[|]+/g, ' ')
    .replace(/\s+/g, ' ')
    // Ký tự đơn cuối kiểu «Hải Phòng b» thường là nhiễu chat.
    .replace(/\s+\p{L}\s*$/u, '')
    .replace(/^[,.\s]+|[,.\s]+$/g, '')
    .trim();
  return { text, notes };
}

/** Piece sau còn tỉnh/huyện/xã → «dương tơ» phía trước nhiều khả năng là tên xã, không phải đường. */
function laterPiecesSuggestAdmin(
  pieces: readonly string[],
  fromIndex: number,
  provinceBares: ReadonlySet<string>,
  expand: (token: string) => readonly string[] = (token) => [token],
): boolean {
  for (let index = fromIndex + 1; index < pieces.length; index += 1) {
    const folded = loose(pieces[index] || '');
    if (!folded || /^\d/.test(folded)) continue;
    if (provinceBares.has(stripProvince(folded))) return true;
    if (/^(?:tinh|thanh pho|tp|huyen|quan|thi xa|phuong|xa|thi tran)\b/.test(folded)) return true;
    // Expand alias dính chữ: «phuquoc»/«kiengiang» → 2+ token (đảo / tỉnh cũ đã sáp nhập).
    const toks = wordTokens(folded).flatMap((token) => [...expand(token)]);
    const bare = toks.join(' ');
    if (provinceBares.has(stripProvince(bare))) return true;
    if (
      toks.length >= 2 &&
      toks.length <= 4 &&
      !/^(?:ms|mr|mrs|miss|chi|anh|em|co|chu|bac)\b/.test(folded)
    ) {
      return true;
    }
  }
  return false;
}

function prepareQuery(
  raw: string,
  provinceBares: ReadonlySet<string>,
  placeSplits?: ReadonlyMap<string, readonly string[]>,
): PreparedQuery {
  const provinceCompacts = buildProvinceCompactAliases(provinceBares);
  const expand = (token: string) => expandAlias(token, provinceCompacts, placeSplits);
  const normalized = normalizeChatAddressQuery(raw);
  const marked = normalized.text.replace(/\s+(?=(?:xã|phường|thị trấn|huyện|quận|thị xã|thành phố|tỉnh)\s+)/giu, ', ');
  const pieces = marked
    .split(/[,;\n]+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
  const wardTokens: string[] = [];
  const looseTokens: string[] = [];
  const districtTokens: string[] = [];
  const provinceTokens: string[] = [];
  const street: string[] = [...normalized.notes];

  const pushProvinceOrLoose = (tokens: string[], labeledProvince: boolean) => {
    const resolved = resolveProvinceTokens(tokens);
    const bare = resolved.join(' ');
    // D6: «hưng yên» vừa là tỉnh vừa là xã cũ — khi còn piece khác, để loose để khớp liền mạch.
    if (provinceBares.has(bare) && (labeledProvince || pieces.length === 1)) {
      provinceTokens.push(...resolved);
    } else if (
      LEGACY_PROVINCE_BARE[tokens.join(' ')] ||
      (tokens.length === 1 && SHORT_PROVINCE_CODES[tokens[0]!])
    ) {
      // «tỉnh Thái Bình» / «tb» / «bd» → tỉnh mới dù không còn tên cũ trong provinceBares.
      provinceTokens.push(...resolved);
    } else {
      looseTokens.push(...resolved);
    }
  };

  const cleanStreetPiece = (value: string) =>
    value.replace(/^(?:đc|dc|địa\s*chỉ|dia\s*chi)\s*[:：-]?\s*/i, '').trim() || value;

  // «923A, Âu Cơ, Phường Tân Sơn Nhì…» — cụm trước nhãn xã/huyện là số nhà/đường.
  // Không lấy «tỉnh/thành phố» làm mốc: tránh nuốt «… xuân thới sơn hóc môn, thành phố HCM».
  const firstAdminAt = pieces.findIndex((piece) =>
    /^(?:phuong|xa|thi tran|huyen|quan|thi xa)\b/.test(loose(piece)),
  );
  for (let pieceIndex = 0; pieceIndex < pieces.length; pieceIndex += 1) {
    const piece = pieces[pieceIndex]!;
    const folded = loose(piece);
    if (!folded) continue;
    const pieceTokens = wordTokens(folded);
    const hasAdminLabel = /\b(?:phuong|xa|thi tran|huyen|quan|thi xa|tinh|thanh pho|tp)\b/.test(folded);
    // Chỉ nhãn đứng đầu cụm — tránh «nghe tinh» (đường) bị coi là có «tỉnh».
    const hasLeadingAdmin = /^(?:phuong|xa|thi tran|huyen|quan|thi xa|tinh|thanh pho|tp)\b/.test(folded);
    const hasHamlet = /\b(?:thon|xom|ap)\b/.test(folded);
    const startsStreet = /^(?:xom|thon|ap|to|khu|so|duong|pho|ngo|hem|ke|gan|nha|dc|dia chi)\b/.test(folded);

    if (firstAdminAt >= 0 && pieceIndex < firstAdminAt && !hasLeadingAdmin) {
      street.push(cleanStreetPiece(piece));
      continue;
    }

    // «38/27a bình trị đông bình tân tphcm» — không nuốt cả câu vì bắt đầu bằng số.
    if (/^\d/.test(folded)) {
      if (pieceTokens.length <= 4) {
        street.push(cleanStreetPiece(piece));
        continue;
      }
      const peeled = peelLeadingStreetTokens(pieceTokens.flatMap(expand));
      if (peeled.rest.length < 2) {
        street.push(cleanStreetPiece(piece));
        continue;
      }
      const rawWords = piece.trim().split(/\s+/).filter(Boolean);
      street.push(rawWords.slice(0, peeled.street.length).join(' ') || peeled.street.join(' '));
      pushProvinceOrLoose([...peeled.rest], false);
      continue;
    }

    // C1/C5: cụm ngắn số nhà. C2: cụm dài có ấp + tên chỗ sau → peel, không nuốt cả câu.
    // «đc nhà văn hoá thôn còn pheo» (không nhãn xã/tỉnh trong piece) → cả piece là street.
    // «dương tơ» (xã) ≠ «đường …»: chỉ nuốt street khi ghi rõ «đường/phố» hoặc không có tỉnh/huyện sau.
    if ((startsStreet || hasHamlet) && !hasAdminLabel) {
      const explicitStreetLabel = /^(?:đường|phố)\b/i.test(piece.trim());
      const maybeWardNamedDuongPho =
        !explicitStreetLabel &&
        /^(?:duong|pho)\b/.test(folded) &&
        pieceTokens.length >= 2 &&
        pieceTokens.length <= 3 &&
        laterPiecesSuggestAdmin(pieces, pieceIndex, provinceBares, expand);
      if (maybeWardNamedDuongPho) {
        pushProvinceOrLoose(pieceTokens.flatMap(expand), false);
        continue;
      }
      if (pieceTokens.length <= 4) {
        street.push(cleanStreetPiece(piece));
        continue;
      }
      const peeled = peelLeadingStreetTokens(pieceTokens.flatMap(expand));
      if (peeled.rest.length < 2) {
        street.push(cleanStreetPiece(piece));
        continue;
      }
      const rawWords = piece.trim().split(/\s+/).filter(Boolean);
      street.push(rawWords.slice(0, peeled.street.length).join(' ') || peeled.street.join(' '));
      pushProvinceOrLoose([...peeled.rest], false);
      continue;
    }

    if ((startsStreet || hasHamlet) && hasAdminLabel && pieceTokens.length <= 4) {
      street.push(cleanStreetPiece(piece));
      continue;
    }

    if (/^(?:phuong|xa|thi tran)\b/.test(folded)) {
      wardTokens.push(...wordTokens(stripWard(folded)).flatMap(expand));
      continue;
    }
    if (/^(?:huyen|quan|thi xa)\b/.test(folded)) {
      districtTokens.push(...wordTokens(stripDistrict(folded)).flatMap(expand));
      continue;
    }
    if (/^tinh\b/.test(folded)) {
      provinceTokens.push(
        ...resolveProvinceTokens(wordTokens(stripProvince(folded)).flatMap(expand)),
      );
      continue;
    }
    if (/^(?:thanh pho|tp)\b/.test(folded)) {
      const bare = stripProvince(folded);
      const tokens = resolveProvinceTokens(wordTokens(bare).flatMap(expand));
      const resolvedBare = tokens.join(' ');
      if (provinceBares.has(resolvedBare) || provinceBares.has(bare) || LEGACY_PROVINCE_BARE[bare]) {
        provinceTokens.push(...tokens);
      } else {
        districtTokens.push(...tokens);
      }
      continue;
    }
    const bare = stripProvince(stripDistrict(stripWard(folded)));
    let tokens = wordTokens(bare).flatMap(expand);
    if (pieceTokens.length >= 5) {
      const peeled = peelLeadingStreetTokens(tokens);
      if (peeled.street.length > 0 && peeled.rest.length >= 2) {
        const rawWords = piece.trim().split(/\s+/).filter(Boolean);
        street.push(rawWords.slice(0, peeled.street.length).join(' ') || peeled.street.join(' '));
        tokens = [...peeled.rest];
      }
    }
    pushProvinceOrLoose(tokens, false);
  }

  return {
    tokens: repairTruncatedProvince(
      [...wardTokens, ...looseTokens, ...districtTokens, ...provinceTokens],
      provinceBares,
    ),
    line: street.join(', '),
    provinceBares,
  };
}

/** Gỡ token kiểu ấp/số nhà ở đầu cụm dài, giữ lại xã–huyện–tỉnh. */
function peelLeadingStreetTokens(tokens: readonly string[]): { street: string[]; rest: string[] } {
  const street: string[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index]!;
    if (isStreetToken(token) || /^(?:ap|thon|xom|to|khu|lo|hem|ngo|duong|pho|so)$/.test(token)) {
      street.push(token);
      index += 1;
      continue;
    }
    if (/^\d/.test(token) && street.length > 0) {
      street.push(token);
      index += 1;
      continue;
    }
    break;
  }
  if (index === 0) return { street: [], rest: [...tokens] };
  return { street, rest: tokens.slice(index) };
}

function indexOfSlice(
  hay: readonly string[],
  needle: readonly string[],
): { at: number; cost: number } | null {
  if (needle.length === 0 || needle.length > hay.length) return null;
  let best: { at: number; cost: number } | null = null;
  for (let index = 0; index <= hay.length - needle.length; index += 1) {
    let cost = 0;
    let ok = true;
    for (let offset = 0; offset < needle.length; offset += 1) {
      const step = tokenMatchCost(hay[index + offset]!, needle[offset]!);
      if (!Number.isFinite(step)) {
        ok = false;
        break;
      }
      cost += step;
    }
    if (!ok) continue;
    if (!best || cost < best.cost) best = { at: index, cost };
    if (cost === 0) break;
  }
  return best;
}

function isStreetToken(token: string): boolean {
  if (!token || token.length <= 1 || /^\d/.test(token)) return true;
  // Không gồm «chi» — tránh nuốt tiền tố Chí Thạnh; «địa chỉ» đã strip ở normalize.
  return /^(?:dc|dia|nha|van|hoa|thon|xom|ap|to|khu|so|duong|pho|ngo|hem|ke|gan|con|pheo|lo)$/.test(token);
}

/** Token chỉ là nhãn hành chính còn sót (xa/quan/…) — không phải tên chỗ. */
function isAdminLabelToken(token: string): boolean {
  return /^(?:xa|phuong|quan|huyen|tinh|tp|thi|tran|thanh|pho)$/.test(token);
}

/**
 * Bỏ nhiễu mã tỉnh ở cuối — chỉ khi câu đã có đủ huyện (tránh nới khớp xã đơn):
 * - «đm» typo «đn»; mã ngắn không thuộc cover
 * - cụm mở nhầm (đn→đà nẵng) trong khi địa chỉ thuộc Đồng Nai
 */
function stripTrailingProvinceNoise(
  placeRest: readonly string[],
  cover: readonly string[],
  district: readonly string[],
): string[] {
  // Thiếu huyện trong câu → không bỏ token (giữ chặt như cũ).
  if (!district.length || !district.every((token) => tokensInclude(placeRest, token))) {
    return placeRest.slice();
  }
  let out = placeRest.slice();
  for (const parts of Object.values(SHORT_PROVINCE_CODES)) {
    if (parts.length === 0 || parts.length > out.length) continue;
    const slice = out.slice(out.length - parts.length);
    if (!slice.every((token, index) => tokensEqual(token, parts[index]!))) continue;
    if (parts.every((token) => tokensInclude(cover, token))) continue;
    out = out.slice(0, out.length - parts.length);
    break;
  }
  while (out.length > 0) {
    const last = out[out.length - 1]!;
    if (last.length > 3 || !/^[a-z]{1,3}$/.test(last)) break;
    if (tokensInclude(cover, last)) break;
    out.pop();
  }
  return out;
}

function restCovered(rest: readonly string[], district: readonly string[], province: readonly string[]): boolean {
  if (rest.length === 0) return true;
  const cover = [...district, ...province];
  // Cho phép số nhà/đường còn lại; chỉ bắt buộc đúng huyện/tỉnh nếu chúng xuất hiện trong câu.
  const provinceFully =
    province.length > 0 && province.every((token) => tokensInclude(rest, token));
  if (province.length > 0) {
    const provinceHit = province.some((token) => tokensInclude(rest, token));
    if (provinceHit && !provinceFully) return false;
  }
  if (district.length > 0) {
    const districtHit = district.some((token) => tokensInclude(rest, token));
    // Đủ tỉnh mới thì không bắt huyện: tránh «hưng» (Hưng Yên) bị coi là nửa «Đông Hưng»
    // khi Thái Bình đã alias → Hưng Yên và câu không ghi huyện.
    if (districtHit && !district.every((token) => tokensInclude(rest, token)) && !provinceFully) {
      return false;
    }
  }
  if (cover.length === 0) return true;
  // Giữ số (P.5/Q.8); bỏ nhiễu đường + nhãn hành chính còn sót (quan/huyen…).
  const placeRest = rest.filter(
    (token) => (!isStreetToken(token) || /^\d+$/.test(token)) && !isAdminLabelToken(token),
  );
  // «P. Tân Sơn Nhì, Q. Tân Phú» không ghi HCM: phần còn lại chỉ cần ⊆ huyện∪tỉnh.
  if (placeRest.length === 0) return true;
  if (placeRest.every((token) => tokensInclude(cover, token))) return true;
  // Xã+huyện đã đủ; bỏ mã tỉnh typo/sai ở cuối («… xuân lộc đm»).
  const trimmed = stripTrailingProvinceNoise(placeRest, cover, district);
  if (trimmed.length < placeRest.length) {
    if (trimmed.length === 0) return true;
    if (trimmed.every((token) => tokensInclude(cover, token))) return true;
  }
  const sameSet =
    cover.every((token) => tokensInclude(rest, token)) && rest.every((token) => tokensInclude(cover, token));
  return indexOfSlice(cover, rest) !== null || sameSet || cover.every((token) => tokensInclude(rest, token));
}

function entryProvinceSets(entry: Entry): readonly (readonly string[])[] {
  if (entry.altProvinceTokens.length === 0) return [entry.provinceTokens];
  return [entry.provinceTokens, entry.altProvinceTokens];
}

function provinceFullyIn(hay: readonly string[], entry: Entry): boolean {
  return entryProvinceSets(entry).some(
    (province) => province.length > 0 && province.every((token) => tokensInclude(hay, token)),
  );
}

function districtFullyIn(hay: readonly string[], entry: Entry): boolean {
  return (
    entry.districtTokens.length > 0 && entry.districtTokens.every((token) => tokensInclude(hay, token))
  );
}

/** Huyện/quận của bản ghi cũ có được nhắc trong câu không. */
function districtMentionedInQuery(entry: Entry, tokens: readonly string[]): boolean {
  if (entry.districtTokens.length === 0) return true;
  return entry.districtTokens.every((token) => tokensInclude(tokens, token));
}

/** Phần trước tên xã chỉ là tỉnh/nhãn — không phải landmark («bãi bổn …»). */
function beforeIsOnlyProvinceOrAdmin(before: readonly string[], entry: Entry): boolean {
  const place = before.filter((token) => !isStreetToken(token) && !isAdminLabelToken(token));
  if (place.length === 0) return true;
  return entryProvinceSets(entry).some((province) => place.every((token) => tokensInclude(province, token)));
}

/**
 * Trùng tên xã hiện vs cũ (tỉnh sáp nhập / đổi tên):
 * - Có bản hiện khớp exact (≥1000) → bỏ bản cũ không neo huyện (Thanh Xuân HN, Hùng Thắng HP).
 * - Bản hiện chỉ khớp mềm (<1000, thường do thôn/đường đứng trước) + đích khác
 *   → giữ bản cũ đã đổi tên (Bùi Xá · Long Hưng → Nghĩa Trụ), bỏ bản hiện trùng tên.
 */
function resolveSameNameCollisions<T extends { entry: Entry; score: number }>(
  scored: readonly T[],
  tokens: readonly string[],
): T[] {
  const drop = new Set<T>();
  for (const item of scored) {
    if (item.entry.kind !== 'old') continue;
    if (districtMentionedInQuery(item.entry, tokens)) continue;
    const wardKey = item.entry.wardTokens.join(' ');
    const currents = scored.filter(
      (other) =>
        other.entry.kind === 'current' &&
        other.score > 0 &&
        other.entry.wardTokens.join(' ') === wardKey &&
        other.entry.provinceCode === item.entry.provinceCode,
    );
    if (currents.length === 0) continue;
    const exactCurrent = currents.some((other) => other.score >= 1000);
    const differentDest = currents.some((other) => other.entry.wardCode !== item.entry.wardCode);
    if (!exactCurrent && differentDest && item.score >= 700) {
      for (const other of currents) drop.add(other);
      continue;
    }
    drop.add(item);
  }
  return scored.filter((item) => !drop.has(item));
}

function restCoveredForEntry(rest: readonly string[], entry: Entry): boolean {
  return entryProvinceSets(entry).some((province) => restCovered(rest, entry.districtTokens, province));
}

function sumTokenIncludeCosts(hay: readonly string[], needles: readonly string[]): number | null {
  let sum = 0;
  for (const needle of needles) {
    const cost = tokensIncludeCost(hay, needle);
    if (!Number.isFinite(cost)) return null;
    sum += cost;
  }
  return sum;
}

function scoreEntry(entry: Entry, tokens: readonly string[]): number {
  if (entry.wardTokens.length === 0 || tokens.length === 0) return 0;
  const hit = indexOfSlice(tokens, entry.wardTokens);
  let score = 0;
  let rest: string[] = [];
  let fuzzyCost = 0;
  if (hit) {
    const before = tokens.slice(0, hit.at);
    const after = tokens.slice(hit.at + entry.wardTokens.length);
    rest = [...before, ...after];
    fuzzyCost = hit.cost;
    // Landmark trước xã — nhưng «Hà Nội Thanh Xuân» (tỉnh đứng trước) không tính landmark.
    const beforeHasLandmark =
      before.some((token) => !isStreetToken(token)) && !beforeIsOnlyProvinceOrAdmin(before, entry);
    if (beforeHasLandmark) {
      // «bãi bổn hàm ninh phú quốc»: phần TRƯỚC = landmark/đường; phần SAU đủ tỉnh HOẶC huyện/TP
      // (Phú Quốc hay ghi huyện/đảo, không ghi Kiên Giang/An Giang).
      // Không cộng thưởng huyện/tỉnh (giữ < 1000) để không át khớp xã cũ exact.
      if (!provinceFullyIn(after, entry) && !districtFullyIn(after, entry)) return 0;
      if (!restCoveredForEntry(after, entry)) return 0;
      return 850 + entry.wardTokens.length * 10 + (entry.kind === 'old' ? 5 : 0) - fuzzyCost * FUZZY_COST_PER_EDIT;
    }
    // Khớp đủ tên xã trong query.
    score = 1000 + entry.wardTokens.length * 10 + (entry.kind === 'old' ? 5 : 0);
  } else {
    // Query là đoạn liên tiếp trong tên xã dài hơn: «long thành» ⊂ «long thành bắc».
    const wardHit = indexOfSlice(entry.wardTokens, tokens);
    if (!wardHit || entry.wardTokens.length <= tokens.length) return 0;
    const prefix = wardHit.at === 0;
    fuzzyCost = wardHit.cost;
    score = (prefix ? 920 : 860) + tokens.length * 15 + (entry.kind === 'old' ? 5 : 0);
    rest = [];
  }
  if (!restCoveredForEntry(rest, entry)) return 0;
  // Soft tên xã cần tỉnh (hoặc huyện) trong câu — tránh «tan thanh» ≈ «tan thinh».
  if (fuzzyCost > 0) {
    const districtOk =
      entry.districtTokens.length > 0 && sumTokenIncludeCosts(rest, entry.districtTokens) !== null;
    const provinceOk = entryProvinceSets(entry).some(
      (province) => province.length > 0 && sumTokenIncludeCosts(rest, province) !== null,
    );
    if (!districtOk && !provinceOk) return 0;
  }
  if (rest.length > 0 && entry.districtTokens.length > 0) {
    const districtCost = sumTokenIncludeCosts(rest, entry.districtTokens);
    if (districtCost !== null) score += 200 - districtCost * FUZZY_COST_PER_EDIT;
  }
  if (rest.length > 0) {
    let bestProvince = 0;
    for (const province of entryProvinceSets(entry)) {
      if (province.length === 0) continue;
      const provinceCost = sumTokenIncludeCosts(rest, province);
      if (provinceCost === null) continue;
      bestProvince = Math.max(bestProvince, 200 - provinceCost * FUZZY_COST_PER_EDIT);
    }
    score += bestProvince;
  }
  return score - fuzzyCost * FUZZY_COST_PER_EDIT;
}

/**
 * Exact trước; với query ngắn (gõ tên xã) chèn thêm tên dài hơn chứa query.
 * Query dài kiểu đủ huyện/tỉnh: chỉ exact để tránh nhiễu khi auto-điền.
 */
function pickScoredPool(
  scored: { entry: Entry; score: number }[],
  tokenCount: number,
): { entry: Entry; score: number }[] {
  const sorted = [...scored].sort(
    (a, b) =>
      b.score - a.score ||
      a.entry.oldText.localeCompare(b.entry.oldText, 'vi') ||
      a.entry.newText.localeCompare(b.entry.newText, 'vi'),
  );
  const exact = sorted.filter((item) => item.score >= 1000);
  const wantExpansions = tokenCount > 0 && tokenCount <= 3;
  // Cùng mã xã mới chỉ giữ 1 dòng (ưu tiên bản có oldText / điểm cao hơn đã sort).
  const destKey = (item: { entry: Entry }) => `${item.entry.provinceCode}:${item.entry.wardCode}`;

  if (!wantExpansions) {
    const pool = exact.length > 0 ? exact : sorted;
    const out: { entry: Entry; score: number }[] = [];
    const seen = new Set<string>();
    for (const item of pool) {
      const key = destKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= LIMIT) break;
    }
    return out;
  }

  const expansions = sorted.filter((item) => item.score >= 700 && item.score < 1000);
  const out: { entry: Entry; score: number }[] = [];
  const seen = new Set<string>();
  const push = (item: { entry: Entry; score: number }) => {
    const key = destKey(item);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(item);
  };

  const reserve = Math.min(EXPANSION_RESERVE, expansions.length);
  for (const item of exact) {
    if (out.length >= LIMIT - reserve) break;
    push(item);
  }
  for (const item of expansions) {
    if (out.length >= LIMIT) break;
    push(item);
  }
  for (const item of sorted) {
    if (out.length >= LIMIT) break;
    push(item);
  }
  return out;
}

export type LegacySelectTree = {
  provinces: string[];
  /** Tỉnh → danh sách huyện/quận cũ */
  districts: Record<string, string[]>;
  /** `${tỉnh}\t${huyện}` → danh sách xã/phường cũ */
  wards: Record<string, string[]>;
};

function wardBucketKey(province: string, district: string): string {
  return `${province}\t${district}`;
}

/** Cây chọn tay 3 cấp từ file ánh xạ (một lần khi load). */
export function buildLegacySelectTree(mapping: Readonly<Record<string, string>>): LegacySelectTree {
  const provinceNames = new Map<string, string>();
  const districtNames = new Map<string, Map<string, string>>();
  const wardNames = new Map<string, Map<string, string>>();

  for (const key of Object.keys(mapping)) {
    const parts = splitOldKey(key);
    if (!parts) continue;
    const pLoose = loose(parts.province);
    const dLoose = loose(parts.district);
    const wLoose = loose(parts.ward);
    if (!provinceNames.has(pLoose)) provinceNames.set(pLoose, displayName(parts.province));
    let districts = districtNames.get(pLoose);
    if (!districts) {
      districts = new Map();
      districtNames.set(pLoose, districts);
    }
    if (!districts.has(dLoose)) districts.set(dLoose, displayName(parts.district));
    const bucket = wardBucketKey(pLoose, dLoose);
    let wards = wardNames.get(bucket);
    if (!wards) {
      wards = new Map();
      wardNames.set(bucket, wards);
    }
    if (!wards.has(wLoose)) wards.set(wLoose, displayName(parts.ward));
  }

  const provinces = [...provinceNames.values()].sort((a, b) => a.localeCompare(b, 'vi'));
  const districts: Record<string, string[]> = {};
  const wards: Record<string, string[]> = {};
  for (const [pLoose, pName] of provinceNames) {
    const distMap = districtNames.get(pLoose);
    districts[pName] = distMap
      ? [...distMap.values()].sort((a, b) => a.localeCompare(b, 'vi'))
      : [];
    if (!distMap) continue;
    for (const [dLoose, dName] of distMap) {
      const wMap = wardNames.get(wardBucketKey(pLoose, dLoose));
      wards[wardBucketKey(pName, dName)] = wMap
        ? [...wMap.values()].sort((a, b) => a.localeCompare(b, 'vi'))
        : [];
    }
  }
  return { provinces, districts, wards };
}

/** Chọn tay tỉnh/huyện/xã cũ → địa chỉ 2 cấp. */
export function resolveLegacyManual(
  rows: readonly AddressSelectRow[],
  mapping: Readonly<Record<string, string>>,
  selection: { province: string; district: string; ward: string },
): LegacySuggestion | null {
  const p = loose(selection.province);
  const d = loose(selection.district);
  const w = loose(selection.ward);
  if (!p || !d || !w) return null;

  let matched: { oldParts: { ward: string; district: string; province: string }; value: string } | null = null;
  for (const [key, value] of Object.entries(mapping)) {
    const oldParts = splitOldKey(key);
    if (!oldParts) continue;
    if (loose(oldParts.province) !== p || loose(oldParts.district) !== d || loose(oldParts.ward) !== w) continue;
    matched = { oldParts, value };
    break;
  }
  if (!matched) return null;

  const next = splitNewValue(matched.value);
  if (!next) return null;
  const lookup = buildWardLookup(rows);
  const resolved = lookup.get(`${stripWard(loose(next.ward))}|${stripProvince(loose(next.province))}`);
  if (!resolved || resolved === 'ambiguous') return null;
  return {
    oldText: `${displayName(matched.oldParts.ward)} · ${displayName(matched.oldParts.district)} · ${displayName(matched.oldParts.province)}`,
    newText: `${next.ward} · ${next.province}`,
    provinceCode: resolved.provinceCode,
    wardCode: resolved.wardCode,
    line: '',
  };
}

export function searchLegacyAddress(
  rows: readonly AddressSelectRow[],
  mapping: Readonly<Record<string, string>>,
  raw: string,
): LegacySearchResult {
  const entries = indexEntries(rows, mapping);
  const provinceBares = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'current') provinceBares.add(entry.provinceTokens.join(' '));
  }
  const prepared = prepareQuery(raw, provinceBares, cachedPlaceSplits ?? undefined);
  const compact = prepared.tokens.join('');
  const baseDebug = {
    raw,
    tokens: [...prepared.tokens],
    line: prepared.line,
    compact,
  };
  if (compact.length < 3) {
    return {
      items: [],
      more: false,
      debug: { ...baseDebug, itemCount: 0, top: [], reason: 'tokens-too-short' },
    };
  }

  const scored: { entry: Entry; score: number }[] = [];
  for (const entry of entries) {
    const score = scoreEntry(entry, prepared.tokens);
    if (score <= 0) continue;
    if (compact.length < 4 && score < 1000) continue;
    scored.push({ entry, score });
  }
  const ranked = resolveSameNameCollisions(scored, prepared.tokens);
  const pool = pickScoredPool(ranked, prepared.tokens.length);
  const top = [...ranked]
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .map((item) => ({
      score: item.score,
      oldText: item.entry.oldText,
      newText: item.entry.newText,
    }));
  const line =
    prepared.line ||
    (pool[0] ? inferLeadingStreetLine(raw, prepared.tokens, pool[0].entry.wardTokens) : '');
  return {
    items: pool.map((item) => ({
      oldText: item.entry.oldText,
      newText: item.entry.newText,
      provinceCode: item.entry.provinceCode,
      wardCode: item.entry.wardCode,
      line,
    })),
    more: ranked.length > pool.length,
    debug: {
      ...baseDebug,
      line,
      itemCount: pool.length,
      top,
      reason: pool.length === 0 ? 'no-score' : undefined,
    },
  };
}

/** «Dốc đê Bùi Xá, Long Hưng, HY» — cụm đầu đứng trước tên xã trong token → lấy làm line. */
function inferLeadingStreetLine(
  raw: string,
  tokens: readonly string[],
  wardTokens: readonly string[],
): string {
  const hit = indexOfSlice(tokens, wardTokens);
  if (!hit || hit.at <= 0) return '';
  const normalized = normalizeChatAddressQuery(raw).text;
  const pieces = normalized
    .split(/[,;\n]+/)
    .map((piece) => piece.trim())
    .filter(Boolean);
  if (pieces.length < 2) return '';
  const firstTokens = wordTokens(loose(pieces[0]!));
  if (firstTokens.length === 0 || firstTokens.length > hit.at) return '';
  if (!firstTokens.every((token, index) => tokensEqual(token, tokens[index]!))) return '';
  return pieces[0]!;
}
