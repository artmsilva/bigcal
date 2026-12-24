import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isTimezone, systemZone } from '../src/core/dates';
import { readBackup } from '../src/store/backup';
import { loadFonts, renderSnapshot } from '../server/snapshot';

const { values: v } = parseArgs({ options: {
  data: { type: 'string' }, view: { type: 'string', default: 'month' }, out: { type: 'string', default: 'snapshot.png' },
  device: { type: 'string', default: 'og' }, bits: { type: 'string' }, tz: { type: 'string', default: systemZone() }, sunday: { type: 'boolean', default: false }, every: { type: 'string' },
} });
const stop = (message: string): never => { console.error(message); process.exit(1); };
if (!v.data) stop('Usage: npm run snapshot -- --data backup.json [--view year|month|week] [--out file.png] [--device og|x] [--bits 1|2|4] [--tz Zone] [--sunday] [--every 15m]');
if (!['year', 'month', 'week'].includes(v.view!)) stop('--view must be year, month or week.');
if (!['og', 'x'].includes(v.device!)) stop('--device must be og or x.');
if (v.bits && !['1', '2', '4'].includes(v.bits)) stop('--bits must be 1, 2 or 4.');
if (!isTimezone(v.tz!)) stop(`"${v.tz}" is not a timezone name.`);
const every = v.every ? /^(\d+)([mh])$/.exec(v.every) : null;
if (v.every && (!every || +every[1] < 1)) stop('--every must look like 15m or 1h.');

loadFonts(join(dirname(fileURLToPath(import.meta.url)), 'fonts'));
function run() {
  const png = renderSnapshot(readBackup(readFileSync(v.data!, 'utf8')), {
    view: v.view as 'month', device: v.device as 'og', bits: v.bits ? (+v.bits as 1) : undefined, tz: v.tz!, weekStart: v.sunday ? 0 : 1,
  });
  // Written aside and renamed, so a display never reads half a file.
  writeFileSync(`${v.out}.part`, png);
  renameSync(`${v.out}.part`, v.out!);
  console.log(`${v.out}: ${v.view}, ${png.length} bytes`);
}
try { run(); } catch (e) { stop((e as Error).message); }
if (every) setInterval(() => { try { run(); } catch (e) { console.error((e as Error).message); } }, +every[1] * (every[2] === 'h' ? 3600000 : 60000));
