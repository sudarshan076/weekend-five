import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.TZ = 'Asia/Kathmandu';
const { eventsOn, parseIcs } = await import('../lib/calendar.js');
const { unreadMail, decodeWords } = await import('../lib/mail.js');
const { search, passages } = await import('../lib/search.js');
const { basicKit, checkBrand, contrast, inkOn, makeKit, render } = await import('../lib/brand.js');
const { dayKey, shiftDay } = await import('../lib/dates.js');
const { createApp } = await import('../server.js');

const ics = (...lines) => parseIcs(`BEGIN:VCALENDAR\r\n${lines.flat().join('\r\n')}\r\nEND:VCALENDAR`);
const ev = (...l) => ['BEGIN:VEVENT', ...l, 'END:VEVENT'];
const times = (events, day) => eventsOn(events, day).map((e) => `${e.time} ${e.title}`);

test('calendar converts zones to local time, across a clock change', () => {
  const e = ics(ev('UID:1', 'SUMMARY:Call', 'DTSTART;TZID=America/New_York:20270310T090000', 'DTEND;TZID=America/New_York:20270310T100000', 'RRULE:FREQ=WEEKLY'));
  assert.deepEqual(times(e, '2027-03-10'), ['19:45 Call']);
  assert.deepEqual(times(e, '2027-03-17'), ['18:45 Call']);
  assert.deepEqual(times(e, '2027-03-18'), []);
});
test('calendar handles repeats, skipped dates, moved events, all-day events and alarms', () => {
  const e = ics(
    ev('UID:2', 'SUMMARY:Gym', 'DTSTART:20270104T013000Z', 'RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4', 'EXDATE:20270106T013000Z', 'BEGIN:VALARM', 'SUMMARY:Wrong', 'END:VALARM'),
    ev('UID:2', 'SUMMARY:Gym moved', 'RECURRENCE-ID:20270111T013000Z', 'DTSTART:20270112T013000Z'),
    ev('UID:3', 'SUMMARY:Trip\\, long', 'DTSTART;VALUE=DATE:20270104', 'DTEND;VALUE=DATE:20270106'),
    ev('UID:4', 'SUMMARY:Rent', 'DTSTART;VALUE=DATE:20270129', 'RRULE:FREQ=MONTHLY;BYDAY=-1FR'));
  assert.deepEqual(times(e, '2027-01-04'), ['07:15 Gym', ' Trip, long']);
  assert.deepEqual(times(e, '2027-01-05'), [' Trip, long']);
  assert.deepEqual(times(e, '2027-01-06'), []);
  assert.deepEqual(times(e, '2027-01-11'), []);
  assert.deepEqual(times(e, '2027-01-12'), ['07:15 Gym moved']);
  assert.deepEqual(times(e, '2027-01-13'), ['07:15 Gym']);
  assert.deepEqual(times(e, '2027-01-18'), []);
  assert.deepEqual(times(e, '2027-02-26'), [' Rent']);
});
test('email reads unread headers without marking them read', async () => {
  const seen = [];
  const head = 'From: =?UTF-8?B?4KSw4KS+4KSu?= <ram@example.com>\r\nSubject: =?utf-8?q?Caf=C3=A9_plan?=\r\nDate: Tue, 29 Dec 2026 05:00:00 +0000\r\n\r\n';
  const server = net.createServer((s) => {
    s.write('* OK ready\r\n');
    s.on('data', (d) => {
      const line = d.toString().trim(); seen.push(line);
      const tag = line.split(' ')[0];
      if (line.includes('SEARCH')) s.write('* SEARCH 4 9\r\n');
      if (line.includes('FETCH')) { s.write(`* 9 FETCH (BODY[HEADER.FIELDS (FROM SUBJECT DATE)] {${head.length}}\r\n${head.slice(0, 40)}`); setTimeout(() => s.write(`${head.slice(40)})\r\n${tag} OK done\r\n`), 20); return; }
      s.write(line.includes('LOGIN') && line.includes('wrong') ? `${tag} NO no\r\n` : `${tag} OK done\r\n`);
    });
  }).listen(0);
  await new Promise((r) => server.once('listening', r));
  const opts = { host: '127.0.0.1', port: server.address().port, user: 'me', password: 'a"b', connect: net.connect };
  const got = await unreadMail(opts);
  assert.equal(got.total, 2);
  assert.deepEqual(got.mail[0], { from: 'राम', subject: 'Café plan', date: '2026-12-29T05:00:00.000Z' });
  assert.ok(seen.some((l) => l.includes('EXAMINE')) && seen.some((l) => l.includes('BODY.PEEK')) && seen[0].includes('"a\\"b"'));
  await assert.rejects(unreadMail({ ...opts, password: 'wrong' }), /login was refused/);
  server.close();
  assert.equal(decodeWords('plain'), 'plain');
});
test('search finds the right passage, including in Nepali', () => {
  const docs = [{ title: 'lease', text: 'Rent is due on the 5th.' }, { title: 'insurance', text: 'The policy renews on 24 June.' }, { title: 'note', text: 'घर भाडा महिनाको पाँच गते' }];
  assert.equal(search(docs, 'when does my policy renew?')[0].title, 'insurance');
  assert.equal(search(docs, 'भाडा कहिले')[0].title, 'note');
  assert.equal(search(docs, 'the of and').length, 0);
  const long = 'word '.repeat(1000);
  assert.ok(passages(long).every((p) => p.length <= 720));
  assert.equal(passages(long).join(' ').match(/word/g).length, 1000);
});
test('brand kit keeps text readable, escapes input and survives bad AI output', async () => {
  for (const colour of ['#ffe000', '#0a0a0a', '#7f7f7f', '#b8401d']) {
    const kit = basicKit(checkBrand({ name: 'A', colour }));
    for (const c of Object.values(kit.colours)) assert.ok(/^#[0-9a-f]{6}$/.test(c) && contrast(c, inkOn(c)) >= 4.5, c);
  }
  const brand = checkBrand({ name: '<script>x</script>', colour: 'red;}' });
  const ai = { ready: true, ask: async () => '{"colours":{"accent":"url(x)"},"posts":[1],"headline":"<b>Hi</b>"}' };
  const kit = await makeKit(ai, brand);
  assert.match(kit.colours.accent, /^#/);
  for (const k of ['website.html', 'email.html', 'post.svg']) assert.ok(!/<script|<b>Hi/.test(render(k, brand, kit)), k);
});

async function start(env = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'wf-'));
  const app = createApp({ env, dataDir });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, path, data, headers) => {
    const res = await fetch(`${base}/api/${path}`, { method, headers, body: data && (typeof data === 'string' ? data : JSON.stringify(data)) });
    return { status: res.status, ...(await res.json()) };
  };
  return { ...app, base, call, dataDir };
}
test('the five tools work end to end without a key', async (t) => {
  const app = await start();
  t.after(() => app.server.close());
  const { call } = app;
  const task = await call('POST', 'tasks', { title: 'Pay rent', due: shiftDay(dayKey(), -1) });
  assert.match((await call('POST', 'briefing')).text, /Overdue: Pay rent/);
  await call('PATCH', `tasks/${task.id}`, { done: true });
  assert.equal((await call('GET', 'state')).tasks[0].done, dayKey());
  await call('PUT', 'brain?name=lease.txt&folder=Lease', 'The deposit is 1700.');
  assert.equal((await call('PUT', 'brain?name=lease.txt&folder=Lease', 'Other.')).name, 'lease (2).txt');
  assert.match((await call('POST', 'brain/ask', { question: 'How much is the deposit?' })).sources[0].text, /1700/);
  assert.equal((await call('POST', 'week')).status, 400);
  await call('POST', 'reviews', { well: 'Ran', energy: 9 });
  await call('POST', 'reviews', { well: 'Ran far', energy: 4 });
  assert.equal((await call('GET', 'reviews')).reviews.length, 1);
  assert.match((await call('POST', 'week')).text, /1 check-in, 1 task finished/);
  assert.equal((await call('POST', 'brand', { name: 'Shop' })).kit.by, 'rules');
  assert.equal((await fetch(`${app.base}/api/brand/website.html`)).status, 200);
  await call('POST', 'library', { title: 'Walden', notes: 'Focus comes from removing things.' });
  assert.match((await call('POST', 'library/ask', { question: 'focus' })).sources[0].title, /Walden/);
  assert.equal((await call('POST', 'library', { title: 'x', url: 'javascript:alert(1)' })).status, 400);
});
test('other sites and paths outside the folder are blocked', async (t) => {
  const app = await start();
  t.after(() => app.server.close());
  writeFileSync(join(app.dataDir, 'secret.txt'), 'no');
  assert.equal((await app.call('GET', 'brain/file?path=../secret.txt')).status, 400);
  await app.call('PUT', 'brain?name=..%2F..%2Fup.txt&folder=..%2F..', 'x');
  assert.equal(readFileSync(join(app.dataDir, 'brain', 'up.txt'), 'utf8'), 'x');
  assert.equal((await app.call('POST', 'tasks', { title: 'x' }, { origin: 'https://evil.example' })).status, 403);
  const status = await new Promise((r) => http.get(`${app.base}/api/state`, { headers: { host: 'evil.example' } }, (x) => { x.resume(); r(x.statusCode); }));
  assert.equal(status, 403);
});
test('the schedule writes one briefing a day and one review a week', async (t) => {
  const app = await start({ MORNING_AT: '07:00', NIGHT_AT: '21:00' });
  t.after(() => app.server.close());
  const today = dayKey().split('-').map(Number);
  const at = (h) => new Date(today[0], today[1] - 1, today[2], h);
  await app.tick(at(6));
  assert.equal(app.store.read('briefing', null), null);
  await app.tick(at(8));
  const first = app.store.read('briefing', null);
  assert.equal(first.date, dayKey());
  await app.tick(at(9));
  assert.equal(app.store.read('briefing', null), first);
  app.store.add('reviews', { date: shiftDay(dayKey(), -7), energy: 3, well: 'x', badly: '', lesson: '' });
  await app.tick(at(9));
  assert.equal(app.store.read('weeks', []).length, 1);
});
test('Claude is called correctly and its errors are explained', async (t) => {
  let got; let fail = false;
  const fake = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    got = { headers: req.headers, body: JSON.parse(raw) };
    res.writeHead(fail ? 401 : 200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(fail ? { error: { message: 'invalid x-api-key' } } : { content: [{ type: 'text', text: 'It is 1700 [1].' }], stop_reason: 'end_turn' }));
  }).listen(0);
  await new Promise((r) => fake.once('listening', r));
  const app = await start({ ANTHROPIC_API_KEY: 'k', CLAUDE_URL: `http://127.0.0.1:${fake.address().port}` });
  t.after(() => { app.server.close(); fake.close(); });
  await app.call('PUT', 'brain?name=a.txt', 'The deposit is 1700.');
  const a = await app.call('POST', 'brain/ask', { question: 'deposit?' });
  assert.equal(a.text, 'It is 1700 [1].');
  assert.equal(got.headers['x-api-key'], 'k');
  assert.match(got.body.messages[0].content, /\[1\] a\.txt/);
  fail = true;
  assert.match((await app.call('POST', 'brain/ask', { question: 'deposit?' })).error, /invalid x-api-key/);
});
