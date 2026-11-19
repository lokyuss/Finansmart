import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { scryptSync } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { connect, migrate } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
import { createCategories, fillDemo } from '../server/fixtures.mjs';

const account = (email = 'cliente@example.test') => ({
  name: '  Maria da Silva  ', email,
  password: '  senha com espaços  ', passwordConfirmation: '  senha com espaços  ',
});
async function serve(t, db, options) {
  const server = createApp(db, options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((done) => server.close(done)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return async (route, body, { cookie = '', headers = {}, raw } = {}) => {
    const response = await fetch(base + '/api/' + route, {
      method: body === undefined && raw === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-FinanSmart': '1', cookie, ...headers },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    return {
      status: response.status, headers: response.headers,
      cookie: response.headers.get('set-cookie')?.split(';')[0],
      data: response.status === 204 ? null : await response.json(),
    };
  };
}
async function memoryDb(t) {
  const db = await connect('', 'memory://');
  t.after(() => db.close());
  await migrate(db);
  return db;
}

test('cadastro valida os quatro campos no backend sem criar contas inválidas', async (t) => {
  const db = await memoryDb(t);
  const call = await serve(t, db, { authLimit: { limit: 100 } });
  for (const invalid of [
    { name: '' }, { name: '   ' }, { name: 4 }, { name: 'a'.repeat(81) },
    { email: '' }, { email: 'sem-arroba' }, { email: 'a@b' }, { email: 'a b@example.test' },
    { email: 42 }, { email: 'a'.repeat(255) + '@example.test' },
    { password: '' }, { password: '1234567' }, { password: 12345678 },
    { password: 'a'.repeat(129) }, { passwordConfirmation: '' },
    { passwordConfirmation: undefined }, { passwordConfirmation: 5 },
    { passwordConfirmation: 'senha diferente' },
  ]) {
    const result = await call('register', { ...account(), ...invalid });
    assert.equal(result.status, 400);
    assert.equal(typeof result.data.error, 'string');
    assert.equal(result.cookie, undefined);
  }
  assert.equal((await db.query('SELECT * FROM users')).rows.length, 0);
});

test('cadastro normaliza nome/e-mail, mantém senha exata, usa sal e integra sessão/login', async (t) => {
  const db = await memoryDb(t);
  const call = await serve(t, db);
  const created = await call('register', account('  MARIA@Example.Test  '));
  assert.equal(created.status, 201);
  assert.deepEqual(Object.keys(created.data).sort(), ['id', 'isDemo', 'name']);
  assert.equal(created.data.name, 'Maria da Silva');
  assert.equal(created.data.isDemo, false);
  assert.match(created.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(created.headers.get('set-cookie'), /SameSite=Strict/i);
  const stored = (await db.query('SELECT * FROM users WHERE id=$1', [created.data.id])).rows[0];
  assert.equal(stored.email, 'maria@example.test');
  assert.notEqual(stored.password_hash, account().password);
  const [salt, hash] = stored.password_hash.split('.');
  assert.equal(salt.length, 32);
  assert.equal(scryptSync(account().password, salt, 64).toString('hex'), hash);
  assert.equal(JSON.stringify(created.data).includes(account().password), false);
  assert.equal((await call('me', undefined, { cookie: created.cookie })).status, 200);
  const other = await call('register', account('outra@example.test'));
  const otherHash = (await db.query('SELECT password_hash FROM users WHERE id=$1', [other.data.id])).rows[0].password_hash;
  assert.notEqual(stored.password_hash, otherHash);
  assert.equal((await call('logout', {}, { cookie: created.cookie })).status, 204);
  assert.equal((await call('me', undefined, { cookie: created.cookie })).status, 401);
  assert.equal((await call('login', { email: 'MARIA@example.test', password: account().password.trim() })).status, 401);
  assert.equal((await call('login', { email: ' MARIA@example.test ', password: account().password })).status, 200);
});

test('e-mails simultâneos equivalentes geram uma única conta; índice protege escrita direta', async (t) => {
  const db = await memoryDb(t);
  const call = await serve(t, db);
  const results = await Promise.all([
    call('register', account('Concorrente@example.test')),
    call('register', account(' concorrente@EXAMPLE.TEST ')),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.match(results.find((r) => r.status === 409).data.error, /já possui uma conta/);
  assert.equal((await db.query('SELECT * FROM users')).rows.length, 1);
  assert.equal((await db.query('SELECT * FROM sessions')).rows.length, 1);
  await assert.rejects(db.query(
    'INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3)',
    ['Outro', ' CONCORRENTE@example.test ', 'hash-teste']
  ), { code: '23505' });
});

test('cliente começa vazio e não recebe dados ou categorias da demonstração', async (t) => {
  const db = await memoryDb(t);
  const call = await serve(t, db);
  const demo = await call('demo', { month: '2026-11' });
  const initial = await call('overview?month=2026-11', undefined, { cookie: demo.cookie });
  assert.equal(initial.data.transactions.length, 12);
  const registered = await call('register', account());
  const overview = await call('overview?month=2026-11', undefined, { cookie: registered.cookie });
  assert.deepEqual(overview.data.transactions, []);
  assert.equal(overview.data.budgetCents, null);
  assert.ok(overview.data.categories.length > 0);
  assert.ok(overview.data.categories.every((c) => !initial.data.categories.some((d) => d.id === c.id)));
  assert.deepEqual((await call('overview?month=2026-11', undefined, { cookie: demo.cookie })).data, initial.data);
  assert.equal((await call('overview?month=2026-11')).status, 401);
});

test('requisições indevidas, JSON inválido e payload excessivo retornam erros amigáveis', async (t) => {
  const db = await memoryDb(t);
  const call = await serve(t, db);
  for (const headers of [
    { 'X-FinanSmart': '' }, { Origin: 'https://outro.example' },
    { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' },
  ]) assert.equal((await call('register', account(), { headers })).status, 403);
  assert.equal((await call('register', account(), { headers: { 'Content-Type': 'text/plain' } })).status, 415);
  assert.deepEqual((await call('register', {}, { raw: '{' })).data, { error: 'JSON inválido.' });
  assert.equal((await call('register', { name: 'x'.repeat(13000) })).status, 413);
  assert.equal((await db.query('SELECT * FROM users')).rows.length, 0);
});

test('limite de tentativas retorna 429/Retry-After, ignora IP forjado e libera após a janela', async (t) => {
  const db = await memoryDb(t);
  let now = 0;
  const call = await serve(t, db, { authLimit: { now: () => now } });
  for (let i = 0; i < 20; i++)
    assert.equal((await call('register', {})).status, 400);
  const limited = await call('register', account(), { headers: { 'X-Forwarded-For': '203.0.113.2' } });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '900');
  assert.equal((await call('login', {})).status, 429);
  now = 900001;
  assert.equal((await call('register', account())).status, 201);
});

test('falha interna não expõe dados do banco, senha ou hash na resposta/log', async (t) => {
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args));
  const db = { transaction: async () => { throw Object.assign(new Error('segredo do banco'), { code: 'XX000' }); } };
  const call = await serve(t, db);
  const result = await call('register', account());
  assert.equal(result.status, 500);
  assert.deepEqual(result.data, { error: 'Não foi possível concluir a operação. Tente novamente.' });
  assert.deepEqual(logs, [['Erro na API', 'XX000']]);
});

test('Render aceita a origem HTTPS pública exata e emite cookie seguro', async (t) => {
  const db = await memoryDb(t);
  const previous = { RENDER: process.env.RENDER, RENDER_EXTERNAL_URL: process.env.RENDER_EXTERNAL_URL };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const origin = 'https://finansmart.example';
  process.env.RENDER = 'true';
  process.env.RENDER_EXTERNAL_URL = origin + '/';
  const call = await serve(t, db);
  const created = await call('register', account(), { headers: { Origin: origin } });
  assert.equal(created.status, 201);
  assert.match(created.headers.get('set-cookie'), /; Secure(?:;|$)/);
  for (const other of ['http://finansmart.example', origin + ':8080', origin + '.invalid']) {
    assert.equal((await call('register', {}, { headers: { Origin: other } })).status, 403);
  }
  process.env.RENDER_EXTERNAL_URL = 'http://finansmart.example';
  assert.throws(() => createApp(db), /RENDER_EXTERNAL_URL.*HTTPS/);
});

test('inicialização no Render exige DATABASE_URL e mantém credenciais fora dos logs', () => {
  const entry = fileURLToPath(new URL('../server/index.mjs', import.meta.url));
  for (const databaseUrl of ['', '   ', 'postgresql://usuario:senha-ficticia@[']) {
    const result = spawnSync(process.execPath, [entry], {
      env: { ...process.env, RENDER: 'true', DATABASE_URL: databaseUrl },
      encoding: 'utf8', timeout: 10000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, databaseUrl.trim() ? /Falha ao iniciar o banco/ : /Configure DATABASE_URL/);
    assert.doesNotMatch(result.stdout + result.stderr, /usuario:|senha-ficticia/);
  }
});

async function legacyDb(t) {
  const db = await connect('', 'memory://');
  t.after(() => db.close());
  const sql = await readFile(new URL('../db/001_initial.sql', import.meta.url), 'utf8');
  await db.transaction(async (client) => {
    await client.exec(sql);
    await client.exec('CREATE TABLE schema_versions (version integer PRIMARY KEY); INSERT INTO schema_versions VALUES (1);');
  });
  return db;
}

test('migração preserva conta, hash, sessão e finanças; login antigo continua válido', async (t) => {
  const db = await legacyDb(t);
  const salt = 'a'.repeat(32);
  const hash = salt + '.' + scryptSync('senha-legada', salt, 64).toString('hex');
  const user = (await db.query('INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3) RETURNING id',
    ['Conta antiga', ' ANTIGA@Example.Test ', hash])).rows[0];
  await db.transaction(async (client) => {
    await createCategories(client, user.id);
    await fillDemo(client, user.id, '2026-11');
  });
  await db.query('INSERT INTO sessions VALUES ($1,$2,$3)', ['a'.repeat(64), user.id, '2030-01-01']);
  const tables = ['users', 'sessions', 'categories', 'transactions', 'monthly_budgets'];
  const before = await Promise.all(tables.map(async (table) => (await db.query('SELECT * FROM ' + table)).rows));
  await migrate(db);
  await migrate(db);
  const after = await Promise.all(tables.map(async (table) => (await db.query('SELECT * FROM ' + table)).rows));
  before[0][0].email = 'antiga@example.test';
  assert.deepEqual(after, before);
  assert.deepEqual((await db.query('SELECT version FROM schema_versions ORDER BY version')).rows, [{ version: 1 }, { version: 2 }, { version: 3 }]);
  const call = await serve(t, db);
  assert.equal((await call('login', { email: 'antiga@example.test', password: 'senha-legada' })).status, 200);
});

test('migração com duplicidades legadas reverte integralmente, sem mesclar clientes', async (t) => {
  const db = await legacyDb(t);
  for (const email of ['legado@example.test', 'LEGADO@example.test'])
    await db.query('INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3)', ['Legado', email, 'hash-legado']);
  const before = (await db.query('SELECT * FROM users ORDER BY email')).rows;
  await assert.rejects(migrate(db), /Migração interrompida.*Nenhum dado foi alterado/);
  assert.deepEqual((await db.query('SELECT * FROM users ORDER BY email')).rows, before);
  assert.deepEqual((await db.query('SELECT version FROM schema_versions')).rows, [{ version: 1 }]);
});

test('cadastro persiste em disco e permite login após fechar e reabrir o banco', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'finansmart-registration-'));
  let db;
  t.after(async () => {
    if (db) await db.close();
    assert.ok(resolve(folder).startsWith(resolve(tmpdir()) + sep));
    await rm(folder, { recursive: true, force: true });
  });
  db = await connect('', folder);
  await migrate(db);
  const call = await serve(t, db);
  const created = await call('register', account());
  assert.equal(created.status, 201);
  await db.close();
  db = await connect('', folder);
  await migrate(db);
  const reopened = await serve(t, db);
  const logged = await reopened('login', { email: account().email, password: account().password });
  assert.equal(logged.status, 200);
  assert.equal(logged.data.id, created.data.id);
});
