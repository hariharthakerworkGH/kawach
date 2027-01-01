import { getAll, getSetting } from './db.js';
import { bankBalance, statementDay, afterKnownBalance, isEverydayBank, isPutAway } from './account-metrics.js';
import { cardStandings } from './card-standing.js';
import { nextOccurrence, isoLocal, frequencyOf, monthlyAmountOf } from './frequency.js';
import { isLiveCommitment, commitmentDueInWindow, paidAround, paidAhead, movesAhead, commitmentMatcher, matchWords, isSetAside, isAtmPlan, CASH_ENTRY_RE, namesCommitment } from './commitments.js';
import { looksLikeCardPayment } from './transfers.js';
import { findDuplicates } from './duplicates.js';
import { isLoanAccount, loanCommitment, loanPosition, assignLoanPayments } from './loans.js';
import { isPfAccount, pfPosition } from './pf.js';
import { businessPlan, businessMonth, isVariableIncome } from './business.js';
import { reimbursableTally, unsettledCosts, repaymentCandidates } from './reimbursable.js';
import { isPersonMoney, personSpendEffects, peopleStanding } from './people.js';
import { refundPairs } from './card-refunds.js';
import { cashPocket, CASH_GRACE_DAYS, addDaysIso } from './cash.js';
import { formatRupees } from './format.js';
import { MIN_DAYS_FOR_PACE, CARRY_SINCE, carries, periodMonth, addDays, dateOf, daysBetweenInclusive, trackCommitments, spendSeries } from './free-to-spend-parts.js';
import { putAway, isPutAwayMove, policiesMoved } from './put-away.js';
import { getKeep, activeKeep } from './renewal-moves.js';
import { renews } from './calendar.js';

// THE RULE - how much you can spend this month (the 1st to the last day).
//
//   Budget this month = monthly income: the salary (or pension, or household
//                       money); for a business owner, the lowest of the last
//                       three months taken home from the business (js/business.js)
//                     − every fixed commitment paid from the bank or a card
//                     − what you save each month
//   Spent this month  = card spends this month (refunds and cashback taken
//                       off) + bank spends (UPI and the rest)
//                     − payments that are one of the fixed commitments
//                     + money put away beyond what the budget already holds back
//   Left to spend     = budget − spent
//
// Money put away (9.3, js/put-away.js): moved to an account you do not spend from, with what it is for. The yearly costs' monthly share and
// the monthly saving are out of the budget already, so a move that covers them changes nothing; only what goes beyond them is spent. A
// move for one cost on Plan is that cost's payment, and when the cost is then paid out of the account it was moved to, it is the same
// money. A move between two accounts you spend from, and any move that never said what it was for, counts nowhere.
//
// A payment out dated later in the same month (a bill logged before the day it is
// taken) comes off "Left to spend" from the day it is recorded, as of today. Money in
// is never counted ahead, and a payment dated in a later month waits for that month.
//
// Extra on a set-aside carries once (9.4). Groceries planned at 5,000 that took 6,200 start their next period with 3,800: the budget still
// holds back 5,000, so Left to spend moves only when use goes past the 3,800. The month it was spent in keeps its own lower figure. More
// extra than the whole plan starts the cost at zero, and the rest is spent. Bills never carry, money not used is never added, one period's
// extra reaches the very next period only, and it can be let go (carryLetGo). It starts with periods ending on or after CARRY_SINCE.
//
// Work costs you front (isReimbursable) are NOT spending. Money you will be
// paid back is not money you spent, so a hotel for work that goes on your card
// is shown, followed and put in the bank check, but never comes off "Left to
// spend". (4.16 counted it and gave the room back when the refund arrived; the
// owner asked for it the other way round, because for the weeks in between the
// screen said less was safe than really was.) The refund (isSettlement) then
// only clears what is owed back. It adds no room, because the cost never took
// any - counting both would pay the same money out twice. A work cost is also
// never taken for one of your household commitments, whatever its size.
// What is owed back is an all-time figure (js/reimbursable.js), and the part
// of it that sits inside "owed on cards" below is reported as
// refundInBankCheck, so the bank check can say how much of what it subtracts
// is coming back. The bank check itself still never counts money that has not
// arrived.
//
// A bank payment can be flagged "apply to next month's commitments"
// (forNextMonth, with the commitment it pays). Rent sent on the 30th for the
// 5th is then not the old month's spending and not its rent; the new month
// sees that commitment as already paid. The budget already holds the amount
// back, so it is never taken twice. Without a commitment to apply it to, the
// flag does nothing and the payment is ordinary spending.
//
// Paid ahead, without a flag. A bill with a set day goes out before the month
// turns when the salary lands on the last weekday, or an auto-debit runs a day
// early. Such a payment is next month's, not this month's spending: a bill with
// a set day paid from the salary-landing date to the month's end, or within 4
// days before its due day (paidAhead, js/commitments.js); of a set-aside (a pot,
// an allowance) only a lump of at least half the plan (movesAhead). Groceries
// and the like, small spends and ATM cash stay in the month they happen, and
// the month label never moves: the calendar month runs to its last day.
//
// What was paid out ahead is returned as `paidAhead` (a sum, for Summary to say). A payment of a tenth of the income or more
// in those days that no commitment claimed is returned in `lumps`: it stays spending until the owner says what it was for,
// and Summary asks. Nothing here moves it by itself.
//
// Both halves of "spent" run over the same calendar month. They did not
// always: card spending ran on the card cycle while bank spending ran on the
// month, and the headline printed the card one. On the 27th that meant a
// screen reading "26 Sep to 25 Oct" while counting bank money from the 5th,
// and dropping card money from the 10th because a new cycle had begun - a
// month's budget measured against two different windows. The statement day
// is a fact about a bank's paperwork rather than about the person: it
// differs per card, and with several cards the latest one decided.
//
// The card cycle still decides bills, because a bill really is one cycle's
// worth, and cardPosition() in js/account-metrics.js still works that way.
// It no longer decides what spending belongs to this month.
//
// The money in the bank never adds to the budget: each cycle lives on its
// salary, so spending the budget still leaves next month's salary for next
// month. Cash commitments come out of the ATM withdrawal and aren't counted
// twice; card bill payments, transfers and the salary are never "spending".
//
// Money lent to someone comes off Left to spend, money they pay back goes on
// again in the month it arrives, and money borrowed or paid back to someone
// is neither (js/people.js has the whole rule).
//
// Not spending, ever: a loan EMI (debt coming down), money sent that came
// back (same UPI ID, same amount, within 45 days), and anything leaving an
// account you keep for savings or a loan rather than for spending
// (isPutAway in account-metrics.js) - opening an FD from it, say.
//
// Separately, a bank check that never raises the budget: what the bank still
// has to pay before payday, and the balance after the next salary once the
// card bills and next month's commitments are paid. It is worked out on the
// accounts you spend from; money put away is shown beside it, never in it.
//
// A business's own accounts stand apart from all of this: what they pay out
// is the business's, never the house's, and the business is shown on its own.
//
// Every line is returned so the screen can show the sum, not just its answer.

const SALARY_EARLY_DAYS = 7;
const SALARY_LATE_DAYS = 5;
// Kept in the bank each month (stored as "keepInBank"; called "Saved each month" until 7.20), unless changed on Plan: ₹10,000. It stays in the bank, so it
// is not a savings plan: a monthly SIP or recurring deposit typed on Plan is a fixed cost and comes out as well.
export const DEFAULT_KEEP_IN_BANK = 1000000;

// What is in the home bank accounts once card bills and fixed costs due before money comes in are paid, and the amount you
// keep back is left alone. It is only said, never added to the budget (the budget comes from Plan); null when not worked out.
// What each spending account holds today, for the line on Summary. The "after bills" figure is a forecast to the next
// pay (it adds that pay and takes off every bill), so it never matches a statement; this is the number that does.
// A balance read more than a week ago with nothing recorded since says its date, so an old figure does not pass for today's
// (one kept up by the day's alerts is as fresh as they are).
export function bankNowLines(f, today) {
  if (!f || !f.bankLines) return [];
  return f.bankLines.map((l) => ({
    label: l.account.label,
    amount: l.balance,
    asOf: l.asOf && !l.entriesSince && addDays(today, -7) > l.asOf ? l.asOf : null,
  }));
}
export const spareInBank = (f) =>(f && f.bankAfterBills != null ? Math.max(0, f.bankAfterBills - (f.keep || 0)) : null);

// The latest payday on or before `iso`, with the day clamped to short months.
function paydayOnOrBefore(dayOfMonth, iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const clamp = (year, monthIndex) => Math.min(dayOfMonth, new Date(year, monthIndex + 1, 0).getDate());
  if (clamp(y, m - 1) <= d) return isoLocal(new Date(y, m - 1, clamp(y, m - 1)));
  return isoLocal(new Date(y, m - 2, clamp(y, m - 2)));
}

// The UPI ID in a bank narration ("UPI-NAME-name@okaxis-..."), which is the
// same on money you send someone and money they send back. HDFC separates the
// narration's fields with "-", so the ID stops at one; otherwise the name in
// front of it, which the bank may word differently each way, would be read
// as part of the ID and the two would never match.
function upiIdOf(t) {
  const m = /([a-z0-9._]+@[a-z]{2,})/i.exec(t.rawDescription || '');
  return m ? m[1].toLowerCase() : null;
}

// Payments that came back. ₹20,000 sent to someone on the 1st and ₹20,000
// from them on the 9th is money lent and returned, not spent, so the payment
// drops out of spending once the money is back.
//
// Deliberately narrow, because cancelling a real payment would hide spending:
// the same account, the same amount to the paisa, the same UPI ID, and back
// within 45 days. Each credit cancels one payment only. A refund that doesn't
// fit - a different amount, a bank transfer with no UPI ID - still counts as
// spent, and can be marked as a transfer in History.
function paidBack(debits, transactions, today) {
  // A work refund is not "the same money coming back": it settles a claim,
  // and has its own rule (isSettlement, below).
  // So does money from someone you lent to or borrowed from (js/people.js).
  const credits = transactions.filter((t) => t.direction === 'credit' && !t.isTransfer && !t.isSettlement && !t.personId && t.date <= today && upiIdOf(t));
  const usedCredits = new Set();
  const pairs = [];
  for (const d of [...debits].sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const id = upiIdOf(d);
    if (!id) continue;
    const back = credits.find(
      (c) =>
        !usedCredits.has(c.id) &&
        c.accountId === d.accountId &&
        c.amount === d.amount &&
        c.date >= d.date &&
        daysBetweenInclusive(d.date, c.date) <= 46 &&
        upiIdOf(c) === id
    );
    if (!back) continue;
    usedCredits.add(back.id);
    pairs.push({ sent: d, back });
  }
  return pairs;
}

// The month is the calendar month, to its last day. A salary that lands early (30 Oct 2026: payday the 31st was a Saturday) or a
// bill paid early changes what is counted inside the month (see salaryDayWindow), never which month it is.
// `carry: false` is the same calculation asked only what each cost used in its period, for the extra the next one starts with; it
// stops at the tracker, and does not look at the period before, so an extra is carried once.
export async function computeFreeToSpend(now, { carry = true } = {}) {
  now = now || new Date();
  const [allAccounts, allTransactions, importBatches, allRecurring, incomeSetting, salaryDay, keepInBank, incomeKind, categories, sideSetting, cashRuleFrom] = await Promise.all([
    getAll('accounts'),
    getAll('transactions'),
    getAll('importBatches'),
    getAll('recurring'),
    getSetting('monthlyIncome', null),
    getSetting('salaryDay', null),
    getSetting('keepInBank', DEFAULT_KEEP_IN_BANK),
    getSetting('incomeType', 'salary'),
    getAll('categories'),
    getSetting('businesses', []),
    getSetting('cashRuleFrom', null),
  ]);
  // The house's accounts. The business's are left to its own card.
  const accounts = allAccounts.filter((a) => !a.business);
  // And the house's commitments: a business's shop rent and wages are its own.
  const recurring = allRecurring.filter((r) => !r.space || r.space === 'home');
  const hasBusiness = accounts.length !== allAccounts.length;
  const isBusiness = isVariableIncome(incomeKind); // a business owner or a contractor: no payday, planned on the lowest of three months

  // A payment saved twice by overlapping statement imports is counted once
  // until you remove the copy (Summary offers to).
  const duplicates = findDuplicates(allTransactions);
  const duplicateIds = new Set(duplicates.map((t) => t.id));
  const deduped = duplicateIds.size ? allTransactions.filter((t) => !duplicateIds.has(t.id)) : allTransactions;

  const today = isoLocal(now);
  // A payment out that is dated later in this month than today (a bill logged the day before it is taken, an autopay
  // the bank has announced) is money already spoken for: it comes off "Left to spend" from the moment it is recorded,
  // as of today, while the payment keeps its own date everywhere else. Money in is never counted ahead, and a
  // payment dated in a later month waits for that month. Looking back at a period that has closed (carry: false), a later
  // payment is the next period's own, never pulled into the closed one.
  const month = today.slice(0, 7);
  const transactions = deduped.map((t) => (carry && t.direction === 'debit' && t.date > today && t.date.slice(0, 7) === month ? { ...t, date: today } : t));
  // Cash as a pocket (js/cash.js): on from the day it first ran on this phone, so no month already worked out changes.
  const cashOn = Boolean(cashRuleFrom) && cashRuleFrom <= today;
  // A cost you will be refunded for (a hotel for work), and that refund
  // arriving. Neither is part of your own spending: see the header.
  const isWorkCost = (t) => t.direction === 'debit' && t.isReimbursable === true && !t.isTransfer;
  const isRefund = (t) => t.direction === 'credit' && t.isSettlement === true && !t.isTransfer;
  // What the month is planned on. For a business owner that is worked out
  // from what came home; for everyone else it is the amount set on Plan.
  // A business on the side adds what it brings home (moved over from its
  // account, never the salary that also lands there), once there are three
  // months to go on; until then it adds nothing rather than a guess.
  const side = !isBusiness && Array.isArray(sideSetting) && sideSetting.length > 0;
  const plan = isBusiness
    ? businessPlan(transactions, allAccounts, today, incomeSetting)
    : side
      ? businessPlan(transactions, allAccounts, today, null, { outside: false })
      : null;
  const monthlyIncome = isBusiness ? plan.amount : incomeSetting;
  const businessExtra = side && plan.basis === 'lowest' ? plan.amount : 0;
  // The accounts you spend from. A bank account you keep only for savings or
  // to pay a loan from (see isPutAway) is not among them.
  const bankAccounts = accounts.filter(isEverydayBank);
  // Savings pots, fixed deposits and bank accounts kept for saving: money of
  // yours, but not money to spend. A payment out of one can still settle a
  // commitment (an EMI leaving the loan account), but it is never spending.
  // A MOD is savings like any other: it is not counted with the bank account it sits under (pooling it with the account made
  // Summary show savings as money in the bank).
  const savingsAccounts = accounts.filter(isPutAway);
  const pfAccounts = accounts.filter(isPfAccount);
  const loanAccounts = accounts.filter(isLoanAccount);
  const cardAccounts = accounts.filter((a) => a.type === 'card');
  const cardIds = new Set(cardAccounts.map((a) => a.id));
  // A card refund for exactly what was charged cancels that purchase (js/card-refunds.js): both
  // are left out of spending, set-aside use and what is owed back, so the refund adds no room.
  const cancelled = new Set(refundPairs(transactions, cardIds, today).flatMap((p) => [p.purchase.id, p.refund.id]));
  const notCancelled = (t) => !cancelled.has(t.id);
  const notes = [];

  // --- The card cycle -------------------------------------------------------
  // It closes on the statement day. With cards on different days, the last to
  // close sets the date, so every card's current spends are inside it.
  const statementDays = [...new Set(cardAccounts.map((a) => statementDay(a, importBatches)).filter(Boolean))];
  const cycleClose = statementDays.length ? statementDays.map((d) => nextOccurrence(d, now)).sort().pop() : null;
  const cycleStart = cycleClose ? addDays(paydayOnOrBefore(Math.max(...statementDays), addDays(cycleClose, -1)), 1) : null;

  // --- Bank ---------------------------------------------------------------
  const bankLines = bankAccounts
    .map((a) => {
      const balance = bankBalance(a, deduped, today); // a balance counts what has happened: a payment dated ahead is not out of the account yet
      if (balance == null) return null;
      const since = transactions.filter((t) => t.accountId === a.id && afterKnownBalance(a, t)).length;
      return { account: a, balance, asOf: a.knownBalanceDate, entriesSince: since };
    })
    .filter(Boolean);
  const bank = bankLines.length ? bankLines.reduce((s, l) => s + l.balance, 0) : null;
  if (bank == null) notes.push('Import a bank statement so the app knows your balance.');

  // --- Salary and the window ----------------------------------------------
  const bankIds = new Set(bankAccounts.map((a) => a.id));
  let salary = { amount: 0, date: null, counted: false, alreadyIn: false, late: false, setUp: false, dates: [], billsPayday: null };
  let windowEnd;
  if (!isBusiness && salaryDay && monthlyIncome) {
    salary.setUp = true;
    // Salaries land a few days early (payday on a weekend or holiday) or a
    // day or two late. A big enough credit near a payday is that payday's
    // salary, and it's already in the bank balance.
    const landedFor = (payday) =>
      transactions.some(
        (t) =>
          bankIds.has(t.accountId) &&
          t.direction === 'credit' &&
          !t.isTransfer &&
          // A big work refund near payday is not the salary landing, and
          // nor is money from a person.
          !t.isSettlement &&
          !t.personId &&
          t.amount >= monthlyIncome / 2 &&
          t.date >= addDays(payday, -SALARY_EARLY_DAYS) &&
          t.date <= addDays(payday, SALARY_LATE_DAYS) &&
          t.date <= today
      );
    const dayAfter = (iso) => nextOccurrence(salaryDay, dateOf(addDays(iso, 1)));
    const previous = paydayOnOrBefore(salaryDay, today);
    const next = dayAfter(today);

    // The first salary not yet in the bank. One that came early, on the day
    // or a little late is already in the balance; one a few days late that
    // hasn't arrived is still to come, not missing.
    let first;
    if (next <= addDays(today, SALARY_EARLY_DAYS) && landedFor(next)) {
      first = dayAfter(next);
      salary.alreadyIn = true;
    } else if (landedFor(previous)) {
      first = next;
    } else if (today <= addDays(previous, SALARY_LATE_DAYS)) {
      first = previous;
      salary.late = true;
    } else {
      first = next;
    }

    // The bank check looks one payday ahead: the next salary, and the month
    // of commitments it pays for. One, on every day of the month.
    //
    // It used to run to the first payday on or after the statement day and
    // count every salary up to it. Before the 25th that is one salary, which
    // is what the rest of this module and its test assume. From the 26th the
    // cycle closing date jumps a month, so a second salary and a second month
    // of commitments came with it: the horizon silently doubled the day the
    // statement cut, and the answer improved by a net month - by a month's pay
    // on the owner's figures - with no new money. A check that flatters you
    // the day after you overspend is worse than no check.
    //
    // This cycle's card bills are still counted, through cardBills and
    // owedCards below. Measuring them against one salary rather than two is
    // the conservative reading, which is the one a safety net should take.
    const billsPayday = cycleClose ? nextOccurrence(salaryDay, dateOf(cycleClose)) : first;
    salary.dates.push(first);
    salary.billsPayday = billsPayday;
    salary.nextUnreceived = first;
    salary.dayAfter = dayAfter;
    salary.amount = monthlyIncome * salary.dates.length;
    salary.counted = salary.dates.length > 0;
    salary.date = salary.dates[0] || null;
    windowEnd = addDays(dayAfter(first), -1);
  } else {
    // Without a salary day there's no pay period to plan to, so plan to the
    // end of this month and count no future income.
    windowEnd = isoLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    // A business owner has no payday: the month runs by the calendar, and
    // no money is counted before it has come home.
    if (isBusiness) salary.setUp = monthlyIncome != null;
    else notes.push('Set your income and the day it arrives on Plan.');
  }

  // Salary day at the end of a month: EMIs, rent and the rest with a set day
  // are paid that day for the month that follows. The window runs from the day
  // the salary landed (or the payday, if it hasn't) to the month's last day -
  // only when payday is in the month's last week. Null otherwise.
  const salaryDayWindow = (monthEnd) => {
    if (!salary.setUp || !salaryDay || isBusiness) return null;
    const [y, m, last] = monthEnd.split('-').map(Number);
    const payday = isoLocal(new Date(y, m - 1, Math.min(salaryDay, last)));
    if (Math.min(salaryDay, last) < last - 6) return null;
    const landed = transactions
      .filter(
        (t) =>
          bankIds.has(t.accountId) &&
          t.direction === 'credit' &&
          !t.isTransfer &&
          !t.isSettlement &&
          !t.personId &&
          t.amount >= monthlyIncome / 2 &&
          t.date >= addDays(payday, -SALARY_EARLY_DAYS) &&
          t.date <= payday
      )
      .map((t) => t.date)
      .sort()[0];
    return { from: landed && landed < payday ? landed : payday, to: monthEnd };
  };
  const monthStart = isoLocal(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = isoLocal(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  const previousMonthEnd = addDays(monthStart, -1);
  const previousMonthStart = `${previousMonthEnd.slice(0, 8)}01`;
  const daysLeft = Math.max(1, daysBetweenInclusive(today, windowEnd));

  // --- Cards --------------------------------------------------------------
  // One calculation, shared with Accounts (js/card-standing.js).
  // Worked out over every account (a house card may be paid from a business account), then only the house's cards are kept,
  // so Accounts and Summary pair the same payments.
  const houseIds = new Set(accounts.map((a) => a.id));
  const standings = cardStandings(allAccounts, transactions, importBatches, today);
  const cards = standings.cards.filter((c) => houseIds.has(c.account.id));
  const unassignedCardPayments = standings.unassigned;

  for (const c of cards) {
    if (c.owed === 0 && c.unpaid === 0) continue;
    if (!c.listImportedAt) {
      notes.push(`${c.account.label}: no current transactions list yet - only entries and alerts you've saved are counted.`);
    }
    if (c.billedNotImported > 0) {
      notes.push(`${c.account.label}: the bill from its last statement day is estimated from your entries. Import that statement so the amount is exact.`);
    }
  }

  // --- Commitments, by what pays them -------------------------------------
  // Bank-paid ones come out of the bank (before salary) or out of a salary
  // (the month it pays for). Card-paid ones are card spending, so they're
  // reserved inside this card cycle until they show up on the card. Cash ones
  // come out of the ATM money, which is its own commitment.
  const cashIds = new Set(accounts.filter((a) => a.type === 'cash').map((a) => a.id));
  const paidBy = (item) => {
    if (item.accountId === 'cash' || cashIds.has(item.accountId)) return 'cash';
    if (item.accountId && cardIds.has(item.accountId)) return 'card';
    return 'bank';
  };
  // A named bill is paid with whatever you pay it with: ₹499 for Netflix on a credit card IS the bill, so it is the plan's money and not
  // spending on top of it (it came off Left to spend twice before), whether the plan names a bank account or none. Only a card payment that
  // carries the bill's name counts here, never one that is merely the same amount; a bill set to a card keeps to that card.
  const cardNamedFor = (item) =>
    isSetAside(item) || paidBy(item) !== 'bank'
      ? []
      : transactions.filter((t) => cardIds.has(t.accountId) && t.direction === 'debit' && !t.isTransfer && !isWorkCost(t) && !isPersonMoney(t) && notCancelled(t) && namesCommitment(item, t));
  // Your commitments, plus one for each loan's EMI (set up on the loan itself).
  const live = [...recurring.filter((item) => isLiveCommitment(item, today)), ...loanAccounts.map(loanCommitment).filter(Boolean)];
  const bankEntries = transactions.filter((t) => bankIds.has(t.accountId) && t.direction === 'debit' && !isPutAwayMove(t));
  const keep = Math.max(0, Number(keepInBank) || 0);
  const firstSalary = salary.setUp ? salary.dates[0] || salary.nextUnreceived : null;
  // No card with a statement day yet (a new user, or cash and bank only):
  // spending runs by the calendar month, like the bank's. The salary window
  // can reach a month further, which would spread this month's budget thin.
  // Spending, both halves of it, runs over the calendar month.
  const spendEnd = monthEnd;
  const windowStart = monthStart;
  // The period each commitment is tracked over. Cards: the card cycle (the day
  // after the statement day to the next statement day). The bank and cash:
  // the calendar month, 1st to last day - except that a payment with a set day
  // (EMI, rent) made on salary day belongs to the month after.
  //
  // This is NOT the spending window. Spending is the calendar month for
  // everything (see spendEnd above), so "Left to spend" moves the moment you
  // pay for something, whichever card you used. What runs by the cycle is
  // which bill a card commitment belongs to - and that is the question an
  // allowance answers. Spend on entertainment on the 28th with the statement
  // day on the 25th and it lands on next month's bill, so it draws down next
  // month's entertainment, not what is left of this month's.
  //
  // 4.6 lost this by accident: it changed spendEnd and windowStart to fix the
  // spending window, and cardPeriod was built out of those same two
  // variables. With no card, or no statement day yet, there is no cycle to
  // use and the calendar month is right anyway.
  const cardPeriod =
    cycleStart && cycleClose
      ? { kind: 'card', start: cycleStart, end: cycleClose, key: cycleClose }
      : { kind: 'card', start: monthStart, end: spendEnd, key: spendEnd };
  const bankPeriod = {
    kind: 'bank',
    start: monthStart,
    end: monthEnd,
    key: monthEnd,
    carriedIn: salaryDayWindow(previousMonthEnd),
    carriedOut: salaryDayWindow(monthEnd),
  };
  // A set-aside paid from "any card or account" can reset on a day the person typed (`resetDay`, 2 to 28; 1 or nothing is the
  // calendar month, as ever). One tied to a card follows that card's cycle and one tied to a named bank account follows the month,
  // so the typed day is ignored there rather than disagree with them. The period runs from the reset day to the day before the next.
  const resetDayOf = (item) => {
    const d = Number(item.resetDay);
    if (!isSetAside(item) || !Number.isInteger(d) || d < 2 || d > 28 || paidBy(item) !== 'bank') return null;
    if (item.accountId && (bankIds.has(item.accountId) || savingsAccounts.some((a) => a.id === item.accountId))) return null;
    return d;
  };
  const resetPeriods = new Map();
  const resetPeriod = (d) => {
    if (!resetPeriods.has(d)) {
      const [y, m, dd] = today.split('-').map(Number);
      const from = dd >= d ? new Date(y, m - 1, d) : new Date(y, m - 2, d);
      const start = isoLocal(from);
      const end = addDays(isoLocal(new Date(from.getFullYear(), from.getMonth() + 1, d)), -1);
      // closedFrom: where the period that just closed began, walked from its first day when this one rolls (see matchedTo).
      resetPeriods.set(d, { kind: 'reset', start, end, key: end, day: d, closedFrom: isoLocal(new Date(from.getFullYear(), from.getMonth() - 1, d)) });
    }
    return resetPeriods.get(d);
  };
  const periodOf = (item) => {
    if (paidBy(item) === 'card') return cardPeriod;
    const d = resetDayOf(item);
    return d ? resetPeriod(d) : bankPeriod;
  };
  // A choice for this period, recorded on the commitment by the period's key.
  // A bank commitment accepts any date inside its month: earlier versions
  // keyed choices by the card statement day.
  const choseFor = (list, item) => {
    if (!Array.isArray(list)) return false;
    const p = periodOf(item);
    // Any date inside the period counts, not only its exact key. The bank has
    // always worked this way; cards need it too now, because the key they are
    // recorded under changed with the line above - a choice made while the key
    // was the month end still falls inside the cycle, so it still counts and
    // nothing anyone marked paid is lost.
    return list.some((k) => k === p.key || (k >= p.start && k <= p.end));
  };
  // "Mark paid" on the Summary - for payments the app can't see, like cash or
  // another bank.
  // Moving the money for the policies says the same of them (`putBy`, below).
  const markedPaid = (item) => choseFor(item.paidCycles, item) || putBy.has(item.id);
  // "Skip this month": you've chosen not to have this expense this period. It
  // comes out of the budget, isn't held back from the bank, and anything you
  // do spend on it anyway counts as ordinary spending.
  // The budget runs by the calendar month but a card's cycle rolls on the statement day. A skip made in the cycle that
  // just closed holds to the month's end, or the item came back into the budget overnight with nothing paid.
  // "Mark paid" does not carry: the new cycle's bill is a new bill.
  const skipped = (item) =>
    choseFor(item.skippedCycles, item) ||
    ((paidBy(item) === 'card' || periodOf(item).kind === 'reset') && (item.skippedCycles || []).some((k) => k < periodOf(item).start && k.slice(0, 7) === today.slice(0, 7)));
  // The yearly costs whose share for this month was moved to where it is kept. Left to spend is the same either way: the budget holds
  // their share from the 1st. What it ends is asking for money that has already gone.
  const putBy = policiesMoved({ transactions, accounts, items: live.filter((i) => paidBy(i) !== 'cash' && !skipped(i)), today, keep: activeKeep(await getKeep(), accounts) });

  // --- Extra carried from the period before (9.4) ---------------------------
  // A set-aside that went past its plan starts its next period lower by the extra: Eating out used 6,200 of 5,000 in December, so
  // January has 3,800. The budget still holds back the whole 5,000, so Left to spend moves only when January goes past the 3,800.
  // Where the period that just closed began: it is walked again when the new one starts in the middle of a month (see matchedTo).
  const closedStart = (p) => (p.kind === 'reset' ? p.closedFrom : addDays(paydayOnOrBefore(Math.max(...statementDays), addDays(p.start, -2)), 1));
  const lastDays = new Map();
  const broughtInto = async (item, start, end) => {
    const last = addDays(start, -1);
    if (last < CARRY_SINCE || (item.addedAt && isoLocal(new Date(item.addedAt)) > last)) return { carried: 0, letGo: 0 };
    if (!lastDays.has(last)) lastDays.set(last, computeFreeToSpend(dateOf(last), { carry: false }));
    const was = (await lastDays.get(last)).tracker.find((t) => t.id === item.id);
    const extra = was && was.tracked ? was.extra : 0;
    // "Start January at ₹5,000" on Plan: this period only.
    const letGo = (item.carryLetGo || []).some((k) => k >= start && k <= end);
    return { carried: letGo ? 0 : extra, letGo: letGo ? extra : 0 };
  };
  const brought = new Map();
  for (const item of carry ? live.filter((i) => paidBy(i) !== 'cash' && carries(i)) : []) {
    const p = periodOf(item);
    const closes = p.kind !== 'bank' && p.start > monthStart;
    const from = closes ? closedStart(p) : null;
    const closed = closes ? (await broughtInto(item, from, addDays(p.start, -1))).carried : 0;
    const open = await broughtInto(item, p.start, p.end);
    brought.set(item.id, {
      ...open,
      closedCarried: closed,
      // The part of it that comes off this calendar month, which holds the cost back once.
      closedHere: closes && periodMonth(from) === monthStart.slice(0, 7) ? closed : 0,
      // An extra bigger than the whole cost: the cost starts at nothing and the rest is spent, on the first day of the month the
      // period is known by.
      rest: [[p.start, open.carried], [from, closed]]
        .filter(([, carried]) => carried > item.amount)
        .map(([start, carried]) => ({ date: [start, `${periodMonth(start)}-01`].sort()[1], amount: carried - item.amount }))
        .filter((r) => r.date >= monthStart && r.date <= today),
    });
  }
  const carriedInto = (item) => brought.get(item.id)?.carried || 0;

  // Before the next salary lands, from the bank.
  const beforeSalaryEnd = firstSalary ? addDays(firstSalary, -1) : windowEnd;
  const bankBeforeSalary = [];
  for (const item of live.filter((i) => paidBy(i) === 'bank' && !markedPaid(i) && !skipped(i))) {
    if (beforeSalaryEnd < today) break;
    const { amount, detail } = commitmentDueInWindow(item, { today, windowEnd: beforeSalaryEnd, bankEntries: [...bankEntries, ...cardNamedFor(item)] });
    const toHold = amount - carriedInto(item);
    if (toHold > 0) bankBeforeSalary.push({ label: item.label, amount: toHold, detail });
  }

  // Each salary still to come, and the month of commitments it pays for.
  const fundedMonths = salary.dates.map((payday) => {
    const end = addDays(salary.dayAfter(payday), -1);
    const items = [];
    for (const item of live.filter((i) => paidBy(i) === 'bank')) {
      const { amount, detail } = commitmentForMonth(item, payday, end, [...bankEntries, ...cardNamedFor(item)], today);
      if (amount > 0) items.push({ label: item.label, amount, detail });
    }
    return { payday, end, amount: monthlyIncome, commitments: items, total: items.reduce((s, c) => s + c.amount, 0) };
  });

  // Card-paid commitments not yet charged in this cycle.
  const cardUpcoming = [];
  for (const item of live.filter((i) => paidBy(i) === 'card' && !markedPaid(i) && !skipped(i))) {
    // A set-aside is an allowance, and an allowance does not care which card
    // paid: entertainment is entertainment whether it went on the ICICI or
    // the HDFC. A "must be paid" item stays on its own card, because that one
    // really is about one bill on one card.
    const entries = transactions.filter(
      (t) => t.direction === 'debit' && (isSetAside(item) ? cardIds.has(t.accountId) : t.accountId === item.accountId)
    );
    const { amount, detail } = commitmentDueInWindow(item, { today, windowEnd: cardPeriod.end, bankEntries: entries });
    const card = cardAccounts.find((a) => a.id === item.accountId);
    const toHold = amount - carriedInto(item);
    if (toHold > 0) cardUpcoming.push({ label: item.label, amount: toHold, accountId: item.accountId, detail: `${card ? card.label : 'card'} · ${detail}` });
  }

  // Card bills: a billed statement due before the salary has to be paid from
  // the bank; everything else on the cards is paid from the salary.
  const billsBeforeSalary = [];
  const cardBills = [];
  for (const c of cards) {
    const statementPart = c.unpaid - (c.billedNotImported || 0);
    const due = c.account.statementDueDate;
    if (statementPart > 0 && firstSalary && due && due < firstSalary) {
      billsBeforeSalary.push({ label: `${c.account.label} bill`, amount: statementPart, detail: `due ${formatShort(due)}` });
      if (c.billedNotImported >= MIN_ESTIMATED_BILL) cardBills.push({ label: `${c.account.label} bill`, amount: c.billedNotImported, detail: 'billed, statement not imported yet' });
    } else if (c.unpaid >= (c.billedNotImported ? MIN_ESTIMATED_BILL : 1)) {
      // An estimated bill of a few paise is a rounding leftover between the
      // spends and the payment that settled them, not a bill.
      cardBills.push({ label: `${c.account.label} bill`, amount: c.unpaid, detail: c.billedNotImported ? 'billed, statement not imported yet' : 'billed, not paid yet' });
    }
  }

  const sum = (list) => list.reduce((s, x) => s + x.amount, 0);
  const owedCards = cards.reduce((s, c) => s + c.owed, 0);
  const unpaidBills = cards.reduce((s, c) => s + c.unpaid, 0);
  const upcomingTotal = sum(cardUpcoming);

  // --- The budget for this cycle ------------------------------------------
  // Only the salary pays for a cycle. The money already in the bank is a
  // cushion, never extra spending - counting it (or a salary with no
  // commitments taken off) is how the app once said nearly ₹2 lakh was free.
  const budgetItems = live
    .filter((item) => paidBy(item) !== 'cash') // cash comes out of the ATM commitment
    .filter((item) => !skipped(item))
    .map((item) => ({ item, label: item.label, amount: monthlyAmountOf(item, today), paidBy: paidBy(item), carried: 0, letGo: 0, closedCarried: 0, closedHere: 0, rest: [], ...brought.get(item.id) }));
  const skippedItems = live.filter((item) => paidBy(item) !== 'cash' && skipped(item));
  const noCommitments = budgetItems.length === 0 && skippedItems.length === 0;
  const limit = monthlyIncome ? monthlyIncome + businessExtra - sum(budgetItems) - keep : null;

  // --- Spent this period -----------------------------------------------------
  // Card spending since the last statement day, and bank spending since the
  // 1st of the month, except payments that ARE a fixed commitment - those are
  // inside the budget already. Card bill payments, transfers and salary are
  // not spending.
  //
  // Commitments are matched against every payment out in their period,
  // transfers included: an ATM withdrawal shared as an alert is saved as money
  // moved to cash, and an EMI sent to another bank can be flagged the same way
  // - but both ARE the commitment. Only card bill payments are never one.
  //
  // Nothing is looked for before the period began, with one exception you
  // chose: a commitment with a set day (EMI, rent) paid on salary day at the
  // end of last month is this month's, and one paid on this month's salary day
  // is next month's.
  const inRange = (from, to) => (t) => t.date >= from && t.date <= to && t.date <= today && t.direction === 'debit';
  const within = (w) => (t) => Boolean(w) && t.date >= w.from && t.date <= w.to;
  const claimed = new Set();
  const claimedBy = new Map();
  // Payments towards one commitment. A payment you tagged with a commitment
  // when you logged it belongs to that one and no other, whatever it says.
  // Otherwise the commitment's words, amount or category decide. Up to its
  // amount a payment is the commitment (already in the budget); anything
  // beyond it is ordinary spending, but still shows in `used`.
  const matchedTo = (b, accountPool) => {
    const item = b.item;
    const p = periodOf(item);
    const matcher = commitmentMatcher(item);
    // Under the cash rule an ATM withdrawal is cash moved to the pocket, never a payment towards the ATM plan: the cash that
    // counts draws the plan down below. Letting a tagged withdrawal in as well counted the same money twice.
    const tagged = transactions.filter((t) => t.commitmentId === item.id && t.direction === 'debit' && !isWorkCost(t) && notCancelled(t) && !isPutAwayMove(t) && !(b === atmPlan && takenOutIds.has(t.id)));
    // A commitment paid from one named bank account only looks at that one.
    // (A card payment that names the bill is let through: the pool only holds one when it does.)
    const onItsAccount = holdingIds.has(item.accountId) ? accountPool.filter((t) => t.accountId === item.accountId || (!isSetAside(item) && cardIds.has(t.accountId))) : accountPool;
    const pool = [...onItsAccount.filter((t) => !t.commitmentId || t.commitmentId === item.id), ...tagged.filter((t) => !onItsAccount.includes(t))];
    b.tracked = Boolean(matcher) || tagged.length > 0;
    b.used = 0;
    b.matches = [];
    b.notThis = [];
    b.charges = { card: 0, bank: 0, bankBeyond: 0 };
    // The part of a claimed payment that stays spending, with its own date, for the day-by-day chart.
    b.beyond = [];
    if (!b.tracked) return;
    const mine = (t) => t.commitmentId === item.id || Boolean(matcher && matcher(t));
    // A bill with a set day, or a pot topped up, can be paid for the month after (a salary that lands on the last weekday, an
    // auto-debit on the 30th). Spending from an allowance (groceries, tiffin) and ATM cash stay in the month they happen, the
    // owner's rule: only what is paid ahead moves (movesAhead).
    const bridges = p.kind === 'bank' && frequencyOf(item) === 'monthly' && !item.once;
    const leaves = (w, end) => (t) => movesAhead(item, t) && (within(w)(t) || paidAhead(item, t.date, end));
    let entries = pool.filter(inRange(p.start, p.end));
    // A payment you flagged "apply to next month's commitments" (forNextMonth)
    // is paid in one month and belongs to the next, which is what happens
    // when rent goes out on the 30th for the 5th. For this commitment only,
    // and only a bank one - a card's commitment already follows its cycle:
    //   - dated in this period: it is not this month's rent and not spending,
    //     so it is claimed and set aside, exactly like salary-day payments
    //     below;
    //   - dated last month: it is this month's rent, already paid. It counts
    //     as used (so the commitment reads paid) but is last month's money,
    //     never this month's spending - the same treatment `onSalaryDay` gets
    //     further down. The budget already held the rent back, so nothing is
    //     taken twice.
    // One that names a commitment which no longer exists matches nothing here,
    // and stays ordinary spending where it was paid.
    if (p.kind === 'bank') {
      const deferred = (t) => Boolean(t.forNextMonth) && t.commitmentId === item.id;
      for (const t of entries.filter(deferred)) {
        if (claimed.has(t.id)) continue;
        claimed.add(t.id);
        claimedBy.set(t.id, `${b.label} (next month)`);
      }
      entries = entries.filter((t) => !deferred(t));
      entries = [...pool.filter(inRange(previousMonthStart, previousMonthEnd)).filter(deferred), ...entries];
    }
    if (bridges) {
      // Paid on this month's salary day, or ahead of next month's due day: next month's. Not this month's
      // commitment, and not spending either.
      const out = leaves(p.carriedOut, p.end);
      for (const t of entries.filter(out)) {
        if (claimed.has(t.id) || !mine(t) || (t.notCommitmentIds || []).includes(item.id)) continue;
        claimed.add(t.id);
        claimedBy.set(t.id, `${b.label} (next month)`);
      }
      entries = entries.filter((t) => !out(t));
      entries = [...pool.filter(inRange(previousMonthStart, previousMonthEnd)).filter(leaves(p.carriedIn, previousMonthEnd)), ...entries];
    }
    let counted = 0;
    // What it can hold this period: the plan, less the last period's extra.
    const holds = Math.max(0, item.amount - b.carried);
    // Money moved for this cost to the account it is paid from (an EMI's account): what each such account was sent. The payment that then
    // leaves it is the same money, so it is not used a second time.
    const sent = new Map();
    for (const t of entries) {
      if (t.putFor === 'cost' && t.isTransfer && t.commitmentId === item.id && t.movedTo) sent.set(t.movedTo, (sent.get(t.movedTo) || 0) + t.amount);
    }
    for (const t of entries.sort((x, y) => (x.date < y.date ? -1 : 1))) {
      if (claimed.has(t.id) || !mine(t)) continue;
      if (sent.get(t.accountId) > 0 && !(t.notCommitmentIds || []).includes(item.id)) {
        sent.set(t.accountId, sent.get(t.accountId) - t.amount);
        claimed.add(t.id);
        claimedBy.set(t.id, b.label);
        continue;
      }
      // You said this payment isn't this commitment ("Not this" on Summary).
      if ((t.notCommitmentIds || []).includes(item.id)) {
        b.notThis.push({ id: t.id, date: t.date, description: t.rawDescription, amount: t.amount });
        continue;
      }
      const onSalaryDay = t.date < p.start;
      b.used += t.amount;
      b.matches.push({ id: t.id, date: t.date, description: t.rawDescription, amount: t.amount, onSalaryDay, tagged: t.commitmentId === item.id });
      if (counted >= holds) {
        // The cost is full, and this is a second move for it: money put away beyond what the budget holds, so it is spent. (A second
        // payment that is not a move is already ordinary spending; a move would otherwise count nowhere.)
        if (t.putFor === 'cost' && t.isTransfer && bankIds.has(t.accountId) && !onSalaryDay && t.date >= windowStart && t.date <= spendEnd) {
          claimed.add(t.id);
          claimedBy.set(t.id, b.label);
          b.charges.bankBeyond += t.amount;
          b.beyond.push({ id: t.id, date: t.date, amount: t.amount });
        }
        continue;
      }
      const portion = Math.min(t.amount, holds - counted);
      counted += portion;
      claimed.add(t.id);
      claimedBy.set(t.id, b.label);
      if (onSalaryDay) continue; // last month's money, never this period's spending
      // A reset day makes the period reach into the other month: what was paid before the 1st used up the allowance (counted
      // above) but is not this month's spending, so nothing comes off the month for it.
      if (p.kind === 'reset' && (t.date < windowStart || t.date > spendEnd)) continue;
      if (cardIds.has(t.accountId)) {
        // Only the planned part comes off the card's spending; the rest stays.
        // And only when the payment is in the month being added up: a card
        // commitment belongs to the card CYCLE, which can start before the
        // 1st, but the card spending it comes off is the calendar month's. A
        // payment on 28 Sep for a cycle that runs 26 Sep to 25 Oct was never in
        // October's total, and taking it off anyway understated October by that
        // much. (It was claimed above, so it is not counted as spending either.)
        if (t.date >= windowStart && t.date <= spendEnd) {
          b.charges.card += portion;
          if (t.amount > portion) b.beyond.push({ id: t.id, date: t.date, amount: t.amount - portion });
        }
      } else {
        // A bank payment is taken out whole, and the part beyond the plan put
        // back as spending (₹5,000 of ATM cash on top of ₹4,000 against
        // ₹8,000 planned).
        b.charges.bank += portion;
        b.charges.bankBeyond += t.amount - portion;
        if (t.amount > portion) b.beyond.push({ id: t.id, date: t.date, amount: t.amount - portion });
      }
    }
    // The day after the statement day a new cycle begins in the middle of the month. What this allowance took in the cycle
    // that just closed, dated this month, was inside it until that day, and the budget still holds the allowance back
    // once for the month - so it stays inside it, up to what the new cycle has not used. Dropping it turned it into
    // spending with nothing paid: Left to spend fell overnight on the day the cycle turned.
    // The closed cycle is walked the way it was the day before, from its own first day, so payments in the last days of
    // the month before use up the allowance first and the figure does not move when the cycle rolls.
    // The same holds for an allowance with a reset day, which rolls in the middle of the month just as a card's cycle does.
    if ((p.kind === 'card' || p.kind === 'reset') && p.start > monthStart) {
      // (9.4) It held its plan less the extra carried into it, on both sides of the turn.
      let room = Math.max(0, item.amount - counted - b.closedHere);
      let used = 0;
      const held = Math.max(0, item.amount - b.closedCarried);
      for (const t of pool.filter(inRange(closedStart(p), addDays(p.start, -1))).sort((x, y) => (x.date < y.date ? -1 : 1))) {
        if (used >= held) break;
        if (claimed.has(t.id) || !mine(t) || (t.notCommitmentIds || []).includes(item.id)) continue;
        const portion = Math.min(t.amount, held - used);
        used += portion;
        claimed.add(t.id);
        claimedBy.set(t.id, b.label);
        const onCard = cardIds.has(t.accountId);
        if ((onCard || p.kind === 'reset') && t.date < monthStart) continue;
        const inside = Math.min(portion, room);
        room -= inside;
        if (onCard) b.charges.card += inside;
        else {
          b.charges.bank += inside;
          b.charges.bankBeyond += t.amount - inside;
        }
        if (t.amount > inside) b.beyond.push({ id: t.id, date: t.date, amount: t.amount - inside });
      }
    }
  };
  // Commitments are matched against money leaving any account you hold -
  // an EMI can leave a savings account. What counts as this month's SPENDING
  // is still only the bank accounts (bankWindow below).
  const holdingIds = new Set([...bankIds, ...savingsAccounts.map((a) => a.id)]);
  // A work cost you will be refunded for is never one of your own commitments
  // (a client dinner is not "Food", whatever its size), so it is left out of
  // what commitments are matched against as well as out of spending.
  // Money lent or borrowed is never a commitment either, and is counted by
  // its own rule below.
  // A card bill is never spending here either, even one switched to "counts as
  // spending" in History: the purchases it pays were counted when swiped.
  // --- Cash as a pocket (js/cash.js) -------------------------------------------------------------------------------
  // A withdrawal at an ATM is cash moved into the pocket, not spending. Cash you spend counts the day you write it
  // down; cash taken out and never written down counts after 30 days. Withdrawals before the rule began count as
  // they always did, and the cash from them that is still in your pocket is not counted a second time.
  // A plan for ATM cash on Plan stays set aside: what counts here draws it down (below), and Left to spend only moves
  // once the plan is used up.
  const atmPlan = cashOn ? budgetItems.find((b) => isAtmPlan(b.item) && b.paidBy === 'bank') || null : null;
  const heldAsCash = (t) => cashIds.has(t.accountId) || t.accountId === 'cash';
  const slim = (t) => ({ id: t.id, date: t.date, amount: t.amount });
  const takenOut = cashOn
    ? transactions
        .filter((t) => t.direction === 'debit' && bankIds.has(t.accountId) && CASH_ENTRY_RE.test(t.rawDescription || '') && t.date >= addDaysIso(cashRuleFrom, -CASH_GRACE_DAYS) && t.date <= today)
        .map((t) => ({ ...slim(t), counted: t.date < cashRuleFrom && (!t.isTransfer || Boolean(atmPlan)) }))
    : [];
  const cashSpendList = cashOn
    ? transactions
        .filter((t) => heldAsCash(t) && t.direction === 'debit' && !t.isTransfer && !isWorkCost(t) && !isPersonMoney(t) && t.date >= cashRuleFrom && t.date <= today)
        .map(slim)
    : [];
  const pocket = cashPocket({ takenOut, spends: cashSpendList, today });
  // Cash taken out from the day the rule began is neither spending nor part of any plan's use.
  const takenOutIds = new Set(takenOut.filter((t) => t.date >= cashRuleFrom).map((t) => t.id));
  const cashSpends = pocket.spends.filter((t) => t.date >= windowStart && t.date <= spendEnd);
  const cashExpired = pocket.expired.filter((e) => e.date >= windowStart && e.date <= spendEnd);
  // What counts this month: cash written down (less what came out of cash already counted) and cash never written down.
  const cashCounted = cashSpends.reduce((n, t) => n + t.counts, 0) + sum(cashExpired);
  const bankPool = transactions.filter((t) => holdingIds.has(t.accountId) && !looksLikeCardPayment(t, 'bank') && !t.paysCardId && !isWorkCost(t) && !isPersonMoney(t) && !takenOutIds.has(t.id) && !isPutAwayMove(t));
  for (const b of budgetItems) {
    // Same rule as above for what has already been paid: an allowance is
    // drawn down by any card, a named bill only by its own.
    const cardPool = transactions.filter(
      (t) => !t.isTransfer && !isWorkCost(t) && !isPersonMoney(t) && notCancelled(t) && (isSetAside(b.item) ? cardIds.has(t.accountId) : t.accountId === b.item.accountId)
    );
    // An allowance with no account named is drawn down by whatever pays for it: the bank, cash or any card, in the calendar
    // month like everything Left to spend counts. (Before, only the bank did: the same groceries bought by card were taken
    // out of Left to spend as well as set aside, which charged them twice.) One tied to a named bank account stays on it.
    const anyAccount = isSetAside(b.item) && b.paidBy === 'bank' && !holdingIds.has(b.item.accountId);
    matchedTo(b, b.paidBy === 'card' ? cardPool : anyAccount ? [...bankPool, ...cardPool] : [...bankPool, ...cardNamedFor(b.item)]);
  }
  // The ATM plan is used up by cash that counts, not by cash taken out; whatever goes past it is spending, like any
  // other plan.
  if (atmPlan && cashCounted > 0) {
    const room = Math.max(0, atmPlan.amount - atmPlan.carried - atmPlan.charges.bank);
    const inside = Math.min(room, cashCounted);
    atmPlan.charges.bank += inside;
    atmPlan.charges.bankBeyond += cashCounted - inside;
    atmPlan.used += cashCounted;
    // Show every row behind that figure, so what is used always equals what is listed (plain: nothing to undo on them here).
    const byId = new Map(transactions.map((t) => [t.id, t]));
    for (const s of cashSpends) {
      if (s.counts > 0) atmPlan.matches.push({ id: s.id, date: s.date, description: byId.get(s.id)?.rawDescription, amount: s.counts, plain: true });
    }
    for (const e of cashExpired) {
      atmPlan.matches.push({ id: e.lotId, date: e.date, description: `Cash taken out ${e.lotDate}, never written down`, amount: e.amount, plain: true });
    }
    // The part past the plan is spending on the day it happened, oldest first, so the month chart has a day for every rupee of it.
    let planRoom = room;
    for (const m of [...atmPlan.matches.filter((x) => x.plain)].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0))) {
      const within = Math.min(planRoom, m.amount);
      planRoom -= within;
      if (m.amount > within) atmPlan.beyond.push({ id: m.id, date: m.date, amount: m.amount - within });
    }
  }
  // With no plan, what counts is spending of its own.
  const cashSpent = atmPlan ? 0 : cashCounted;
  const cardCommitmentCharges = budgetItems.filter((b) => b.charges.card > 0).map((b) => ({ label: b.label, amount: b.charges.card }));
  const bankCommitmentPayments = budgetItems.filter((b) => b.charges.bank > 0).map((b) => ({ label: b.label, amount: b.charges.bank }));
  const bankWindow = bankPool.filter((t) => bankIds.has(t.accountId)).filter(inRange(windowStart, bankPeriod.end));
  // An EMI leaving a bank account is repaying a debt, not spending, and it
  // must never land in "spent":
  //   - when the loan is in the budget, its EMI is a commitment and the
  //     payment is already claimed above;
  //   - when it isn't (loan.inBudget === false), what funds it is a
  //     commitment instead - the money you move to the account it leaves
  //     from - so counting the EMI as well would charge you twice for it.
  // Home loan EMIs were being added as spending that was
  // never spending.
  const loanEmiIds = new Set(
    loanAccounts.length ? [...assignLoanPayments(loanAccounts, transactions, today).values()].flat().map((t) => t.id) : []
  );
  // Ordinary spending: whatever no commitment claimed - transfers, being money
  // moved rather than spent, excepted, and anything that has since come back.
  const unclaimed = bankWindow.filter((t) => !claimed.has(t.id) && !t.isTransfer && !loanEmiIds.has(t.id));
  const returned = paidBack(unclaimed.filter((t) => t.direction === 'debit'), transactions, today);
  const returnedIds = new Set(returned.map((p) => p.sent.id));
  const bankSpends = unclaimed.filter((t) => !returnedIds.has(t.id));
  const bankBeyondPlan = budgetItems.reduce((s, x) => s + x.charges.bankBeyond, 0);
  const bankSpent = bankSpends.reduce((s, t) => s + t.amount, 0) + bankBeyondPlan;
  // Card spending over the same month as the bank's, so both halves of
  // "spent" answer the same question. Refunds and cashback come off, as they
  // always did, which is why this cannot use inRange(): that keeps debits
  // only, being built for matching payments to commitments. Bill payments are
  // transfers and were never spending, and an EMI charged to a card is debt
  // coming down rather than spending. Copies saved twice are already gone:
  // findDuplicates() ran before any of this.
  // SPENDING is the calendar month, for cards and bank alike - the whole
  // point of 4.6. This must be built from the spending window and NOT from
  // cardPeriod: cardPeriod now follows the card cycle again, and reading it
  // here would quietly put an August card spend into September.
  const inCardMonth = (t) => t.date >= windowStart && t.date <= spendEnd && t.date <= today;
  // Work costs and their refunds are both left out: the cost was never yours to
  // spend, and the refund must not be credited back for a cost that never came
  // off (a refund landing on a card would otherwise net against card spending).
  const cardWindow = transactions.filter(
    (t) => cardIds.has(t.accountId) && !t.isTransfer && !t.isShareBack && !isWorkCost(t) && !isRefund(t) && !isPersonMoney(t) && !loanEmiIds.has(t.id) && notCancelled(t) && inCardMonth(t)
  );
  const cardGross = cardWindow.reduce((s, t) => s + (t.direction === 'credit' ? -t.amount : t.amount), 0);
  const cardSpent = cardGross - sum(cardCommitmentCharges);
  // Lent and borrowed (js/people.js): a loan from a bank account you spend
  // from or a card is spent this month, money back is taken off, and the
  // rest (borrowing, paying back, anything in cash or savings) is neither.
  const personEffects = personSpendEffects(transactions, (t) => bankIds.has(t.accountId) || cardIds.has(t.accountId));
  const personSpends = transactions
    .filter((t) => personEffects.has(t.id) && t.date >= windowStart && t.date <= spendEnd && t.date <= today)
    .map((t) => ({ id: t.id, date: t.date, amount: personEffects.get(t.id) }));
  const personSpent = personSpends.reduce((s, e) => s + e.amount, 0);
  // Money friends paid back for something paid up front (5.42): the whole bill was counted when it
  // was paid, so what comes back is taken off in the month it arrives, whatever it landed in
  // (cash too, which no other money in ever counts for). Only payments in marked "paid back by others".
  const shareBackSpends = transactions
    .filter((t) => t.isShareBack && t.direction === 'credit' && !t.isTransfer && !isPersonMoney(t) && t.date >= windowStart && t.date <= spendEnd && t.date <= today)
    .map((t) => ({ id: t.id, date: t.date, amount: -t.amount }));
  const shareBackTotal = -shareBackSpends.reduce((s, e) => s + e.amount, 0);
  // Money put away for the policies, savings or a goal: only what goes beyond what the budget already holds back is spent.
  const away = putAway({ transactions, accounts, held: { policies: sum(budgetItems.filter((b) => renews(b.item))), saved: keep }, today });
  // The part of a carried extra its cost was too small to take (9.4).
  const carriedRests = budgetItems.flatMap((b) => b.rest);
  const spentThisCycle = cardSpent + bankSpent + personSpent + cashSpent + away.extra + sum(carriedRests) - shareBackTotal;

  // Work costs: shown and followed, never spent. Every account of the house,
  // cards included, since the hotel was swiped on one.
  const houseAccountIds = new Set(accounts.map((a) => a.id));
  const ownedByHouse = (t) => houseAccountIds.has(t.accountId) || t.accountId === 'cash';
  // This month's work costs, for the line on Summary that says they were not counted.
  const workCostsThisMonth = transactions
    .filter((t) => isWorkCost(t) && notCancelled(t) && ownedByHouse(t) && t.date >= windowStart && t.date <= spendEnd && t.date <= today)
    .reduce((s, t) => s + t.amount, 0);
  const owedBack = reimbursableTally(transactions.filter((t) => ownedByHouse(t) && notCancelled(t)));
  // How much of what the bank check subtracts for cards is a cost you will be
  // refunded for: this cycle's work costs on a card, which are inside "owed on
  // cards" below, less what has already come back. Costs from an earlier cycle
  // are on a bill already, so are left out - the check is never told it has
  // more than it can be sure of.
  const workCostsOnCards = cards.reduce(
    (sumSoFar, c) =>
      sumSoFar +
      transactions
        .filter((t) => isWorkCost(t) && notCancelled(t) && t.accountId === c.account.id && t.date > (c.cycleStart || monthStart) && t.date <= today)
        .reduce((s, t) => s + t.amount, 0),
    0
  );
  const refundInBankCheck = Math.min(owedBack.owed, workCostsOnCards);
  // A work cost on a card is due back by that card's statement: the cycle it
  // was charged in, which is how the owner expects employers to pay. Past that
  // statement, still unpaid, it is late - reported so it can be said plainly
  // instead of sitting among the figures as a hopeful number. Oldest first
  // (see unsettledCosts). A cost paid from the bank has no statement, so is
  // never called late: nothing says when it should have arrived.
  const unsettled = unsettledCosts(transactions.filter((t) => ownedByHouse(t) && notCancelled(t)));
  const late = unsettled
    .map((u) => {
      const card = cards.find((c) => c.account.id === u.transaction.accountId);
      const day = card && statementDay(card.account, importBatches);
      return day ? { amount: u.amount, dueBy: nextOccurrence(day, dateOf(u.transaction.date)) } : null;
    })
    .filter((x) => x && x.dueBy < today);
  // The costs behind "owed back" (5.23), oldest first, for the list on Summary:
  // what each one was, what is still owed of it, and the refunds that came in.
  const accountLabel = (id) => (id === 'cash' ? 'Cash' : (accounts.find((a) => a.id === id) || {}).label || '');
  const owedItems = unsettled.map((u) => ({
    id: u.transaction.id,
    date: u.transaction.date,
    description: u.transaction.rawDescription || '',
    accountId: u.transaction.accountId,
    account: accountLabel(u.transaction.accountId),
    cost: u.transaction.amount,
    amount: u.amount,
  }));
  const refundsIn = transactions
    .filter((t) => isRefund(t) && ownedByHouse(t))
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 5)
    .map((t) => ({ id: t.id, date: t.date, amount: t.amount, account: accountLabel(t.accountId) }));
  // Credits that look like the employer paying back but were never marked, offered on Summary for one tap.
  const repaymentGuesses = repaymentCandidates(
    transactions.filter((t) => ownedByHouse(t) && notCancelled(t)),
    { income: monthlyIncome || 0, bankIds, today }
  ).map((c) => ({ ...c, account: accountLabel((transactions.find((t) => t.id === c.id) || {}).accountId) }));
  // On each card: the work part of what it holds. workCycle is the work costs
  // of this cycle (what is inside "owed"), workOwed all that is still to come
  // back from the employer, whichever bill it is on.
  for (const c of cards) {
    c.workOwed = owedItems.filter((i) => i.accountId === c.account.id).reduce((t, i) => t + i.amount, 0);
    c.workCycle = transactions
      .filter((t) => isWorkCost(t) && notCancelled(t) && t.accountId === c.account.id && t.date > (c.cycleStart || monthStart) && t.date <= today)
      .reduce((t, x) => t + x.amount, 0);
    // The fixed costs set on Plan that this card has still to be charged before
    // its statement day. With what is on the card already, they are the bill to
    // expect (5.27): the cycle's spending plus these.
    const coming = cardUpcoming.filter((u) => u.accountId === c.account.id);
    c.comingFixed = coming.reduce((t, u) => t + u.amount, 0);
    c.comingItems = coming.map((u) => ({ label: u.label, amount: u.amount }));
  }
  const refundOverdue = late.length ? { amount: late.reduce((s, x) => s + x.amount, 0), since: late.map((x) => x.dueBy).sort()[0] } : null;
  // The same spending, laid out by day, for the burn drawing on Summary
  // (js/charts.js). Every step is a real dated payment; whatever has no date
  // of its own - a bill billed but not imported yet, a card payment made in
  // advance - is money already gone, so it sits at the start of the period
  // rather than today. The line then ends exactly on the figure the hero
  // shows, and no day claims spending that did not happen on it.
  // Each carries the payment it is part of (9.7), so History can say what it went on (js/month-parts.js). An extra carried over from
  // last month has no payment here.
  const datedSpends = [
    ...bankSpends.map((t) => ({ id: t.id, date: t.date, amount: t.direction === 'debit' ? t.amount : -t.amount })),
    ...cards.flatMap((c) =>
      transactions
        .filter((t) => t.accountId === c.account.id && !t.isTransfer && !t.isShareBack && !isWorkCost(t) && !isRefund(t) && !isPersonMoney(t) && !claimed.has(t.id) && !loanEmiIds.has(t.id) && notCancelled(t) && inCardMonth(t))
        .map((t) => ({ id: t.id, date: t.date, amount: t.direction === 'debit' ? t.amount : -t.amount }))
    ),
    ...budgetItems.flatMap((b) => b.beyond || []),
    ...carriedRests,
    ...away.days,
    ...personSpends,
    ...shareBackSpends,
    ...(atmPlan ? [] : cashSpends.filter((t) => t.counts > 0).map((t) => ({ id: t.id, date: t.date, amount: t.counts }))),
    ...(atmPlan ? [] : cashExpired.map((e) => ({ id: e.lotId, date: e.date, amount: e.amount, cash: true }))),
  ].filter((e) => e.date >= windowStart && e.date <= today);
  const perDay = new Map();
  for (const e of datedSpends) perDay.set(e.date, (perDay.get(e.date) || 0) + e.amount);
  // Spending you logged that the budget does not count (the chart hatches it): what was
  // paid from a set-aside cost and work costs owed back. Cash taken out of an ATM is money
  // moved, not spent, and fixed bills are on Plan, so neither is here. Each payment once.
  const outside = new Map();
  for (const b of budgetItems) {
    if (!isSetAside(b.item)) continue;
    for (const m of b.matches || []) if (!CASH_ENTRY_RE.test(m.description || '')) outside.set(m.id, { date: m.date, amount: m.amount });
  }
  for (const t of transactions) if (isWorkCost(t) && ownedByHouse(t) && notCancelled(t)) outside.set(t.id, { date: t.date, amount: t.amount });
  const otherDay = new Map();
  for (const o of outside.values()) if (o.date >= windowStart && o.date <= today) otherDay.set(o.date, (otherDay.get(o.date) || 0) + o.amount);
  const undated = spentThisCycle - datedSpends.reduce((s, e) => s + e.amount, 0);
  const { spendDays, spendByDay } = spendSeries({ undated, perDay, otherDay, windowStart, today });
  const free = limit == null || noCommitments ? null : limit - spentThisCycle;
  if (monthlyIncome && noCommitments) notes.push('Add your fixed commitments on Plan - without them your whole income looks free.');

  // --- The bank check -----------------------------------------------------
  // Never adds to the budget. Before payday: what the bank still has to pay.
  // After the next salary: the balance once that salary is in and the card
  // bills and next month's commitments are paid, if nothing more is spent.
  const setUp = bank != null && salary.setUp;
  const bankBeforeCards = setUp ? bank - sum(bankBeforeSalary) - sum(billsBeforeSalary) : null;
  const bankAfterBills = setUp
    ? bankBeforeCards + fundedMonths.reduce((s, m) => s + m.amount - m.total, 0) - sum(cardBills) - owedCards - upcomingTotal
    : null;
  const bankLevel =
    bankAfterBills == null ? 'unknown' : bankBeforeCards < 0 || bankAfterBills < 0 ? 'over' : bankAfterBills < keep ? 'warning' : 'ok';

  // --- How fresh the data is ----------------------------------------------
  // Every figure here is only as current as the last statement, list, alert
  // or entry on each account. After a week of silence it says so, rather
  // than letting an old balance pass for today's.
  const lastData = new Map();
  const note = (accountId, date) => {
    if (date && date <= today && (!lastData.has(accountId) || date > lastData.get(accountId))) lastData.set(accountId, date);
  };
  for (const t of transactions) note(t.accountId, t.date);
  for (const b of importBatches) note(b.accountId, b.provisional ? b.takenOn || (b.importedAt || '').slice(0, 10) : b.periodEnd);
  for (const a of bankAccounts) note(a.id, a.knownBalanceDate);
  // Two accounts for the same bank account or card (an import that didn't
  // recognise the one you had) would count its money twice.
  const sameAccountGroups = new Map();
  for (const a of [...bankAccounts, ...cardAccounts]) {
    if (!a.last4) continue;
    const key = `${a.type}|${a.last4}`;
    sameAccountGroups.set(key, [...(sameAccountGroups.get(key) || []), a]);
  }
  const duplicateAccounts = [...sameAccountGroups.values()].filter((g) => g.length > 1);
  // --- How close to the budget --------------------------------------------
  const daysToClose = Math.max(1, daysBetweenInclusive(today, spendEnd));
  const daysToSalary = Math.max(1, daysBetweenInclusive(today, beforeSalaryEnd));
  const daysIntoCycle = Math.max(1, daysBetweenInclusive(windowStart, today));

  // --- Each commitment this cycle -----------------------------------------
  // Paid in one go (EMI, rent): paid or still due. Spread through the cycle
  // (Tiffin, Rapido, ATM cash): how much of it is used, and whether the pace
  // so far takes it over the planned amount by the statement day.
  // Past its plan, a payment another cost took, or that came back, is not this cost's extra to carry.
  for (const b of budgetItems) {
    b.elsewhere = sum((b.matches || []).filter((m) => returnedIds.has(m.id) || (claimedBy.has(m.id) && claimedBy.get(m.id) !== b.label)));
  }
  const tracker = trackCommitments(budgetItems, { periodOf, today, markedPaid, putBy });
  if (!carry) return { tracker };
  // --- Why a commitment found nothing ------------------------------------
  // "₹0 used" on its own leaves you guessing. Look for the words (or amount)
  // everywhere, and say what stood in the way.
  const labelOf = (id) => accounts.find((a) => a.id === id)?.label || 'another account';
  for (const row of tracker) {
    const b = budgetItems.find((x) => x.item.id === row.id);
    if (!b || row.used > 0 || row.marked || !row.tracked) continue;
    const matcher = commitmentMatcher(b.item) || (() => false);
    const words = matchWords(b.item);
    const payer = b.paidBy === 'card' ? (t) => t.accountId === b.item.accountId : (t) => bankIds.has(t.accountId);
    const everywhere = transactions.filter((t) => t.direction === 'debit' && matcher(t)).sort((x, y) => (x.date < y.date ? 1 : -1));
    const thisCycle = everywhere.filter((t) => t.date >= row.periodStart && t.date <= today);
    const text = (b.item.matchText || '').trim();
    const described = words.length ? `"${text.length > 40 ? `${text.slice(0, 40)}…` : text}"` : b.item.spread ? 'its category' : `about ${formatRupees(b.amount)}`;
    if (!everywhere.length) {
      row.hint = words.length
        ? `No entry in the app contains ${described}. Use just the name or UPI ID from the statement line, not the whole line.`
        : b.item.spread
          ? 'No spending in its category yet - give it statement words on Plan if its payments aren\'t categorised.'
          : `No payment of ${described} yet. If its amount varies, give it statement words on Plan.`;
    } else if (thisCycle.length && thisCycle.every((t) => claimedBy.has(t.id))) {
      row.hint = `The matching payment is already counted towards ${claimedBy.get(thisCycle[0].id)}.`;
    } else if (row.notThis.length) {
      row.hint = `You marked ${row.notThis.length === 1 ? 'its payment' : `its ${row.notThis.length} payments`} "Not this". If ${row.notThis.length === 1 ? 'it belongs' : 'they belong'} here, tap "Count it again" below.`;
    } else if (thisCycle.length && !thisCycle.some(payer)) {
      row.hint = `Found on ${labelOf(thisCycle[0].accountId)}, but this commitment is set to be paid from ${b.paidBy === 'card' ? labelOf(b.item.accountId) : 'your bank'}. Change "Paid from" on Plan.`;
    } else if (!thisCycle.length) {
      row.hint = `Last matched ${formatShort(everywhere[0].date)} - nothing since this ${row.period} started on ${formatShort(row.periodStart)}.`;
    }
  }

  // --- Stop spending where the money isn't there --------------------------
  // Once the cycle is over budget, the part of a commitment you haven't used
  // yet (the end of a wallet top-up, the rest of a travel
  // allowance) is money that has already gone elsewhere. Whatever you add on a
  // card now is paid from next month's salary. The overspend is taken from
  // those unused amounts in proportion to their size; if it's larger than all
  // of them together, none of it is safe.
  const overBy = free != null && free < 0 ? -free : 0;
  const unusedRows = tracker.filter((t) => ['ok', 'heading-over', 'part'].includes(t.status) && t.left > 0);
  const unused = unusedRows.reduce((s, t) => s + t.left, 0);
  if (overBy > 0 && unused > 0) {
    for (const t of unusedRows) {
      const safe = overBy >= unused ? 0 : Math.floor(t.left * (1 - overBy / unused));
      t.stop = { safe, holdBack: t.left - safe, overBy };
    }
  }

  // --- Paid ahead, and the large payment nobody placed ---------------------
  // What the pay that landed before the month ended has already paid out for the month after, so Summary can say it
  // rather than leave the month's figures to be puzzled over. And the big payments of those days that no commitment
  // claimed (a large transfer with nothing to say what it was): they are spending until the person places them.
  // Only for someone with a payday in the last week; a month of no such window has none.
  const aheadPaid = transactions.filter((t) => (claimedBy.get(t.id) || '').endsWith('(next month)'));
  const lumpWindows = [bankPeriod.carriedOut, today <= addDays(monthStart, 6) ? bankPeriod.carriedIn : null].filter(Boolean);
  const lumps = monthlyIncome
    ? transactions
        .filter(
          (t) =>
            t.direction === 'debit' && bankIds.has(t.accountId) && !t.isTransfer && !t.paysCardId && !t.personId && !t.isReimbursable && !t.forNextMonth &&
            !claimed.has(t.id) && t.amount * 10 >= monthlyIncome && lumpWindows.some((w) => within(w)(t))
        )
        .sort((x, y) => (x.date < y.date ? -1 : 1))
        .map((t) => ({ id: t.id, date: t.date, amount: t.amount, description: t.rawDescription }))
    : [];

  // Skipped this cycle: listed so they can be brought back, never counted.
  for (const item of skippedItems) {
    tracker.push({
      id: item.id,
      label: item.label,
      amount: monthlyAmountOf(item, today),
      paidBy: paidBy(item),
      used: 0,
      matches: [],
      notThis: [],
      order: item.sortOrder ?? null,
      tracked: true,
      variable: Boolean(item.spread),
      setAside: isSetAside(item),
      left: 0,
      marked: false,
      skipped: true,
      cycleKey: periodOf(item).key,
      period: periodOf(item).kind === 'card' ? 'cycle' : 'month',
      status: 'skipped',
    });
  }
  // What to look at first: anything over or heading over; and when the whole
  // budget is gone, the flexible commitments you control, biggest first.
  const cutBack = tracker.filter((t) => t.status === 'over' || t.status === 'heading-over');
  // Anything not yet paid can be skipped this cycle - every expense is a
  // choice - so all of them are suggestions, the flexible ones first.
  const flexible = tracker
    .filter((t) => !t.skipped && t.status !== 'paid' && t.status !== 'over')
    .sort((a, b) => Number(b.variable) - Number(a.variable) || b.amount - a.amount);
  const pace = daysIntoCycle ? Math.round(Math.max(0, spentThisCycle) / daysIntoCycle) : 0;
  // At the pace of this cycle so far, the day the budget would run out. The
  // first few days of a cycle are too few to judge a pace by.
  const crossesOn = free != null && free > 0 && pace > 0 && daysIntoCycle >= MIN_DAYS_FOR_PACE ? addDays(today, Math.floor(free / pace)) : null;
  const used = limit > 0 ? spentThisCycle / limit : 1;
  let level = 'ok';
  if (free == null) level = 'unknown';
  else if (free < 0) level = 'over';
  else if (used >= CRITICAL_SHARE || (crossesOn && crossesOn <= addDays(today, 3))) level = 'critical';
  else if (used >= WARNING_SHARE || (crossesOn && crossesOn <= spendEnd)) level = 'warning';

  // What the bank still cannot cover, however healthy this cycle's budget
  // looks. A cycle lives on its own salary, so a new cycle starts with a
  // fresh budget even when the last one ended badly - that is the rule, and
  // it stays. But the money owed from before did not disappear with the
  // statement, and the headline is the figure a person acts on. So the
  // headline is never calmer than the check underneath it: if the bank comes
  // up short, "left to spend" says so instead of offering a daily allowance.
  const bankShortfall = bankAfterBills != null && bankAfterBills < 0 ? -bankAfterBills : 0;
  if (bankShortfall > 0 && level !== 'over') level = 'critical';

  return {
    today,
    // The month these figures are for: the calendar month of `now`.
    monthKey: monthStart.slice(0, 7),
    windowEnd,
    daysLeft,
    cycleStart: windowStart,
    cycleClose,
    cycleKey: spendEnd,
    // The period a card-paid commitment is counted over (cardPeriod above): shown on Plan beside "Paid from" so the words can never
    // disagree with the figures. null while no card has a statement day (everything then counts by calendar month).
    cardCycle: cycleStart && cycleClose ? { start: cycleStart, end: cycleClose } : null,
    unassignedCardPayments,
    // Bank spending and bank commitments run by the salary month.
    savings: savingsAccounts.map((a) => ({ account: a, balance: bankBalance(a, deduped, today) })),
    pf: pfAccounts.map((a) => ({ account: a, balance: pfPosition(a, transactions, today, salaryDay).balance })),
    loans: loanAccounts.map((a) => ({ account: a, ...loanPosition(a, transactions, today, loanAccounts) })),
    bankMonthStart: bankPeriod.start,
    bankMonthEnd: bankPeriod.end,
    daysToClose,
    daysIntoCycle,
    bank,
    bankLines,
    salary,
    cards,
    keep,
    // the budget
    incomeKind,
    monthlyIncome,
    sideBusiness: side,
    businessExtra,
    // A business owner's plan: what it rests on, and what came home so far.
    plan,
    // How many months of the house's costs the money in the bank and put
    // away would cover, for a month when little comes home.
    monthsCovered:
      bank != null && monthlyIncome && monthlyIncome - keep > 0
        ? Math.floor((bank + savingsAccounts.reduce((s, a) => s + Math.max(0, bankBalance(a, deduped, today) || 0), 0)) / (monthlyIncome - keep))
        : null,
    business: hasBusiness ? businessMonth(transactions, allAccounts, categories, monthStart.slice(0, 7)) : null,
    budgetItems,
    skippedItems,
    // Every live commitment, loan EMIs and cash-paid ones included: what the safety cushion chooses from (js/goals.js).
    liveItems: live,
    noCommitments,
    limit,
    // spent this cycle
    cardSpent,
    cardCommitmentCharges,
    bankSpent,
    bankSpends,
    returned,
    bankBeyondPlan,
    bankCommitmentPayments,
    spentThisCycle,
    // Work costs are not spending (see the header). This month's, shown so the
    // person can see they were left out; what is still owed back over all
    // time (js/reimbursable.js); and how much of what the bank check takes off
    // for cards is such a cost.
    workCostsThisMonth,
    reimbursable: { ...owedBack, items: owedItems, refunds: refundsIn, guesses: repaymentGuesses },
    // Lent and borrowed: where you stand with each person (js/people.js).
    people: peopleStanding(transactions, await getSetting('people', [])),
    refundInBankCheck,
    refundOverdue,
    // Cumulative spending, one figure per day gone by. See above.
    spendDays,
    spendByDay,
    // What is inside spentThisCycle, payment by payment: { id, date, amount }.
    spends: datedSpends,
    // What the day list could not date (the chart starts from it). Near zero for a real household; the gate watches it.
    spendPlug: undated,
    shareBackThisCycle: shareBackTotal,
    // Money put away this month: for the policies, and for savings and goals (js/put-away.js). `extra` is the part inside spentThisCycle.
    putAway: away,
    // The part of last period's extra bigger than its whole cost, inside spentThisCycle (9.4).
    carriedRest: sum(carriedRests),
    // The cash pocket (js/cash.js): what was taken out and written down this month, what is still in it, and what
    // was counted as spent because it was never written down.
    cash: {
      on: cashOn,
      from: cashOn ? cashRuleFrom : null,
      takenOut: sum(takenOut.filter((t) => t.date >= cashRuleFrom && t.date >= windowStart && t.date <= spendEnd)),
      spent: sum(cashSpends),
      inPocket: pocket.inPocket,
      unloggedCounted: sum(cashExpired),
      // The plan for ATM cash, when there is one: it stays set aside and this cash draws it down.
      plan: atmPlan ? { label: atmPlan.label, amount: atmPlan.amount, used: atmPlan.used, left: atmPlan.amount - atmPlan.used } : null,
    },
    tracker,
    // What was paid out ahead for the month after (see above), and the large payments of those days not yet placed.
    paidAhead: aheadPaid.length ? { monthKey: addDays(monthEnd, 1).slice(0, 7), amount: aheadPaid.reduce((s, t) => s + t.amount, 0), count: aheadPaid.length } : null,
    lumps,
    cutBack,
    flexible,
    free,
    perDay: free != null && free > 0 ? Math.floor(free / daysToClose) : 0,
    pace,
    // The first days of a month are too few to judge a pace by (one day's shopping would read as a month of it).
    paceKnown: daysIntoCycle >= MIN_DAYS_FOR_PACE,
    crossesOn: crossesOn && crossesOn <= spendEnd ? crossesOn : null,
    used,
    level,
    // bank check
    beforeSalaryEnd,
    daysToSalary,
    bankBeforeSalary,
    billsBeforeSalary,
    bankBeforeCards,
    fundedMonths,
    cardBills,
    cardUpcoming,
    bankAfterBills,
    bankShortfall,
    bankLevel,
    totals: { owedCards, unpaidBills, upcoming: upcomingTotal },
    duplicates,
    duplicateAccounts,
    notes,
  };
}

// A bank-paid commitment in the month a salary pays for (payday to the day
// before the next one). A spread one counts in full. A dated one counts on
// each due date in the month, unless it has already been paid early.
function commitmentForMonth(item, from, to, bankEntries, today) {
  if (item.once || frequencyOf(item) !== 'monthly') return commitmentDueInWindow(item, { today: from, windowEnd: to, bankEntries, wholeMonths: true });
  if (item.spread) return { amount: item.amount, detail: 'through the month' };
  let amount = 0;
  const dues = [];
  for (let due = nextOccurrence(item.dayOfMonth, dateOf(from)); due && due <= to; due = nextOccurrence(item.dayOfMonth, dateOf(addDays(due, 1)))) {
    if (item.endDate && due > item.endDate) break;
    if (paidAround(item, due, bankEntries, today)) continue;
    amount += item.amount;
    dues.push(formatShort(due));
  }
  return { amount, detail: dues.length ? `due ${dues.join(', ')}` : '' };
}

function formatShort(iso) {
  return dateOf(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// Warn at three quarters of the limit, and call it critical at 90%.
const WARNING_SHARE = 0.75;
const CRITICAL_SHARE = 0.9;
// An account with nothing new for more than a week gets a "data is old" warning.
// Estimated (not imported) bills below ₹10 are ignored.
const MIN_ESTIMATED_BILL = 1000;
