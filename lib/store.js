import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

// Each collection is one readable JSON file, so the data is easy to back up or edit.
export function openStore(dir) {
  mkdirSync(join(dir, 'brain'), { recursive: true });
  const cache = new Map();
  const path = (name) => join(dir, `${name}.json`);

  function read(name, fallback) {
    if (!cache.has(name)) {
      cache.set(name, existsSync(path(name)) ? JSON.parse(readFileSync(path(name), 'utf8')) : fallback);
    }
    return cache.get(name);
  }
  function write(name, value) {
    const tmp = `${path(name)}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2));
    renameSync(tmp, path(name));
    cache.set(name, value);
    return value;
  }
  return {
    dir,
    brainDir: join(dir, 'brain'),
    read,
    write,
    add(name, item) {
      const row = { id: randomUUID(), created: new Date().toISOString(), ...item };
      write(name, [...read(name, []), row]);
      return row;
    },
    update(name, id, patch) {
      let found = null;
      write(name, read(name, []).map((r) => (r.id === id ? (found = { ...r, ...patch, id }) : r)));
      return found;
    },
    remove(name, id) {
      write(name, read(name, []).filter((r) => r.id !== id));
    },
  };
}
