import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect, migrate } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
let db, server, base, a, b, mod;
const month = '2026-04';
async function call(path, method = 'GET', body, user) {
  const r = await fetch(base + '/api/' + path, { method, headers: { 'Content-Type': 'application/json', 'X-FinanSmart': '1', cookie: user?.cookie ?? '' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, cookie: r.headers.get('set-cookie')?.split(';')[0], data: r.status === 204 ? null : await r.json() };
}
const c = (u, path, method, body) => call('community/' + path, method, body, u);
async function register(email) {
  const r = await call('register', 'POST', { name: 'Nome privado', email, password: 'test-password', passwordConfirmation: 'test-password', moderator: true });
  assert.equal(r.status, 201); return { ...r.data, cookie: r.cookie };
}
async function topic(user = a, extra = {}) {
  const r = await c(user, 'topics', 'POST', { title: 'Organizar o mês', body: 'Como vocês se organizam?', theme: 'Organização financeira', ...extra });
  assert.equal(r.status, 201, JSON.stringify(r.data)); return r.data.id;
}
async function preview(user = a, extra = {}) {
  return c(user, 'previews', 'POST', { title: 'Meu exemplo', body: 'Planejamento pessoal', month, mode: 'percent', contexts: ['Estudante'], categories: [{ id: a.expense.id, plannedCents: 150000 }], ...extra });
}
async function publish(extra = {}) {
  const p = await preview(a, extra); assert.equal(p.status, 201, JSON.stringify(p.data));
  const r = await c(a, 'budgets', 'POST', { previewId: p.data.id, confirm: true });
  assert.equal(r.status, 201, JSON.stringify(r.data)); return { id: r.data.id, preview: p.data };
}
before(async () => {
  db = await connect('', 'memory://'); await migrate(db); await migrate(db);
  server = createApp(db, { authLimit: { limit: 100 } }).listen(0, '127.0.0.1'); await once(server, 'listening');
  base = 'http://127.0.0.1:' + server.address().port;
  a = await register('a@example.test'); b = await register('b@example.test'); mod = await register('moderator@example.test');
  const overview = (await call('overview?month=' + month, 'GET', undefined, a)).data;
  a.expense = overview.categories.find(x => x.kind === 'expense'); a.income = overview.categories.find(x => x.kind === 'income');
  a.omitted = overview.categories.find(x => x.kind === 'expense' && x.id !== a.expense.id);
  for (const [category, amount] of [[a.income, 100000], [a.expense, 120000], [a.omitted, 20000]]) {
    const r = await call('transactions', 'POST', { categoryId: category.id, kind: category.kind, amountCents: amount, description: 'Descrição privada', date: month + '-02' }, a);
    assert.equal(r.status, 201); if (category === a.expense) a.transactionId = r.data.id;
  }
});
after(async () => { if (server) await new Promise(r => server.close(r)); if (db) await db.close(); });

test('autenticação, demonstração, CSRF, perfil e ausência de promoção pelo frontend', async () => {
  assert.equal((await c(null, 'content')).status, 401);
  assert.equal((await c(null, 'topics', 'POST', {})).status, 401);
  const demo = await call('demo', 'POST', { month });
  assert.equal((await c(demo, 'topics', 'POST', {})).status, 403);
  assert.equal((await c(demo, 'previews', 'POST', {})).status, 403);
  assert.equal((await c(a, 'profile', 'PUT', { displayName: 'Aprendiz', moderator: true })).status, 204);
  assert.deepEqual((await c(a, 'profile')).data, { displayName: 'Aprendiz', moderator: false });
  assert.equal((await c(a, 'reports')).status, 403);
  const r = await fetch(base + '/api/community/topics', { method: 'POST', headers: { 'Content-Type': 'application/json', cookie: a.cookie }, body: '{}' });
  assert.equal(r.status, 403);
});

test('tópicos, busca, respostas, edição/exclusão própria e reação/favoritos únicos', async () => {
  const tid = await topic();
  const r = await c(b, `content/${tid}/replies`, 'POST', { body: '<script>alert(1)</script> Texto seguro' });
  assert.equal(r.status, 201); const rid = r.data.id;
  const record = (await c(b, 'content/' + tid)).data;
  assert.equal(record.displayName, 'Aprendiz'); assert.equal(record.replyCount, 1);
  assert.ok(!JSON.stringify(record).includes('Nome privado')); assert.ok(!JSON.stringify(record).includes('@'));
  assert.equal((await c(a, `content?kind=topic&q=Organizar&theme=${encodeURIComponent('Organização financeira')}`)).data.items.length, 1);
  assert.equal((await c(a, `content?kind=reply&parent=${tid}`)).data.items[0].body, '<script>alert(1)</script> Texto seguro');
  for (const [user, target] of [[b, tid], [a, rid]]) {
    assert.equal((await c(user, 'content/' + target, 'PUT', { title: 'Roubo', body: 'Outro', theme: 'Metas' })).status, 403);
    assert.equal((await c(user, 'content/' + target, 'DELETE', {})).status, 404);
  }
  assert.equal((await c(b, 'content/' + rid, 'PUT', { body: 'Resposta editada' })).status, 204);
  assert.equal((await c(a, 'content/' + tid, 'PUT', { title: 'Título editado', body: 'Pergunta editada', theme: 'Metas' })).status, 204);
  for (let n = 0; n < 2; n++) {
    assert.equal((await c(a, `content/${rid}/helpful`, 'PUT', {})).status, 204);
    assert.equal((await c(b, `content/${tid}/save`, 'PUT', {})).status, 204);
  }
  assert.equal((await c(a, 'content/' + rid)).data.helpfulCount, 1);
  assert.equal((await c(b, 'content?saved=true')).data.items.length, 1);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM community_saves WHERE content_id=$1', [tid])).rows[0].n, 1);
  await c(a, `content/${rid}/helpful`, 'DELETE', {}); await c(b, `content/${tid}/save`, 'DELETE', {});
  assert.equal((await c(a, 'content/' + rid)).data.helpfulCount, 0);
  await c(b, 'content/' + rid, 'DELETE', {}); assert.equal((await c(a, 'content/' + rid)).status, 404);
  await c(a, 'content/' + tid, 'DELETE', {}); assert.equal((await c(b, 'content/' + tid)).status, 404);
});

test('percentuais preservam base, excedem 100%, omitem categorias e nunca armazenam absolutos', async () => {
  const { id: bid, preview: p } = await publish();
  assert.deepEqual(p.snapshot.categories, [{ name: a.expense.name, planned: 150, actual: 120 }]);
  assert.equal(p.snapshot.selectedOnly, true);
  const r = await c(b, 'content/' + bid); assert.equal(r.status, 200);
  assert.deepEqual(r.data.snapshot, p.snapshot);
  const raw = JSON.stringify(r.data);
  for (const forbidden of ['100000', '150000', '120000', '20000', 'Descrição privada', a.omitted.name, a.expense.id, 'income', 'amountCents', 'plannedCents']) assert.ok(!raw.includes(forbidden), forbidden);
  const stored = (await db.query('SELECT snapshot FROM community_content WHERE id=$1', [bid])).rows[0].snapshot;
  assert.deepEqual(stored, p.snapshot);
  const results = (await c(b, 'content?kind=budget&context=Estudante&status=closed&q=Meu')).data.items;
  assert.ok(results.some(x => x.id === bid));
  assert.equal((await c(b, 'content?kind=budget&context=Estudante&status=ongoing')).data.items.length, 0);
});

test('receita zero, seleção e propriedade são validadas; valores realizados enviados são ignorados', async () => {
  assert.equal((await preview(a, { month: '2025-01' })).status, 400);
  const zeroMoney = await preview(a, { month: '2025-01', mode: 'money' });
  assert.equal(zeroMoney.status, 201); assert.equal(zeroMoney.data.snapshot.categories[0].actual, 0);
  assert.equal((await preview(a, { categories: [] })).status, 400);
  for (const category of [null, 'categoria', 1, [], {}]) {
    assert.equal((await preview(a, { categories: [category] })).status, 400);
  }
  assert.equal((await preview(a, { categories: [{ id: a.income.id, plannedCents: 1 }] })).status, 400);
  assert.equal((await preview(a, { categories: [{ id: a.expense.id, plannedCents: -1 }] })).status, 400);
  assert.equal((await preview(b)).status, 400);
  const p = await preview(a, { mode: 'money', actual: 1, income: 1, categories: [{ id: a.expense.id, plannedCents: 30000, actual: 1 }] });
  assert.equal(p.status, 201); assert.equal(p.data.snapshot.categories[0].actual, 120000);
  assert.equal(p.data.snapshot.categories[0].planned, 30000);
  const published = await c(a, 'budgets', 'POST', { previewId: p.data.id, confirm: true });
  assert.equal(published.status, 201);
  assert.equal((await c(b, 'content/' + published.data.id)).data.snapshot.mode, 'money');
});

test('prévia é privada, exige confirmação, é consumida uma vez e snapshot é imutável', async () => {
  const p = await preview(); assert.equal(p.status, 201);
  assert.equal((await c(b, 'budgets', 'POST', { previewId: p.data.id, confirm: true })).status, 409);
  assert.equal((await c(a, 'budgets', 'POST', { previewId: p.data.id })).status, 400);
  await call('transactions/' + a.transactionId, 'PUT', { categoryId: a.expense.id, kind: 'expense', description: 'Mudou', date: month + '-02', amountCents: 99999 }, a);
  const r = await c(a, 'budgets', 'POST', { previewId: p.data.id, confirm: true }); assert.equal(r.status, 201);
  assert.equal((await c(a, 'budgets', 'POST', { previewId: p.data.id, confirm: true })).status, 409);
  assert.deepEqual((await c(b, 'content/' + r.data.id)).data.snapshot, p.data.snapshot);
  await call('transactions/' + a.transactionId, 'DELETE', {}, a);
  await c(a, 'content/' + r.data.id, 'PUT', { title: 'Novo título', body: 'Novo contexto', contexts: ['Divide despesas'], snapshot: { categories: [] } });
  const changed = (await c(b, 'content/' + r.data.id)).data;
  assert.deepEqual(changed.snapshot, p.data.snapshot); assert.equal(changed.title, 'Novo título');
  assert.equal((await call('overview?month=' + month, 'GET', undefined, a)).data.budgetCents, null);
});

test('exclusão remove acesso/favoritos e vínculo passa a indicar orçamento removido', async () => {
  const budget = await publish(); const tid = await topic(b, { linkedBudget: budget.id });
  await c(b, `content/${budget.id}/save`, 'PUT', {});
  assert.equal((await c(b, 'content/' + tid)).data.linkedBudget, budget.id);
  assert.equal((await c(a, 'content/' + budget.id, 'DELETE', {})).status, 204);
  assert.equal((await c(a, 'content/' + budget.id)).status, 404);
  assert.equal((await c(b, 'content/' + budget.id)).status, 404);
  assert.equal((await db.query('SELECT * FROM community_saves WHERE content_id=$1', [budget.id])).rows.length, 0);
  const linked = (await c(b, 'content/' + tid)).data;
  assert.equal(linked.hadBudget, true); assert.equal(linked.linkedBudget, null); assert.equal(linked.snapshot, null);
});

test('bloqueio oculta conteúdos e impede novas interações nas duas direções; desbloqueio restaura', async () => {
  const tid = await topic(); const bid = (await publish()).id;
  const rid = (await c(b, `content/${tid}/replies`, 'POST', { body: 'Resposta' })).data.id;
  await c(a, 'blocks/' + b.id, 'PUT', {});
  assert.equal((await c(a, 'blocks')).data[0].id, b.id);
  assert.equal((await c(b, 'content/' + tid)).status, 404);
  assert.equal((await c(a, 'content/' + rid)).status, 404);
  assert.equal((await c(a, 'content/' + tid)).data.replyCount, 0);
  assert.ok(!(await c(b, 'content')).data.items.some(x => x.id === tid));
  for (const [path, method, body] of [[`content/${tid}/replies`, 'POST', { body: 'Impedido' }], [`content/${tid}/save`, 'PUT', {}], [`content/${bid}/reports`, 'POST', { reason: 'Teste' }]]) assert.equal((await c(b, path, method, body)).status, 404);
  assert.equal((await c(a, `content/${rid}/helpful`, 'PUT', {})).status, 404);
  assert.equal((await c(b, 'topics', 'POST', { title: 'Link', body: 'Link bloqueado', theme: 'Metas', linkedBudget: bid })).status, 404);
  await c(a, 'blocks/' + b.id, 'DELETE', {});
  assert.equal((await c(b, 'content/' + tid)).status, 200);
});

test('denúncias únicas, acesso moderador seguro e ocultação de orçamento/tópico/resposta', async () => {
  await db.query('INSERT INTO community_profiles(user_id,moderator) VALUES($1,true)', [mod.id]);
  const tid = await topic(); const bid = (await publish()).id;
  const rid = (await c(a, `content/${tid}/replies`, 'POST', { body: 'Resposta denunciada' })).data.id;
  const linked = await topic(b, { linkedBudget: bid });
  for (const target of [tid, bid, rid]) {
    assert.equal((await c(b, `content/${target}/reports`, 'POST', { reason: '' })).status, 400);
    for (let i = 0; i < 2; i++) assert.equal((await c(b, `content/${target}/reports`, 'POST', { reason: 'Conteúdo inadequado' })).status, 204);
    assert.equal((await c(a, 'moderation/' + target, 'PUT', {})).status, 403);
  }
  const reports = await c(mod, 'reports'); assert.equal(reports.status, 200); assert.equal(reports.data.length, 3);
  assert.ok(!JSON.stringify(reports.data).includes('@'));
  for (const target of [rid, bid, tid]) {
    assert.equal((await c(mod, 'moderation/' + target, 'PUT', {})).status, 204);
    assert.equal((await c(b, 'content/' + target)).status, 404);
  }
  assert.equal((await c(b, 'content/' + linked)).data.linkedBudget, null);
  assert.equal((await c(b, `content?kind=reply&parent=${tid}`)).status, 404);
  assert.equal((await c(a, 'content/' + tid, 'DELETE', {})).status, 204);
});

test('paginação limitada, validação, prévia expirada e limite persistente de frequência', async () => {
  for (const q of ['limit=51', 'limit=0', 'page=-1', 'page=1.5']) assert.equal((await c(a, 'content?' + q)).status, 400);
  const list = await c(a, 'content?limit=1'); assert.equal(list.data.items.length, 1); assert.equal(list.data.hasMore, true);
  assert.equal((await c(a, 'topics', 'POST', { title: 'x'.repeat(121), body: 'Texto', theme: 'Metas' })).status, 400);
  assert.equal((await c(a, 'content/not-a-uuid')).status, 400);
  const p = await preview(); await db.query("UPDATE community_previews SET expires_at=now()-interval '1 minute' WHERE id=$1", [p.data.id]);
  assert.equal((await c(a, 'budgets', 'POST', { previewId: p.data.id, confirm: true })).status, 409);
  await db.query("UPDATE community_limits SET count=20 WHERE user_id=$1 AND bucket='topic'", [a.id]);
  assert.equal((await c(a, 'topics', 'POST', { title: 'Limite', body: 'Texto', theme: 'Metas' })).status, 429);
  await db.query("UPDATE community_limits SET window_start=now()-interval '2 hours' WHERE user_id=$1", [a.id]);
  assert.equal((await c(a, 'topics', 'POST', { title: 'Liberado', body: 'Texto', theme: 'Metas' })).status, 201);
});
