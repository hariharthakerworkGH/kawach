/* What stayed in the bank from set-aside money (8.12, the owner's Q1-Q3 on page 9.3.1).
 *
 * A set-aside (groceries, fuel) leaves Left to spend whole on the 1st. What is not used of it was never in Left, so it cannot come
 * back to Left: it stays in the bank. A finished month's unused part is flexReport().saved, the figure the month review already
 * calls "What you did not spend" (js/flex-report.js), worked out from free-to-spend as of that month's last day: one calculation.
 *
 * Moving it to savings is only ever on the person's tap: one transfer, bank to savings, both ends written (js/transfers.js
 * settleOtherSide), marked `keptFrom: 'YYYY-MM'` so the savings pot can say what came from set-aside. Left does not move. */
import { getAll, getSetting, setSetting, put, newId } from './db.js';
import { computeFreeToSpend } from './free-to-spend.js';
import { flexReport } from './flex-report.js';
import { isoLocal } from './frequency.js';
import { settleOtherSide, spendsFrom } from './transfers.js';
import { accountInSpace } from './business.js';

// 'YYYY-MM' n months before `key`.
export function monthBefore(key, n = 1) {
  const [y, m] = key.split('-').map(Number);
  return isoLocal(new Date(y, m - 1 - n, 1)).slice(0, 7);
}

// The first month the app has money of the house in: a month before it has no spending to judge, and every set-aside would read
// as all kept.
export function firstMonth(transactions) {
  let first = null;
  for (const t of transactions) if (t.direction === 'debit' && !t.isTransfer && t.date && (!first || t.date < first)) first = t.date;
  return first ? first.slice(0, 7) : null;
}

// One finished month: { key, total, rows: [{ label, left }] } with only the pots that had something left, most first.
export function keptOf(key, f) {
  const r = f ? flexReport(f.tracker) : null;
  return { key, total: r ? r.saved : 0, aside: r ? r.aside : 0, rows: r ? r.rows.filter((x) => x.left > 0).map((x) => ({ label: x.label, aside: x.aside, left: x.left })) : [] };
}

// Worked out each time it is asked (never kept): an edited row or cost changes a finished month too, and a count kept from before
// would say the old figure.
export async function keptIn(key) {
  const [y, m] = key.split('-').map(Number);
  try {
    return keptOf(key, await computeFreeToSpend(new Date(y, m, 0, 12)));
  } catch {
    return { key, total: 0, aside: 0, rows: [] };
  }
}

// The last `n` finished months the app has data for, oldest first.
export async function keptMonths(n = 3, today = isoLocal(new Date())) {
  const first = firstMonth(await getAll('transactions'));
  if (!first) return [];
  const out = [];
  for (let i = n; i >= 1; i -= 1) {
    const key = monthBefore(today.slice(0, 7), i);
    if (key >= first) out.push(await keptIn(key));
  }
  return out;
}

// Moved to savings from set-aside, ever: the bank side of each move carries keptFrom.
export const movedFromKept = (transactions) => transactions.filter((t) => t.keptFrom && t.direction === 'debit' && t.isTransfer).reduce((s, t) => s + t.amount, 0);

/* The once-a-month ask on Plan: last month's unused set-aside, where it could go, and where it is. null when there is nothing to
 * ask: nothing kept, already answered for that month, or no home bank you spend from and savings account to move between. */
export async function keptAsk(today = isoLocal(new Date())) {
  const key = monthBefore(today.slice(0, 7), 1);
  const [asked, accounts] = await Promise.all([getSetting('keptAsked', {}), getAll('accounts')]);
  if (asked && asked[key]) return null;
  const home = accounts.filter(accountInSpace('home'));
  const banks = home.filter(spendsFrom);
  const savings = home.filter((a) => a.type === 'savings' && !a.depositOf);
  if (!banks.length || !savings.length) return null;
  const kept = await keptIn(key);
  if (kept.total <= 0) return null;
  return { key, amount: kept.total, banks, savings };
}

export async function answerKept(key, answer) {
  const asked = (await getSetting('keptAsked', {})) || {};
  await setSetting('keptAsked', { ...asked, [key]: answer });
}

// "Move it": one transfer out of the bank and into savings, both ends written and linked. Returns the two rows.
export async function moveKept({ key, amount, fromId, toId, today = isoLocal(new Date()) }) {
  const accounts = await getAll('accounts');
  const to = accounts.find((a) => a.id === toId);
  if (!to || !fromId || !(amount > 0)) return null;
  const out = {
    id: newId(),
    accountId: fromId,
    date: today,
    rawDescription: `Moved to ${to.label}`,
    amount,
    direction: 'debit',
    categoryId: null,
    source: 'manual',
    importBatchId: null,
    isTransfer: true,
    transferManual: true,
    keptFrom: key,
    notes: null,
    createdAt: Date.now(),
  };
  await put('transactions', out);
  const other = await settleOtherSide(out, toId);
  await answerKept(key, 'moved');
  const leg = other && (other.created || other.linked);
  // settleOtherSide stores the bank side again with its link; hand back that stored row, not the one before it.
  return { out: leg ? { ...out, settledWith: leg.id } : out, in: leg };
}
