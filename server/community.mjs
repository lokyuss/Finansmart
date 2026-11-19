import express from 'express';

export const themes = ['Organização financeira', 'Economia no dia a dia', 'Dívidas', 'Metas', 'Dúvidas de iniciantes'];
export const contexts = ['Estudante', 'Mora sozinho', 'Divide despesas', 'Tem dependentes'];
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const text = (v, max, optional = false) => {
  if (typeof v !== 'string' || v.trim().length > max || (!optional && !v.trim())) fail(400, 'Confira os campos e seus limites de tamanho.');
  return v.trim();
};
const id = v => {
  if (typeof v !== 'string' || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(v)) fail(400, 'Identificador inválido.');
  return v;
};
const contextList = v => {
  if (!Array.isArray(v) || v.length > 4 || v.some(x => !contexts.includes(x))) fail(400, 'Contextos inválidos.');
  return [...new Set(v)];
};
const metadata = b => ({ title: text(b.title, 120), body: text(b.body ?? '', 5000, true), contexts: contextList(b.contexts ?? []) });
const pageOf = req => {
  const page = Number(req.query.page ?? 1), limit = Number(req.query.limit ?? 12);
  if (!Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 50) fail(400, 'Paginação inválida.');
  return { page, limit, offset: (page - 1) * limit };
};
// Both directions are excluded, so blocked users cannot discover or interact with one another.
const visible = `NOT c.hidden AND NOT EXISTS (SELECT 1 FROM community_blocks b WHERE
 (b.user_id=$1 AND b.blocked_id=c.author_id) OR (b.blocked_id=$1 AND b.user_id=c.author_id))`;
const fields = `c.id,c.author_id AS "authorId",COALESCE(p.display_name,'Participante') AS "displayName",
 c.kind,c.title,c.body,c.theme,c.parent_id AS "parentId",c.had_budget AS "hadBudget",c.contexts,c.snapshot,c.created_at AS "createdAt",
 EXISTS(SELECT 1 FROM community_saves s WHERE s.user_id=$1 AND s.content_id=c.id) AS saved,
 EXISTS(SELECT 1 FROM community_helpful h WHERE h.user_id=$1 AND h.content_id=c.id) AS helpful,
 (SELECT count(*)::int FROM community_helpful h WHERE h.content_id=c.id) AS "helpfulCount",
 (SELECT count(*)::int FROM community_content r WHERE r.parent_id=c.id AND NOT r.hidden AND NOT EXISTS
 (SELECT 1 FROM community_blocks b WHERE (b.user_id=$1 AND b.blocked_id=r.author_id) OR (b.blocked_id=$1 AND b.user_id=r.author_id))) AS "replyCount",
 CASE WHEN EXISTS(SELECT 1 FROM community_content bc WHERE bc.id=c.linked_budget AND NOT bc.hidden AND NOT EXISTS
 (SELECT 1 FROM community_blocks b WHERE (b.user_id=$1 AND b.blocked_id=bc.author_id) OR (b.blocked_id=$1 AND b.user_id=bc.author_id))) THEN c.linked_budget ELSE NULL END AS "linkedBudget"`;
const from = ' FROM community_content c LEFT JOIN community_profiles p ON p.user_id=c.author_id ';

export function communityRouter(db) {
  const router = express.Router();
  router.use((req, _res, next) => {
    if (req.user.isDemo) fail(403, 'A comunidade está disponível em contas pessoais. A demonstração não publica conteúdo persistente.');
    next();
  });
  async function limited(client, user, bucket, max) {
    const { rows } = await client.query(`INSERT INTO community_limits(user_id,bucket) VALUES($1,$2)
      ON CONFLICT(user_id,bucket) DO UPDATE SET
      count=CASE WHEN community_limits.window_start < now()-interval '1 hour' THEN 1 ELSE community_limits.count+1 END,
      window_start=CASE WHEN community_limits.window_start < now()-interval '1 hour' THEN now() ELSE community_limits.window_start END
      RETURNING count`, [user, bucket]);
    if (rows[0].count > max) fail(429, 'Limite de frequência atingido. Tente novamente em uma hora.');
  }
  async function get(client, user, contentId) {
    const { rows } = await client.query('SELECT ' + fields + from + ' WHERE c.id=$2 AND ' + visible, [user, id(contentId)]);
    const record = rows[0];
    if (!record) fail(404, 'Conteúdo indisponível ou removido.');
    if (record.kind === 'reply') await get(client, user, record.parentId);
    return record;
  }
  async function moderator(user) {
    const { rows } = await db.query('SELECT moderator FROM community_profiles WHERE user_id=$1', [user]);
    if (!rows[0]?.moderator) fail(403, 'Área restrita à moderação.');
  }
  router.get('/profile', async (req, res) => {
    const { rows } = await db.query('SELECT display_name AS "displayName",moderator FROM community_profiles WHERE user_id=$1', [req.user.id]);
    res.json(rows[0] ?? { displayName: 'Participante', moderator: false });
  });
  router.put('/profile', async (req, res) => {
    await db.query(`INSERT INTO community_profiles(user_id,display_name) VALUES($1,$2)
      ON CONFLICT(user_id) DO UPDATE SET display_name=EXCLUDED.display_name`, [req.user.id, text(req.body.displayName, 60)]);
    res.sendStatus(204);
  });
  router.get('/blocks', async (req, res) => {
    const { limit, offset } = pageOf(req);
    res.json((await db.query(`SELECT b.blocked_id AS id,COALESCE(p.display_name,'Participante') AS "displayName"
      FROM community_blocks b LEFT JOIN community_profiles p ON p.user_id=b.blocked_id WHERE b.user_id=$1 ORDER BY b.blocked_id LIMIT $2 OFFSET $3`, [req.user.id, limit, offset])).rows);
  });
  router.put('/blocks/:id', async (req, res) => {
    const target = id(req.params.id);
    if (target === req.user.id) fail(400, 'Não é possível bloquear a própria conta.');
    const found = await db.query('SELECT id FROM users WHERE id=$1 AND NOT is_demo', [target]);
    if (!found.rows.length) fail(404, 'Perfil indisponível.');
    await db.query('INSERT INTO community_blocks VALUES($1,$2) ON CONFLICT DO NOTHING', [req.user.id, target]);
    res.sendStatus(204);
  });
  router.delete('/blocks/:id', async (req, res) => {
    await db.query('DELETE FROM community_blocks WHERE user_id=$1 AND blocked_id=$2', [req.user.id, id(req.params.id)]);
    res.sendStatus(204);
  });
  router.get('/content', async (req, res) => {
    const { page, limit, offset } = pageOf(req);
    const kind = req.query.kind ?? 'topic';
    if (!['topic', 'budget', 'reply'].includes(kind)) fail(400, 'Tipo inválido.');
    const args = [req.user.id, kind];
    let where = visible + ' AND c.kind=$2';
    const add = (sql, value) => { args.push(value); where += ' AND ' + sql.replace('?', '$' + args.length); };
    if (kind === 'reply') {
      const parent = await get(db, req.user.id, req.query.parent);
      if (parent.kind !== 'topic') fail(400, 'Tópico inválido.');
      add('c.parent_id=?', parent.id);
    }
    if (req.query.q) add('c.title ILIKE ?', '%' + text(req.query.q, 120) + '%');
    if (req.query.theme) { if (!themes.includes(req.query.theme)) fail(400, 'Tema inválido.'); add('c.theme=?', req.query.theme); }
    if (req.query.context) { if (!contexts.includes(req.query.context)) fail(400, 'Contexto inválido.'); add('c.contexts @> ?::jsonb', JSON.stringify([req.query.context])); }
    if (req.query.status) {
      if (!['ongoing','closed'].includes(req.query.status)) fail(400, 'Situação inválida.');
      add("c.snapshot->>'status'=?", req.query.status);
    }
    if (req.query.saved === 'true') where += ' AND EXISTS(SELECT 1 FROM community_saves s WHERE s.content_id=c.id AND s.user_id=$1)';
    args.push(limit + 1, offset);
    const { rows } = await db.query('SELECT ' + fields + from + ' WHERE ' + where + ` ORDER BY c.created_at ${kind === 'reply' ? 'ASC' : 'DESC'},c.id LIMIT $${args.length - 1} OFFSET $${args.length}`, args);
    res.json({ items: rows.slice(0, limit), page, hasMore: rows.length > limit });
  });
  router.get('/content/:id', async (req, res) => res.json(await get(db, req.user.id, req.params.id)));
  router.post('/topics', async (req, res) => {
    const title = text(req.body.title, 120), body = text(req.body.body, 5000), theme = req.body.theme;
    if (!themes.includes(theme)) fail(400, 'Escolha um tema.');
    const result = await db.transaction(async client => {
      await limited(client, req.user.id, 'topic', 20);
      let linked = null;
      if (req.body.linkedBudget) {
        const budget = await get(client, req.user.id, req.body.linkedBudget);
        if (budget.kind !== 'budget') fail(400, 'Orçamento inválido.');
        linked = budget.id;
      }
      return (await client.query(`INSERT INTO community_content(author_id,kind,title,body,theme,linked_budget,had_budget)
        VALUES($1,'topic',$2,$3,$4,$5,$6) RETURNING id`, [req.user.id, title, body, theme, linked, !!linked])).rows[0];
    });
    res.status(201).json(result);
  });
  router.post('/content/:id/replies', async (req, res) => {
    const body = text(req.body.body, 5000);
    const result = await db.transaction(async client => {
      const parent = await get(client, req.user.id, req.params.id);
      if (parent.kind !== 'topic') fail(400, 'Respostas pertencem a tópicos.');
      await limited(client, req.user.id, 'reply', 60);
      return (await client.query("INSERT INTO community_content(author_id,kind,body,parent_id) VALUES($1,'reply',$2,$3) RETURNING id", [req.user.id, body, parent.id])).rows[0];
    });
    res.status(201).json(result);
  });
  router.put('/content/:id', async (req, res) => {
    await db.transaction(async client => {
      const record = await get(client, req.user.id, req.params.id);
      if (record.authorId !== req.user.id) fail(403, 'Você só pode editar seu conteúdo.');
      const meta = record.kind === 'reply' ? { title: '', body: text(req.body.body, 5000), contexts: [] } : metadata(req.body);
      if (record.kind === 'topic' && (!themes.includes(req.body.theme) || !meta.body)) fail(400, 'Informe texto e tema.');
      await client.query('UPDATE community_content SET title=$2,body=$3,contexts=$4,theme=$5 WHERE id=$1', [record.id, meta.title, meta.body, JSON.stringify(meta.contexts), record.kind === 'topic' ? req.body.theme : null]);
    });
    res.sendStatus(204);
  });
  router.delete('/content/:id', async (req, res) => {
    // Owners may remove their own content even when hidden by moderation.
    const result = await db.query('DELETE FROM community_content WHERE id=$1 AND author_id=$2 RETURNING id', [id(req.params.id), req.user.id]);
    if (!result.rows.length) fail(404, 'Conteúdo não encontrado na sua conta.');
    res.sendStatus(204);
  });
  for (const [route, table, allowed] of [['save', 'community_saves', ['topic','budget']], ['helpful', 'community_helpful', ['reply']]]) {
    for (const method of ['put','delete']) router[method]('/content/:id/' + route, async (req, res) => {
      await db.transaction(async client => {
        const record = await get(client, req.user.id, req.params.id);
        if (!allowed.includes(record.kind)) fail(400, 'Operação inválida para este conteúdo.');
        await client.query(method === 'put' ? `INSERT INTO ${table} VALUES($1,$2) ON CONFLICT DO NOTHING` : `DELETE FROM ${table} WHERE user_id=$1 AND content_id=$2`, [req.user.id, record.id]);
      });
      res.sendStatus(204);
    });
  }
  router.post('/content/:id/reports', async (req, res) => {
    const reason = text(req.body.reason, 1000);
    await db.transaction(async client => {
      const record = await get(client, req.user.id, req.params.id);
      await limited(client, req.user.id, 'report', 15);
      await client.query('INSERT INTO community_reports(reporter_id,content_id,reason) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [req.user.id, record.id, reason]);
    });
    res.sendStatus(204);
  });
  router.post('/previews', async (req, res) => {
    const meta = metadata(req.body), month = req.body.month, mode = req.body.mode, selected = req.body.categories;
    if (typeof month !== 'string' || !/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(month)) fail(400, 'Mês inválido.');
    const currentMonth = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());
    if (month > currentMonth) fail(400, 'Escolha um mês atual ou encerrado.');
    if (!['percent','money'].includes(mode) || !Array.isArray(selected) || !selected.length || selected.length > 50) fail(400, 'Selecione de 1 a 50 categorias e o modo de exibição.');
    if (selected.some(c => !c || typeof c !== 'object' || Array.isArray(c))) fail(400, 'Seleção de categorias inválida.');
    const selectedIds = selected.map(c => id(c.id));
    if (new Set(selectedIds).size !== selected.length || selected.some(c => !Number.isInteger(c.plannedCents) || c.plannedCents < 0 || c.plannedCents > 2147483647)) fail(400, 'Planejamento inválido. Informe centavos inteiros não negativos.');
    const result = await db.transaction(async client => {
      await limited(client, req.user.id, 'preview', 60);
      // A single statement reads all financial inputs from one database snapshot.
      const { rows } = await client.query(`SELECT c.id,c.name,
        COALESCE((SELECT sum(t.amount_cents) FROM transactions t WHERE t.user_id=c.user_id AND t.category_id=c.id AND t.booked_on >= $2::date AND t.booked_on < $2::date+interval '1 month'),0)::text AS actual,
        COALESCE((SELECT sum(t.amount_cents) FROM transactions t WHERE t.user_id=c.user_id AND t.kind='income' AND t.booked_on >= $2::date AND t.booked_on < $2::date+interval '1 month'),0)::text AS income
        FROM categories c WHERE c.user_id=$1 AND c.kind='expense' ORDER BY c.name,c.id`, [req.user.id, month + '-01']);
      if (selectedIds.some(x => !rows.some(c => c.id === x))) fail(400, 'Selecione apenas categorias de despesas da sua conta.');
      const income = Number(rows[0]?.income ?? 0);
      if (mode === 'percent' && income <= 0) fail(400, 'Percentuais indisponíveis: a receita registrada neste mês é zero ou negativa. Escolha outro mês ou compartilhe valores em reais.');
      const categories = rows.filter(c => selectedIds.includes(c.id)).map(c => {
        const planned = selected.find(x => x.id === c.id).plannedCents;
        return { name: c.name, planned: mode === 'percent' ? Math.round(planned / income * 10000) / 100 : planned,
          actual: mode === 'percent' ? Math.round(Number(c.actual) / income * 10000) / 100 : Number(c.actual) };
      });
      const snapshot = { month, mode, status: month === currentMonth ? 'ongoing' : 'closed', selectedOnly: selected.length < rows.length, categories };
      const payload = { ...meta, snapshot };
      await client.query('DELETE FROM community_previews WHERE user_id=$1 AND expires_at<now()', [req.user.id]);
      const preview = (await client.query('INSERT INTO community_previews(user_id,payload) VALUES($1,$2) RETURNING id', [req.user.id, JSON.stringify(payload)])).rows[0];
      return { ...preview, ...payload };
    });
    res.status(201).json(result);
  });
  router.post('/budgets', async (req, res) => {
    if (req.body.confirm !== true) fail(400, 'Confirme a publicação após conferir a prévia.');
    const result = await db.transaction(async client => {
      await limited(client, req.user.id, 'budget', 10);
      const { rows } = await client.query('DELETE FROM community_previews WHERE id=$1 AND user_id=$2 AND expires_at>now() RETURNING payload', [id(req.body.previewId), req.user.id]);
      if (!rows.length) fail(409, 'Prévia expirada ou já publicada. Gere uma nova prévia.');
      const p = rows[0].payload;
      return (await client.query(`INSERT INTO community_content(author_id,kind,title,body,contexts,snapshot)
        VALUES($1,'budget',$2,$3,$4,$5) RETURNING id`, [req.user.id, p.title, p.body, JSON.stringify(p.contexts), JSON.stringify(p.snapshot)])).rows[0];
    });
    res.status(201).json(result);
  });
  router.get('/reports', async (req, res) => {
    await moderator(req.user.id);
    const { limit, offset } = pageOf(req);
    res.json((await db.query(`SELECT r.id,r.reason,r.created_at AS "createdAt",c.id AS "contentId",c.kind,c.title,c.body,c.hidden
      FROM community_reports r JOIN community_content c ON c.id=r.content_id ORDER BY r.created_at DESC,r.id LIMIT $1 OFFSET $2`, [limit, offset])).rows);
  });
  router.put('/moderation/:id', async (req, res) => {
    await moderator(req.user.id);
    await db.transaction(async client => {
      const target = id(req.params.id);
      const result = await client.query('UPDATE community_content SET hidden=true WHERE id=$1 RETURNING id', [target]);
      if (!result.rows.length) fail(404, 'Conteúdo removido.');
      await client.query('DELETE FROM community_saves WHERE content_id=$1 OR content_id IN (SELECT id FROM community_content WHERE parent_id=$1)', [target]);
    });
    res.sendStatus(204);
  });
  return router;
}
