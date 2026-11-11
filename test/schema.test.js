// Static checks on the SQL: they need no database, and each would have caught a bug
// that shipped in the original system (migration order, invalid UUIDs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIG = path.join(ROOT, 'database/migrations');
const read = (f) => fs.readFileSync(f, 'utf8');
const files = () => fs.readdirSync(MIG).filter((f) => f.endsWith('.sql')).sort();

/** Strip -- comments so a table named in a comment is not counted. */
const code = (sql) => sql.replace(/--[^\n]*/g, '');

/** Every REFERENCES target must be created in an earlier migration, or earlier in the same file. */
export function referenceProblems(dir) {
  const created = new Map();   // table -> migration index
  const problems = [];
  const fl = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  fl.forEach((f, idx) => {
    const sql = code(fs.readFileSync(path.join(dir, f), 'utf8'));
    const events = [];
    for (const m of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)) events.push({ at: m.index, kind: 'create', name: m[1].toLowerCase() });
    for (const m of sql.matchAll(/REFERENCES\s+([a-z_][a-z0-9_]*)\s*\(/gi)) events.push({ at: m.index, kind: 'ref', name: m[1].toLowerCase() });
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      if (e.kind === 'create') created.set(e.name, idx);
      else if (!created.has(e.name)) problems.push(`${f} references ${e.name} before it is created`);
    }
  });
  return problems;
}

test('every foreign key points at a table created earlier', () => {
  assert.deepEqual(referenceProblems(MIG), []);
});

test('the reference check really detects the original ordering bug', () => {
  // Re-create the old order in a scratch dir: orders (now 005) before products (now 004).
  const tmp = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'mig-'));
  for (const f of files()) fs.copyFileSync(path.join(MIG, f), path.join(tmp, f));
  fs.renameSync(path.join(tmp, '004_products_inventory.sql'), path.join(tmp, '007_products_inventory.sql'));
  fs.renameSync(path.join(tmp, '005_orders_fulfillment.sql'), path.join(tmp, '004_orders_fulfillment.sql'));
  fs.renameSync(path.join(tmp, '006_logistics_routing.sql'), path.join(tmp, '005_logistics_routing.sql'));
  fs.renameSync(path.join(tmp, '007_financial_ledger.sql'), path.join(tmp, '006_financial_ledger.sql'));
  // (renames above can collide; rebuild deterministically instead)
  fs.rmSync(tmp, { recursive: true });
  const bad = fs.mkdtempSync(path.join(fs.realpathSync(process.env.TMPDIR || '/tmp'), 'mig-'));
  const order = ['001_extensions', '002_identity_hierarchy', '003_customers', '005_orders_fulfillment', '004_products_inventory'];
  order.forEach((n, i) => fs.copyFileSync(path.join(MIG, n + '.sql'), path.join(bad, `${String(i + 1).padStart(3, '0')}_${n.slice(4)}.sql`)));
  const problems = referenceProblems(bad);
  fs.rmSync(bad, { recursive: true });
  assert.ok(problems.some((p) => /references products before it is created/.test(p)), problems.join('; '));
});

test('migrations are numbered 001..N with no gaps or duplicates', () => {
  const nums = files().map((f) => Number(f.slice(0, 3)));
  assert.deepEqual(nums, nums.map((_, i) => i + 1));
});

test('every UUID literal in the seed is valid hexadecimal', () => {
  const seed = read(path.join(ROOT, 'database/seeds/seed_data.sql'));
  const candidates = [...seed.matchAll(/'([0-9a-z]{8}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{4}-[0-9a-z]{12})'/gi)].map((m) => m[1]);
  assert.ok(candidates.length > 50, 'expected many UUIDs in the seed');
  for (const u of candidates) assert.match(u, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, `${u} is not valid hex`);
});

test('the seed contains only fictional contact details', () => {
  const seed = read(path.join(ROOT, 'database/seeds/seed_data.sql'));
  for (const email of seed.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.match(email, /\.example$/, `${email} is not a reserved .example address`);
  for (const phone of seed.match(/'\d{3}-\d{3}-\d{4}'/g) || []) assert.match(phone, /^'\d{3}-555-01\d\d'$/, `${phone} is outside the fictional 555-01xx range`);
});

test('.env.example holds placeholders only and keeps dev auth off', () => {
  const env = read(path.join(ROOT, '.env.example'));
  assert.match(env, /^ALLOW_DEV_AUTH=false$/m);
  assert.doesNotMatch(env, /sk-[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN/);
});
