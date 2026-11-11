// Security behaviour of the API, checked without a database.
// Each test pins something that was once wrong (see README "Security notes").
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUTH = pathToFileURL(path.join(ROOT, 'server/middleware/auth.js')).href;

/** Load auth.js in a fresh process with the given env, so module-level checks run for real. */
function loadAuth(env) {
  const base = { PATH: process.env.PATH, HOME: process.env.HOME };
  return spawnSync(process.execPath, ['-e', `import(${JSON.stringify(AUTH)}).then(()=>console.log('LOADED')).catch(e=>{console.error(e.message);process.exit(3)})`],
    { env: { ...base, ...env }, encoding: 'utf8', cwd: ROOT });
}

const res = () => {
  const r = { code: null, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};

test('production refuses to start without JWT_SECRET', () => {
  const r = loadAuth({ NODE_ENV: 'production' });
  assert.equal(r.status, 3);
  assert.match(r.stderr, /JWT_SECRET must be set in production/);
});

test('production starts when a secret is provided; development generates its own', () => {
  assert.match(loadAuth({ NODE_ENV: 'production', JWT_SECRET: 'x'.repeat(32) }).stdout, /LOADED/);
  assert.match(loadAuth({ NODE_ENV: 'development' }).stdout, /LOADED/);
});

test('there is no hardcoded fallback secret anywhere in the server code', () => {
  const r = spawnSync('grep', ['-rn', 'dev-secret', 'server'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.stdout.trim(), '');
});

const { authenticate, requireRole, devAuth, generateToken } = await import(AUTH);

test('authenticate rejects a missing header, a malformed one, and a forged token', () => {
  for (const headers of [{}, { authorization: 'Basic abc' }, { authorization: 'Bearer not.a.jwt' }]) {
    const r = res();
    let called = false;
    authenticate({ headers }, r, () => { called = true; });
    assert.equal(r.code, 401, JSON.stringify(headers));
    assert.equal(called, false);
  }
});

test('a token minted by the server is accepted and carries the user claims', () => {
  const token = generateToken({ id: 'u1', email: 'a@b.example', role: 'DISPATCHER', fleet_id: 'f1', vendor_id: null, vendor_location_id: null });
  const req = { headers: { authorization: `Bearer ${token}` } };
  let called = false;
  authenticate(req, res(), () => { called = true; });
  assert.equal(called, true);
  assert.deepEqual([req.user.id, req.user.role, req.user.fleet_id], ['u1', 'DISPATCHER', 'f1']);
});

test('requireRole allows listed roles and rejects others with 403', () => {
  const gate = requireRole('SUPER_ADMIN', 'FLEET_OWNER');
  let ok = false;
  gate({ user: { role: 'FLEET_OWNER' } }, res(), () => { ok = true; });
  assert.equal(ok, true);
  const r = res();
  gate({ user: { role: 'DRIVER' } }, r, () => assert.fail('must not pass'));
  assert.equal(r.code, 403);
  const none = res();
  gate({}, none, () => assert.fail('must not pass'));
  assert.equal(none.code, 403);
});

test('devAuth is not an open door: it needs NODE_ENV=development AND ALLOW_DEV_AUTH=true', () => {
  const saved = { ...process.env };
  const attempt = (env) => {
    Object.assign(process.env, env);
    const req = { headers: {} };
    const r = res();
    let passed = false;
    devAuth(req, r, () => { passed = true; });
    return { passed, code: r.code, role: req.user?.role };
  };
  try {
    delete process.env.ALLOW_DEV_AUTH;
    assert.deepEqual(attempt({ NODE_ENV: 'development' }), { passed: false, code: 401, role: undefined });
    assert.deepEqual(attempt({ NODE_ENV: 'development', ALLOW_DEV_AUTH: 'false' }), { passed: false, code: 401, role: undefined });
    assert.deepEqual(attempt({ NODE_ENV: 'production', ALLOW_DEV_AUTH: 'true' }), { passed: false, code: 401, role: undefined });
    assert.deepEqual(attempt({ NODE_ENV: 'development', ALLOW_DEV_AUTH: 'true' }), { passed: true, code: null, role: 'SUPER_ADMIN' });
  } finally {
    for (const k of ['NODE_ENV', 'ALLOW_DEV_AUTH']) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  }
});

// ---- the running server -------------------------------------------------------------

async function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

async function withServer(fn) {
  const port = await freePort();
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT, env: { PATH: process.env.PATH, HOME: process.env.HOME, PORT: String(port), NODE_ENV: 'development', DATABASE_URL: 'postgresql://127.0.0.1:1/none' }, stdio: 'ignore',
  });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 60; i++) {   // wait for it to listen
      try { await fetch(`${base}/api/docs`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    await fn(base);
  } finally {
    child.kill();
  }
}

test('the server serves public/ only: source, package.json and dotfiles are not downloadable', async () => {
  await withServer(async (base) => {
    for (const p of ['/package.json', '/server/index.js', '/server/middleware/auth.js', '/.env', '/.env.example', '/database/seeds/seed_data.sql', '/../package.json']) {
      const r = await fetch(base + p);
      assert.equal(r.status, 404, `${p} must not be served`);
    }
    const landing = await fetch(base + '/');
    assert.equal(landing.status, 200);
    assert.match(await landing.text(), /Fleet Ops Platform API/);
  });
});

test('API routes require a token and the docs/health endpoints do not', async () => {
  await withServer(async (base) => {
    for (const p of ['/api/customers', '/api/orders', '/api/vendors', '/api/drivers', '/api/analytics/overview']) {
      assert.equal((await fetch(base + p)).status, 401, p);
    }
    assert.equal((await fetch(base + '/api/docs')).status, 200);
    const reg = await fetch(base + '/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(reg.status, 401, 'register is SUPER_ADMIN only');
  });
});

test('dev auth is off by default even with NODE_ENV=development', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(base + '/api/customers')).status, 401);
  });
});
