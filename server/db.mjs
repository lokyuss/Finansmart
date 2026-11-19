import { existsSync } from 'node:fs';
import { readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Pool, types } from 'pg';

if (existsSync('.env')) process.loadEnvFile('.env');
types.setTypeParser(1082, (value) => value);

export async function connect(
  databaseUrl = process.env.DATABASE_URL,
  embeddedPath
) {
  if (databaseUrl) {
    const pool = new Pool({ connectionString: databaseUrl });
    return {
      query: (sql, args) => pool.query(sql, args),
      transaction: async (fn) => {
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn(client);
          await client.query('COMMIT');
          return result;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
      native: true,
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  if (!embeddedPath) {
    embeddedPath = fileURLToPath(new URL('../.data/', import.meta.url));
    await mkdir(embeddedPath, { recursive: true });
  }
  const db = await PGlite.create(embeddedPath);
  return {
    query: (sql, args) => db.query(sql, args),
    transaction: (fn) => db.transaction(fn),
    close: () => db.close(),
    native: false,
  };
}

export async function migrate(db) {
  const migrations = ['001_initial.sql', '002_registration.sql', '003_community.sql'];
  await db.transaction(async (client) => {
    if (db.native) await client.query('SELECT pg_advisory_xact_lock(741926)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_versions (version integer PRIMARY KEY)'
    );
    for (const [index, file] of migrations.entries()) {
      const version = index + 1;
      const result = await client.query(
        'SELECT version FROM schema_versions WHERE version = $1', [version]
      );
      if (result.rows.length) continue;
      const sql = await readFile(new URL('../db/' + file, import.meta.url), 'utf8');
      try {
        if (db.native) await client.query(sql);
        else await client.exec(sql);
      } catch (error) {
        if (version === 2 && error.code === '23505')
          throw new Error('Migração interrompida: existem contas com e-mails equivalentes. Resolva as duplicidades antes de tentar novamente. Nenhum dado foi alterado.');
        throw error;
      }
      await client.query('INSERT INTO schema_versions VALUES ($1)', [version]);
    }
  });
}

export async function openMigratedDatabase() {
  const onRender = process.env.RENDER === 'true';
  if (onRender && !process.env.DATABASE_URL?.trim())
    throw new Error('Configure DATABASE_URL no painel do Render antes de iniciar o FinanSmart.');

  let db;
  try {
    db = await connect();
    await migrate(db);
    return db;
  } catch (error) {
    await db?.close();
    if (onRender)
      throw new Error('Falha ao iniciar o banco. Confira DATABASE_URL, a conexão com o Neon e as permissões para aplicar as migrações.');
    throw error;
  }
}
