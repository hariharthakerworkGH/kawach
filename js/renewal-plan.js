// Planning for a yearly (or half-yearly, quarterly) cost like an insurance premium (8.5).
//
// The budget already takes a slice of such a cost out of Left to spend on the 1st of every month (frequency.js toMonthly), so the
// money is kept back by the budget, not moved anywhere. This says it: the slice, what has been kept back so far, and, for a cost
// added part-way through its year, what is still short by the due date. It never moves or counts money, so no figure changes.
import { monthsOn, nextRenewal, RENEWAL_MONTHS } from './calendar.js';
import { frequencyOf, toMonthly, isoLocal } from './frequency.js';

// How many 1sts of a month fall after `fromIso` up to and including `toIso`: the days the budget takes a slice.
export function firstsAfter(fromIso, toIso) {
  const [y, m] = fromIso.split('-').map(Number);
  let n = 0;
  for (let c = new Date(y, m - 1, 1), guard = 0; guard < 1200; c = new Date(c.getFullYear(), c.getMonth() + 1, 1), guard++) {
    const iso = isoLocal(c);
    if (iso > toIso) break;
    if (iso > fromIso) n++;
  }
  return n;
}

// null when the renewal date is not known. Money is integer paise.
export function renewalPlan(item, today) {
  const freq = frequencyOf(item);
  const step = RENEWAL_MONTHS[freq];
  const due = nextRenewal(item, today);
  if (!step || !due) return null;
  const slice = toMonthly(item.amount, freq);
  const lastDue = monthsOn(due, -step);
  // A cost added after the last due date has only been in the budget since then, and may or may not have been paid this year.
  const added = item.addedAt ? isoLocal(new Date(item.addedAt)) : null;
  const addedMid = Boolean(added && added > lastDue);
  const heldFrom = addedMid ? added : lastDue;
  const heldSoFar = Math.min(item.amount, slice * firstsAfter(heldFrom, today));
  const byDue = Math.min(item.amount, slice * firstsAfter(heldFrom, due));
  // Under a rupee short is rounding, not a shortfall.
  const gap = item.amount - byDue;
  const shortBy = addedMid && gap >= 100 ? gap : 0;
  const remaining = firstsAfter(today, due);
  return {
    due,
    step,
    slice,
    heldFrom,
    heldSoFar,
    addedMid,
    byDue,
    shortBy,
    remaining,
    // More each month, on top of the slice, to be whole by the due date; with no 1st left it is the whole gap, now.
    catchUp: shortBy ? Math.ceil(shortBy / Math.max(1, remaining)) : 0,
  };
}
