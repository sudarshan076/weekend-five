import { readdir, readFile, stat, mkdir, writeFile } from 'node:fs/promises';
import { join, relative, extname, basename, sep, resolve } from 'node:path';
import { passages } from './search.js';

const TEXT = new Set(['.txt', '.md', '.csv', '.json', '.log', '.html', '.htm', '.eml']);

async function readText(path) {
  const ext = extname(path).toLowerCase();
  if (TEXT.has(ext)) {
    const raw = await readFile(path, 'utf8');
    return ext.startsWith('.htm') ? raw.replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ') : raw;
  }
  if (ext === '.pdf') {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(new Uint8Array(await readFile(path)));
    return (await extractText(pdf, { mergePages: false })).text.join('\n\n');
  }
  if (ext === '.docx') {
    const { default: mammoth } = await import('mammoth');
    return (await mammoth.extractRawText({ path })).value;
  }
  return '';
}

export const cleanName = (s) =>
  basename(String(s).replaceAll('\\', '/')).replace(/[\u0000-\u001f<>:"|?*]/g, '').replace(/^\.+/, '').trim().slice(0, 120);

export function openBrain(dir) {
  const cache = new Map();

  function inside(rel) {
    const full = resolve(dir, rel);
    if (!full.startsWith(resolve(dir) + sep)) throw Object.assign(new Error('That file is outside the folder.'), { status: 400 });
    return full;
  }

  async function files() {
    const found = [];
    for (const e of await readdir(dir, { withFileTypes: true, recursive: true })) {
      if (!e.isFile() || e.name.startsWith('.')) continue;
      const full = join(e.parentPath, e.name);
      const info = await stat(full);
      const key = `${info.mtimeMs}:${info.size}`;
      let hit = cache.get(full);
      if (hit?.key !== key) {
        let text = '';
        try { text = (await readText(full)).trim(); } catch (err) { console.warn(`Could not read ${e.name}: ${err.message}`); }
        hit = { key, parts: passages(text) };
        cache.set(full, hit);
      }
      const rel = relative(dir, full).split(sep).join('/');
      found.push({ path: rel, name: e.name, folder: rel.includes('/') ? rel.split('/')[0] : 'Unsorted', size: info.size, modified: info.mtimeMs, searchable: hit.parts.length > 0, parts: hit.parts });
    }
    return found.sort((a, b) => b.modified - a.modified);
  }

  return {
    files,
    inside,
    async list() { return (await files()).map(({ parts, ...f }) => f); },
    async docs() {
      return (await files()).flatMap((f) => f.parts.map((text) => ({ title: f.path, ref: f.path, text })));
    },
    async save(folder, name, bytes) {
      const safe = cleanName(name);
      const sub = cleanName(folder || '') ;
      if (!safe) throw Object.assign(new Error('The file needs a name.'), { status: 400 });
      const target = join(dir, sub);
      await mkdir(target, { recursive: true });
      const ext = extname(safe);
      // Never overwrite: a second lease.pdf becomes "lease (2).pdf".
      for (let n = 1; ; n++) {
        const file = n === 1 ? safe : `${safe.slice(0, safe.length - ext.length)} (${n})${ext}`;
        try { await writeFile(join(target, file), bytes, { flag: 'wx' }); return file; } catch (e) { if (e.code !== 'EEXIST') throw e; }
      }
    },
  };
}
