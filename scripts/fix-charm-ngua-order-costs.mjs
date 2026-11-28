/**
 * Sửa đơn đã chụp Charm ngựa @ 60.000đ → 40.000đ trong cost_lines + cost_goods.
 * Không resnapshot; không đụng nguyên liệu khác; không đổi updated_at.
 *
 *   node scripts/fix-charm-ngua-order-costs.mjs --local
 *   node scripts/fix-charm-ngua-order-costs.mjs --remote
 *   node scripts/fix-charm-ngua-order-costs.mjs --remote --apply
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { getPlatformProxy } from 'wrangler';

const APPLY = process.argv.includes('--apply');
const DO_LOCAL = process.argv.includes('--local');
const DO_REMOTE = process.argv.includes('--remote');
if (!DO_LOCAL && !DO_REMOTE) {
  console.error('Chọn --local và/hoặc --remote.');
  process.exit(1);
}

const MATERIAL_NAME = 'Charm ngựa';
const FROM_COST = 60_000;
const TO_COST = 40_000;
const EXPECTED_CATALOG = 40_000;

const ACCOUNT_ID = '6732e495e6dc332a4d51e0aba6c0408a';
const DB_ID = 'b98c2657-e991-42e8-bba3-a797452437b2';
const API = 'https://api.cloudflare.com/client/v4';

const MATERIAL_SQL = `SELECT id, name, unit_cost FROM materials WHERE name = ? LIMIT 1`;
const ORDERS_SQL = `SELECT id, code, cost_goods, cost_lines
FROM orders
WHERE cost_lines IS NOT NULL AND cost_lines LIKE ?
ORDER BY id ASC`;

function readMoney(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 99_999_999 ? value : null;
}

/** @returns {{ ok: true, goods: object[], missing: string[], extra: object[] } | { ok: false, reason: string }} */
function parseCostLines(raw) {
  if (typeof raw !== 'string' || !raw) return { ok: false, reason: 'empty' };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: 'json' };
  }
  if (!parsed || typeof parsed !== 'object') return { ok: false, reason: 'shape' };
  const record = /** @type {{ goods?: unknown; missing?: unknown; extra?: unknown }} */ (parsed);
  const missing =
    Array.isArray(record.missing) && record.missing.every((name) => typeof name === 'string') ? record.missing : null;
  if (!missing) return { ok: false, reason: 'missing' };
  if (!Array.isArray(record.goods)) return { ok: false, reason: 'goods' };
  const goods = [];
  for (const line of record.goods) {
    if (!line || typeof line !== 'object') return { ok: false, reason: 'goods-line' };
    const item = /** @type {{ name?: unknown; quantity?: unknown; unitCost?: unknown; amount?: unknown; materials?: unknown }} */ (
      line
    );
    const unitCost = readMoney(item.unitCost);
    const amount = readMoney(item.amount);
    if (
      typeof item.name !== 'string' ||
      typeof item.quantity !== 'number' ||
      !Number.isInteger(item.quantity) ||
      item.quantity < 1 ||
      unitCost === null ||
      amount === null
    ) {
      return { ok: false, reason: 'goods-fields' };
    }
    /** @type {{ name: string; quantity: number; unitCost: number; amount: number }[] | undefined} */
    let materials;
    if (item.materials !== undefined) {
      if (!Array.isArray(item.materials)) return { ok: false, reason: 'materials' };
      materials = [];
      for (const part of item.materials) {
        if (!part || typeof part !== 'object') return { ok: false, reason: 'material-line' };
        const mat = /** @type {{ name?: unknown; quantity?: unknown; unitCost?: unknown; amount?: unknown }} */ (part);
        const matUnit = readMoney(mat.unitCost);
        const matAmount = readMoney(mat.amount);
        if (
          typeof mat.name !== 'string' ||
          typeof mat.quantity !== 'number' ||
          !Number.isInteger(mat.quantity) ||
          mat.quantity < 1 ||
          matUnit === null ||
          matAmount === null
        ) {
          return { ok: false, reason: 'material-fields' };
        }
        materials.push({ name: mat.name, quantity: mat.quantity, unitCost: matUnit, amount: matAmount });
      }
    }
    goods.push({
      name: item.name,
      quantity: item.quantity,
      unitCost,
      amount,
      ...(materials && materials.length > 0 ? { materials } : {}),
    });
  }
  if (!Array.isArray(record.extra)) return { ok: false, reason: 'extra' };
  const extra = [];
  for (const line of record.extra) {
    if (!line || typeof line !== 'object') return { ok: false, reason: 'extra-line' };
    const item = /** @type {{ name?: unknown; kind?: unknown; rate?: unknown; amount?: unknown }} */ (line);
    const rate = readMoney(item.rate);
    const amount = readMoney(item.amount);
    if (typeof item.name !== 'string' || (item.kind !== 'fixed' && item.kind !== 'percent') || rate === null || amount === null) {
      return { ok: false, reason: 'extra-fields' };
    }
    extra.push({ name: item.name, kind: item.kind, rate, amount });
  }
  return { ok: true, goods, missing, extra };
}

function encodeCostLines(snapshot) {
  return JSON.stringify({ goods: snapshot.goods, missing: snapshot.missing, extra: snapshot.extra });
}

/**
 * @param {{ id: number; code: string | null; cost_goods: number | null; cost_lines: string | null }} row
 * @returns {{
 *   kind: 'fix' | 'skip-no-hit' | 'skip-no-materials' | 'skip-bad-json' | 'skip-inconsistent';
 *   id: number;
 *   code: string | null;
 *   costGoodsFrom?: number | null;
 *   costGoodsTo?: number;
 *   delta?: number;
 *   reason?: string;
 *   costLines?: string;
 * }}
 */
function planOrder(row) {
  const id = Number(row.id);
  const code = row.code == null ? null : String(row.code);
  const costGoods = row.cost_goods == null ? null : Number(row.cost_goods);
  const parsed = parseCostLines(row.cost_lines);
  if (!parsed.ok) return { kind: 'skip-bad-json', id, code, reason: parsed.reason };

  const hasAnyMaterials = parsed.goods.some((line) => Array.isArray(line.materials) && line.materials.length > 0);
  let orderDelta = 0;
  let hits = 0;

  const goods = parsed.goods.map((line) => {
    if (!Array.isArray(line.materials) || line.materials.length === 0) return line;
    let lineDelta = 0;
    const materials = line.materials.map((mat) => {
      if (mat.name !== MATERIAL_NAME || mat.unitCost !== FROM_COST) return mat;
      const nextAmount = TO_COST * mat.quantity;
      const delta = mat.amount - nextAmount;
      // amount đã lưu phải khớp unitCost*quantity; nếu lệch vẫn lấy delta theo unitCost đổi.
      const expectedDelta = (FROM_COST - TO_COST) * mat.quantity;
      lineDelta += expectedDelta;
      hits += 1;
      return { ...mat, unitCost: TO_COST, amount: nextAmount, _delta: delta };
    });
    if (lineDelta === 0) {
      return {
        name: line.name,
        quantity: line.quantity,
        unitCost: line.unitCost,
        amount: line.amount,
        materials: materials.map(({ name, quantity, unitCost, amount }) => ({ name, quantity, unitCost, amount })),
      };
    }
    orderDelta += lineDelta;
    const nextAmount = line.amount - lineDelta;
    if (nextAmount < 0 || !Number.isInteger(nextAmount)) {
      return { ...line, _bad: true };
    }
    const nextUnit = nextAmount / line.quantity;
    if (!Number.isInteger(nextUnit) || nextUnit < 0) {
      return { ...line, _bad: true };
    }
    return {
      name: line.name,
      quantity: line.quantity,
      unitCost: nextUnit,
      amount: nextAmount,
      materials: materials.map(({ name, quantity, unitCost, amount }) => ({ name, quantity, unitCost, amount })),
    };
  });

  if (goods.some((line) => line && '_bad' in line && line._bad)) {
    return { kind: 'skip-inconsistent', id, code, reason: 'line-amount' };
  }

  if (hits === 0) {
    return {
      kind: hasAnyMaterials ? 'skip-no-hit' : 'skip-no-materials',
      id,
      code,
      reason: hasAnyMaterials ? 'no-60k-charm' : 'no-materials-breakdown',
    };
  }

  if (costGoods === null || !Number.isInteger(costGoods)) {
    return { kind: 'skip-inconsistent', id, code, reason: 'null-cost-goods' };
  }
  const costGoodsTo = costGoods - orderDelta;
  if (costGoodsTo < 0) return { kind: 'skip-inconsistent', id, code, reason: 'negative-cost-goods' };

  const sumGoods = goods.reduce((sum, line) => sum + line.amount, 0);
  if (sumGoods !== costGoodsTo) {
    return {
      kind: 'skip-inconsistent',
      id,
      code,
      reason: `sum-mismatch ${sumGoods}!=${costGoodsTo}`,
    };
  }

  return {
    kind: 'fix',
    id,
    code,
    costGoodsFrom: costGoods,
    costGoodsTo,
    delta: orderDelta,
    costLines: encodeCostLines({ goods, missing: parsed.missing, extra: parsed.extra }),
  };
}

function summarize(target, material, plans) {
  const fixes = plans.filter((p) => p.kind === 'fix');
  const skipped = plans.filter((p) => p.kind !== 'fix');
  const bySkip = {};
  for (const row of skipped) {
    bySkip[row.kind] = (bySkip[row.kind] ?? 0) + 1;
  }
  const totalDelta = fixes.reduce((sum, row) => sum + (row.delta ?? 0), 0);
  return {
    target,
    mode: APPLY ? 'apply' : 'dry-run',
    material: material
      ? { id: material.id, name: material.name, unit_cost: material.unit_cost, ok: Number(material.unit_cost) === EXPECTED_CATALOG }
      : null,
    scanned: plans.length,
    toFix: fixes.length,
    totalDelta,
    skipped: bySkip,
    samples: fixes.slice(0, 15).map((row) => ({
      id: row.id,
      code: row.code,
      cost_goods: `${row.costGoodsFrom}→${row.costGoodsTo}`,
      delta: row.delta,
    })),
    skipSamples: skipped.slice(0, 10).map((row) => ({
      id: row.id,
      code: row.code,
      kind: row.kind,
      reason: row.reason,
    })),
  };
}

function readWranglerOauthToken() {
  if (process.env.CLOUDFLARE_API_TOKEN) return process.env.CLOUDFLARE_API_TOKEN.trim();
  const configPath = join(
    process.env.USERPROFILE || process.env.HOME || '',
    'AppData/Roaming/xdg.config/.wrangler/config/default.toml',
  );
  const text = readFileSync(configPath, 'utf8');
  const match = text.match(/oauth_token\s*=\s*"([^"]+)"/);
  if (!match) throw new Error('Không tìm thấy oauth_token Wrangler. Chạy wrangler login hoặc set CLOUDFLARE_API_TOKEN.');
  return match[1];
}

function createRemoteApi(token) {
  async function d1(sql, params = []) {
    const res = await fetch(`${API}/accounts/${ACCOUNT_ID}/d1/database/${DB_ID}/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ sql, params }),
    });
    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(`D1 query failed: ${JSON.stringify(json.errors || json)}`);
    }
    return json.result?.[0]?.results ?? [];
  }
  return { d1 };
}

async function loadAndPlan(query) {
  const materials = await query(MATERIAL_SQL, [MATERIAL_NAME]);
  const material = materials[0] ?? null;
  const rows = await query(ORDERS_SQL, [`%${MATERIAL_NAME}%`]);
  const plans = rows.map((row) =>
    planOrder({
      id: row.id,
      code: row.code,
      cost_goods: row.cost_goods,
      cost_lines: row.cost_lines,
    }),
  );
  return { material, plans };
}

function assertCatalogForApply(material, target) {
  if (!material) throw new Error(`[${target}] Không tìm thấy nguyên liệu “${MATERIAL_NAME}”.`);
  if (Number(material.unit_cost) !== EXPECTED_CATALOG) {
    throw new Error(
      `[${target}] “${MATERIAL_NAME}” unit_cost=${material.unit_cost}, cần ${EXPECTED_CATALOG} trước khi --apply.`,
    );
  }
}

async function applyFixes(fixes, write) {
  for (const row of fixes) {
    await write(row.costGoodsTo, row.costLines, row.id);
  }
}

if (DO_LOCAL) {
  const proxy = await getPlatformProxy({ persist: true });
  try {
    const db = proxy.env.DB;
    if (!db) throw new Error('Thiếu binding DB local.');
    const query = async (sql, params = []) => {
      const stmt = db.prepare(sql);
      const bound = params.length > 0 ? stmt.bind(...params) : stmt;
      return (await bound.all()).results ?? [];
    };
    const { material, plans } = await loadAndPlan(query);
    const report = summarize('local', material, plans);
    console.log(JSON.stringify(report, null, 2));
    if (Number(material?.unit_cost) !== EXPECTED_CATALOG) {
      console.warn(
        `Cảnh báo local: “${MATERIAL_NAME}” đang ${material?.unit_cost ?? 'N/A'} (kỳ vọng ${EXPECTED_CATALOG}). Dry-run vẫn chạy; --apply sẽ abort.`,
      );
    }
    if (APPLY) {
      assertCatalogForApply(material, 'local');
      const fixes = plans.filter((p) => p.kind === 'fix');
      await applyFixes(fixes, (costGoods, costLines, id) =>
        db.prepare('UPDATE orders SET cost_goods = ?, cost_lines = ? WHERE id = ?').bind(costGoods, costLines, id).run(),
      );
      console.log(JSON.stringify({ target: 'local', applied: fixes.length }, null, 2));
    }
  } finally {
    await proxy.dispose?.();
  }
}

if (DO_REMOTE) {
  const api = createRemoteApi(readWranglerOauthToken());
  const { material, plans } = await loadAndPlan((sql, params = []) => api.d1(sql, params));
  const report = summarize('remote', material, plans);
  console.log(JSON.stringify(report, null, 2));
  if (Number(material?.unit_cost) !== EXPECTED_CATALOG) {
    console.warn(
      `Cảnh báo remote: “${MATERIAL_NAME}” đang ${material?.unit_cost ?? 'N/A'} (kỳ vọng ${EXPECTED_CATALOG}).`,
    );
  }
  if (APPLY) {
    assertCatalogForApply(material, 'remote');
    const fixes = plans.filter((p) => p.kind === 'fix');
    await applyFixes(fixes, (costGoods, costLines, id) =>
      api.d1('UPDATE orders SET cost_goods = ?, cost_lines = ? WHERE id = ?', [costGoods, costLines, id]),
    );
    console.log(JSON.stringify({ target: 'remote', applied: fixes.length }, null, 2));
  }
}
