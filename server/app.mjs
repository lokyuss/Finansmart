import express from 'express';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { createCategories, fillDemo } from './fixtures.mjs';
import { authRateLimit } from './rate-limit.mjs';
import { communityRouter } from './community.mjs';

const derive = promisify(scrypt);
const publicUser = 'id, name, is_demo AS "isDemo"';
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const digest = (token) => createHash('sha256').update(token).digest('hex');
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production' || process.env.RENDER === 'true',
  path: '/',
});
const fail = (status, message) => {
  throw Object.assign(new Error(message), { status });
};
function clean(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max)
    fail(400, 'Confira o campo ' + label + '.');
  return value.trim();
}
function emailOf(value) {
  const email = clean(value, 254, 'e-mail').toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    fail(400, 'Informe um e-mail válido.');
  return email;
}
function monthOf(value) {
  if (
    typeof value !== 'string' ||
    !/^(19|20|21)\d{2}-(0[1-9]|1[0-2])$/.test(value)
  )
    fail(400, 'Mês inválido.');
  return value;
}
function kindOf(value) {
  if (!['income', 'expense'].includes(value))
    fail(400, 'Tipo de lançamento inválido.');
  return value;
}
function cents(value) {
  if (!Number.isInteger(value) || value < 1 || value > 2147483647)
    fail(400, 'Informe um valor entre R$ 0,01 e R$ 21.474.836,47.');
  return value;
}
function identifier(value) {
  if (
    typeof value !== 'string' ||
    !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(value)
  )
    fail(400, 'Identificador inválido.');
  return value;
}
const invalidTransactionCategory =
  'Selecione uma categoria deste tipo na sua conta.';
function transactionValues(userId, body) {
  const { date } = body;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    fail(400, 'Data inválida.');
  monthOf(date.slice(0, 7));
  const instant = new Date(date + 'T12:00:00Z');
  if (
    !Number.isFinite(instant.getTime()) ||
    instant.toISOString().slice(0, 10) !== date
  )
    fail(400, 'Data inválida.');
  return [
    userId,
    kindOf(body.kind),
    identifier(body.categoryId),
    clean(body.description, 120, 'descrição'),
    cents(body.amountCents),
    date,
  ];
}
async function issueSession(client, user) {
  const token = randomBytes(32).toString('hex');
  await client.query('INSERT INTO sessions VALUES ($1,$2,$3)', [
    digest(token),
    user.id,
    new Date(Date.now() + sessionMs).toISOString(),
  ]);
  return { token, user };
}
function signedIn(res, { token, user }, status) {
  res
    .cookie('fs_session', token, { ...cookieOptions(), maxAge: sessionMs })
    .status(status)
    .json(user);
}

export function createApp(db, { authLimit } = {}) {
  let renderOrigin;
  if (process.env.RENDER === 'true') {
    const externalUrl = URL.parse(process.env.RENDER_EXTERNAL_URL ?? '');
    if (externalUrl?.protocol !== 'https:')
      throw new Error('RENDER_EXTERNAL_URL precisa conter a URL HTTPS do serviço no Render.');
    renderOrigin = externalUrl.origin;
  }
  const app = express();
  app.disable('x-powered-by');
  const api = express.Router();
  app.use('/api', api);
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!['GET', 'HEAD'].includes(req.method)) {
      const origin = req.get('Origin');
      const expectedOrigin = renderOrigin ?? `${req.protocol}://${req.get('host')}`;
      if (req.get('X-FinanSmart') !== '1' ||
          req.get('Sec-Fetch-Site') === 'cross-site' ||
          (origin !== undefined && origin !== expectedOrigin))
        return res.status(403).json({ error: 'Solicitação não autorizada. Abra o FinanSmart e tente novamente.' });
      if (!/^application\/json(?:\s*;|$)/i.test(req.get('Content-Type') ?? ''))
        return res.status(415).json({ error: 'Envie os dados no formato JSON.' });
    }
    next();
  });
  api.post(['/register', '/login', '/demo'], authRateLimit(authLimit));
  api.use(express.json({ limit: '12kb' }));
  api.use((req, _res, next) => {
    req.body ??= {};
    next();
  });

  api.post('/register', async (req, res) => {
    const name = clean(req.body.name, 80, 'nome');
    const email = emailOf(req.body.email);
    const password = req.body.password;
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128
    )
      fail(400, 'Use uma senha de 8 a 128 caracteres.');
    if (typeof req.body.passwordConfirmation !== 'string' || !req.body.passwordConfirmation)
      fail(400, 'Confirme sua senha.');
    if (password !== req.body.passwordConfirmation)
      fail(400, 'As senhas não coincidem.');
    const salt = randomBytes(16).toString('hex');
    const hash = (await derive(password, salt, 64)).toString('hex');
    const session = await db.transaction(async (client) => {
      const result = await client.query(
        `INSERT INTO users (name,email,password_hash) VALUES ($1,$2,$3)
        ON CONFLICT DO NOTHING RETURNING ` + publicUser,
        [name, email, salt + '.' + hash]
      );
      if (!result.rows.length) fail(409, 'Este e-mail já possui uma conta.');
      const user = result.rows[0];
      await createCategories(client, user.id);
      return issueSession(client, user);
    });
    signedIn(res, session, 201);
  });
  api.post('/login', async (req, res) => {
    const email = emailOf(req.body.email);
    const password = req.body.password;
    if (typeof password !== 'string' || password.length > 128)
      fail(401, 'E-mail ou senha incorretos.');
    const result = await db.query(
      'SELECT password_hash, ' + publicUser + ' FROM users WHERE lower(btrim(email))=$1',
      [email]
    );
    const record = result.rows[0];
    const [salt, hash] = record?.password_hash.split('.') ?? [
      '0'.repeat(32),
      '0'.repeat(128),
    ];
    const ok = timingSafeEqual(
      await derive(password, salt, 64),
      Buffer.from(hash, 'hex')
    );
    if (!record || !ok) fail(401, 'E-mail ou senha incorretos.');
    const { password_hash, ...user } = record;
    signedIn(res, await issueSession(db, user), 200);
  });
  api.post('/demo', async (req, res) => {
    const month = monthOf(req.body.month);
    const session = await db.transaction(async (client) => {
      const { rows } = await client.query(
        "INSERT INTO users (name,is_demo) VALUES ('Alex',true) RETURNING " +
          publicUser
      );
      await createCategories(client, rows[0].id);
      await fillDemo(client, rows[0].id, month);
      return issueSession(client, rows[0]);
    });
    signedIn(res, session, 201);
  });
  api.use(async (req, res, next) => {
    const token = (req.headers.cookie ?? '').match(
      /(?:^|;\s*)fs_session=([a-f0-9]{64})(?:;|$)/
    )?.[1];
    if (!token) fail(401, 'Entre para continuar.');
    req.tokenHash = digest(token);
    const { rows } = await db.query(
      `SELECT u.id, u.name, u.is_demo AS "isDemo" FROM users u JOIN sessions s ON s.user_id=u.id
      WHERE token_hash=$1 AND expires_at>now()`,
      [req.tokenHash]
    );
    if (!rows.length) fail(401, 'Sua sessão expirou. Entre novamente.');
    req.user = rows[0];
    next();
  });
  api.get('/me', (req, res) => res.json(req.user));
  api.use('/community', communityRouter(db));
  api.post('/logout', async (req, res) => {
    if (req.user.isDemo)
      await db.query('DELETE FROM users WHERE id=$1 AND is_demo', [
        req.user.id,
      ]);
    else
      await db.query('DELETE FROM sessions WHERE token_hash=$1', [
        req.tokenHash,
      ]);
    res.clearCookie('fs_session', cookieOptions()).sendStatus(204);
  });
  api.get('/overview', async (req, res) => {
    const first = monthOf(req.query.month) + '-01';
    const id = req.user.id;
    const { rows: categories } = await db.query(
      'SELECT id, name, kind FROM categories WHERE user_id=$1 ORDER BY name',
      [id]
    );
    const { rows: transactions } = await db.query(
      `SELECT id, category_id AS "categoryId", kind, description, amount_cents AS "amountCents",
      to_char(booked_on,'YYYY-MM-DD') AS date FROM transactions WHERE user_id=$1 AND booked_on >= $2::date
      AND booked_on < $2::date + interval '1 month' ORDER BY booked_on DESC, created_at DESC, id`,
      [id, first]
    );
    const { rows } = await db.query(
      'SELECT limit_cents FROM monthly_budgets WHERE user_id=$1 AND month_start=$2',
      [id, first]
    );
    res.json({
      categories,
      transactions,
      budgetCents: rows[0]?.limit_cents ?? null,
    });
  });
  api.post('/categories', async (req, res) => {
    const name = clean(req.body.name, 40, 'categoria');
    const kind = kindOf(req.body.kind);
    const { rows } = await db.query(
      'INSERT INTO categories (user_id,name,kind) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id,name,kind',
      [req.user.id, name, kind]
    );
    if (!rows.length)
      fail(409, 'Esta categoria já existe para esse tipo de lançamento.');
    res.status(201).json(rows[0]);
  });
  api.post('/transactions', async (req, res) => {
    const { rows } = await db.query(
      `INSERT INTO transactions (user_id,kind,category_id,description,amount_cents,booked_on)
      SELECT user_id,kind,id,$4,$5,$6 FROM categories WHERE user_id=$1 AND kind=$2 AND id=$3 RETURNING id`,
      transactionValues(req.user.id, req.body)
    );
    if (!rows.length) fail(400, invalidTransactionCategory);
    res.status(201).json(rows[0]);
  });
  api.put('/transactions/:id', async (req, res) => {
    const id = identifier(req.params.id);
    const values = transactionValues(req.user.id, req.body);
    try {
      const { rows } = await db.query(
        `UPDATE transactions
         SET kind=$2, category_id=$3, description=$4, amount_cents=$5, booked_on=$6
         WHERE user_id=$1 AND id=$7 RETURNING id`,
        [...values, id]
      );
      if (!rows.length) fail(404, 'Lançamento não encontrado.');
    } catch (error) {
      // A chave estrangeira composta exige categoria do mesmo usuário e tipo.
      if (error.code === '23503') fail(400, invalidTransactionCategory);
      throw error;
    }
    res.sendStatus(204);
  });
  api.delete('/transactions/:id', async (req, res) => {
    const { rows } = await db.query(
      'DELETE FROM transactions WHERE user_id=$1 AND id=$2 RETURNING id',
      [req.user.id, identifier(req.params.id)]
    );
    if (!rows.length) fail(404, 'Lançamento não encontrado.');
    res.sendStatus(204);
  });
  api.put('/budget', async (req, res) => {
    const month = monthOf(req.body.month);
    await db.query(
      `INSERT INTO monthly_budgets VALUES ($1,$2,$3) ON CONFLICT (user_id,month_start)
      DO UPDATE SET limit_cents=EXCLUDED.limit_cents`,
      [req.user.id, month + '-01', cents(req.body.limitCents)]
    );
    res.sendStatus(204);
  });
  api.use((_req, res) =>
    res.status(404).json({ error: 'Recurso não encontrado.' })
  );
  app.use((err, _req, res, _next) => {
    if (!err.status) console.error('Erro na API', err.code ?? err.name);
    const status = err.status ?? 500;
    res.status(status).json({
      error:
        status >= 500
          ? 'Não foi possível concluir a operação. Tente novamente.'
          : status === 413
            ? 'Os dados enviados excedem o tamanho permitido.'
          : err.type === 'entity.parse.failed'
            ? 'JSON inválido.'
            : err.message,
    });
  });
  return app;
}
