import express from 'express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openMigratedDatabase } from './db.mjs';
import { createApp } from './app.mjs';

const onRender = process.env.RENDER === 'true';
const db = await openMigratedDatabase();
const app = createApp(db);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
if (existsSync(dist)) app.use(express.static(dist));
const port = Number(process.env.PORT || 4100);
const host = onRender ? '0.0.0.0' : '127.0.0.1';
const server = app.listen(port, host, () =>
  console.log(`FinanSmart em http://${host}:${port}`)
);
const stop = () =>
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
