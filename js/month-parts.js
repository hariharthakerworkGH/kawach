// What a month's spending went on, for the top of History (9.7): by category, by day, and what was not day-to-day spending at all.
//
// It adds nothing up its own way. `spends` is free-to-spend's own list of everything inside "Spent" (js/free-to-spend.js), one entry
// for each counted payment, card and bank alike, so the categories add up to Spent and so do the days (unit tests `month:`). Until 9.6
// History drew its categories from money that left the bank only, and food bought on a card was under no category.

import { categorySlices } from './splits.js';

// Money inside Spent that has no category of its own to sit under. Each still gets a name, so the parts always add up. Everything is
// gathered by its name: someone with a category of their own called Cash sees one Cash, not two.
const PLAIN = { none: 'No category', people: 'People', cash: 'Cash', put: 'Put away', back: 'Paid back', last: 'From last month' };

// The names one counted payment belongs under: [name, share of the amount]. A split payment counted only in part (what went past its
// cost's plan) shares that part out the way it was split, to the paisa.
function places(entry, t, nameOf) {
  if (entry.cash) return [[PLAIN.cash, entry.amount]];
  if (!t) return [[PLAIN.last, entry.amount]];
  if (t.isTransfer) return [[PLAIN.put, entry.amount]];
  if (t.personId) return [[PLAIN.people, entry.amount]];
  const slices = categorySlices(t);
  const whole = slices.reduce((s, x) => s + x.amount, 0);
  const name = (x) => (x.categoryId && nameOf(x.categoryId)) || (t.isShareBack ? PLAIN.back : PLAIN.none);
  if (slices.length < 2 || !whole) return [[name(slices[0]), entry.amount]];
  let left = entry.amount;
  return slices.map((x, i) => {
    const part = i === slices.length - 1 ? left : Math.round((entry.amount * x.amount) / whole);
    left -= part;
    return [name(x), part];
  });
}

// A business's month: everything its accounts paid out that was not moved between accounts (businessSpace, js/business.js).
export const businessSpends = (rows) =>
  rows.filter((t) => t.direction === 'debit' && !t.isTransfer).map((t) => ({ id: t.id, date: t.date, amount: t.amount }));

/* month   'YYYY-MM', and today's date (a past month is given its last day)
 * spends  [{ id?, date, amount, cash? }], spent their total as the app shows it, left what the budget has left (null: no budget)
 * all     every payment; rows the ones this month's list holds and counts
 * skip    payments that came back (a failed transfer, a refunded purchase): neither spent nor a bill
 * nameOf  a category's name by id
 *
 * Each category, and `rest`, carries `ids`: which payments are in it and how much of each, so the list under a tapped category adds up
 * to its figure even when a payment is split. */
export function monthParts({ month, today, spends, spent, left = null, all, rows, skip = new Set(), nameOf }) {
  const byId = new Map(all.map((t) => [t.id, t]));
  const groups = new Map();
  const counted = new Map();
  const perDay = new Map();
  const add = (name, amount, id) => {
    if (!groups.has(name)) groups.set(name, { name, amount: 0, ids: new Map() });
    const g = groups.get(name);
    g.amount += amount;
    if (id) g.ids.set(id, (g.ids.get(id) || 0) + amount);
  };
  let dated = 0;
  for (const e of spends) {
    for (const [name, part] of places(e, byId.get(e.id), nameOf)) add(name, part, e.id);
    if (e.id) counted.set(e.id, (counted.get(e.id) || 0) + e.amount);
    perDay.set(e.date, (perDay.get(e.date) || 0) + e.amount);
    dated += e.amount;
  }
  // What Spent holds with no date of its own (a bill billed but not imported yet).
  if (spent !== dated) add(PLAIN.last, spent - dated);
  const cats = [...groups.values()].filter((g) => g.amount !== 0).sort((a, b) => b.amount - a.amount || (a.name < b.name ? -1 : 1));

  const [y, m] = month.split('-').map(Number);
  const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
    const date = `${month}-${String(i + 1).padStart(2, '0')}`;
    return { date, amount: perDay.get(date) || 0, future: date > today };
  });
  // A usual day: the middle one of the days that had spending. An average would be pulled up by one big purchase.
  const some = days.map((d) => d.amount).filter((v) => v > 0).sort((a, b) => a - b);
  const usual = some.length ? Math.round((some[(some.length - 1) >> 1] + some[some.length >> 1]) / 2) : 0;

  // Bills, moved: what left an account this month and is not in Spent, whole or in part (rent, a card bill, savings).
  const rest = { amount: 0, ids: new Map() };
  for (const t of rows) {
    if (t.direction !== 'debit' || skip.has(t.id) || t.date > today) continue;
    const other = t.amount - (counted.get(t.id) || 0);
    if (other <= 0) continue;
    rest.amount += other;
    rest.ids.set(t.id, other);
  }
  return { month, today, spent, left, cats, days, usual, rest, counted };
}

// What a category came to against the month before, in words.
export function againstLast(amount, before, monthName) {
  if (!(before > 0)) return { words: `none in ${monthName}` };
  const diff = amount - before;
  if (!diff) return { words: `same as ${monthName}` };
  return { diff: Math.abs(diff), words: `${diff > 0 ? 'more' : 'less'} than ${monthName}` };
}
