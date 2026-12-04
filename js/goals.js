import { getSetting, setSetting } from './db.js';
import { toMonthly, frequencyOf } from './frequency.js';
import { isPolicy } from './policies.js';

// What you are saving towards: a child's education, a wedding, a house, an
// emergency fund. A goal names an amount, the month you want it by, and the
// savings it is counted in (PPF, FDs, gold, a fund - js/views/accounts.js).
// Nothing is moved or reserved; it only says how much a month gets you there.

export const GOAL_IDEAS = ["Child's education", 'Wedding', 'House', 'Emergency fund', 'Retirement'];

export async function getGoals() {
  const list = await getSetting('goals', []);
  return Array.isArray(list) ? list : [];
}

export async function saveGoals(list) {
  await setSetting('goals', list);
}

// Months from this month to the goal's month, at least one: a goal due this
// month still needs the rest of it now, not divided by zero.
export function monthsLeft(byMonth, today) {
  const [y, m] = byMonth.split('-').map(Number);
  const [ty, tm] = today.split('-').map(Number);
  return Math.max(1, (y - ty) * 12 + (m - tm));
}

// What to put away each month to get there, and how far along it is.
export function goalProgress(goal, saved, today) {
  const left = Math.max(0, goal.target - saved);
  return { saved, left, monthly: Math.ceil(left / monthsLeft(goal.by, today)), done: left === 0 };
}

/* The safety cushion (5.30; counted on what you must pay since 8.7): how many months of the costs you cannot stop your savings would
 * pay if nothing came in. Savings and fixed deposits only: the provident fund is not counted, as it cannot be drawn when needed.
 * Card bills due now are paid once, not every month, so they come out of the savings first. Null when there is nothing saved or
 * nothing ticked, so no empty meter is drawn. Months are cut down to a tenth, never rounded up. */
export function cushion(savingsBalances, monthlyCosts, billsNow = 0, target = 6) {
  const savings = (savingsBalances || []).reduce((t, v) => t + Math.max(0, v || 0), 0);
  if (!(savings > 0) || !(monthlyCosts > 0)) return null;
  const bills = Math.max(0, billsNow || 0);
  const months = Math.floor((Math.max(0, savings - bills) / monthlyCosts) * 10) / 10;
  const word = months < 1 ? 'Thin' : months < 3 ? 'Building' : months < target ? 'Good' : 'Strong';
  return { savings, costs: monthlyCosts, bills, months, target, word };
}

// Rent, loan and card EMIs and insurance premiums are ticked until you say otherwise: they cannot be stopped. Anything else
// (a subscription, money kept back, money sent home) can be cut, so it starts unticked. "Premium" is not one of the words:
// YouTube Premium and Spotify Premium can go.
const MUST_PAY_WORDS = /\b(rent|emi|loan|insurance|lic|mediclaim|jeevan|policy)\b/i;
export const mustPayByDefault = (item) => item.source === 'loan' || isPolicy(item) || Boolean(item.emi) || MUST_PAY_WORDS.test(item.label || '');

// Your own tick, once you have given one, beats the default.
export const countsInCushion = (item) => (typeof item.cushion === 'boolean' ? item.cushion : mustPayByDefault(item));

/* The cushion's costs, as its "Counts" line names them: one per cost with its share of a month, insurance policies together in
 * one row (they are paid with one move). Costs counted at the start come first, then the bigger amount. A one-time bill is not a
 * monthly cost and is left out. */
export function cushionRows(items) {
  const all = (items || []).filter((item) => item && !item.once);
  const policies = all.filter(isPolicy);
  const groups = [...(policies.length > 1 ? [policies] : []), ...all.filter((item) => policies.length < 2 || !isPolicy(item)).map((item) => [item])];
  return groups
    .map((list) => {
      const shares = list.map((item) => ({ item, amount: toMonthly(item.amount, frequencyOf(item)), on: countsInCushion(item) }));
      const on = shares.filter((s) => s.on).length;
      return {
        ids: list.map((item) => item.id),
        label: list.length > 1 ? 'Insurance premiums' : list[0].label,
        amount: shares.reduce((t, s) => t + s.amount, 0),
        counted: shares.reduce((t, s) => t + (s.on ? s.amount : 0), 0),
        checked: on === shares.length,
        partly: on > 0 && on < shares.length,
        first: list.some(mustPayByDefault),
      };
    })
    .sort((a, b) => Number(b.first) - Number(a.first) || b.amount - a.amount || a.label.localeCompare(b.label));
}
