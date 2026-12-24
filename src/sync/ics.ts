import ICAL from 'ical.js';
import { dayFromCivil, days, formatDay, formatLocal, isTimezone, parseLocal, timed, utcToLocal } from '../core/dates';
import { newId, type Block, type Layer, type When } from '../core/types';

const pad = (n: number) => String(n).padStart(2, '0');
const localOf = (t: ICAL.Time) => `${String(t.year).padStart(4, '0')}-${pad(t.month)}-${pad(t.day)}T${pad(t.hour)}:${pad(t.minute)}`;

/** Outlook writes Windows names instead of IANA ones. */
const WINDOWS_ZONES: Record<string, string> = {
  'Eastern Standard Time': 'America/New_York', 'Central Standard Time': 'America/Chicago',
  'Mountain Standard Time': 'America/Denver', 'Pacific Standard Time': 'America/Los_Angeles',
  'GMT Standard Time': 'Europe/London', 'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris', 'Central Europe Standard Time': 'Europe/Budapest',
  'India Standard Time': 'Asia/Kolkata', 'Tokyo Standard Time': 'Asia/Tokyo', 'AUS Eastern Standard Time': 'Australia/Sydney',
};

export interface IcsImport { blocks: Block[]; skipped: number; unknownZones: string[] }

/**
 * Reads events and to-dos. `existing` lets a repeat import update blocks instead of duplicating them.
 * Categories that match a layer name choose that layer; everything else goes to `layerId`.
 */
export function importIcs(text: string, o: { layerId: string; layers: Layer[]; tz: string; existing: Iterable<Block> }): IcsImport {
  let root: ICAL.Component;
  try {
    root = new ICAL.Component(ICAL.parse(text));
  } catch {
    throw new Error('This file is not a calendar (.ics) file, or it is damaged.');
  }
  const known = new Map<string, Block>();
  for (const b of o.existing) if (b.source?.accountId === 'ics') known.set(b.source.remoteId, b);
  const out = new Map<string, Block>();
  const unknownZones = new Set<string>();
  let skipped = 0;

  const zoneOf = (prop: ICAL.Property, t: ICAL.Time): string => {
    if (t.zone === ICAL.Timezone.utcTimezone) return 'UTC';
    const id = String(prop.getParameter('tzid') ?? '');
    if (!id) return o.tz;
    // Some programs prefix the zone, as in /freeassociation.sourceforge.net/Europe/Lisbon.
    const tail = id.split('/').slice(-2).join('/');
    const found = [id, WINDOWS_ZONES[id], tail].find((z) => z && isTimezone(z));
    if (!found) unknownZones.add(id);
    return found ?? o.tz;
  };

  const comps = [...root.getAllSubcomponents('vevent'), ...root.getAllSubcomponents('vtodo')];
  const overrides: { uid: string; local: string }[] = [];
  for (const c of comps) {
    const uid = String(c.getFirstPropertyValue('uid') ?? newId());
    const recurrence = c.getFirstPropertyValue('recurrence-id') as ICAL.Time | null;
    if (recurrence) overrides.push({ uid, local: recurrence.isDate ? localOf(recurrence).slice(0, 10) : localOf(recurrence) });
    if (String(c.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') { skipped++; continue; }
    const todo = c.name === 'vtodo';
    const startProp = c.getFirstProperty('dtstart') ?? c.getFirstProperty('due');
    const start = startProp?.getFirstValue() as ICAL.Time | undefined;
    if (!startProp || !start?.year) { skipped++; continue; }

    const endProp = c.getFirstProperty('dtend') ?? (c.getFirstProperty('dtstart') ? c.getFirstProperty('due') : null);
    const duration = c.getFirstPropertyValue('duration') as ICAL.Duration | null;
    const tz = start.isDate ? '' : zoneOf(startProp, start);
    let when: When;
    if (start.isDate) {
      const from = dayFromCivil(start.year, start.month, start.day);
      const end = endProp?.getFirstValue() as ICAL.Time | undefined;
      const to = end ? dayFromCivil(end.year, end.month, end.day) : from + Math.max(1, Math.round((duration?.toSeconds() ?? 86400) / 86400));
      when = days(from, to);
    } else {
      const s = localOf(start);
      let e = s;
      if (endProp) {
        const end = endProp.getFirstValue() as ICAL.Time;
        const endZone = zoneOf(endProp, end);
        e = localOf(end);
        if (endZone !== tz && !end.isDate) {
          const moved = utcToLocal((timed(e, e, endZone) as any).startUtc, tz);
          e = formatLocal(moved.day, moved.min);
        }
      } else if (duration) {
        const p = parseLocal(s)!;
        e = formatLocal(p.day, p.min + Math.round(duration.toSeconds() / 60));
      }
      when = timed(s, e < s ? s : e, tz);
    }

    const remoteId = recurrence ? `${uid}#${localOf(recurrence)}` : uid;
    const old = known.get(remoteId);
    const categories = c.getAllProperties('categories').flatMap((p) => p.getValues().map((v) => String(v).toLowerCase()));
    const layer = o.layers.find((l) => categories.includes(l.name.toLowerCase()));
    const notes = [c.getFirstPropertyValue('location'), c.getFirstPropertyValue('description')].filter(Boolean).join('\n');
    const url = String(c.getFirstPropertyValue('url') ?? '');
    const kind = String(c.getFirstPropertyValue('x-bigcal-kind') ?? '');
    const block: Block = {
      ...old,
      id: old?.id ?? newId(),
      kind: todo ? 'task' : kind === 'milestone' ? 'milestone' : when.type === 'days' ? 'span' : 'event',
      layerId: old?.layerId ?? layer?.id ?? o.layerId,
      title: String(c.getFirstPropertyValue('summary') ?? 'Untitled'),
      when,
      source: { accountId: 'ics', remoteId },
      updatedAt: Date.now(),
    };
    if (notes) block.notes = notes;
    if (/^https?:/i.test(url)) block.links = [{ url }];
    const rule = recurrence ? null : c.getFirstPropertyValue('rrule');
    if (rule) block.rrule = String(rule);
    const ex = c.getAllProperties('exdate').flatMap((p) => p.getValues() as ICAL.Time[]).map((t) => {
      if (t.isDate) return localOf(t).slice(0, 10);
      if (t.zone !== ICAL.Timezone.utcTimezone || tz === 'UTC') return localOf(t);
      const l = utcToLocal((timed(localOf(t), localOf(t), 'UTC') as any).startUtc, tz);
      return formatLocal(l.day, l.min);
    });
    if (ex.length) block.exdates = ex;
    out.set(remoteId, block);
  }
  // A changed occurrence arrives as its own block, so the series skips that date.
  for (const { uid, local } of overrides) {
    const master = out.get(uid);
    if (master?.rrule) master.exdates = [...new Set([...(master.exdates ?? []), local])];
  }
  return { blocks: [...out.values()], skipped, unknownZones: [...unknownZones] };
}

export function exportIcs(blocks: Iterable<Block>, layers: Map<string, Layer>): string {
  const cal = new ICAL.Component('vcalendar');
  cal.addPropertyWithValue('version', '2.0');
  cal.addPropertyWithValue('prodid', '-//bigcal//EN');
  const date = (day: number) => ICAL.Time.fromDateString(formatDay(day));
  for (const b of blocks) {
    const task = b.kind === 'task';
    const c = new ICAL.Component(task ? 'vtodo' : 'vevent');
    c.addPropertyWithValue('uid', b.source?.accountId === 'ics' ? b.source.remoteId.replace('#', '-') : `${b.id}@bigcal`);
    c.addPropertyWithValue('dtstamp', ICAL.Time.fromJSDate(new Date(b.updatedAt || 0), true));
    c.addPropertyWithValue('summary', b.title);
    const time = (name: string, w: { local: string; tz: string } | { day: number }) => {
      if ('day' in w) c.addPropertyWithValue(name, date(w.day));
      else if (w.tz === 'UTC') c.addPropertyWithValue(name, ICAL.Time.fromDateTimeString(`${w.local}:00Z`));
      else c.addPropertyWithValue(name, ICAL.Time.fromDateTimeString(`${w.local}:00`)).setParameter('tzid', w.tz);
    };
    const w = b.when;
    const endName = task ? 'due' : 'dtend';
    if (w.type === 'days') {
      time('dtstart', { day: w.start });
      time(endName, { day: w.end });
    } else {
      time('dtstart', { local: w.startLocal, tz: w.tz });
      time(endName, { local: w.endLocal, tz: w.tz });
    }
    if (b.rrule) c.addPropertyWithValue('rrule', ICAL.Recur.fromString(b.rrule.replace(/^RRULE:/i, '')));
    for (const x of b.exdates ?? []) time('exdate', x.includes('T') && w.type === 'timed' ? { local: x, tz: w.tz } : { day: parseLocal(`${x.slice(0, 10)}T00:00`)!.day });
    if (b.notes) c.addPropertyWithValue('description', b.notes);
    if (b.links?.[0]) c.addPropertyWithValue('url', b.links[0].url);
    const layer = layers.get(b.layerId);
    if (layer) c.addPropertyWithValue('categories', layer.name);
    if (b.kind === 'milestone') c.addPropertyWithValue('x-bigcal-kind', 'milestone');
    cal.addSubcomponent(c);
  }
  return cal.toString() + '\r\n';
}

