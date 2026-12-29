const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const clock = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export function dayStart(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function shiftDay(key, by) {
  const d = dayStart(key);
  d.setDate(d.getDate() + by);
  return dayKey(d);
}
export function weekStart(key) {
  return shiftDay(key, -((dayStart(key).getDay() + 6) % 7));
}
export const isDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s ?? '') && dayKey(dayStart(s)) === s;
export const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s ?? '');
