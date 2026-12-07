import './env';
import http from 'node:http';
import { createApp } from './app';
import { env } from './env';
import { prisma } from './db';
import { initRealtime } from './realtime';
import { ensureSeed } from './seed';
import { startTicker, stopTicker } from './race';
import { initStorage } from './storage';

async function main() {
  await initStorage();
  await ensureSeed();
  const app = createApp();
  const server = http.createServer(app);
  initRealtime(server);
  startTicker();
  server.listen(env.port, () => console.log(`[wndrr-events] listening on :${env.port} (${env.isProd ? 'production' : 'development'})`));

  const shutdown = async (signal: string) => {
    console.log(`[wndrr-events] ${signal} — shutting down`);
    stopTicker();
    server.close();
    await prisma.$disconnect().catch(() => {});
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
