import { clock, dayStart, shiftDay } from './dates.js';

const DAY = 86400000;
const NAMES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const unescape = (s) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');

// Turns a wall-clock time in a named zone into a real instant.
function zoned(wall, tz) {
  if (tz === 'UTC') return new Date(wall);
  const asWall = (ms) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
      .formatToParts(ms).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };
  try {
    const first = wall - (asWall(wall) - wall);
    return new Date(first - (asWall(first) - wall));
  } catch {
    const d = new Date(wall); // Unknown zone name: treat it as local time.
    return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
  }
}

function parseTime(prop) {
  const m = prop?.value.match(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?/);
  if (!m) return null;
  return {
    wall: Date.UTC(m[1], m[2] - 1, m[3], m[4] ?? 0, m[5] ?? 0, m[6] ?? 0),
    allDay: !m[4],
    tz: m[7] ? 'UTC' : prop.params.TZID ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function parseIcs(text) {
  const events = [];
  let cur = null;
  let depth = 0;
  for (const line of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; depth = 0; continue; }
    if (!cur) continue;
    if (line === 'END:VEVENT') { if (cur.start) events.push(cur); cur = null; continue; }
    if (line.startsWith('BEGIN:')) { depth++; continue; } // alarms nested in an event
    if (line.startsWith('END:')) { depth--; continue; }
    if (depth) continue;
    const m = line.match(/^([\w-]+)((?:;[\w-]+=(?:"[^"]*"|[^;:]*))*):(.*)$/);
    if (!m) continue;
    const params = Object.fromEntries([...m[2].matchAll(/;([\w-]+)=(?:"([^"]*)"|([^;:]*))/g)].map((p) => [p[1], p[2] ?? p[3]]));
    const prop = { params, value: m[3] };
    if (m[1] === 'SUMMARY') cur.title = unescape(m[3]);
    else if (m[1] === 'LOCATION') cur.place = unescape(m[3]);
    else if (m[1] === 'UID') cur.uid = m[3];
    else if (m[1] === 'STATUS') cur.status = m[3];
    else if (m[1] === 'DTSTART') cur.start = parseTime(prop);
    else if (m[1] === 'DTEND') cur.end = parseTime(prop);
    else if (m[1] === 'RECURRENCE-ID') cur.replaces = parseTime(prop);
    else if (m[1] === 'RRULE') cur.rule = Object.fromEntries(m[3].split(';').map((x) => x.split('=')));
    else if (m[1] === 'EXDATE') for (const v of m[3].split(',')) cur.exdates.push(parseTime({ params, value: v }));
  }
  return events;
}

function falls(day, start, rule) {
  const a = new Date(start);
  const b = new Date(day);
  const every = Number(rule.INTERVAL ?? 1);
  const days = rule.BYDAY?.split(',');
  const weekday = NAMES[b.getUTCDay()];
  const months = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
  const inMonth = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + 1, 0)).getUTCDate();
  const date = b.getUTCDate();
  if (rule.BYMONTH && !rule.BYMONTH.split(',').map(Number).includes(b.getUTCMonth() + 1)) return false;
  const byMonthRule = () => {
    if (rule.BYMONTHDAY) return rule.BYMONTHDAY.split(',').some((n) => (Number(n) > 0 ? Number(n) : inMonth + 1 + Number(n)) === date);
    if (!days) return date === a.getUTCDate();
    return days.some((d) => {
      const [, n, name] = d.match(/^([+-]?\d+)?(\w\w)$/) ?? [];
      const pos = n ?? rule.BYSETPOS;
      if (name !== weekday) return false;
      return !pos || (Number(pos) > 0 ? Math.ceil(date / 7) === Number(pos) : Math.ceil((inMonth - date + 1) / 7) === -Number(pos));
    });
  };
  switch (rule.FREQ) {
    case 'DAILY': return ((day - start) / DAY) % every === 0 && (!days || days.includes(weekday));
    case 'WEEKLY': {
      const monday = (ms) => ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
      return ((monday(day) - monday(start)) / (7 * DAY)) % every === 0 && (days ?? [NAMES[a.getUTCDay()]]).includes(weekday);
    }
    case 'MONTHLY': return months % every === 0 && byMonthRule();
    case 'YEARLY': return (b.getUTCFullYear() - a.getUTCFullYear()) % every === 0 && (rule.BYMONTH || b.getUTCMonth() === a.getUTCMonth()) && byMonthRule();
    default: return false;
  }
}

function* starts(ev, untilWall) {
  if (!ev.rule) { yield ev.start.wall; return; }
  const midnight = Math.floor(ev.start.wall / DAY) * DAY;
  const time = ev.start.wall - midnight;
  const limit = Number(ev.rule.COUNT ?? Infinity);
  const until = ev.rule.UNTIL ? parseTime({ params: {}, value: ev.rule.UNTIL }) : null;
  let n = 0;
  for (let day = midnight; day <= untilWall && n < limit; day += DAY) {
    if (!falls(day, midnight, ev.rule)) continue;
    const wall = day + time;
    if (until && (until.allDay ? day > until.wall : until.tz === 'UTC' ? zoned(wall, ev.start.tz) > until.wall : wall > until.wall)) return;
    n++;
    yield wall;
  }
}

export function eventsOn(events, key) {
  const from = dayStart(key);
  const to = dayStart(shiftDay(key, 1));
  const [y, m, d] = key.split('-').map(Number);
  const wallDay = Date.UTC(y, m - 1, d);
  const moved = new Set(events.filter((e) => e.replaces).map((e) => `${e.uid}:${+zoned(e.replaces.wall, e.replaces.tz)}`));
  const out = [];
  for (const ev of events) {
    if (ev.status === 'CANCELLED') continue;
    const { allDay, tz } = ev.start;
    const length = ev.end ? Math.max(0, ev.end.wall - ev.start.wall) : allDay ? DAY : 0;
    const skip = new Set(ev.exdates.filter(Boolean).map((x) => x.wall));
    for (const wall of starts(ev, wallDay + 2 * DAY)) {
      if (wall + length < wallDay - 2 * DAY || skip.has(wall)) continue;
      if (!ev.replaces && moved.has(`${ev.uid}:${+zoned(wall, tz)}`)) continue;
      const row = { title: ev.title || 'Busy', place: ev.place ?? '', source: 'calendar' };
      if (allDay) {
        if (wall <= wallDay && wall + length > wallDay) out.push({ ...row, time: '' });
      } else {
        const begin = zoned(wall, tz);
        const end = new Date(+begin + length);
        if (begin < to && (end > from || +begin >= +from)) out.push({ ...row, time: begin < from ? '00:00' : clock(begin) });
      }
    }
  }
  return out;
}

export function calendarFeed(urls) {
  let saved = { at: 0, events: [], error: '' };
  return async function load(force = false) {
    if (!urls.length || (!force && Date.now() - saved.at < 10 * 60000)) return saved;
    try {
      const texts = await Promise.all(urls.map(async (u) => {
        const res = await fetch(u.replace(/^webcal:/, 'https:'), { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(`the calendar link answered ${res.status}`);
        return res.text();
      }));
      saved = { at: Date.now(), events: texts.flatMap(parseIcs), error: '' };
    } catch (e) {
      saved = { ...saved, at: Date.now(), error: `Calendar did not update: ${e.message}` };
    }
    return saved;
  };
}
