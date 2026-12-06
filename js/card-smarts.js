/* Card smarts (5.32): three plain facts about a card, worked out from what is already
 * known about it - how much of its limit is used, when to pay to avoid interest, and
 * which day to use it to get the longest time to pay. Nothing is advice: each is the
 * card's own arithmetic. The limit is typed on the card (statements do not all carry it). */

const DAY = 86400000;
const days = (a, b) => Math.round((new Date(`${b}T12:00`) - new Date(`${a}T12:00`)) / DAY);

/* What is owed against the limit, and what is free. Null with no limit set. */
export function limitUse(limit, owed) {
  if (!(limit > 0)) return null;
  const used = Math.max(0, owed || 0);
  return { limit, used, free: Math.max(0, limit - used), over: Math.max(0, used - limit) };
}

/* The day after the statement day is the best day to use a card: the purchase falls in
 * the cycle that has only just begun, so the whole cycle plus the time the bank allows
 * after the statement (the statement date to its due date, from the last statement) is
 * there to pay. Null without a statement day and a last statement with both dates. */
export function bestDay(statementDayOfMonth, periodEnd, dueDate) {
  if (!statementDayOfMonth || !periodEnd || !dueDate) return null;
  const grace = days(periodEnd, dueDate);
  if (!(grace > 0 && grace < 60)) return null;
  const day = statementDayOfMonth >= 28 ? 1 : statementDayOfMonth + 1;
  return { day, toPay: 30 + grace };
}

/* How many days a spend made `today` gets before it has to be paid (9.7 C3): it goes on the next statement (today's own on the
 * statement day) and is paid on that bill's due day, the statement day plus the time the bank gave after the last statement. A
 * statement day past a month's end closes on its last day. Null without a statement day and a last statement with both dates. */
export function daysToPay(statementDayOfMonth, periodEnd, dueDate, today) {
  if (!statementDayOfMonth || !periodEnd || !dueDate || !today) return null;
  const grace = days(periodEnd, dueDate);
  if (!(grace > 0 && grace < 60)) return null;
  return days(today, nextStatement(statementDayOfMonth, today)) + grace;
}

/* The statement that closes on or after `today` (today's own on the statement day); a statement day past a month's end closes
 * on its last day. */
export function nextStatement(statementDayOfMonth, today) {
  if (!statementDayOfMonth || !today) return null;
  const [y, m] = today.split('-').map(Number);
  const close = (yy, mm) => {
    const last = new Date(yy, mm, 0).getDate(); // mm is 1-12 here: day 0 of the next month is this month's last day
    return iso(new Date(yy, mm - 1, Math.min(statementDayOfMonth, last), 12));
  };
  const statement = close(y, m);
  return statement >= today ? statement : m === 12 ? close(y + 1, 1) : close(y, m + 1);
}
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/* 9.8 U1 (owner's pick, 6 Dec 2026): how lenders read the share of a card's limit in use, a common rule of thumb (CIBIL does
 * not publish its formula): 1 up to 10%, 2 up to 30% (the safe cap), 3 up to 50%, 4 above. Null with no share known. */
export const SAFE_USE = 30;
export function useBand(pct) {
  if (pct == null) return null;
  return pct <= 10 ? 1 : pct <= SAFE_USE ? 2 : pct <= 50 ? 3 : 4;
}
/* The share of the limit used, in whole percent, as every screen shows it. Null with no limit typed. */
export function usePct(limit, owed) {
  const use = limitUse(limit, owed);
  return use ? Math.round((use.used / use.limit) * 100) : null;
}

/* 9.8 P1: what a card's statement reports is what it owes on the statement day, so a card above 30% used says, from 5 days
 * before that day, how much to pay by the day before for the statement to show 30% or less (rounded up to ₹100). The bill
 * itself is not due: this only lowers what is reported. Null when at or under 30%, with no limit or statement day, more than
 * 5 days before, or on the statement day itself (too late). Paise in, paise out. */
export function payToReport(limit, owed, statementDayOfMonth, today) {
  const pct = usePct(limit, owed);
  if (pct == null || pct <= SAFE_USE || !statementDayOfMonth || !today) return null;
  const statement = nextStatement(statementDayOfMonth, today);
  const left = days(today, statement);
  if (left < 1 || left > 5) return null;
  const amount = Math.ceil((owed - (limit * SAFE_USE) / 100) / 10000) * 10000;
  const by = new Date(`${statement}T12:00`);
  by.setDate(by.getDate() - 1);
  return { amount, by: iso(by), statement, pct, after: usePct(limit, owed - amount) };
}

/* 9.8 O3: how many cards and loans are new in the six months to `today`: a loan whose first EMI falls in them, or a card or loan
 * added to the app in them once the app had been in use a month (`appFrom`, the day it first ran; what is added while setting
 * up was there already, so it is not counted). Accounts added before 8.16 carry no `addedAt` and never count. */
export function newCredit(accounts, today, appFrom) {
  const from = new Date(`${today}T12:00`);
  from.setMonth(from.getMonth() - 6);
  const since = iso(from);
  const settled = appFrom ? new Date(`${appFrom}T12:00`) : null;
  if (settled) settled.setDate(settled.getDate() + 30);
  const settledOn = settled ? iso(settled) : null;
  return (accounts || []).filter((a) => {
    if (a.type !== 'card' && a.type !== 'loan') return false;
    if (a.type === 'loan' && a.loan?.startMonth && a.loan.startMonth >= since.slice(0, 7) && a.loan.startMonth <= today.slice(0, 7)) return true;
    const added = a.addedAt ? iso(new Date(a.addedAt)) : null;
    return Boolean(added && settledOn && added >= since && added >= settledOn && added <= today);
  }).length;
}
/* Whether the add form says it (this one would be the third): only once the app has been in use a month. */
export function manyNewCredit(accounts, today, appFrom) {
  if (!appFrom || days(appFrom, today) < 30) return false;
  return newCredit(accounts, today, appFrom) >= 2;
}

/* The words for an unpaid bill: pay it all by the due date to avoid interest. Null when
 * there is nothing to say (paid, or no date). */
export function payBy(bill) {
  if (!bill || bill.paid || !bill.dueDate) return null;
  return bill.daysLeft != null && bill.daysLeft < 0 ? 'Overdue: pay it all now, interest and a late fee may apply' : 'Pay it all by then to avoid interest';
}
