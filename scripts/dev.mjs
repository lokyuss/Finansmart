import { createServer as createHttpServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { createApp } from '../server/app.mjs';
import { openMigratedDatabase } from '../server/db.mjs';

const db = await openMigratedDatabase();
const app = createApp(db);
const server = createHttpServer(app);
const vite = await createViteServer({
  server: {
    middlewareMode: true,
    hmr: { server },
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/.data/**',
        '**/server/**',
      ],
    },
  },
  appType: 'spa',
});
app.use(vite.middlewares);
const port = Number(process.env.PORT || 4100);
server.listen(port, '127.0.0.1', () =>
  console.log('FinanSmart em http://127.0.0.1:' + port)
);
const stop = async () => {
  await vite.close();
  server.close(async () => {
    await db.close();
    process.exit(0);
  });
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
