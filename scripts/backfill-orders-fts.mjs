/**
 * Backfill orders_fts từ đơn hiện có (fold thường hóa + bỏ dấu + đ→d).
 *   npm run orders:backfill:fts:local
 *   node scripts/backfill-orders-fts.mjs --remote
 *
 * Chạy sau migration 0066. Không dùng --remote nếu chưa được phép rõ ràng.
 */
import { getPlatformProxy } from 'wrangler';

const REMOTE = process.argv.includes('--remote');
const BATCH = 50;

function foldSearchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildBody(order, items) {
  const parts = [
    order.code,
    order.customer_name,
    order.phone,
    order.product_name,
    order.note ?? '',
    order.internal_note ?? '',
  ];
  for (const item of items) {
    parts.push(item.product_name, item.note ?? '');
  }
  return foldSearchText(parts.join(' '));
}

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

async function loadLocal(db) {
  const orders = (await db.prepare('SELECT id, code, customer_name, phone, product_name, note, internal_note FROM orders').all())
    .results;
  const items = (await db.prepare('SELECT order_id, product_name, note FROM order_items').all()).results;
  const byOrder = new Map();
  for (const item of items) {
    const list = byOrder.get(item.order_id) ?? [];
    list.push(item);
    byOrder.set(item.order_id, list);
  }
  return { orders, byOrder };
}

async function backfillLocal() {
  const proxy = await getPlatformProxy({ persist: true });
  try {
    const db = proxy.env.DB;
    const { orders, byOrder } = await loadLocal(db);
    await db.prepare('DELETE FROM orders_fts').run();
    let synced = 0;
    for (let i = 0; i < orders.length; i += BATCH) {
      const chunk = orders.slice(i, i + BATCH);
      const statements = chunk.map((order) =>
        db
          .prepare('INSERT INTO orders_fts(rowid, body) VALUES (?, ?)')
          .bind(order.id, buildBody(order, byOrder.get(order.id) ?? [])),
      );
      await db.batch(statements);
      synced += chunk.length;
    }
    console.log(JSON.stringify({ mode: 'local', total: orders.length, synced }, null, 2));
  } finally {
    await proxy.dispose();
  }
}

async function backfillRemote() {
  const { spawnSync } = await import('node:child_process');
  const { writeFileSync, unlinkSync } = await import('node:fs');
  const { join, dirname } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const { fileURLToPath } = await import('node:url');
  const wranglerBin = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'wrangler', 'bin', 'wrangler.js');

  function run(args) {
    const result = spawnSync(process.execPath, [wranglerBin, ...args], {
      encoding: 'utf8',
      shell: false,
      maxBuffer: 40 * 1024 * 1024,
    });
    if (result.status !== 0) {
      throw new Error(`${result.stderr || ''}\n${result.stdout || ''}`.trim() || `exit ${result.status}`);
    }
    return result.stdout || '';
  }

  function d1Json(sql) {
    const out = run(['d1', 'execute', 'vong-dau-tam', '--remote', '--json', '--command', sql]);
    const start = out.indexOf('[');
    if (start < 0) throw new Error(`Không parse JSON D1:\n${out}`);
    return JSON.parse(out.slice(start))[0]?.results ?? [];
  }

  function d1File(sql) {
    const file = join(tmpdir(), `blogvdt-orders-fts-${process.pid}-${Date.now()}.sql`);
    writeFileSync(file, sql, 'utf8');
    try {
      run(['d1', 'execute', 'vong-dau-tam', '--remote', '--json', '--yes', '--file', file]);
    } finally {
      try {
        unlinkSync(file);
      } catch {
        /* ignore */
      }
    }
  }

  const orders = d1Json(
    'SELECT id, code, customer_name, phone, product_name, note, internal_note FROM orders',
  );
  const items = d1Json('SELECT order_id, product_name, note FROM order_items');
  const byOrder = new Map();
  for (const item of items) {
    const list = byOrder.get(item.order_id) ?? [];
    list.push(item);
    byOrder.set(item.order_id, list);
  }

  d1File('DELETE FROM orders_fts;');
  let synced = 0;
  for (let i = 0; i < orders.length; i += BATCH) {
    const chunk = orders.slice(i, i + BATCH);
    const sql = chunk
      .map((order) => {
        const body = buildBody(order, byOrder.get(order.id) ?? []);
        return `INSERT INTO orders_fts(rowid, body) VALUES (${Number(order.id)}, ${sqlString(body)});`;
      })
      .join('\n');
    d1File(sql);
    synced += chunk.length;
    console.log(`remote batch ${synced}/${orders.length}`);
  }
  console.log(JSON.stringify({ mode: 'remote', total: orders.length, synced }, null, 2));
}

if (REMOTE) await backfillRemote();
else await backfillLocal();
