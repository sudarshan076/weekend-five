import tls from 'node:tls';

export function decodeWords(s) {
  return s.replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, charset, kind, body) => {
    const bytes = kind.toLowerCase() === 'b'
      ? Buffer.from(body, 'base64')
      : Buffer.from(body.replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (__, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
    try { return new TextDecoder(charset).decode(bytes); } catch { return bytes.toString('utf8'); }
  });
}

export function parseHeaders(block) {
  const get = (name) => block.replace(/\r?\n[ \t]+/g, ' ').match(new RegExp(`^${name}:[ \\t]*(.*)$`, 'im'))?.[1].trim() ?? '';
  const from = decodeWords(get('From'));
  const when = new Date(get('Date'));
  return {
    from: from.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || from,
    subject: decodeWords(get('Subject')) || '(no subject)',
    date: Number.isNaN(+when) ? null : when.toISOString(),
  };
}

const quoted = (s) => {
  if (/[\r\n]/.test(s)) throw new Error('the mail login contains a line break');
  return `"${s.replace(/(["\\])/g, '\\$1')}"`;
};

// Opens the inbox with EXAMINE and BODY.PEEK, so nothing is ever marked as read.
export async function unreadMail({ host, port = 993, user, password, limit = 8, connect = tls.connect }) {
  const socket = connect({ host, port, servername: host });
  let buf = '';
  let wake = () => {};
  let dead = null;
  socket.setEncoding('latin1');
  socket.setTimeout(15000, () => socket.destroy(new Error('the mail server took too long')));
  socket.on('data', (d) => { buf += d; wake(); });
  socket.on('error', (e) => { dead = e; wake(); });
  socket.on('close', () => { dead ??= new Error('the mail server closed the connection'); wake(); });
  const until = async (re) => {
    for (;;) {
      const m = buf.match(re);
      if (m) { const text = buf.slice(0, m.index + m[0].length); buf = buf.slice(text.length); return { text, m }; }
      if (dead) throw dead;
      await new Promise((r) => { wake = r; });
    }
  };
  let n = 0;
  const run = async (cmd) => {
    const tag = `W${++n}`;
    socket.write(`${tag} ${cmd}\r\n`);
    const { text, m } = await until(new RegExp(`^${tag} (OK|NO|BAD)([^\\r\\n]*)\\r\\n`, 'm'));
    if (m[1] !== 'OK') throw new Error(cmd.startsWith('LOGIN') ? 'the mail login was refused' : `the mail server said${m[2]}`);
    return text;
  };
  try {
    await until(/^\* OK[^\r\n]*\r\n/m);
    await run(`LOGIN ${quoted(user)} ${quoted(password)}`);
    await run('EXAMINE INBOX');
    const ids = (await run('SEARCH UNSEEN')).match(/^\* SEARCH([\d ]*)/m)?.[1].trim().split(/\s+/).filter(Boolean) ?? [];
    if (!ids.length) return { total: 0, mail: [] };
    const raw = await run(`FETCH ${ids.slice(-limit).join(',')} (BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE)])`);
    const mail = [];
    const re = /\{(\d+)\}\r\n/g;
    for (let m; (m = re.exec(raw)); ) {
      const start = m.index + m[0].length;
      mail.push(parseHeaders(Buffer.from(raw.slice(start, start + Number(m[1])), 'latin1').toString('utf8')));
      re.lastIndex = start + Number(m[1]);
    }
    return { total: ids.length, mail: mail.reverse() };
  } finally {
    socket.destroy();
  }
}
