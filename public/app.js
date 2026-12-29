const main = document.getElementById('main');
const toastBox = document.getElementById('toast');
let page = '';
let state = null;

function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k in node && k !== 'list') node[k] = v;
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  node.append(...kids.flat().filter((x) => x != null && x !== false && x !== ''));
  return node;
}
const field = (label, input) => el('label', {}, label, input);
const card = (title, ...kids) => el('section', { class: 'card' }, title && el('h2', {}, title), ...kids);
const empty = (text) => el('p', { class: 'muted' }, text);

let toastTimer;
function toast(text) {
  toastBox.textContent = text;
  toastBox.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.remove('on'), 5000);
}
async function api(method, path, data) {
  const raw = data instanceof File;
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, body: raw ? data : data && JSON.stringify(data) });
  } catch { throw new Error('The app is not running. Start it again with npm start.'); }
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  return out;
}
// Runs a job, locks its button, and shows any error in plain words.
async function run(button, job) {
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Working…'; }
  try { return await job(); } catch (e) { toast(e.message); } finally { if (button) { button.disabled = false; button.textContent = label; } }
}
const form = (cls, job, ...kids) => el('form', {
  class: cls,
  onsubmit: (e) => { e.preventDefault(); run(e.submitter, () => job(Object.fromEntries(new FormData(e.target)), e.target)); },
}, ...kids);

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const nice = (key, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => new Date(`${key}T12:00`).toLocaleDateString(undefined, opts);
function dueText(due) {
  const days = Math.round((new Date(`${due}T12:00`) - new Date(`${localDay()}T12:00`)) / 86400000);
  if (days < 0) return el('span', { class: 'late' }, `Overdue by ${-days} day${days === -1 ? '' : 's'}`);
  return el('span', { class: 'muted' }, days === 0 ? 'Due today' : days === 1 ? 'Due tomorrow' : `Due ${nice(due)}`);
}

async function dashboard() {
  const s = await loadState();
  const h = new Date().getHours();
  const hello = `Good ${h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'}${s.name ? `, ${s.name}` : ''}`;
  const today = s.briefing?.date === s.date ? s.briefing : null;
  const remove = (kind, id, title) => el('button', { class: 'x', type: 'button', ariaLabel: `Remove ${title}`, onclick: (e) => run(e.target, async () => { await api('DELETE', `${kind}/${id}`); await show(); }) }, 'Remove');
  const eventRow = (e, when) => el('li', {}, el('span', { class: 'time' }, when), el('span', { class: 'grow' }, e.title, e.place && el('span', { class: 'muted' }, ` · ${e.place}`)), e.id && remove('events', e.id, e.title));
  const tasks = [...s.tasks].sort((a, b) => Boolean(a.done) - Boolean(b.done) || (a.due || '9').localeCompare(b.due || '9'));

  return [
    el('div', { class: 'head' }, el('div', {}, el('h1', {}, hello), el('p', { class: 'lead' }, nice(s.date, { weekday: 'long', day: 'numeric', month: 'long' }))),
      el('button', { class: 'quiet', onclick: (e) => run(e.target, async () => { await api('POST', 'briefing'); await show(); }) }, 'Update now')),
    el('div', { class: 'grid' },
      el('section', { class: 'card tinted wide' }, el('h2', {}, 'Your briefing'),
        el('p', { class: 'pre' }, today ? today.text : `Your briefing is written every day at ${s.morningAt}.`),
        today && el('p', { class: 'muted' }, `Written at ${today.at}. The next one comes at ${s.morningAt} tomorrow.`)),
      card("Today's schedule",
        s.calendarError && el('p', { class: 'late' }, s.calendarError),
        s.events.length ? el('ul', { class: 'row-list' }, s.events.map((e) => eventRow(e, e.time || 'All day'))) : empty('Nothing on today.'),
        s.upcoming.length > 0 && [el('h3', {}, 'Coming up'), el('ul', { class: 'row-list' }, s.upcoming.map((e) => eventRow(e, nice(e.date, { day: 'numeric', month: 'short' }))))],
        el('h3', {}, 'Add an event'),
        form('inline', async (d) => { await api('POST', 'events', d); await show(); },
          field('Event', el('input', { name: 'title', required: true })), field('Date', el('input', { name: 'date', type: 'date', value: s.date, required: true })), field('Time', el('input', { name: 'time', type: 'time' })), el('button', {}, 'Add'))),
      card('Tasks',
        tasks.length ? el('ul', { class: 'row-list' }, tasks.map((t) => el('li', {},
          el('input', { type: 'checkbox', checked: Boolean(t.done), ariaLabel: `Done: ${t.title}`, onchange: (e) => run(null, async () => { await api('PATCH', `tasks/${t.id}`, { done: e.target.checked }); await show(); }) }),
          el('span', { class: `grow ${t.done ? 'done' : ''}` }, t.title), !t.done && t.due && dueText(t.due), remove('tasks', t.id, t.title)))) : empty('No open tasks.'),
        el('h3', {}, 'Add a task'),
        form('inline', async (d) => { await api('POST', 'tasks', d); await show(); },
          field('Task', el('input', { name: 'title', required: true })), field('Due', el('input', { name: 'due', type: 'date' })), el('button', {}, 'Add'))),
      card(s.mail.total ? `Unread email (${s.mail.total})` : 'Unread email',
        s.mail.error && el('p', { class: 'late' }, s.mail.error),
        s.mail.mail.length ? el('ul', { class: 'row-list' }, s.mail.mail.map((m) => el('li', {},
          el('span', { class: 'grow' }, el('strong', {}, m.from), el('br'), m.subject),
          m.date && el('span', { class: 'muted' }, localDay(new Date(m.date)) === s.date ? new Date(m.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : nice(localDay(new Date(m.date)), { day: 'numeric', month: 'short' })))))
          : empty(s.connected.email ? 'No unread email.' : 'Email is not connected. Add the IMAP lines to your .env file.')),
      card('Connected tools',
        el('ul', { class: 'row-list' }, [['Claude', s.connected.claude, 'ANTHROPIC_API_KEY'], ['Calendar', s.connected.calendar, 'CALENDAR_ICS'], ['Email', s.connected.email, 'IMAP_USER and IMAP_PASSWORD']]
          .map(([n, on, key]) => el('li', {}, el('span', { class: 'grow' }, n), el('span', { class: 'muted' }, on ? 'Connected' : `Set ${key} in .env`)))),
        el('h3', {}, 'Your name'),
        form('inline', async (d) => { await api('POST', 'settings', d); await show(); }, field('Used in the greeting', el('input', { name: 'name', value: s.name, maxLength: 60 })), el('button', { class: 'quiet' }, 'Save')))),
  ];
}

function askBox(path, hint) {
  const out = el('div', { ariaLive: 'polite' });
  return card('Ask anything', form('inline', async (d) => {
    const a = await api('POST', `${path}/ask`, d);
    out.replaceChildren(
      a.text && el('p', { class: 'pre', style: 'margin-top:16px' }, a.text),
      a.sources.length > 0 && el('h3', {}, a.by === 'claude' ? 'Where this comes from' : 'Best matches'),
      ...a.sources.slice(0, a.by === 'claude' ? 6 : 3).map((x, i) => el('div', { class: 'source' }, el('strong', {}, `${i + 1}. ${x.title}`), el('p', { class: 'pre' }, x.text.length > 420 ? `${x.text.slice(0, 420)}…` : x.text))),
    );
    for (const n of [...out.childNodes]) if (n.nodeType === 3) n.remove();
  }, field('Question', el('input', { name: 'question', required: true, placeholder: hint })), el('button', {}, 'Ask')), out);
}

async function brain() {
  const { files, folder } = await api('GET', 'brain');
  const pick = el('input', { type: 'file', multiple: true, id: 'pick', ariaLabel: 'Choose files' });
  const names = [...new Set(['Contracts', 'Lease', 'Insurance', 'Finance', 'Health', 'Notes', 'Receipts', ...files.map((f) => f.folder).filter((f) => f !== 'Unsorted')])];
  const where = el('select', {}, el('option', { value: '' }, 'Unsorted'), names.map((n) => el('option', {}, n)));
  const upload = (list) => run(null, async () => {
    const all = [...list];
    for (const f of all) await api('PUT', `brain?name=${encodeURIComponent(f.name)}&folder=${encodeURIComponent(where.value)}`, f);
    toast(`Added ${all.length} file${all.length === 1 ? '' : 's'}.`);
    await show();
  });
  pick.addEventListener('change', () => upload(pick.files));
  const drop = el('div', { class: 'drop',
    ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
    ondrop: (e) => { e.preventDefault(); drop.classList.remove('over'); upload(e.dataTransfer.files); } },
  el('h2', {}, 'Drop files here'), el('div', { class: 'inline', style: 'max-width:480px;margin:auto;text-align:left' }, field('Choose files', pick), field('Put them in', where)),
  el('p', { class: 'muted', style: 'margin:12px 0 0' }, 'PDF, Word, text, Markdown, CSV and HTML files can be searched. Others are only stored.'));
  const groups = Map.groupBy ? Map.groupBy(files, (f) => f.folder) : files.reduce((m, f) => m.set(f.folder, [...(m.get(f.folder) ?? []), f]), new Map());
  return [
    el('h1', {}, 'Second brain'), el('p', { class: 'lead' }, 'Keep contracts, leases, insurance, notes and receipts in one folder, then ask about them.'),
    el('div', { class: 'grid' }, el('div', { class: 'wide' }, askBox('brain', 'When does my car insurance renew?')), el('div', { class: 'wide' }, drop),
      [...groups].map(([name, list]) => card(name, el('ul', { class: 'row-list' }, list.map((f) => el('li', {},
        el('a', { class: 'grow', style: 'color:inherit', href: `/api/brain/file?path=${encodeURIComponent(f.path)}` }, f.name), el('span', { class: 'muted' }, f.searchable ? `${Math.max(1, Math.round(f.size / 1024))} KB` : 'No text found')))))),
      el('p', { class: 'muted wide', style: 'overflow-wrap:anywhere' }, `You can also copy files straight into ${folder}`)),
  ];
}

async function review() {
  const { reviews, weeks, doneToday } = await api('GET', 'reviews');
  const s = await loadState();
  const now = reviews.find((r) => r.date === s.date);
  const box = (name, label) => field(label, el('textarea', { name, value: now?.[name] ?? '' }));
  const level = el('output', {}, `${now?.energy ?? 3} out of 5`);
  return [
    el('h1', {}, 'Daily and weekly review'), el('p', { class: 'lead' }, `A two-minute check-in every night at ${s.nightAt}, and a written review of the whole week every Sunday.`),
    el('div', { class: 'grid' },
      card(now ? "Tonight's check-in (saved)" : "Tonight's check-in",
        doneToday.length > 0 && el('p', { class: 'muted' }, `Finished today: ${doneToday.join(', ')}.`),
        form('', async (d) => { await api('POST', 'reviews', d); toast('Saved.'); await show(); },
          box('well', 'What went well?'), box('badly', "What didn't go well?"), box('lesson', 'What will you do differently?'),
          field('Energy', el('input', { name: 'energy', type: 'range', min: 1, max: 5, value: now?.energy ?? 3, oninput: (e) => { level.textContent = `${e.target.value} out of 5`; } })), level,
          el('div', { class: 'actions' }, el('button', {}, now ? 'Update' : 'Save check-in'),
            'Notification' in window && Notification.permission === 'default' && el('button', { class: 'quiet', type: 'button', onclick: async () => { await Notification.requestPermission(); await show(); } }, 'Remind me')))),
      el('section', { class: 'card tinted' }, el('h2', {}, 'Weekly review'),
        weeks[0] ? [el('p', { class: 'muted' }, `${nice(weeks[0].start)} to ${nice(weeks[0].end)}`), el('p', { class: 'pre' }, weeks[0].text)] : empty('Your first weekly review appears after Sunday’s check-in.'),
        reviews.length > 0 && el('button', { class: 'quiet', onclick: (e) => run(e.target, async () => { await api('POST', 'week'); await show(); }) }, 'Write it now')),
      el('div', { class: 'wide' }, card('Past check-ins', reviews.length ? el('ul', { class: 'row-list' }, reviews.slice(0, 30).map((r) => el('li', {}, el('span', { class: 'time', style: 'width:104px' }, nice(r.date)),
        el('span', { class: 'grow' }, r.well && el('div', {}, `Went well: ${r.well}`), r.badly && el('div', {}, `Didn't: ${r.badly}`), r.lesson && el('div', {}, `Next time: ${r.lesson}`)), el('span', { class: 'muted' }, `Energy ${r.energy}/5`)))) : empty('No check-ins yet.')))),
  ];
}

const inkOn = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return r * 0.299 + g * 0.587 + b * 0.114 > 150 ? '#111' : '#fff'; };
async function brand() {
  const { brand: b = {}, kit } = await api('GET', 'brand');
  const text = (name, label, ph) => field(label, el('input', { name, value: b[name] ?? '', placeholder: ph, required: name === 'name' }));
  const stamp = Date.now();
  const save = (kind, label) => el('a', { class: 'btn quiet', href: `/api/brand/${kind}${kind.includes('?') ? '&' : '?'}save` }, label);
  return [
    el('h1', {}, 'Brand kit'), el('p', { class: 'lead' }, 'Describe the voice and values. Get colours, fonts, a web page, social posts and an email that all match.'),
    el('div', { class: 'grid' },
      card('Brand basics', form('', async (d) => { await api('POST', 'brand', d); await show(); },
        text('name', 'Name', 'Hill Street Bakery'), text('voice', 'Voice', 'Warm, plain, a little funny'), text('values', 'Values', 'Honesty, craft, neighbours'), text('mission', 'Mission', 'Good bread within walking distance'), text('audience', 'Who it is for', 'people who live nearby'),
        field('Main colour', el('input', { name: 'colour', type: 'color', value: b.colour ?? '#b8401d' })), el('div', {}, el('button', {}, kit ? 'Make it again' : 'Make the kit')))),
      kit ? card('Your kit',
        el('div', { class: 'swatches' }, Object.entries(kit.colours).map(([n, c]) => el('div', { style: `background:${c};color:${inkOn(c)}` }, el('span', {}, n), el('span', {}, c)))),
        el('h3', {}, 'Fonts'), el('p', {}, `${kit.fonts.heading} for headings, ${kit.fonts.body} for text`),
        el('h3', {}, 'Rules'), el('ul', { style: 'margin:0;padding-left:18px' }, kit.rules.map((r) => el('li', {}, r))),
        el('div', { class: 'actions' }, save('tokens.css', 'Download colours and fonts')))
        : card('Your kit', empty('It appears here once you fill in the basics.')),
      kit && [
        el('div', { class: 'wide' }, card('Website', el('iframe', { title: 'Website preview', src: `/api/brand/website.html?v=${stamp}` }), el('div', { class: 'actions' }, save('website.html', 'Download page')))),
        el('div', { class: 'wide' }, card('Social posts', el('div', { class: 'posts' }, kit.posts.slice(0, 3).map((p, i) => el('div', {}, el('img', { src: `/api/brand/post.svg?n=${i}&v=${stamp}`, alt: p }), el('div', { class: 'actions' }, save(`post.svg?n=${i}`, 'Download'))))))),
        el('div', { class: 'wide' }, card('Email newsletter', el('iframe', { title: 'Email preview', src: `/api/brand/email.html?v=${stamp}` }), el('div', { class: 'actions' }, save('email.html', 'Download email')))),
      ]),
  ];
}

async function library() {
  const { items } = await api('GET', 'library');
  const listBox = el('div');
  const draw = (q = '') => {
    const hit = items.filter((x) => `${x.title} ${x.author} ${x.type} ${x.notes}`.toLowerCase().includes(q.toLowerCase()));
    listBox.replaceChildren(hit.length ? el('ul', { class: 'row-list' }, hit.map((x) => el('li', {},
      el('span', { class: 'time', style: 'width:78px' }, x.type),
      el('span', { class: 'grow' }, x.url ? el('a', { href: x.url, target: '_blank', rel: 'noopener noreferrer', style: 'color:inherit' }, el('strong', {}, x.title)) : el('strong', {}, x.title), x.author && el('span', { class: 'muted' }, ` · ${x.author}`), x.notes && el('div', {}, x.notes.length > 220 ? `${x.notes.slice(0, 220)}…` : x.notes)),
      el('button', { class: 'x', ariaLabel: `Remove ${x.title}`, onclick: (e) => confirm(`Remove "${x.title}" from your library?`) && run(e.target, async () => { await api('DELETE', `library/${x.id}`); await show(); }) }, 'Remove')))) : empty(items.length ? 'No matches.' : 'Your library is empty. Add the last thing you finished.'));
  };
  draw();
  return [
    el('h1', {}, 'Life library'), el('p', { class: 'lead' }, 'Log every book, article, newsletter and video, then ask what you learned.'),
    el('div', { class: 'grid' }, el('div', { class: 'wide' }, askBox('library', 'What have I learned about focus?')),
      card('Add something', form('', async (d) => { await api('POST', 'library', d); toast('Added.'); await show(); },
        field('Type', el('select', { name: 'type' }, ['Book', 'Article', 'Newsletter', 'Video', 'Podcast'].map((t) => el('option', {}, t)))), field('Title', el('input', { name: 'title', required: true })), field('Author or channel', el('input', { name: 'author' })), field('Link', el('input', { name: 'url', type: 'url' })),
        field('What you took from it', el('textarea', { name: 'notes', placeholder: 'Your notes are what the questions search, so a few lines here go a long way.' })), el('div', {}, el('button', {}, 'Add to library')))),
      card(`Everything (${items.length})`, field('Filter', el('input', { type: 'search', oninput: (e) => draw(e.target.value) })), listBox)),
  ];
}

const pages = { dashboard, brain, review, brand, library };
async function loadState() {
  state = await api('GET', 'state');
  document.getElementById('mode').textContent = state.demo ? 'Sample data' : state.connected.claude ? 'Claude is on' : 'Claude is off';
  return state;
}
async function show() {
  const next = location.hash.slice(1) in pages ? location.hash.slice(1) : 'dashboard';
  const moved = page && next !== page;
  page = next;
  const links = [...document.querySelectorAll('nav a')];
  for (const a of links) a.hash === `#${page}` ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current');
  main.dataset.tone = links.find((a) => a.hash === `#${page}`).dataset.tone;
  try {
    const kids = await pages[next]();
    if (page !== next) return;
    main.replaceChildren(...kids.flat().filter(Boolean));
    document.title = `${main.querySelector('h1').textContent} · Weekend Five`;
    if (moved) { main.focus({ preventScroll: true }); scrollTo(0, 0); }
  } catch (e) { main.replaceChildren(el('h1', {}, 'This page did not load'), el('p', { class: 'lead' }, e.message), el('button', { onclick: show }, 'Try again')); }
}
addEventListener('hashchange', show);
await show();
if (!state) loadState().catch(() => {});

// Refreshes the briefing on screen and sends the nightly nudge while the tab is open.
let nudged = '';
setInterval(async () => {
  const before = state?.briefing?.date;
  try { await loadState(); } catch { return; }
  if (page === 'dashboard' && state.briefing?.date !== before && !main.contains(document.activeElement)) show();
  if (state.checkInDue && nudged !== state.date) {
    nudged = state.date;
    if ('Notification' in window && Notification.permission === 'granted') new Notification('Time for your check-in', { body: 'What went well today, and what didn’t?' });
    else toast('Time for tonight’s check-in. Open Review.');
  }
}, 60000);
