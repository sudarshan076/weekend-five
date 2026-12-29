import http from 'node:http';
import { existsSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './lib/store.js';
import { openBrain } from './lib/brain.js';
import { calendarFeed, eventsOn } from './lib/calendar.js';
import { unreadMail } from './lib/mail.js';
import { claude } from './lib/claude.js';
import { answer, writeBriefing, writeWeek } from './lib/writers.js';
import { checkBrand, makeKit, render } from './lib/brand.js';
import { passages } from './lib/search.js';
import { demoMail, seedDemo } from './lib/demo.js';
import { clock, dayKey, isDay, isTime, shiftDay, weekStart } from './lib/dates.js';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
const bad = (message, status = 400) => Object.assign(new Error(message), { status });
const str = (v, max = 5000) => String(v ?? '').trim().slice(0, max);

export function createApp({ env = {}, dataDir, demo = false }) {
  const store = openStore(dataDir);
  const brain = openBrain(store.brainDir);
  const ai = claude({ key: env.ANTHROPIC_API_KEY, model: env.CLAUDE_MODEL || 'claude-sonnet-5-6', url: env.CLAUDE_URL });
  const calendar = calendarFeed((env.CALENDAR_ICS ?? '').split(/\s+/).filter(Boolean));
  const mailOn = Boolean(env.IMAP_HOST && env.IMAP_USER && env.IMAP_PASSWORD);
  const morningAt = isTime(env.MORNING_AT) ? env.MORNING_AT : '07:00';
  const nightAt = isTime(env.NIGHT_AT) ? env.NIGHT_AT : '21:00';
  let mailCache = { at: 0, value: { total: 0, mail: [], error: '' } };

  async function mail(force) {
    if (demo) return demoMail();
    if (!mailOn || (!force && Date.now() - mailCache.at < 5 * 60000)) return mailCache.value;
    try {
      mailCache = { at: Date.now(), value: { ...(await unreadMail({ host: env.IMAP_HOST, port: Number(env.IMAP_PORT) || 993, user: env.IMAP_USER, password: env.IMAP_PASSWORD })), error: '' } };
    } catch (e) {
      mailCache = { at: Date.now(), value: { ...mailCache.value, error: `Email did not update: ${e.message}` } };
    }
    return mailCache.value;
  }
  async function day(force = false) {
    const date = dayKey();
    const [feed, inbox] = await Promise.all([calendar(force), mail(force)]);
    const events = [...eventsOn(feed.events, date), ...store.read('events', []).filter((e) => e.date === date)]
      .sort((a, b) => a.time.localeCompare(b.time));
    return { date, events, mail: inbox, calendarError: feed.error, tasks: store.read('tasks', []).filter((t) => !t.done || t.done === date) };
  }
  async function brief(force) {
    const d = await day(force);
    const made = await writeBriefing(ai, d);
    const row = { ...made, date: d.date, at: clock(new Date()) };
    store.write('briefing', row);
    return row;
  }
  async function week(date) {
    const start = weekStart(date);
    const end = shiftDay(start, 6);
    const within = (x) => x && x >= start && x <= end;
    const reviews = store.read('reviews', []).filter((r) => within(r.date)).sort((a, b) => a.date.localeCompare(b.date));
    if (!reviews.length) throw bad('There are no check-ins for that week yet.');
    const done = store.read('tasks', []).filter((t) => within(t.done));
    const made = await writeWeek(ai, { start, end, done: done.length, finished: done.map((t) => t.title), reviews: reviews.map(({ id, created, ...r }) => r) });
    const row = { ...made, start, end };
    store.write('weeks', [row, ...store.read('weeks', []).filter((w) => w.start !== start)]);
    return row;
  }

  // Runs every half minute. If the computer was asleep, the job runs once it wakes.
  let working = false;
  let retryAt = 0;
  async function tick(now = new Date()) {
    if (working || +now < retryAt) return;
    working = true;
    try {
      const today = dayKey(now);
      if (clock(now) >= morningAt && store.read('briefing', null)?.date !== today) await brief(true);
      const lastWeek = weekStart(shiftDay(weekStart(today), -1));
      const sundayNight = now.getDay() === 0 && clock(now) >= nightAt && store.read('reviews', []).some((r) => r.date === today);
      const target = sundayNight ? weekStart(today) : lastWeek;
      const has = store.read('reviews', []).some((r) => weekStart(r.date) === target);
      if (has && !store.read('weeks', []).some((w) => w.start === target)) await week(target);
    } catch (e) {
      retryAt = +now + 10 * 60000;
      console.error(`Automatic job failed, trying again in 10 minutes: ${e.message}`);
    } finally { working = false; }
  }

  const libraryDocs = () => store.read('library', []).flatMap((x) =>
    passages(x.notes || x.title).map((text) => ({ title: x.author ? `${x.title}, ${x.author}` : x.title, ref: x.id, text })));
  const question = (b) => { const q = str(b.question, 500); if (!q) throw bad('Type a question first.'); return q; };
  const link = (u) => { const s = str(u, 1000); if (s && !/^https?:\/\//i.test(s)) throw bad('The link should start with http:// or https://'); return s; };

  const routes = {
    'GET /api/state': async () => {
      const today = dayKey();
      return {
        ...(await day()), name: store.read('settings', {}).name ?? '', briefing: store.read('briefing', null), morningAt, nightAt,
        checkInDue: clock(new Date()) >= nightAt && !store.read('reviews', []).some((r) => r.date === today),
        connected: { claude: ai.ready, calendar: Boolean(env.CALENDAR_ICS), email: mailOn }, demo,
        upcoming: store.read('events', []).filter((e) => e.date > today).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)).slice(0, 5),
      };
    },
    'POST /api/settings': (b) => store.write('settings', { name: str(b.name, 60) }),
    'POST /api/briefing': () => brief(true),
    'POST /api/tasks': (b) => {
      const title = str(b.title, 200);
      if (!title) throw bad('The task needs a name.');
      return store.add('tasks', { title, due: isDay(b.due) ? b.due : '', done: null });
    },
    'PATCH /api/tasks': (b, id) => store.update('tasks', id, { done: b.done ? dayKey() : null }) ?? (() => { throw bad('That task is gone.', 404); })(),
    'DELETE /api/tasks': (_, id) => store.remove('tasks', id),
    'POST /api/events': (b) => {
      const title = str(b.title, 200);
      if (!title || !isDay(b.date)) throw bad('An event needs a name and a date.');
      return store.add('events', { title, date: b.date, time: isTime(b.time) ? b.time : '', place: str(b.place, 200) });
    },
    'DELETE /api/events': (_, id) => store.remove('events', id),
    'GET /api/brain': async () => ({ files: await brain.list(), folder: store.brainDir }),
    'POST /api/brain/ask': async (b) => answer(ai, await brain.docs(), question(b), 'files'),
    'GET /api/reviews': () => ({ reviews: [...store.read('reviews', [])].sort((a, b) => b.date.localeCompare(a.date)), weeks: store.read('weeks', []), doneToday: store.read('tasks', []).filter((t) => t.done === dayKey()).map((t) => t.title) }),
    'POST /api/reviews': (b) => {
      const row = { date: dayKey(), energy: Math.min(5, Math.max(1, Math.round(Number(b.energy)) || 3)), well: str(b.well, 1000), badly: str(b.badly, 1000), lesson: str(b.lesson, 1000) };
      if (!row.well && !row.badly && !row.lesson) throw bad('Write at least one line first.');
      const old = store.read('reviews', []).find((r) => r.date === row.date);
      return old ? store.update('reviews', old.id, row) : store.add('reviews', row);
    },
    'POST /api/week': () => week(dayKey()),
    'GET /api/brand': () => store.read('brand', null) ?? {},
    'POST /api/brand': async (b) => { const brand = checkBrand(b); return store.write('brand', { brand, kit: await makeKit(ai, brand) }); },
    'GET /api/library': () => ({ items: [...store.read('library', [])].reverse() }),
    'POST /api/library': (b) => {
      const title = str(b.title, 300);
      if (!title) throw bad('It needs a title.');
      return store.add('library', { type: str(b.type, 30) || 'Book', title, author: str(b.author, 200), url: link(b.url), date: dayKey(), notes: str(b.notes, 50000) });
    },
    'DELETE /api/library': (_, id) => store.remove('library', id),
    'POST /api/library/ask': (b) => answer(ai, libraryDocs(), question(b), 'library'),
  };

  async function body(req, max) {
    const parts = [];
    let size = 0;
    for await (const p of req) { size += p.length; if (size > max) throw bad(`That is over the ${max / 1048576} MB limit.`, 413); parts.push(p); }
    return Buffer.concat(parts);
  }

  const server = http.createServer(async (req, res) => {
    const send = (status, type, data, extra = {}) => {
      res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extra });
      res.end(data);
    };
    try {
      // Only this computer's own page may talk to the app, so other websites cannot read the data.
      const host = req.headers.host ?? '';
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) throw bad('Open the app at localhost.', 403);
      if (req.headers.origin && req.headers.origin !== `http://${host}`) throw bad('Requests from other sites are blocked.', 403);
      if (req.headers['sec-fetch-site'] === 'cross-site' && req.url.startsWith('/api/')) throw bad('Requests from other sites are blocked.', 403);
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;

      if (req.method === 'PUT' && path === '/api/brain') {
        const name = await brain.save(url.searchParams.get('folder'), url.searchParams.get('name') ?? '', await body(req, 50 * 1048576));
        return send(200, 'application/json', JSON.stringify({ name }));
      }
      if (req.method === 'GET' && path === '/api/brain/file') {
        const full = brain.inside(url.searchParams.get('path') ?? '');
        return send(200, 'application/octet-stream', await readFile(full), { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(basename(full))}` });
      }
      if (req.method === 'GET' && path.startsWith('/api/brand/')) {
        const saved = store.read('brand', null);
        const kind = path.slice('/api/brand/'.length);
        const out = saved && render(kind, saved.brand, saved.kit, Math.abs(parseInt(url.searchParams.get('n'), 10)) || 0);
        if (!out) throw bad('Make a brand kit first.', 404);
        return send(200, TYPES[extname(kind)], out, { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; sandbox", ...(url.searchParams.has('save') && { 'content-disposition': `attachment; filename="${kind}"` }) });
      }
      if (path.startsWith('/api/')) {
        const m = path.match(/^(\/api\/(?:tasks|events|library))\/([\w-]{36})$/);
        const handler = routes[`${req.method} ${m ? m[1] : path}`];
        if (!handler) throw bad('Not found.', 404);
        let input = {};
        if (req.method !== 'GET') {
          const raw = (await body(req, 1048576)).toString('utf8');
          try { input = raw ? JSON.parse(raw) : {}; } catch { throw bad('That request was not valid JSON.'); }
        }
        return send(200, 'application/json', JSON.stringify((await handler(input ?? {}, m?.[2])) ?? { ok: true }));
      }
      const file = { '/': 'index.html', '/app.js': 'app.js', '/style.css': 'style.css', '/icon.svg': 'icon.svg' }[path];
      if (req.method !== 'GET' || !file) throw bad('Not found.', 404);
      return send(200, TYPES[extname(file)], await readFile(join(ROOT, 'public', file)));
    } catch (e) {
      const status = e.status ?? (e.code === 'ENOENT' ? 404 : 500);
      if (status === 500) console.error(e);
      send(status, 'application/json', JSON.stringify({ error: e.code === 'ENOENT' ? 'That file is gone.' : e.message }));
    }
  });
  return { server, store, tick, brief };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const demo = process.argv.includes('--demo');
  if (!demo && existsSync(join(ROOT, '.env'))) process.loadEnvFile(join(ROOT, '.env'));
  const dataDir = join(ROOT, demo ? 'data-demo' : 'data');
  if (demo) rmSync(dataDir, { recursive: true, force: true });
  const app = createApp({ env: demo ? {} : process.env, dataDir, demo });
  if (demo) seedDemo(app.store, join(ROOT, 'sample'));
  const port = Number(process.env.PORT) || 4555;
  app.server.listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}${demo ? ' (sample data)' : ''}`));
  if (demo) await app.brief();
  await app.tick();
  setInterval(() => app.tick(), 30000);
}
