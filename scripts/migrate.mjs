import { openMigratedDatabase } from '../server/db.mjs';
const db = await openMigratedDatabase();
await db.close();
console.log('Esquema do FinanSmart atualizado.');
