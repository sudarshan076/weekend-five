import { cpSync } from 'node:fs';
import { dayKey, shiftDay } from './dates.js';

// Made-up sample data, only used by `npm run demo`.
export function seedDemo(store, sampleDir) {
  const today = dayKey();
  const ago = (n) => shiftDay(today, -n);
  cpSync(sampleDir, store.brainDir, { recursive: true });
  store.write('settings', { name: 'Alex' });
  const rows = (name, items) => items.forEach((i) => store.add(name, i));
  rows('events', [
    { date: today, time: '09:00', title: 'Team stand-up', place: '' },
    { date: today, time: '10:30', title: 'Call with the landlord', place: 'Phone' },
    { date: today, time: '13:00', title: 'Project review', place: 'Room 2' },
    { date: today, time: '18:30', title: 'Gym', place: '' },
    { date: shiftDay(today, 1), time: '11:00', title: 'Dentist', place: 'Lake Road clinic' },
  ]);
  rows('tasks', [
    { title: 'Send the signed lease back', due: ago(2), done: null },
    { title: 'Finish the project slides', due: today, done: null },
    { title: 'Compare car insurance quotes', due: shiftDay(today, 4), done: null },
    { title: 'Book train tickets', due: '', done: null },
    { title: 'Pay the electricity bill', due: ago(1), done: ago(1) },
    { title: 'Reply to Sam about Saturday', due: '', done: ago(3) },
  ]);
  rows('reviews', [
    { date: ago(3), energy: 4, well: 'Two quiet hours on the slides before lunch', badly: 'Answered messages all afternoon', lesson: 'Do the hard thing before opening email' },
    { date: ago(2), energy: 2, well: 'Went to the gym anyway', badly: 'Slept late and skipped planning', lesson: 'Plan tomorrow the night before' },
    { date: ago(1), energy: 4, well: 'Cleared the bills', badly: 'The landlord call moved again', lesson: 'Offer two times, not an open question' },
  ]);
  rows('library', [
    { type: 'Book', title: 'Walden', author: 'Henry David Thoreau', url: '', date: ago(40), notes: 'Living with less makes room for attention. He counts the cost of a thing as the amount of life exchanged for it. Focus comes from removing things, not adding them.' },
    { type: 'Book', title: 'Meditations', author: 'Marcus Aurelius', url: '', date: ago(25), notes: 'Separate what you control from what you do not. The morning passage about difficult people is really advice on not being surprised. Do the task in front of you with full focus.' },
    { type: 'Article', title: 'Notes on taking better notes', author: 'Sample entry', url: '', date: ago(12), notes: 'Write notes in your own words. A note you cannot find again is a note you did not take. Link each new note to one older note.' },
    { type: 'Video', title: 'How sleep affects memory', author: 'Sample entry', url: '', date: ago(5), notes: 'Reviewing before sleep helps recall the next day. Cramming works for a day, spacing works for months.' },
  ]);
}
export const demoMail = () => {
  const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
  return { total: 3, error: '', mail: [
    { from: 'Lakeview Lettings', subject: 'Lease: one signature missing', date: at(9, 15) },
    { from: 'Priya', subject: 'Slides for the review', date: at(8, 42) },
    { from: 'City Library', subject: 'Your loan is due on Friday', date: at(8, 5) },
  ] };
};
