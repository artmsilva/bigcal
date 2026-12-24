import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isTimezone, systemZone } from '../src/core/dates';
import { createServers } from './api';
import { ServerDb } from './db';
import { loadFonts } from './snapshot';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.BIGCAL_DATA ?? join(process.cwd(), 'data');
mkdirSync(dataDir, { recursive: true });

// Home Assistant writes the app's settings here. Elsewhere, use environment variables.
const file = join(dataDir, 'options.json');
const options = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const passcode = String(options.passcode ?? process.env.BIGCAL_PASSCODE ?? '').trim();
const tz = [options.timezone, process.env.BIGCAL_TZ, process.env.TZ].find((z) => z && isTimezone(z)) ?? systemZone();
const weekStart = (options.week_starts_on ?? process.env.BIGCAL_WEEK_START) === 'sunday' ? 0 : 1;

const webDir = [join(here, 'web'), join(here, '../dist')].find(existsSync);
if (!webDir) throw new Error('The web app has not been built. Run "npm run build" first.');
loadFonts(join(here, 'fonts'));

const db = new ServerDb(join(dataDir, 'bigcal.sqlite'));
const { lan, ingress } = createServers({
  db, webDir, filesDir: join(dataDir, 'files'), passcode, tz, weekStart,
  // Only the tests change this. Home Assistant's proxy always has the default address.
  ingressPeer: process.env.BIGCAL_INGRESS_PEER,
  allowedHosts: String(process.env.BIGCAL_HOSTS ?? '').split(',').filter(Boolean),
});

// IPv4 only. Home IPv6 addresses are often reachable from the internet. Browsers fall back to IPv4 only when IPv6 is
// refused outright, which is why the Home Assistant app uses the host's network: Docker's forwarding accepts, then drops.
const port = Number(process.env.BIGCAL_PORT ?? 8377);
lan.listen(port, '0.0.0.0', () => console.log(`Calendar ready on port ${port}. Timezone ${tz}. ${passcode ? 'Editing needs the passcode.' : 'No passcode set, so this port is view-only.'}`));
if (process.env.BIGCAL_INGRESS_PORT) {
  const host = process.env.BIGCAL_INGRESS_HOST ?? '127.0.0.1';
  // The network address still works without the sidebar, so say what happened and carry on.
  ingress.on('error', (e) => console.error(`The sidebar is not available: ${e.message}`));
  ingress.listen(Number(process.env.BIGCAL_INGRESS_PORT), host, () => console.log(`Sidebar connected on ${host}.`));
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => {
  lan.close();
  ingress.close();
  lan.closeAllConnections();
  ingress.closeAllConnections();
  db.close();
  process.exit(0);
});
