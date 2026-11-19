// Isolated browser QA: no persistent data, no sample posts, no default credentials.
import express from 'express';
import { connect, migrate } from '../server/db.mjs';
import { createApp } from '../server/app.mjs';
const db = await connect('', 'memory://');
await migrate(db);
const app = createApp(db);
app.use(express.static(new URL('../dist/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')));
const server = app.listen(4178, '127.0.0.1', () => console.log('QA demonstrativo isolado: http://127.0.0.1:4178 — dados descartados ao encerrar'));
const stop = () => server.close(async () => { await db.close(); process.exit(0); });
process.once('SIGINT', stop); process.once('SIGTERM', stop);
