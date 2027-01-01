/* Pieces of the money calculation that stand on their own (5.43.3), moved out of js/free-to-spend.js so each can be
 * read and tested by itself: the day arithmetic, the status of each commitment this cycle, and the by-day series
 * behind the burn drawing. The code is as it was; computeFreeToSpend() calls these. */
import { frequencyOf, nextOccurrence, addDays, dateOf } from './frequency.js';

export { addDays, dateOf };
import { isSetAside } from './commitments.js';
import { renews } from './calendar.js';

export const DAY_MS = 86400000;
// Fewer days than this into a period and a pace says nothing yet.
export const MIN_DAYS_FOR_PACE = 5;

export function daysBetweenInclusive(fromIso, toIso) {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  return Math.round((new Date(ty, tm - 1, td) - new Date(fy, fm - 1, fd)) / DAY_MS) + 1;
}

// Extra spending carried to the next period (9.4) --------------------------------------------------------------
// The rule goes by the date a period ended, not by when the app was updated, so every device agrees and no finished month changes.
export const CARRY_SINCE = '2026-12-22';
// Only money set aside carries. A bill that cost more came off the month it was paid in, and there is nothing to make up.
export const carries = (item) => isSetAside(item) && !renews(item) && !item.once && frequencyOf(item) === 'monthly';
// The month a period is known by: the one most of it falls in. 26 Dec to 25 Jan is January, 6 Dec to 5 Jan is December.
export const periodMonth = (start) => (Number(start.slice(8)) <= 16 ? start.slice(0, 7) : shiftMonth(start.slice(0, 7), 1));
export function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
// What the plan was on a day. Raising or lowering it later must not make or lose an extra in a month already finished.
export function planOn(item, iso) {
  const then = (item.planWas || []).filter((w) => w.on > iso).sort((a, b) => (a.on < b.on ? -1 : 1))[0];
  return then ? then.amount : item.amount;
}

// Each commitment this cycle ----------------------------------------------------------------------------------
// Paid in one go (EMI, rent): paid or still due. Spread through the cycle (Tiffin, Rapido, ATM cash): how much of it
// is used, and whether the pace so far takes it over the planned amount by the statement day.
// `putBy`: the yearly costs whose share for this month was moved to where it is kept (js/put-away.js policiesMoved).
export function trackCommitments(budgetItems, { periodOf, today, markedPaid, putBy = new Map() }) {
  return budgetItems.map((b) => {
    const variable = Boolean(b.item.spread) || frequencyOf(b.item) !== 'monthly';
    const p = periodOf(b.item);
    const daysInto = Math.max(1, daysBetweenInclusive(p.start, today));
    const length = Math.max(daysInto, daysBetweenInclusive(p.start, p.end));
    const carried = b.carried || 0;
    const room = Math.max(0, b.amount - carried);
    // Past the plan, less what another cost took or came back: what the next period starts lower by. Under a rupee is rounding.
    const past = carries(b.item) ? b.used - (b.elsewhere || 0) - planOn(b.item, today) : 0;
    const extra = past >= 100 ? past : 0;
    const row = {
      id: b.item.id,
      label: b.label,
      amount: b.amount,
      paidBy: b.paidBy,
      used: b.used,
      matches: b.matches || [],
      // Payments you took off it with "Not this", so they can be put back.
      notThis: b.notThis || [],
      // Where you placed it in the list on Plan.
      order: b.item.sortOrder ?? null,
      tracked: b.tracked,
      variable,
      // Money kept back rather than owed. It has no day, so it is never
      // late, and whatever is not spent of it is still there.
      setAside: isSetAside(b.item),
      left: b.used > b.amount ? b.amount - b.used : Math.max(0, room - b.used),
      // The last period's extra, taken off this one; what there is to use after it; and what this one hands on.
      carried,
      carriedFrom: carried || b.letGo ? shiftMonth(periodMonth(p.start), -1) : null,
      letGo: b.letGo || 0,
      room,
      extra,
      nextMonth: extra && p.end >= CARRY_SINCE ? shiftMonth(periodMonth(p.start), 1) : null,
      // By hand, or because its money was moved; `moved` says which, and where to, as there is no mark to take back then.
      marked: markedPaid(b.item),
      moved: putBy.get(b.item.id) || null,
      // A loan's EMI is set up on the loan account, not on Plan.
      kind: b.item.source === 'loan' ? 'loan' : 'fixed',
      // Mark paid and Skip are saved against this key.
      cycleKey: p.key,
      periodStart: p.start,
      period: p.kind === 'card' ? 'cycle' : 'month',
    };
    if (b.used > b.amount * 1.02) return { ...row, status: 'over', over: b.used - b.amount };
    if (row.marked) return { ...row, status: 'paid' };
    if (!b.tracked) return { ...row, status: 'untracked' };
    if (!variable) {
      if (b.used >= b.amount * 0.9) return { ...row, status: 'paid' };
      // A one-time bill has its own date, so one still unpaid after it reads late, not due again next month.
      const due = b.item.once && b.item.once.dueOn ? b.item.once.dueOn : nextOccurrence(b.item.dayOfMonth, dateOf(p.start));
      if (b.used > 0) return { ...row, status: 'part', due };
      return { ...row, status: due < today ? 'late' : 'due', due };
    }
    const projected = Math.round((b.used / daysInto) * length);
    if (daysInto >= MIN_DAYS_FOR_PACE && projected > room * 1.02) return { ...row, status: 'heading-over', projected };
    return { ...row, status: 'ok', projected };
  });
}

// The Plan tab's dot: how many costs need YOU. One you pay from the bank or in cash that falls due within two days, or has not been
// seen after its day. A cost your card charges by itself asks nothing of you, so it never lights the dot (it was almost always on).
export function needsYou(tracker, today) {
  const soon = addDays(today, 2);
  return (tracker || []).filter((t) => !t.setAside && !t.skipped && t.paidBy !== 'card' && (t.status === 'late' || ((t.status === 'due' || t.status === 'part') && t.due && t.due <= soon))).length;
}

// The same spending, laid out by day, for the burn drawing on Summary (js/charts.js).
export function spendSeries({ undated, perDay, otherDay, windowStart, today }) {
  const spendDays = [];
  const spendByDay = [];
  let running = undated;
  for (let i = 0; i < daysBetweenInclusive(windowStart, today); i += 1) {
    const on = addDays(windowStart, i);
    running += perDay.get(on) || 0;
    spendDays.push(running);
    spendByDay.push({ date: on, amount: Math.max(0, perDay.get(on) || 0), other: otherDay.get(on) || 0 });
  }
  return { spendDays, spendByDay };
}
