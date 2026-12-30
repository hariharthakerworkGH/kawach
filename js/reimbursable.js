// Work costs you pay first and the company pays back.
//
// Two flags on a payment, nothing else:
//   isReimbursable  a payment out (a hotel, a taxi) the employer will refund
//   isSettlement    a payment in that is that refund arriving
//
// What is owed back is every flagged payment out, ever, less the flagged
// payments in that arrived after it (unsettledCosts). It is deliberately not a month's figure: a hotel swiped on
// the 26th is still owed on the 1st, and it only goes away when the money
// does. Months are for the budget (js/free-to-spend.js); this is a debt.
//
// A payment moved between your own accounts is neither (the same rule as
// everywhere else), and the answer never goes below nothing: being paid more
// than was claimed is not a debt the other way round.

export function reimbursableTally(transactions) {
  let out = 0;
  let back = 0;
  for (const t of transactions) {
    if (t.isTransfer) continue;
    if (t.direction === 'debit' && t.isReimbursable) out += t.amount;
    else if (t.direction === 'credit' && t.isSettlement) back += t.amount;
  }
  // What is still owed is what the unsettled costs add up to, so this figure and the list under it can never differ.
  return { out, back, owed: unsettledCosts(transactions).reduce((s, u) => s + u.amount, 0) };
}

// The work costs still waiting to be paid back, oldest first.
//
// A refund is nearly always for the earliest claim, so each refund is taken off
// the oldest costs first, and a cost that was only part refunded keeps its
// remainder. A refund only pays costs from before it arrived (a cost swiped
// after the money came in is a new claim, not that refund's); rows with no date
// are treated as always eligible. Each entry is { transaction, amount }: the
// cost, and how much of it is still owed. This is what lets the app say a refund
// is LATE - which needs a cost, not just a total.
//
// A payback can also say which costs it is for (`settles`: the ids ticked in Add, or the claim "Got it" was tapped on).
// Those are paid first, by every payback that names them, before any guessing; only what is left of a payback then goes
// on the oldest costs as above. Otherwise "Got it" on the hotel would clear an older taxi and leave the hotel owed.
//
// A bill not handed in yet (no `claimSubmitted`, js/work-report.js) cannot have been paid back, so once bills are being
// handed in, a payback that does not name it leaves it alone (9.4.1). Paybacks often cover older bills nobody logged: that
// extra used to eat the next trip's bills, and "coming back to you" said less than was owed. Bills dated before the first
// one handed in were never ticked either way, and for someone who ticks nothing every bill is: those clear as above.
//
// A payback said to be for none of the costs listed (`settles: []`, "None of these" in js/views/payback-sheet.js) pays none.
// The company rounds what it sends, so a named cost left a rupee or less short is paid.
export function unsettledCosts(transactions) {
  return allot(transactions).waiting.filter((w) => w.amount > 0);
}

// Paybacks already recorded that still hold money no cost has used: { transaction, spare }. "Got" on a claim looks here first,
// because the money is often in the bank already and writing it again counted it twice (9.8).
export function sparePaybacks(transactions) {
  return allot(transactions)
    .refunds.filter((x) => x.back > 0 && !forNone(x.r))
    .map((x) => ({ transaction: x.r, spare: x.back }));
}

export const ROUNDED = 100; // paise
const forNone = (r) => Array.isArray(r.settles) && r.settles.length === 0;

function allot(transactions) {
  const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id) < String(b.id) ? -1 : 1);
  const waiting = transactions
    .filter((t) => !t.isTransfer && t.direction === 'debit' && t.isReimbursable)
    .sort(byDate)
    .map((transaction) => ({ transaction, amount: transaction.amount }));
  const refunds = transactions
    .filter((t) => !t.isTransfer && t.direction === 'credit' && t.isSettlement)
    .sort(byDate)
    .map((r) => ({ r, back: r.amount }));
  const take = (x, w) => {
    const n = Math.min(x.back, w.amount);
    w.amount -= n;
    x.back -= n;
  };
  const byId = new Map(waiting.map((w) => [w.transaction.id, w]));
  for (const x of refunds) {
    for (const id of Array.isArray(x.r.settles) ? x.r.settles : []) {
      const w = byId.get(id);
      if (w && x.back > 0 && w.amount > 0) take(x, w);
      if (w && w.amount <= ROUNDED && w.amount < w.transaction.amount) w.amount = 0;
    }
  }
  const firstIn = waiting.find((w) => w.transaction.claimSubmitted === true && w.transaction.date)?.transaction.date;
  const notIn = ({ transaction: t }) => Boolean(firstIn) && t.claimSubmitted !== true && t.date >= firstIn;
  for (const x of refunds) {
    if (forNone(x.r)) continue;
    for (const w of waiting) {
      if (x.back <= 0) break;
      if (notIn(w)) continue;
      if (w.amount <= 0 || (x.r.date && w.transaction.date && w.transaction.date > x.r.date)) continue;
      take(x, w);
    }
  }
  return { waiting, refunds };
}

// "Got" on Summary writes a payback of its own for one claim. When the company's deposit is recorded too, that is the same money
// twice: the deposit takes the claim's name and the tapped row goes into it, kept whole so Undo in History can bring it back.
export const GOT = 'Work claim paid back · ';
export const isGot = (t) => t.source === 'manual' && t.direction === 'credit' && Boolean(t.isSettlement) && Array.isArray(t.settles) && t.settles.length === 1 && String(t.rawDescription || '').startsWith(GOT);
export const sameDays = (a, b, days = 3) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) <= days * 864e5;

export function foldGot(deposit, got, today) {
  const was = deposit.folded;
  return {
    ...deposit,
    isSettlement: true,
    settles: [...new Set([...(deposit.settles || []), ...got.map((g) => g.settles[0])])],
    folded: { at: today, named: was ? was.named : deposit.settles || null, rows: [...(was ? was.rows : []), ...got] },
  };
}

// The rows "Got" wrote beside a deposit that had already paid them (before 9.8 it never looked). One is taken for the same money
// only when the deposit pays that claim too and nothing else becomes owed by it: two paybacks that are both real stay two.
export function doubledGot(transactions, today) {
  const owed = (rows) => unsettledCosts(rows).reduce((s, u) => s + u.amount, 0);
  const before = owed(transactions);
  const out = [];
  let rows = transactions;
  for (const d of transactions.filter((t) => t.direction === 'credit' && !t.isTransfer && t.isSettlement && !isGot(t) && !forNone(t))) {
    const got = [];
    for (const g of rows.filter((t) => isGot(t) && sameDays(t, d)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
      const next = rows.filter((t) => t.id !== g.id).map((t) => (t.id === d.id ? foldGot(d, [...got, g], today) : t));
      if (owed(next) > before) continue;
      got.push(g);
      rows = next;
    }
    if (got.length) out.push({ deposit: rows.find((t) => t.id === d.id), got });
  }
  return out;
}

// Credits that look like the employer paying back, for the owner to confirm with one tap: money into a bank account from
// the same sender as the salary (same first 40 letters of the narration), smaller than half a salary, after the oldest
// cost still waiting. The app never marks one itself - it only knows what it has been told. A credit the owner answered
// "No" to (notRepayment: a monthly payback for costs never logged here) is never offered again.
export function repaymentCandidates(transactions, { income = 0, bankIds, today }) {
  const oldest = unsettledCosts(transactions)[0]?.transaction.date;
  if (!oldest || income <= 0) return [];
  const credit = (t) => t.direction === 'credit' && !t.isTransfer && !t.isSettlement && !t.notRepayment && !t.personId && bankIds.has(t.accountId) && t.date <= today;
  const sender = (t) => String(t.rawDescription || '').toUpperCase().slice(0, 40);
  const paid = new Set(transactions.filter((t) => credit(t) && t.amount >= income / 2).map(sender));
  return transactions
    .filter((t) => credit(t) && t.date >= oldest && t.amount < income / 2 && t.amount >= 50000 && paid.has(sender(t)))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 4)
    .map((t) => ({ id: t.id, date: t.date, amount: t.amount }));
}

// The flag that fits the way the money went. Switching a payment from Spent
// to Received (or back) must not leave the other flag behind, or a credit
// would quietly count as something it is not.
export function tidyFlags(t) {
  if (t.direction === 'credit') {
    delete t.isReimbursable;
    // "Handed in to the company" (js/work-report.js) belongs to a work cost only.
    delete t.claimSubmitted;
    // "Apply to next month's commitments" is for a payment out as well.
    delete t.forNextMonth;
  } else {
    delete t.isSettlement;
    delete t.settles;
    delete t.isShareBack;
  }
  return t;
}
