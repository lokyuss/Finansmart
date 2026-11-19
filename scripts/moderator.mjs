import { openMigratedDatabase } from '../server/db.mjs';
const [userId, action] = process.argv.slice(2);
if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(userId ?? '') || !['grant', 'revoke'].includes(action)) {
  console.error('Uso: node scripts/moderator.mjs <UUID-da-conta> grant|revoke');
  process.exitCode = 1;
} else {
  const db = await openMigratedDatabase();
  try {
    const result = await db.query(`INSERT INTO community_profiles(user_id,moderator)
      SELECT id,$2 FROM users WHERE id=$1 AND NOT is_demo
      ON CONFLICT(user_id) DO UPDATE SET moderator=EXCLUDED.moderator RETURNING user_id`, [userId, action === 'grant']);
    if (!result.rows.length) throw new Error('Conta pessoal não encontrada.');
    console.log(action === 'grant' ? 'Papel de moderador atribuído.' : 'Papel de moderador removido.');
  } finally { await db.close(); }
}
