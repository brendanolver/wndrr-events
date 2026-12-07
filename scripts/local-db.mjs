// Starts a real local PostgreSQL (embedded-postgres binaries) for development and tests.
// Usage: npm run db:local   → postgres://wndrr:wndrr@localhost:5433/wndrr_events
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';

const dir = new URL('../.data/pg', import.meta.url).pathname;
const fresh = !fs.existsSync(dir);
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'wndrr', password: 'wndrr', port: 5433, persistent: true });
if (fresh) await pg.initialise();
await pg.start();
try { await pg.createDatabase('wndrr_events'); } catch {}
try { await pg.createDatabase('wndrr_events_test'); } catch {}
console.log('Local Postgres running on postgres://wndrr:wndrr@localhost:5433/wndrr_events (Ctrl+C to stop)');
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
