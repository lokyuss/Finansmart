import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { connect, migrate } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';

let db, server, base;
const account = {
  name: 'Teste',
  email: randomUUID() + '@example.test',
  password: 'somente-teste-123',
  passwordConfirmation: 'somente-teste-123',
};
const month = '2026-04';
async function call(path, method = 'GET', body, cookie = '') {
  const response = await fetch(base + '/api/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-FinanSmart': '1',
      cookie,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: response.status,
    data: response.status === 204 ? null : await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
before(async () => {
  db = await connect(process.env.TEST_DATABASE_URL ?? '', 'memory://');
  await migrate(db);
  await migrate(db);
  server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  if (db) {
    await db.query('DELETE FROM users WHERE email=$1', [account.email]);
    await db.close();
  }
});
test('contas, lançamentos, categorias, orçamento, isolamento e sessão', async () => {
  assert.equal((await call('me')).status, 401);
  const user = await call('register', 'POST', account);
  assert.equal(user.status, 201);
  assert.equal((await call('register', 'POST', account)).status, 409);
  assert.equal(
    (await call('login', 'POST', { ...account, password: 'senha-errada' }))
      .status,
    401
  );
  const login = await call('login', 'POST', account);
  assert.equal(login.status, 200);
  const use = (route, method, body) => call(route, method, body, login.cookie);
  const read = async (m = month) => (await use('overview?month=' + m)).data;
  assert.deepEqual((await read()).transactions, []);
  const newCat = await use('categories', 'POST', {
    kind: 'expense',
    name: 'Livros',
  });
  assert.equal(newCat.status, 201);
  assert.equal(
    (await use('categories', 'POST', { kind: 'expense', name: 'livros' }))
      .status,
    409
  );
  const entry = {
    kind: 'expense',
    description: 'Livro de estatística',
    categoryId: newCat.data.id,
    amountCents: 3499,
    date: month + '-30',
  };
  for (const invalid of [
    { amountCents: 0 },
    { amountCents: 1.5 },
    { date: month + '-31' },
    { kind: 'income' },
  ]) {
    assert.equal(
      (await use('transactions', 'POST', { ...entry, ...invalid })).status,
      400
    );
  }
  const added = await use('transactions', 'POST', entry);
  assert.equal(added.status, 201);
  const income = (await read()).categories.find((c) => c.kind === 'income');
  assert.equal(
    (
      await use('transactions', 'POST', {
        ...entry,
        categoryId: income.id,
        kind: 'income',
        amountCents: 200000,
      })
    ).status,
    201
  );
  await use('budget', 'PUT', { month, limitCents: 150000 });
  assert.equal(
    (await use('budget', 'PUT', { month, limitCents: 170000 })).status,
    204
  );
  const summary = await read();
  assert.equal(summary.budgetCents, 170000);
  assert.equal(summary.transactions.length, 2);
  assert.equal(
    summary.transactions.find((t) => t.id === added.data.id).amountCents,
    3499
  );
  assert.equal((await read('2026-05')).transactions.length, 0);
  assert.equal((await read('2026-05')).budgetCents, null);
  const demo = await call('demo', 'POST', { month });
  assert.equal(demo.status, 201);
  const demoRead = await call(
    'overview?month=' + month,
    'GET',
    undefined,
    demo.cookie
  );
  assert.equal(demoRead.data.transactions.length, 12);
  assert.equal(demoRead.data.budgetCents, 380000);
  assert.equal(
    (await call('transactions', 'POST', entry, demo.cookie)).status,
    400
  );
  assert.equal(
    (
      await call(
        'transactions/' + added.data.id,
        'DELETE',
        undefined,
        demo.cookie
      )
    ).status,
    404
  );
  assert.equal((await call('logout', 'POST', {}, demo.cookie)).status, 204);
  assert.equal(
    (await use('transactions/' + added.data.id, 'DELETE')).status,
    204
  );
  assert.equal((await read()).transactions.length, 1);
  assert.equal((await use('logout', 'POST', {})).status, 204);
  assert.equal((await use('me')).status, 401);
});

test('edição preserva o lançamento, valida a categoria e transfere entre meses', async (t) => {
  const owner = await call('demo', 'POST', { month });
  t.after(() => call('logout', 'POST', {}, owner.cookie));
  const second = await call('demo', 'POST', { month });
  t.after(() => call('logout', 'POST', {}, second.cookie));
  const read = async (period, cookie = owner.cookie) =>
    (await call('overview?month=' + period, 'GET', undefined, cookie)).data;
  const before = await read(month);
  const secondAccount = await read(month, second.cookie);
  const entry = before.transactions.find((row) => row.kind === 'expense');
  const path = 'transactions/' + entry.id;
  const destination = '2026-05';
  const corrected = {
    kind: 'income',
    description: 'Reembolso de material',
    amountCents: 4790,
    date: destination + '-01',
    categoryId: before.categories.find((category) => category.kind === 'income')
      .id,
  };
  const otherCategory = secondAccount.categories.find(
    (category) => category.kind === 'income'
  ).id;
  assert.equal((await call(path, 'PUT', corrected)).status, 401);
  assert.equal(
    (
      await call(
        path,
        'PUT',
        { ...corrected, categoryId: otherCategory },
        second.cookie
      )
    ).status,
    404
  );
  for (const changes of [
    { amountCents: 0 },
    { date: month + '-31' },
    { categoryId: entry.categoryId },
    { categoryId: otherCategory },
  ]) {
    assert.equal(
      (await call(path, 'PUT', { ...corrected, ...changes }, owner.cookie))
        .status,
      400
    );
  }
  assert.deepEqual((await read(month)).transactions, before.transactions);
  assert.equal((await call(path, 'PUT', corrected, owner.cookie)).status, 204);
  assert.equal((await call(path, 'PUT', corrected, owner.cookie)).status, 204);
  assert.deepEqual(
    (await read(month)).transactions,
    before.transactions.filter((row) => row.id !== entry.id)
  );
  assert.deepEqual((await read(destination)).transactions, [
    { id: entry.id, ...corrected },
  ]);
});
