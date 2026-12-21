// Money put away: moved from an account you spend from to one you do not, for a reason you gave (9.3).
//
// A move can say what it is for (`putFor` on its debit half):
//   'policies'    the yearly, half-yearly and quarterly costs together (`putItem` names one of them, when it was for that one only)
//   'savings'     what you keep back each month
//   'goal:<id>'   one of your goals; paid from the same monthly saving
//   'cost'        one cost on Plan, named by `commitmentId` (js/free-to-spend.js matchedTo counts it as that cost)
// A move with no `putFor` (every move made before 9.3, and those the app pairs by itself) counts as it always did: nowhere.
//
// Each rupee once. Plan already takes the policies' monthly share and the monthly saving out of the budget on the 1st, so a move that
// covers them changes nothing. Only what goes beyond them comes off Left to spend, on the day it goes beyond. Three rules keep that true:
//   - Less than the month's share moved: Plan took it anyway, so the money is still in the main account. A later month that makes it up
//     is not extra, it is that same money.
//   - More than the share: it came off Left that day. The next month still needs its own share, so the money stays ahead.
//   - Money brought back lowers what was put away in its own month, and never raises Left in a later one.
import { spendsFrom } from './transfers.js';
import { monthsOn, nextRenewal, renews, RENEWAL_MONTHS } from './calendar.js';
import { frequencyOf } from './frequency.js';

const keyOf = (iso) => String(iso).slice(0, 7);
const nextKey = (key) => {
  const [y, m] = key.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

// An account kept for saving, or to pay something from: money in it is yours, but not to spend.
const keepsAside = (a) => Boolean(a && (a.type === 'savings' || (a.type === 'bank' && a.spending === false)));

/* Whether a move between these two accounts has a purpose to ask for: it leaves what you spend from for what you do not, or comes back. */
export const hasPurpose = (from, to) => (spendsFrom(from) && keepsAside(to)) || (keepsAside(from) && spendsFrom(to));

/* A move put away for the policies, savings or a goal. One for a cost is that cost's own payment, not this. */
export const isPutAwayMove = (t) => Boolean(t && t.isTransfer && t.direction === 'debit' && t.putFor && t.putFor !== 'cost');

// Every put-away move as { t, amount }: more than nothing when it went away, less when it came back.
function signed(transactions, accounts, today) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const out = [];
  for (const t of transactions) {
    if (!isPutAwayMove(t) || t.date > today) continue;
    const from = byId.get(t.accountId);
    if (spendsFrom(from)) out.push({ t, amount: t.amount });
    else if (keepsAside(from)) out.push({ t, amount: -t.amount });
  }
  return out.sort((a, b) => (a.t.date < b.t.date ? -1 : a.t.date > b.t.date ? 1 : (a.t.createdAt || 0) - (b.t.createdAt || 0)));
}

/* One pot through the months: what went in this month, what was needed, what is left and what is extra.
 * shortcut: earlier months are judged by today's monthly share, as the share is not kept month by month; a policy added last week makes an
 * earlier month look short by its share, so a little less counts as extra. Never the other way, unless a policy was removed. */
function walk(rows, held, month) {
  const now = { put: 0, held, left: held, extra: 0, short: 0, ahead: 0, days: [] };
  if (!rows.length) return now;
  let behind = 0;
  let ahead = 0; // what earlier months put away beyond their share, less any month that then fell short
  for (let key = keyOf(rows[0].t.date), guard = 0; key < month && guard < 600; key = nextKey(key), guard += 1) {
    const net = Math.max(0, rows.filter((r) => keyOf(r.t.date) === key).reduce((s, r) => s + r.amount, 0));
    const run = ahead - behind + net - held;
    behind = Math.max(0, behind - (net - held));
    ahead = Math.max(0, run);
  }
  let extra = 0;
  for (const r of rows.filter((x) => keyOf(x.t.date) === month)) {
    now.put += r.amount;
    const over = Math.max(0, now.put - held - behind);
    if (over !== extra) now.days.push({ id: r.t.id, date: r.t.date, amount: over - extra });
    extra = over;
  }
  return { ...now, put: Math.max(0, now.put), left: Math.max(0, held - Math.max(0, now.put)), extra, short: behind, ahead };
}

/* Both pots for the month `today` is in. held: { policies, saved } in paise, what Plan takes out for each.
 * extra is what comes off Left to spend, days when it did. */
export function putAway({ transactions, accounts, held, today }) {
  const rows = signed(transactions, accounts, today);
  const month = keyOf(today);
  const policies = walk(rows.filter((r) => r.t.putFor === 'policies'), held.policies || 0, month);
  const saved = walk(rows.filter((r) => r.t.putFor !== 'policies'), held.saved || 0, month);
  return { any: rows.length > 0, policies, saved, extra: policies.extra + saved.extra, days: [...policies.days, ...saved.days] };
}

const at = (iso) => new Date(`${iso}T12:00:00`).getTime();
const near = (a, b, days) => Math.abs(at(a) - at(b)) <= days * 86400000;

/* The premiums that fell due since the first move: { date, amount }. A policy says when it was paid; any other renewal is taken to be
 * paid on its date. */
function premiumsSince(item, since, today) {
  if (item.policy) return (item.policy.payments || []).filter((p) => p.date >= since && p.date <= today && p.amount > 0);
  const step = RENEWAL_MONTHS[frequencyOf(item)];
  const next = nextRenewal(item, today);
  if (!step || !next) return [];
  const out = [];
  for (let k = next <= today ? 0 : 1; k < 60; k += 1) {
    const date = monthsOn(next, -k * step);
    if (date < since) break;
    out.push({ date, amount: item.amount });
  }
  return out;
}

/* What is saved towards the policies and still there: everything put away for them, less the premiums paid out of it. A premium that left
 * an account you spend from, or a card, was not paid out of it. Each policy gets what was put away for it alone, then the policy due
 * first is filled first. null before the first move that says so. Paise throughout. */
export function policyPot({ transactions, accounts, items, today }) {
  const saving = items.filter(renews);
  const rows = signed(transactions, accounts, today).filter((r) => r.t.putFor === 'policies');
  if (!saving.length || !rows.length) return null;
  const since = rows[0].t.date;
  const spend = new Set(accounts.filter((a) => spendsFrom(a) || a.type === 'card').map((a) => a.id));
  const paidElsewhere = (p) => transactions.some((t) => spend.has(t.accountId) && t.direction === 'debit' && !t.isTransfer && t.amount === p.amount && near(t.date, p.date, 5));
  const own = new Map(saving.map((i) => [i.id, 0]));
  let shared = 0;
  for (const r of rows) {
    if (own.has(r.t.putItem)) own.set(r.t.putItem, own.get(r.t.putItem) + r.amount);
    else shared += r.amount;
  }
  for (const item of saving) {
    for (const p of premiumsSince(item, since, today)) {
      if (paidElsewhere(p)) continue;
      const mine = Math.min(Math.max(0, own.get(item.id)), p.amount);
      own.set(item.id, own.get(item.id) - mine);
      shared -= p.amount - mine;
    }
  }
  const saved = Math.max(0, shared + [...own.values()].reduce((s, v) => s + v, 0));
  const lines = saving
    .map((item) => ({ item, due: nextRenewal(item, today), need: item.amount, has: 0 }))
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || String(a.item.label).localeCompare(String(b.item.label)));
  let free = saved;
  for (const l of lines) {
    l.has = Math.min(l.need, free, Math.max(0, own.get(l.item.id)));
    free -= l.has;
  }
  for (const l of lines) {
    const more = Math.min(l.need - l.has, free);
    l.has += more;
    free -= more;
  }
  const all = lines.reduce((s, l) => s + l.need, 0);
  return { since, saved, all, left: Math.max(0, all - saved), next: lines.find((l) => l.due && l.due >= today) || lines.find((l) => l.due) || null, lines };
}

/* One yearly cost's plan (js/renewal-plan.js) with what is really saved for it, once moves say so: "so far" is that money, and anything
 * saved beyond what the budget has held back by now closes the gap of one added part-way through its year. */
export function withPot(plan, item, pot) {
  const line = plan && pot && pot.lines.find((l) => l.item.id === item.id);
  if (!line) return plan;
  const shortBy = Math.max(0, plan.shortBy - Math.max(0, line.has - plan.heldSoFar));
  return { ...plan, heldSoFar: line.has, shortBy: shortBy >= 100 ? shortBy : 0 };
}

/* The words for what a move was for, or '' when it never said. */
export function putWord(t, { commitments = [], goals = [] } = {}) {
  if (!t || !t.isTransfer || !t.putFor) return '';
  if (t.putFor === 'policies') return (t.putItem && commitments.find((c) => c.id === t.putItem)?.label) || policiesWord(commitments);
  if (t.putFor === 'savings') return 'Savings';
  if (t.putFor === 'cost') return commitments.find((c) => c.id === t.commitmentId)?.label || '';
  return goals.find((g) => `goal:${g.id}` === t.putFor)?.name || 'A goal';
}

// Names that make a yearly cost an insurance premium. "Premium" is not one: YouTube Premium is not insurance.
export const INSURANCE = /\b(insurance|lic|mediclaim|jeevan|policy)\b/i;
export function policiesWord(commitments) {
  const saving = commitments.filter(renews);
  if (saving.length === 1) return saving[0].label;
  return saving.every((i) => i.policy || INSURANCE.test(i.label || '')) ? 'All policies' : 'All yearly costs';
}
