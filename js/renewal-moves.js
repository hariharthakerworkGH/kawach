// Renewal money: where it is kept, and a record of whether it was put there (8.6, owner's pick C of 1 Dec 2026).
//
// The budget already takes each renewal's slice out of Left to spend on the 1st (frequency.js toMonthly), so nothing here moves or counts money
// in any figure. This only answers "did the month's slice reach the account you keep it in?". The answer is worked out from the real
// payments every time (money arriving in that account), never typed, so it cannot go stale. A person who keeps it somewhere Kawach cannot see
// (a chit fund, gold, cash) ticks each month themselves, and is never nudged.
import { getSetting, setSetting } from './db.js';
import { toMonthly, frequencyOf } from './frequency.js';
import { formatRupees } from './format.js';
import { isPolicyMove, policyMonth, firstMark } from './put-away.js';

export const KEPT_KEY = 'renewalKept'; // { accountId, since } or { self: true, ticks: ['2026-12'], since }
export const LATER_KEY = 'renewalLater'; // an ISO day: the To do row stays away until it
export const NUDGE_FROM_DAY = 5; // Summary says nothing on the 1st to the 4th, when the money is usually just about to move
export const LATER_DAYS = 3;
// Interest the account earns is not money the person put there.
const INTEREST = /interest|\bint\b|int\.?\s*pd|\bintt\b/i;

const keyOf = (iso) => String(iso).slice(0, 7);
const dayOf = (iso) => Number(String(iso).slice(8, 10));
const stepMonth = (key, by) => {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
export const monthWord = (key) => new Date(`${key}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'long' });
export const monthShort = (key) => new Date(`${key}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* What a month of all the renewals puts by: the sum of each one's slice, exactly what the budget takes out on the 1st. */
export const monthlySlice = (items) => items.reduce((t, f) => t + toMonthly(f.amount, frequencyOf(f)), 0);

/* Each renewal's month as it is SHOWN: whole rupees that add up to the whole-rupee total above them (owner's pick, 4 Dec 2026; five
 * lines each rounded on their own can add up to a rupee more than the total above them). Each is rounded down, then the rupees still missing go to the
 * lines that lost the most, so no line is ever a rupee or more from its real figure. Map of id to paise. Every screen that names one
 * renewal's monthly figure reads this; nothing that counts money does. */
export function shownSlices(items) {
  const parts = items.map((f) => {
    const exact = toMonthly(f.amount, frequencyOf(f));
    return { id: f.id, exact, whole: Math.floor(exact / 100), lost: exact % 100 };
  });
  let spare = Math.round(parts.reduce((t, x) => t + x.exact, 0) / 100) - parts.reduce((t, x) => t + x.whole, 0);
  for (const x of [...parts].sort((a, b) => b.lost - a.lost || String(a.id).localeCompare(String(b.id)))) {
    if (spare <= 0) break;
    x.whole += 1;
    spare -= 1;
  }
  return new Map(parts.map((x) => [x.id, x.whole * 100]));
}

/* A tracker line (free-to-spend.js) as it is shown: its month, and what is left of it, carry that same whole-rupee line. A copy for the
 * row's words only; totals are still added up from the real figures. */
export function asShown(t, slices) {
  const whole = slices?.get(t.id);
  if (whole == null || Math.abs(whole - t.amount) >= 100) return t;
  // The row's own hint names the figure too ("No payment of about ... yet").
  const hint = t.hint?.replace(`about ${formatRupees(t.amount)}`, `about ${formatRupees(whole)}`);
  return { ...t, amount: whole, left: t.left > 0 ? t.left + whole - t.amount : t.left, ...(hint ? { hint } : {}) };
}

/* The saved choice, or null when there is none or the account it names is gone (then it is asked again, never guessed). */
export function activeKeep(keep, accounts) {
  if (!keep || !keep.since) return null;
  if (keep.self) return { ...keep, ticks: Array.isArray(keep.ticks) ? keep.ticks : [] };
  return accounts.some((a) => a.id === keep.accountId) ? keep : null;
}

/* The months from the one the choice was made in up to this one, newest first. Months before the choice are never judged; one you marked
 * paid by hand is listed all the same, because the year's total counts it.
 * status: 'moved' (the slice or more arrived, or was ticked), 'part', 'notyet' (this month, nothing yet), 'missed' (a past month with
 * nothing), 'unticked' (a past month the person has not ticked; said calmly, never as a failure). moved is paise.
 * `items` (the yearly costs themselves) lets a month they were marked paid in by hand count as put by, as the year's total does. */
export function renewalMonths({ keep, transactions, slice, today, items = [] }) {
  if (!keep || !(slice > 0)) return [];
  const now = keyOf(today);
  const out = [];
  const byMonth = new Map();
  // 9.3: once a move says it was for the policies (js/put-away.js), only such moves count, and one written by "Move it" before that. Until
  // then every credit to the account counts, as before: an EMI passing through it cannot be told apart.
  const said = transactions.some((t) => t.putFor === 'policies');
  if (said) {
    for (const t of transactions) {
      if (!isPolicyMove(t) || t.date > today) continue;
      const k = keyOf(t.date);
      const cur = byMonth.get(k) || { sum: 0, date: t.date, moves: [] };
      const amount = t.accountId === keep.accountId ? -t.amount : t.amount; // brought back out of it
      cur.sum += amount;
      cur.moves.push({ item: t.putItem, amount });
      if (t.date > cur.date) cur.date = t.date;
      byMonth.set(k, cur);
    }
  } else if (!keep.self) {
    for (const t of transactions) {
      if (t.accountId !== keep.accountId || t.direction !== 'credit' || INTEREST.test(t.rawDescription || '')) continue;
      const k = keyOf(t.date);
      const cur = byMonth.get(k) || { sum: 0, date: t.date };
      cur.sum += t.amount;
      if (t.date > cur.date) cur.date = t.date;
      byMonth.set(k, cur);
    }
  }
  // Under a rupee short is rounding: the screen asks for whole rupees.
  const whole = (sum) => slice - sum < 100;
  const from = [keep.since, firstMark(items)].filter(Boolean).sort()[0];
  for (let k = now, guard = 0; k >= from && guard < 240; k = stepMonth(k, -1), guard++) {
    const here = k === now;
    const sum = byMonth.get(k)?.sum || 0;
    const marked = items.length ? policyMonth({ moves: byMonth.get(k)?.moves || [{ amount: sum }], items, key: k }).marked : 0;
    if (k < keep.since && !marked) continue; // before the choice only a month you marked yourself is shown
    if (keep.self) {
      // byMove: a move, or the costs themselves marked paid, said it, so there is no tick to take back
      const byMove = whole(sum + marked);
      const ticked = byMove || keep.ticks.includes(k);
      out.push({ key: k, slice, moved: ticked ? slice : 0, date: null, byMove, status: ticked ? 'moved' : here ? 'notyet' : 'unticked' });
      continue;
    }
    const got = Math.max(0, sum + marked);
    out.push({ key: k, slice, moved: got, marked, date: sum > 0 ? byMonth.get(k).date : null, status: whole(got) ? 'moved' : got > 0 ? 'part' : here ? 'notyet' : 'missed' });
  }
  return out;
}

/* What to say to someone, or null. Never for a person who ticks it themselves, never once this month's slice has moved. */
export function renewalNudge({ keep, months, accounts }) {
  if (!keep || keep.self || !months.length) return null;
  const cur = months[0];
  if (cur.status === 'moved') return null;
  const account = accounts.find((a) => a.id === keep.accountId);
  if (!account) return null;
  const prev = months[1];
  return { key: cur.key, slice: cur.slice, moved: cur.moved, left: cur.slice - cur.moved, accountId: account.id, accountName: account.label, missedKey: prev && prev.status === 'missed' ? prev.key : null };
}

export function nudgeWords(n) {
  const m = monthWord(n.key);
  const first = n.missedKey ? `${monthWord(n.missedKey)} was missed. ` : '';
  if (n.moved > 0) return `${first}${formatRupees(n.left)} of ${m}'s ${formatRupees(n.slice)} is still to move to ${n.accountName}.`;
  return `${first}${m}'s ${formatRupees(n.slice)} has not moved${n.missedKey ? '' : ` to ${n.accountName}`} yet.`;
}

/* Summary's To do row: from the 5th, and not while "Later" is in force. */
export const showOnSummary = (n, today, later) => Boolean(n) && dayOf(today) >= NUDGE_FROM_DAY && !(later && today < later);

export async function getKeep() {
  return (await getSetting(KEPT_KEY, null)) || null;
}
export async function getLater() {
  return (await getSetting(LATER_KEY, null)) || null;
}
/* Choosing starts the record this month; what came before is never judged. */
export async function chooseAccount(accountId, today) {
  await setSetting(KEPT_KEY, { accountId, since: keyOf(today) });
}
export async function chooseSelf(today) {
  await setSetting(KEPT_KEY, { self: true, ticks: [], since: keyOf(today) });
}
export async function tickMonth(key, on = true) {
  const keep = await getKeep();
  if (!keep || !keep.self) return;
  const ticks = new Set(keep.ticks || []);
  if (on) ticks.add(key); else ticks.delete(key);
  await setSetting(KEPT_KEY, { ...keep, ticks: [...ticks].sort() });
}
export async function laterFor(today) {
  await setSetting(LATER_KEY, addDays(today, LATER_DAYS));
}
