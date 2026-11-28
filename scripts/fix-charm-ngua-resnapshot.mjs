/**
 * Resnapshot / sửa giá vốn đơn liên quan Charm ngựa khi thiếu materials[].
 *
 * - Có công thức catalog chứa Charm ngựa → resnapshot theo công thức hiện tại (40k).
 * - SP tùy chỉnh (tên có charm ngựa, công thức product_id không có NL) → chỉ trừ lệch
 *   giá charm 60k→40k (= 20.000 × số lượng dòng), không đụng NL khác.
 *
 *   node scripts/fix-charm-ngua-resnapshot.mjs --remote
 *   node scripts/fix-charm-ngua-resnapshot.mjs --remote --apply
 *   node scripts/fix-charm-ngua-resnapshot.mjs --local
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
const EXPECTED_CATALOG = 40_000;
const FROM_COST = 60_000;
const TO_COST = 40_000;
const CHARM_DELTA = FROM_COST - TO_COST; // 20_000
const NAME_RE = /charm\s*ngựa/i;
/** Đánh dấu đã trừ lệch giá charm trên SP tùy chỉnh — chống chạy --apply lần 2. */
const CUSTOM_DELTA_MARK = '__charm_delta_60_to_40__';

const ACCOUNT_ID = '6732e495e6dc332a4d51e0aba6c0408a';
const DB_ID = 'b98c2657-e991-42e8-bba3-a797452437b2';
const API = 'https://api.cloudflare.com/client/v4';

function readMoney(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 99_999_999 ? value : null;
}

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

function hasMaterialsBreakdown(parsed) {
  return parsed.goods.some((line) => Array.isArray(line.materials) && line.materials.length > 0);
}

function nameMentionsCharm(text) {
  return NAME_RE.test(String(text ?? ''));
}

/**
 * @param {Map<number, { name: string; quantity: number; unitCost: number }[]>} recipes
 * @param {{ productId: number | null; name: string; quantity: number }[]} items
 */
function buildGoodsFromRecipes(recipes, items) {
  const goods = [];
  const missing = [];
  let costGoods = 0;
  let charmQtyTotal = 0;
  for (const item of items) {
    const parts = item.productId != null ? recipes.get(item.productId) : undefined;
    if (!parts || parts.length === 0) {
      missing.push(item.name);
      goods.push({ name: item.name, quantity: item.quantity, unitCost: 0, amount: 0 });
      continue;
    }
    const unitCost = parts.reduce((sum, part) => sum + part.unitCost * part.quantity, 0);
    const amount = unitCost * item.quantity;
    const materials = parts.map((part) => {
      const quantity = part.quantity * item.quantity;
      if (part.name === MATERIAL_NAME) charmQtyTotal += quantity;
      return {
        name: part.name,
        quantity,
        unitCost: part.unitCost,
        amount: part.unitCost * quantity,
      };
    });
    goods.push({ name: item.name, quantity: item.quantity, unitCost, amount, materials });
    costGoods += amount;
  }
  return { goods, missing, costGoods, charmQtyTotal };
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

async function loadRecipes(query, productIds) {
  const ids = [...new Set(productIds.filter((id) => Number.isInteger(id) && id > 0))];
  /** @type {Map<number, { name: string; quantity: number; unitCost: number }[]>} */
  const out = new Map();
  if (ids.length === 0) return out;
  // D1 ~100 binds — chunk 90.
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = await query(
      `SELECT pm.product_id AS productId, m.name AS name, pm.quantity AS quantity, m.unit_cost AS unitCost
       FROM product_materials pm
       INNER JOIN materials m ON m.id = pm.material_id
       WHERE pm.product_id IN (${placeholders})
       ORDER BY m.name ASC, m.id ASC`,
      chunk,
    );
    for (const row of rows) {
      const productId = Number(row.productId);
      const list = out.get(productId) ?? [];
      list.push({
        name: String(row.name),
        quantity: Number(row.quantity),
        unitCost: Number(row.unitCost),
      });
      out.set(productId, list);
    }
  }
  return out;
}

/**
 * @param {(sql: string, params?: unknown[]) => Promise<any[]>} query
 */
async function planResnapshots(query) {
  const materials = await query(`SELECT id, name, unit_cost FROM materials WHERE name = ? LIMIT 1`, [MATERIAL_NAME]);
  const material = materials[0] ?? null;

  const orderRows = await query(
    `SELECT id, code, cost_goods, cost_lines, product_id, product_name, quantity
     FROM orders
     WHERE cost_lines IS NOT NULL
     ORDER BY id ASC`,
  );

  const itemRows = await query(
    `SELECT order_id AS orderId, product_id AS productId, product_name AS productName, quantity
     FROM order_items
     ORDER BY order_id ASC, id ASC`,
  );
  /** @type {Map<number, { productId: number | null; name: string; quantity: number }[]>} */
  const itemsByOrder = new Map();
  for (const row of itemRows) {
    const orderId = Number(row.orderId);
    const list = itemsByOrder.get(orderId) ?? [];
    list.push({
      productId: row.productId == null ? null : Number(row.productId),
      name: String(row.productName ?? ''),
      quantity: Number(row.quantity),
    });
    itemsByOrder.set(orderId, list);
  }

  const productIds = [];
  for (const row of orderRows) {
    const fromItems = itemsByOrder.get(Number(row.id)) ?? [];
    if (fromItems.length > 0) {
      for (const item of fromItems) if (item.productId != null) productIds.push(item.productId);
    } else if (row.product_id != null) {
      productIds.push(Number(row.product_id));
    }
  }
  const recipes = await loadRecipes(query, productIds);
  const productsWithCharm = new Set(
    [...recipes.entries()].filter(([, parts]) => parts.some((p) => p.name === MATERIAL_NAME)).map(([id]) => id),
  );

  const plans = [];
  for (const row of orderRows) {
    const id = Number(row.id);
    const code = row.code == null ? null : String(row.code);
    const parsed = parseCostLines(row.cost_lines);
    if (!parsed.ok) {
      plans.push({ kind: 'skip-bad-json', id, code, reason: parsed.reason });
      continue;
    }
    if (hasMaterialsBreakdown(parsed)) {
      plans.push({ kind: 'skip-has-materials', id, code });
      continue;
    }

    let items = itemsByOrder.get(id) ?? [];
    if (items.length === 0 && row.product_name) {
      items = [
        {
          productId: row.product_id == null ? null : Number(row.product_id),
          name: String(row.product_name),
          quantity: Number(row.quantity) || 1,
        },
      ];
    }
    if (items.length === 0) {
      plans.push({ kind: 'skip-no-items', id, code });
      continue;
    }

    const nameHit = items.some((item) => nameMentionsCharm(item.name)) || nameMentionsCharm(row.product_name);
    const recipeHit = items.some((item) => item.productId != null && productsWithCharm.has(item.productId));
    if (!nameHit && !recipeHit) {
      plans.push({ kind: 'skip-unrelated', id, code });
      continue;
    }

    const built = buildGoodsFromRecipes(recipes, items);
    const nameHasCharm = nameHit;
    const recipeHasCharm = built.charmQtyTotal > 0;

    if (nameHasCharm && !recipeHasCharm) {
      // SP tùy chỉnh theo đơn: không tin recipe catalog — chỉ sửa lệch giá charm theo tên.
      const costGoodsFrom = row.cost_goods == null ? null : Number(row.cost_goods);
      if (costGoodsFrom === null || !Number.isInteger(costGoodsFrom)) {
        plans.push({ kind: 'skip-null-cost', id, code });
        continue;
      }
      if (parsed.missing.includes(CUSTOM_DELTA_MARK)) {
        plans.push({ kind: 'skip-custom-delta-done', id, code, costGoodsFrom });
        continue;
      }
      const charmLines = items.filter((item) => nameMentionsCharm(item.name));
      const charmQty = charmLines.reduce((sum, item) => sum + item.quantity, 0);
      if (charmQty < 1) {
        plans.push({
          kind: 'flag-missing-recipe-charm',
          id,
          code,
          costGoodsFrom,
          items: items.map((item) => ({ productId: item.productId, name: item.name, qty: item.quantity })),
          reason: 'Tên đơn/header có charm nhưng không gắn được số lượng dòng',
        });
        continue;
      }
      const delta = CHARM_DELTA * charmQty;
      const costGoodsTo = costGoodsFrom - delta;
      if (costGoodsTo < 0) {
        plans.push({ kind: 'skip-inconsistent', id, code, reason: 'negative-after-custom-delta' });
        continue;
      }
      let remaining = delta;
      const goods = parsed.goods.map((line) => {
        if (!nameMentionsCharm(line.name) || remaining <= 0) return line;
        const take = Math.min(remaining, CHARM_DELTA * line.quantity);
        remaining -= take;
        const amount = line.amount - take;
        if (amount < 0 || amount % line.quantity !== 0) {
          return { ...line, _bad: true };
        }
        return { ...line, amount, unitCost: amount / line.quantity };
      });
      if (goods.some((line) => line && '_bad' in line && line._bad) || remaining !== 0) {
        plans.push({ kind: 'skip-inconsistent', id, code, reason: 'custom-delta-allocate' });
        continue;
      }
      const cleanGoods = goods.map(({ name, quantity, unitCost, amount, materials }) => ({
        name,
        quantity,
        unitCost,
        amount,
        ...(materials ? { materials } : {}),
      }));
      const sumGoods = cleanGoods.reduce((sum, line) => sum + line.amount, 0);
      if (sumGoods !== costGoodsTo) {
        plans.push({ kind: 'skip-inconsistent', id, code, reason: `sum-mismatch ${sumGoods}!=${costGoodsTo}` });
        continue;
      }
      const missing = parsed.missing.includes(CUSTOM_DELTA_MARK)
        ? parsed.missing
        : [...parsed.missing, CUSTOM_DELTA_MARK];
      plans.push({
        kind: 'custom-name-delta',
        id,
        code,
        costGoodsFrom,
        costGoodsTo,
        delta,
        charmQty,
        costLines: encodeCostLines({ goods: cleanGoods, missing, extra: parsed.extra }),
        items: items.map((item) => ({ productId: item.productId, name: item.name, qty: item.quantity })),
        note: 'SP tùy chỉnh: trừ 20k×qty charm theo tên, không resnapshot catalog',
      });
      continue;
    }

    if (!recipeHasCharm) {
      plans.push({ kind: 'skip-no-charm-in-recipe', id, code });
      continue;
    }

    const costGoodsFrom = row.cost_goods == null ? null : Number(row.cost_goods);
    if (costGoodsFrom === null || !Number.isInteger(costGoodsFrom)) {
      plans.push({ kind: 'skip-null-cost', id, code });
      continue;
    }

    const costGoodsTo = built.costGoods;
    if (costGoodsFrom === costGoodsTo) {
      // Vốn đã khớp catalog; vẫn có thể bổ sung materials[] cho sheet lãi.
      const nextLines = encodeCostLines({
        goods: built.goods,
        missing: built.missing,
        extra: parsed.extra,
      });
      if (nextLines === row.cost_lines) {
        plans.push({ kind: 'skip-already-ok', id, code, costGoodsFrom });
        continue;
      }
      plans.push({
        kind: 'enrich-materials-only',
        id,
        code,
        costGoodsFrom,
        costGoodsTo,
        delta: 0,
        charmQty: built.charmQtyTotal,
        costLines: nextLines,
        items: items.map((item) => ({ productId: item.productId, name: item.name, qty: item.quantity })),
      });
      continue;
    }

    plans.push({
      kind: 'resnapshot',
      id,
      code,
      costGoodsFrom,
      costGoodsTo,
      delta: costGoodsFrom - costGoodsTo,
      charmQty: built.charmQtyTotal,
      costLines: encodeCostLines({
        goods: built.goods,
        missing: built.missing,
        extra: parsed.extra,
      }),
      items: items.map((item) => ({ productId: item.productId, name: item.name, qty: item.quantity })),
    });
  }

  return { material, plans };
}

function summarize(target, material, plans) {
  const resnap = plans.filter((p) => p.kind === 'resnapshot');
  const enrich = plans.filter((p) => p.kind === 'enrich-materials-only');
  const custom = plans.filter((p) => p.kind === 'custom-name-delta');
  const flagged = plans.filter((p) => p.kind === 'flag-missing-recipe-charm');
  const byKind = {};
  for (const p of plans) byKind[p.kind] = (byKind[p.kind] ?? 0) + 1;
  const applyRows = [...resnap, ...enrich, ...custom];
  return {
    target,
    mode: APPLY ? 'apply' : 'dry-run',
    material: material
      ? { id: material.id, name: material.name, unit_cost: material.unit_cost, ok: Number(material.unit_cost) === EXPECTED_CATALOG }
      : null,
    counts: byKind,
    toApply: applyRows.length,
    totalDelta: applyRows.reduce((sum, p) => sum + (p.delta ?? 0), 0),
    flaggedMissingRecipeCharm: flagged.map((p) => ({
      id: p.id,
      code: p.code,
      cost_goods: p.costGoodsFrom,
      items: p.items,
      reason: p.reason,
    })),
    customNameDeltaSamples: custom.slice(0, 20).map((p) => ({
      id: p.id,
      code: p.code,
      cost_goods: `${p.costGoodsFrom}→${p.costGoodsTo}`,
      delta: p.delta,
      charmQty: p.charmQty,
      items: p.items,
      note: p.note,
    })),
    resnapshotSamples: resnap.slice(0, 20).map((p) => ({
      id: p.id,
      code: p.code,
      cost_goods: `${p.costGoodsFrom}→${p.costGoodsTo}`,
      delta: p.delta,
      charmQty: p.charmQty,
      items: p.items,
    })),
    enrichSamples: enrich.slice(0, 10).map((p) => ({
      id: p.id,
      code: p.code,
      charmQty: p.charmQty,
    })),
  };
}

function assertCatalogForApply(material, target) {
  if (!material) throw new Error(`[${target}] Không tìm thấy “${MATERIAL_NAME}”.`);
  if (Number(material.unit_cost) !== EXPECTED_CATALOG) {
    throw new Error(`[${target}] “${MATERIAL_NAME}” unit_cost=${material.unit_cost}, cần ${EXPECTED_CATALOG} trước --apply.`);
  }
}

async function applyPlans(plans, write) {
  const rows = plans.filter(
    (p) => p.kind === 'resnapshot' || p.kind === 'enrich-materials-only' || p.kind === 'custom-name-delta',
  );
  for (const row of rows) {
    await write(row.costGoodsTo, row.costLines, row.id);
  }
  return rows.length;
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
    const { material, plans } = await planResnapshots(query);
    console.log(JSON.stringify(summarize('local', material, plans), null, 2));
    if (APPLY) {
      assertCatalogForApply(material, 'local');
      const n = await applyPlans(plans, (costGoods, costLines, id) =>
        db.prepare('UPDATE orders SET cost_goods = ?, cost_lines = ? WHERE id = ?').bind(costGoods, costLines, id).run(),
      );
      console.log(JSON.stringify({ target: 'local', applied: n }, null, 2));
    }
  } finally {
    await proxy.dispose?.();
  }
}

if (DO_REMOTE) {
  const api = createRemoteApi(readWranglerOauthToken());
  const query = (sql, params = []) => api.d1(sql, params);
  const { material, plans } = await planResnapshots(query);
  console.log(JSON.stringify(summarize('remote', material, plans), null, 2));
  if (APPLY) {
    assertCatalogForApply(material, 'remote');
    const n = await applyPlans(plans, (costGoods, costLines, id) =>
      api.d1('UPDATE orders SET cost_goods = ?, cost_lines = ? WHERE id = ?', [costGoods, costLines, id]),
    );
    console.log(JSON.stringify({ target: 'remote', applied: n }, null, 2));
  }
}
