import { nextOccurrence, isoLocal, frequencyOf, toMonthly, monthlyAmountOf, addDays, dateOf } from './frequency.js';

// Fixed commitments: rent, EMIs, money sent home, cash you take out - anything
// owed every period however careful you are. They live in the `recurring`
// store with source 'fixed', next to the bills the app detects on its own.
//
// Extra fields a commitment can carry:
//   accountId   what pays it; null means the bank
//   spread      true when it goes out bit by bit through the month (ATM cash)
//                rather than as one payment on a set day
//   matchText   words its bank entry contains ("Home Loan EMI"), so the app
//                can see it has already gone out
//   endDate     the last payment (YYYY-MM-DD); after it the commitment is over
//   emi         { current, total, asOf } when read from a card statement

export const isFixed = (r) => r.source === 'fixed';

/* Money set aside, as opposed to money that must be paid.
 *
 * Two different things were being asked on Plan as two separate questions -
 * "I can change this one" and "goes out bit by bit" - and it was the second
 * that actually decided the behaviour. Someone entering an Amazon Pay
 * allowance naturally gave it a day of the month, so Kawach filed it as a
 * dated bill and then reported it overdue when the day passed. It was never
 * a bill: it is money kept back, and it may be spent in full, in part, or
 * not at all.
 *
 * `spread` stays the field that carries it, so every record already in
 * someone's phone keeps behaving exactly as it does today, and Plan now asks
 * the question once.
 */
export const isSetAside = (r) => Boolean(r && r.spread);

export function isFinished(r, today = isoLocal(new Date())) {
  return Boolean(r.endDate) && r.endDate < today;
}

// A skip is a choice about the month's budget, but a card's cycle rolls on the statement day, in the middle of the month:
// a skip made before it is recorded under the cycle that then closes. It still holds to the month's end (free-to-spend.js),
// so taking it back clears this month's keys as well as the one on screen.
export const clearSkip = (list, key, today = isoLocal(new Date())) => (list || []).filter((k) => k !== key && k.slice(0, 7) !== today.slice(0, 7));

// The order you arranged commitments in on Plan; ones never moved keep their
// place after the rest.
export function byYourOrder(a, b) {
  const rank = (r) => (Number.isFinite(r.sortOrder) ? r.sortOrder : Number.MAX_SAFE_INTEGER);
  // Never moved: A to Z, so a long list is not left in the order it happened to be typed.
  return rank(a) - rank(b) || String(a.label || '').localeCompare(String(b.label || ''), undefined, { sensitivity: 'base' });
}

// Counted in budgets and free-to-spend: fixed, not switched off, not over.
export function isLiveCommitment(r, today = isoLocal(new Date())) {
  return isFixed(r) && r.active !== false && !isFinished(r, today);
}

// Cash withdrawals are recognisable without being told: HDFC writes them as
// "NWD-<card>-<ATM id>", other banks as "ATM" or "CASH WDL".
const CASH_LABEL_RE = /\b(atm|cash)\b/i;
// The plan for the cash you take out of the ATM: the one Kawach sets up by itself (cash: true), or one you made and
// named for it ("ATM cash", "Cash Withdrawal") that is set aside bit by bit. Under the cash rule (js/cash.js) it is no
// longer set aside: cash counts as it is spent. 5.44 only knew the first kind and the word ATM, so a plan called "Cash
// Withdrawal" stayed set aside while cash spends also counted: counted twice (found in the owner's own report, 5.44.1).
export const isAtmPlan = (item) => item.cash === true || (CASH_LABEL_RE.test(item.label || '') && Boolean(item.spread));
export const CASH_ENTRY_RE =/\bNWD-|\bATM\b|\bCASH\s*(WDL|WITHDRAWAL)|\bATW-/i;

// Letters and digits only, lower case. Statements break a narration across
// lines and pad it oddly ("NWD-400000XXXXXX1234-00000ABC-MU MBAI", "SBI
// SAVINGS AC-SBIN -XXXX"), so words are compared without spaces or
// punctuation getting in the way.
const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// The words you gave a commitment, several allowed: "NWD, ATW".
export function matchWords(item) {
  return String(item.matchText || '')
    .split(/[,;|]/)
    .map(squash)
    .filter((w) => w.length >= 3);
}

// Bank names as they appear inside other people's payments ("@OKSBI", "SBIN0000001", "UTIB0000001"). A matchText phrase made of nothing
// but these is looked for as a whole word (see phraseMatchers), never as letters inside a longer one.
const BANK_NAMES = new Set('bank hdfc icici sbi axis kotak yesb utib hdfcbank'.split(' '));

// Words every UPI/NEFT line carries, which say nothing about who was paid.
const NOISE_WORDS = new Set(
  'upi neft imps rtgs nwd atw pos ach nach ecs ref refno value txn transfer trf payment paid pay sent received from the and for bill dt date '
    // The bank alert's own verbs: a plan whose words were copied from an alert ("Spent On HDFC Bank Card 4321 At SHOPNAME") never matched
    // the statement's "EMI SHOPNAME" lines, so the instalments counted as spending beside an unused pot.
    .concat('spent debited credited ')
    .concat('ybl ibl axl okaxis oksbi okicici okhdfcbank paytm apl bank hdfc icici sbi axis kotak yesb utib hdfcbank')
    .split(/\s+/)
);

// The distinctive words of one phrase: no reference numbers or dates (they
// change every month), no IFSC codes, no generic banking words.
function phraseTokens(phrase) {
  const words = String(phrase || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !/\d{4,}/.test(w) && !/^[a-z]{4}0[a-z0-9]{6}$/.test(w) && !NOISE_WORDS.has(w));
  // "Card" says which instrument paid, not who was paid: once two other words name the payee it is left out, or a plan
  // typed "Shop Name Card" never matched the card's own "EMI Shop Name" lines and every one counted as spending twice
  // (7.9).
  return words.length > 2 ? words.filter((w) => w !== 'card') : words;
}

// A whole line copied from a statement ("UPI-somename-name@okicici-
// UTIB0000001-600000000001-Mess Bill Value Dt 03/08/2026 Ref ...") carries
// that month's reference and date, so it would never match next month's
// entry. The phrase counts when it's found as typed, or when every one of its
// distinctive words is in the entry.
function phraseMatchers(item) {
  return String(item.matchText || '')
    .split(/[,;|]/)
    .map((phrase) => ({ phrase, whole: squash(phrase), tokens: phraseTokens(phrase) }))
    .filter((p) => p.whole.length >= 3)
    .map((p) => {
      // A cost worded "Some Payee, SBI" took strangers' payments: the bare "SBI" was found inside "@OKSBI" and an "SBIN..." bank code,
      // so small UPI payments counted towards that cost instead of as spending. A phrase that is only a
      // bank name must be that word on its own in the narration: not after an "@" (a UPI handle), not the front of a longer word (an IFSC).
      const words = p.phrase.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
      if (words.length && words.every((w) => BANK_NAMES.has(w))) {
        const alone = new RegExp(`(^|[^a-z0-9@])${words.join('[^a-z0-9]+')}(?![a-z0-9])`);
        return (text, raw) => alone.test(String(raw || '').toLowerCase());
      }
      return (text) => text.includes(p.whole) || (p.tokens.length > 0 && p.tokens.every((w) => text.includes(w)));
    });
}

function entryMatcher(item) {
  const phrases = phraseMatchers(item);
  const cash = CASH_LABEL_RE.test(item.label || '');
  if (!phrases.length && !cash) return null;
  return (t) => {
    const text = squash(t.rawDescription);
    if (phrases.some((matches) => matches(text, t.rawDescription))) return true;
    // A cash commitment always recognises the bank's own ATM wording, even
    // when you've added words of your own.
    return cash && CASH_ENTRY_RE.test(t.rawDescription || '');
  };
}

// A detected bill is already covered only when a commitment is that very
// bill: made from it, the same name, its bank wording in the bill's
// description, the same EMI, or the same card or account charging about the
// same amount around the same day. Sharing a category is not enough - four
// different "Bills & Utilities" items used to vanish when one was added.
export function coveredByFixed(detected, fixed) {
  const label = (detected.label || '').toLowerCase();
  // Detected labels are cut at 48 characters, which can clip an EMI's
  // merchant ("<5/12>WWW SHOPNAME" for "WWW SHOPNAME IN").
  const marker = emiMarker(detected.label || '');
  // The bank's own entry wording, when the suggestion carries one.
  const entry = { rawDescription: detected.sampleDescription || detected.label || '' };
  return fixed.some((f) => {
    const match = matchWords(f)[0] ? (f.matchText || '').split(/[,;|]/)[0].trim().toLowerCase() : '';
    const dayGap = Math.abs((f.dayOfMonth || 0) - (detected.dayOfMonth || 0));
    // Only a card's own charges are compared by amount and day: bank
    // commitments have no account, and several bank payments of similar size
    // around salary day (rent, money home) aren't one another.
    const samePayer = Boolean(f.accountId) && f.accountId === detected.accountId;
    const matcher = matchWords(f).length ? entryMatcher(f) : null;
    return (
      (f.label || '').toLowerCase() === label ||
      f.fromRecurringId === detected.id ||
      (match && label.includes(match)) ||
      Boolean(matcher && matcher(entry)) ||
      // Monthly ATM cash is covered by any cash commitment of yours.
      Boolean(detected.cash && f.accountId !== 'cash' && CASH_LABEL_RE.test(f.label || '')) ||
      Boolean(marker && f.emi && match && match.startsWith(marker.merchant.toLowerCase())) ||
      (samePayer && Math.abs(f.amount - detected.amount) <= detected.amount * 0.05 && Math.min(dayGap, 31 - dayGap) <= 3)
    );
  });
}

// A fixed commitment made from something the app spotted: its wording is
// filled in so its payments are recognised from the first month, and money
// from the bank is saved the way Plan saves it (no account).
/* Two commitments that look like one payment written down twice.
 *
 * The test is the same monthly amount and effectively the same day. Wording
 * is deliberately not used: a pair such as "Car Loan EMI" and
 * "IMPS-900000000001-01 REF" is one no word-matching would ever join, and
 * that is exactly the pair worth catching.
 *
 * A day near the start of a month and one near the end count as the same day.
 * An EMI paid on salary day lands on the 31st in one record and the 1st in
 * another, which is the same payment in two calendars - the app already knows
 * that rule for matching payments (js/free-to-spend.js).
 *
 * Returns pairs, never a decision. Two real subscriptions can be the same
 * size on the same day, so the screen asks and the person answers.
 */
export function duplicateCommitments(list, today = isoLocal(new Date())) {
  // isLiveCommitment() requires isFixed, which would throw away the detected
  // half of every pair - the half that makes this worth doing. The same two
  // conditions are applied directly instead.
  const live = list.filter((r) => (isFixed(r) || r.source == null) && r.active !== false && !isFinished(r, today));
  const near = (a, b) => {
    if (a == null || b == null) return false;
    const gap = Math.abs(a - b);
    // Within a couple of days, or across the turn of the month.
    return gap <= 2 || gap >= 28;
  };
  const pairs = [];
  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const a = live[i];
      const b = live[j];
      if (monthlyAmountOf(a) !== monthlyAmountOf(b)) continue;
      // Already known to be one thing: an EMI and the loan it belongs to.
      if (a.fromRecurringId === b.id || b.fromRecurringId === a.id) continue;
      // Already told they are two different costs.
      if ((a.notDuplicateOf || []).includes(b.id) || (b.notDuplicateOf || []).includes(a.id)) continue;
      // Two the person typed in themselves, for the same money, are worth
      // asking about whatever days they carry: only one of them can be the
      // real cost, and both are already being taken out of the budget. The
      // pair that prompted this was eight days apart and was the only one of
      // seven actually costing anything.
      const bothTyped = isFixed(a) && isFixed(b);
      if (!bothTyped && !near(a.dayOfMonth, b.dayOfMonth)) continue;
      // A suggestion is not in the budget yet, so that pair is about stopping
      // one being added, not about a total being wrong today.
      const counted = bothTyped;
      // The one to offer removing is whichever the person did not type in.
      const typed = isFixed(a) && !isFixed(b) ? a : isFixed(b) && !isFixed(a) ? b : null;
      pairs.push({ a, b, amount: monthlyAmountOf(a), counted, suggested: typed ? (typed === a ? b : a) : b });
    }
  }
  return pairs;
}

// `via` names the button that made it, kept on the record (never shown) so a diagnostic report can say how any commitment arrived
// (owner, 29 Nov 2026: a commitment appeared and nothing could say which path added it).
export function commitmentFromSuggestion(d, id, via = 'suggestion') {
  return {
    id,
    addedVia: via,
    addedAt: new Date().toISOString(),
    label: d.label,
    amount: d.amount,
    frequency: 'monthly',
    dayOfMonth: d.dayOfMonth,
    categoryId: d.categoryId || null,
    accountId: d.paidFromBank ? null : d.accountId,
    active: true,
    source: 'fixed',
    fromRecurringId: d.id,
    matchText: d.suggestMatch || '',
    ...(d.spread ? { spread: true } : {}),
  };
}

// Whether a transaction is a payment towards a commitment: its bank wording
// or ATM cash, otherwise about its amount for a dated one, otherwise (spread
// through the month) its category.
/* Paid from the salary, on salary day, for the month after (5.21.5): every
 * payment out of the account the salary landed in, from the salary's date to
 * the month's end - card bills, rent, money sent home or moved to savings -
 * as the owner pays the coming month from it the day it arrives. (5.21.2
 * moved only commitments with a set day, which left the card bills behind
 * and made each month before look short by most of a salary.) Spread costs
 * stay on their date: tiffin, ATM cash and parking belong to the month they
 * run in, the owner's rule since September. Never money lent or borrowed, or
 * a work cost.
 *   commitments: the live ones, to know which are spread
 *   accountIds: the bank accounts the salary can land in */
export function salaryDayPayments(transactions, commitments, from, to, accountIds) {
  const names = (c, t) => !(t.notCommitmentIds || []).includes(c.id) && (t.commitmentId ? t.commitmentId === c.id : Boolean(commitmentMatcher(c)?.(t)));
  const goes = (t) => commitments.some((c) => names(c, t) && movesAhead(c, t));
  const stays = (t) => commitments.some((c) => c.spread && names(c, t) && !movesAhead(c, t));
  // Only what is next month's goes ahead: a bill with a set day, a card bill, money moved. Ordinary spending (a grocery run, a
  // ₹240 UPI) is still this month's, which has not ended because the salary came: Summary counts it here, so History must too.
  return transactions.filter(
    (t) =>
      t.direction === 'debit' && !t.isReimbursable && !t.personId &&
      t.date >= from && t.date <= to && accountIds.has(t.accountId) && !stays(t) && (t.isTransfer || Boolean(t.paysCardId) || goes(t))
  );
}

// Which payments towards a commitment can be for the month after the one they are dated in. Every payment of a bill with a
// set day can. Of a set-aside only a lump of at least half the plan, tagged to it or sent with its words (a top-up of a savings
// pot): the daily spends of an allowance (tiffin, parking, groceries), tagged or not, belong to the month they happen, and ATM
// cash is settled by the cash rule (js/cash.js), never by the date it was taken out. A tag says which commitment, not which month.
// shortcut: "half the plan" tells a top-up from a spend by size; a smaller top-up stays in the month it was sent.
export const movesAhead = (item, t) => !isAtmPlan(item) && (!item.spread || ((t.commitmentId === item.id || matchWords(item).length > 0) && t.amount * 2 >= item.amount));

// Payments dated in the last days of a month for a bill due in the first days of the next (paidAhead), among the accounts given.
// No salary is needed to say so: an auto-debit on the 30th is next month's EMI whenever the salary comes.
export function aheadPayments(transactions, commitments, accountIds) {
  const bridging = commitments.filter((c) => !c.once && frequencyOf(c) === 'monthly');
  const monthEndOf = (date) => `${date.slice(0, 8)}${String(new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0).getDate()).padStart(2, '0')}`;
  return transactions.filter(
    (t) =>
      t.direction === 'debit' && !t.isReimbursable && !t.personId && accountIds.has(t.accountId) &&
      bridging.some(
        (c) =>
          !(t.notCommitmentIds || []).includes(c.id) &&
          (t.commitmentId ? t.commitmentId === c.id : Boolean(commitmentMatcher(c)?.(t))) &&
          movesAhead(c, t) &&
          paidAhead(c, t.date, monthEndOf(t.date))
      )
  );
}

// A bill with a set day in the first days of a month (EMI, rent, a pot top-up) that goes out within 4 days before that day is paid
// ahead: auto-debits and bank holidays do it, and so does a salary that lands on the Friday when the month ends on a weekend. It
// is next month's bill whether or not the salary landed that day, so no payday is needed to say so. Further out it is unclear
// (rent due on the 5th, paid on the 30th, is 5 days early or 25 late), so it stays in the month it was paid; flag it for next
// month to say otherwise.
// `date` and `monthEnd` are in the same month; the due day counts forward from the month's end.
export function paidAhead(item, date, monthEnd) {
  const due = Number(item.dayOfMonth);
  if (!due || item.once || date.slice(0, 7) !== monthEnd.slice(0, 7)) return false;
  return Number(monthEnd.slice(8)) - Number(date.slice(8)) + due <= 4;
}

// Does this payment carry the commitment's NAME: the words it was given, or every word of its label ("Netflix")? Amount alone never does.
// Used where a payment may come from a different account than the one the plan names (a bill set to the bank, paid on a card).
export function namesCommitment(item, t) {
  const text = squash(t.rawDescription);
  if (phraseMatchers(item).some((matches) => matches(text, t.rawDescription))) return true;
  const tokens = phraseTokens(item.label);
  return tokens.length > 0 && tokens.every((w) => text.includes(w));
}

// Which commitment one payment counts towards, whatever month it is in (History shows it; free-to-spend.js `matchedTo` is the same rule
// but only for the month on screen). A payment you tagged belongs to that commitment alone; otherwise the first commitment whose words,
// amount or category fit it and whose account fits where it was paid. null: it counts as ordinary spending.
export function commitmentFor(t, commitments, accounts = []) {
  // Money moved for one cost (9.3, js/put-away.js) is that cost's payment; any other move is nobody's.
  if (t.isTransfer && !(t.direction === 'debit' && t.putFor === 'cost' && t.commitmentId)) return null;
  if (t.direction !== 'debit' || t.personId || t.isReimbursable) return null;
  if (t.commitmentId) return commitments.find((c) => c.id === t.commitmentId) || null;
  const kind = (id) => accounts.find((a) => a.id === id)?.type;
  const paidOn = kind(t.accountId);
  return (
    commitments.find((c) => {
      if ((t.notCommitmentIds || []).includes(c.id) || isAtmPlan(c)) return false;
      const holds = c.accountId && ['bank', 'savings'].includes(kind(c.accountId));
      if (paidOn === 'card') {
        // A card pays an allowance, its own card's commitment, or a named bill that is not set to a card or cash (free-to-spend.js cardNamedFor).
        const own = c.accountId === t.accountId;
        const allowance = isSetAside(c) && !holds;
        const named = !isSetAside(c) && !['card', 'cash'].includes(kind(c.accountId)) && c.accountId !== 'cash' && namesCommitment(c, t);
        if (!own && !allowance && !named) return false;
      } else if (c.accountId && c.accountId !== t.accountId) {
        return false;
      }
      const matches = commitmentMatcher(c);
      return Boolean(matches && matches(t));
    }) || null
  );
}

/* Your word on what a payment was for, written onto it: a commitment's id, '' (the app works it out) or NO_COST.
 * NO_COST turns down every commitment the app would otherwise put it under, so "No cost" on screen is what the figures use.
 * A payment with no category takes the commitment's own; one that has a category keeps it. */
export const NO_COST = 'none';
export function tagCost(t, id, commitments, { categories = [], accounts = [] } = {}) {
  if (id && id !== NO_COST) {
    t.commitmentId = id;
    if (t.notCommitmentIds) t.notCommitmentIds = t.notCommitmentIds.filter((x) => x !== id); // overrides an earlier "Not this"
    const own = commitments.find((c) => c.id === id)?.categoryId;
    if (own && !t.categoryId && categories.some((c) => c.id === own)) t.categoryId = own;
    return t;
  }
  delete t.commitmentId;
  delete t.forNextMonth; // "Next month" has to say which commitment
  for (let c = id === NO_COST && commitmentFor(t, commitments, accounts); c; c = commitmentFor(t, commitments, accounts)) {
    t.notCommitmentIds = [...(t.notCommitmentIds || []), c.id];
  }
  return t;
}

export function commitmentMatcher(item) {
  const base = wordMatcher(item);
  if (!item.accountId || item.spread || item.once) return base;
  return (base && ((t) => base(t) || wrappedEmiLine(item, t))) || ((t) => wrappedEmiLine(item, t));
}

// A card's EMI is two statement lines (Principal, Interest) whose split moves every month, and a statement may wrap the
// merchant's name onto a second line one month and not the next. The words you matched on can then be gone while it is
// plainly the same instalment: the same card, within three days of its day, within 10% of its amount, and either sharing
// two of its words or carrying the same "<7/12>" count. Otherwise it came off the budget AND counted as spending (26 Nov 2026).
function wrappedEmiLine(item, t) {
  if (t.accountId !== item.accountId || t.direction !== 'debit' || !t.date) return false;
  if (Math.abs(Number(t.date.slice(8, 10)) - Number(item.dayOfMonth)) > 3) return false;
  if (Math.abs(t.amount - item.amount) > item.amount * 0.1) return false;
  const own = new Set([...phraseTokens(item.label), ...phraseTokens(item.matchText)]);
  const shared = phraseTokens(t.rawDescription).filter((w) => own.has(w)).length;
  const marker = BRACKET_RE.exec(t.rawDescription || '');
  return shared >= 2 || (shared >= 1 && Boolean(item.emi) && Boolean(marker) && Number(marker[2]) === item.emi.total);
}

function wordMatcher(item) {
  const words = entryMatcher(item);
  if (words) {
    if (item.spread || !item.categoryId) return words;
    // An alert often words the same EMI differently ("Transfer to SBI" for "…HOME LOAN EMI"): the category you gave it, at the
    // commitment's amount, is the same payment.
    return (t) => words(t) || (t.categoryId === item.categoryId && Math.abs(t.amount - item.amount) <= item.amount * 0.02);
  }
  if (!item.spread) return (t) => Math.abs(t.amount - item.amount) <= item.amount * 0.02;
  if (item.categoryId) return (t) => t.categoryId === item.categoryId;
  return null;
}

function addMonthsClamped(iso, months) {
  const [y, m, d] = iso.split('-').map(Number);
  const lastDay = new Date(y, m - 1 + months + 1, 0).getDate();
  return isoLocal(new Date(y, m - 1 + months, Math.min(d, lastDay)));
}

function shortDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

// A payment can go out a little early or a little late. One made up to
// EARLY_DAYS before its due date counts for that date; a due date passed less
// than LATE_DAYS ago with nothing gone out yet is still owed.
const EARLY_DAYS = 10;
const LATE_DAYS = 5;

// How much of a bank-paid commitment is still to go out between today and
// windowEnd (both YYYY-MM-DD). `bankEntries` are debits on bank accounts;
// only ones already in the bank balance should be passed, since those are
// the payments the balance has already paid for.
// With `wholeMonths`, a spread commitment counts in full for every month the
// window reaches into: the window ends the day before a payday at the end of
// a month, and that month's cash still comes out of the salary before it.
export function commitmentDueInWindow(item, { today, windowEnd, bankEntries, wholeMonths = false }) {
  // A one-time bill (js/bills.js): what is still owed on it, once, when its date falls on or before the window's end. It
  // counts while unpaid, however late; a payment found for it (its words, or about its amount) ends it.
  if (item.once && item.once.dueOn) {
    const due = item.once.dueOn;
    if (item.once.paidOn || due > windowEnd) return { amount: 0, detail: '' };
    const matcher = entryMatcher(item);
    const paid = bankEntries.filter((t) => t.date >= addDays(due, -45) && t.date <= windowEnd && isPaymentFor(item, matcher, t)).reduce((s, t) => s + t.amount, 0);
    const owed = paid >= item.amount * 0.9 ? 0 : Math.max(0, item.amount - paid);
    return { amount: owed, detail: owed ? `due ${shortDate(due)}` : '' };
  }
  const freq = frequencyOf(item);
  const last = item.endDate && item.endDate < windowEnd ? item.endDate : windowEnd;
  const matcher = entryMatcher(item);

  if (freq === 'monthly' && item.spread) {
    // Month by month. For this month, take off what has already gone out;
    // months after it are counted for the days of them inside the window.
    let amount = 0;
    const parts = [];
    let cursor = today;
    while (cursor <= last) {
      const [y, m] = cursor.split('-').map(Number);
      const monthStart = isoLocal(new Date(y, m - 1, 1));
      const monthEnd = isoLocal(new Date(y, m, 0));
      const daysInMonth = new Date(y, m, 0).getDate();
      const to = monthEnd < last ? monthEnd : last;
      const days = Math.round((dateOf(to) - dateOf(cursor)) / 86400000) + 1;
      let part;
      if (cursor === today && matcher) {
        // What is left of this month's money, and no more of it than the days
        // still to come can use.
        //
        // This used to take the whole remainder however little of the month
        // was left, while the branch below - the same month, for a commitment
        // whose payments cannot be spotted - took only the days' share. On 30
        // September that charged September's full amount against one
        // remaining day and then added 29/31 of October on top: nearly twice
        // the commitment inside one pay period. One month, one rule.
        const spent = bankEntries.filter((t) => t.date >= monthStart && t.date <= today && isPaymentFor(item, matcher, t)).reduce((s, t) => s + t.amount, 0);
        const share = Math.round(item.amount * (days / daysInMonth));
        part = Math.max(0, Math.min(item.amount - spent, share));
        parts.push(spent > 0 ? `${formatShort(part)} left this month` : `${formatShort(part)} this month`);
      } else if (cursor === today) {
        // This month is under way and there's no way to see what has already
        // gone on it: count the share for the days still left.
        part = Math.round(item.amount * (days / daysInMonth));
        parts.push(`${formatShort(part)} for the rest of this month`);
      } else {
        part = wholeMonths ? item.amount : Math.round(item.amount * (days / daysInMonth));
        parts.push(`${formatShort(part)} in ${new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short' })}`);
      }
      amount += part;
      cursor = isoLocal(new Date(y, m, 1));
    }
    return { amount, detail: parts.join(', ') };
  }

  if (freq === 'monthly') {
    let amount = 0;
    const dues = [];
    let due = nextOccurrence(item.dayOfMonth, dateOf(addDays(today, -LATE_DAYS)));
    while (due && due <= last) {
      const paid = paidTowards(item, matcher, due, bankEntries, today);
      const stillOwed = paid >= item.amount * 0.9 ? 0 : Math.max(0, item.amount - paid);
      // A date already past only counts while it's inside the grace period.
      if (stillOwed > 0 && (due >= today || due >= addDays(today, -LATE_DAYS))) {
        amount += stillOwed;
        dues.push(due < today ? `${shortDate(due)} (not seen yet)` : shortDate(due));
      }
      due = nextOccurrence(item.dayOfMonth, dateOf(addDays(due, 1)));
    }
    return { amount, detail: dues.length ? `due ${dues.join(', ')}` : '' };
  }

  const span = Math.max(1, Math.round((dateOf(last) - dateOf(today)) / 86400000) + 1);
  if (last < today) return { amount: 0, detail: '' };
  if (freq === 'daily') return { amount: item.amount * span, detail: `${span} days` };
  if (freq === 'weekly') return { amount: Math.round(item.amount * (span / 7)), detail: `about ${Math.round(span / 7)} weeks` };
  if (freq === 'fortnightly') return { amount: Math.round(item.amount * (span / 14)), detail: `about ${Math.round(span / 14)} fortnights` };
  // Quarterly, half-yearly, yearly: the month it falls in isn't known, so a
  // slice is set aside for every day in the window.
  return { amount: Math.round(toMonthly(item.amount, freq) * (span / (365 / 12))), detail: 'set aside, spread over the year' };
}

// What has gone out towards one due date: payments naming the commitment, or
// of about its amount, from EARLY_DAYS before it to LATE_DAYS after, up to today.
function paidTowards(item, matcher, due, entries, today) {
  return entries
    .filter((t) => t.date >= addDays(due, -EARLY_DAYS) && t.date <= addDays(due, LATE_DAYS) && t.date <= today)
    .filter((t) => isPaymentFor(item, matcher, t))
    .reduce((s, t) => s + t.amount, 0);
}

// Whether one payment is towards this commitment. The tracker on Summary has
// always honoured what you told it, and this is the same answer for the bank
// check, which used to look at words and amounts alone:
//   - a payment you tagged to it IS it, whatever its words say;
//   - one you tagged to a different commitment, or marked "Not this", is not;
//   - otherwise its words, or about its amount.
// Without this, a rent payment tagged to Rent (its statement words matched
// nothing) read as paid on Summary and still to pay in the bank check, and the
// rent came off the bank twice.
function isPaymentFor(item, matcher, t) {
  if (t.commitmentId === item.id) return true;
  if (t.commitmentId) return false;
  if ((t.notCommitmentIds || []).includes(item.id)) return false;
  return matcher ? matcher(t) : Math.abs(t.amount - item.amount) <= item.amount * 0.02;
}

// True when a due date has in effect already been paid.
export function paidAround(item, due, entries, today) {
  return paidTowards(item, entryMatcher(item), due, entries, today) >= item.amount * 0.9;
}

function formatShort(minor) {
  return `₹${Math.round(minor / 100).toLocaleString('en-IN')}`;
}

// --- EMIs printed on card statements -----------------------------------------
//
// ICICI prints each month's instalment as two rows, e.g.
//   "Principal Amount Amortization - <5/12>WWW SHOPNAME IN"
//   "Interest Amount Amortization - <5/12>WWW SHOPNAME IN"
// Other banks write "EMI 5/12" or "EMI 5 of 12". The instalment number, the
// total and the row's date are enough to know when the EMI ends.
const BRACKET_RE = /<\s*(\d{1,3})\s*\/\s*(\d{1,3})\s*>\s*(.*)$/;
const EMI_WORD_RE = /\bEMI\b\D{0,20}?(\d{1,3})\s*(?:\/|of)\s*(\d{1,3})(?![\d/])\s*(.*)$/i;

function emiMarker(description) {
  const m = BRACKET_RE.exec(description) || EMI_WORD_RE.exec(description);
  if (!m) return null;
  const current = Number(m[1]);
  const total = Number(m[2]);
  if (!(current >= 1 && total >= 2 && current <= total && total <= 120)) return null;
  const merchant = m[3].replace(/\s+/g, ' ').trim() || description.slice(0, m.index).replace(/\s+/g, ' ').trim();
  return { current, total, merchant };
}

// rows: [{ date, description, amount, direction }]. Returns one entry per EMI,
// with principal and interest for the same instalment added together.
export function detectEmis(rows) {
  const found = new Map();
  for (const row of rows) {
    if (row.direction !== 'debit') continue;
    const marker = emiMarker(row.description || '');
    if (!marker || !marker.merchant) continue;
    const key = `${marker.merchant.toLowerCase()}|${marker.total}`;
    const prev = found.get(key);
    if (prev && prev.current > marker.current) continue;
    if (prev && prev.current === marker.current) {
      prev.amount += row.amount;
      if (row.date > prev.date) prev.date = row.date;
      continue;
    }
    found.set(key, { key, merchant: marker.merchant, current: marker.current, total: marker.total, amount: row.amount, date: row.date });
  }
  // A statement can wrap the merchant onto the next line for one of the two
  // rows ("<4/12>WWW" beside "<4/12>WWW SHOPNAME IN"). A cut-off name that starts
  // the full one, with the same instalment and date, is the same EMI.
  const entries = [...found.values()].sort((a, b) => b.merchant.length - a.merchant.length);
  const merged = [];
  for (const e of entries) {
    const whole = merged.find(
      (m) => m.total === e.total && m.current === e.current && m.date === e.date && m.merchant.toLowerCase().startsWith(e.merchant.toLowerCase())
    );
    if (whole) whole.amount += e.amount;
    else merged.push({ ...e });
  }
  return merged.map((e) => ({
    ...e,
    left: e.total - e.current,
    endDate: addMonthsClamped(e.date, e.total - e.current),
  }));
}

export function emiCommitmentId(accountId, emi) {
  return `emi-${accountId}-${emi.merchant}-${emi.total}`.replace(/[^a-z0-9_:-]/gi, '_').toLowerCase();
}

// The commitment for an EMI found on a statement. A commitment that already
// exists keeps whatever you changed by hand (its name, category, amount);
// only the instalment count and end date move forward.
export function emiCommitment(accountId, emi, existing) {
  if (existing && existing.emi && existing.emi.current > emi.current) return existing;
  return {
    ...(existing || {}),
    id: existing ? existing.id : emiCommitmentId(accountId, emi),
    // How a new one arrived (see commitmentFromSuggestion); an existing one keeps what it had.
    ...(existing ? {} : { addedVia: 'import-emi', addedAt: new Date().toISOString() }),
    label: existing ? existing.label : `EMI · ${prettyMerchant(emi.merchant)}`,
    amount: existing && existing.amountEdited ? existing.amount : emi.amount,
    frequency: 'monthly',
    dayOfMonth: existing && existing.dayEdited ? existing.dayOfMonth : Number(emi.date.slice(8, 10)),
    categoryId: existing ? existing.categoryId : null,
    accountId,
    active: existing ? existing.active : true,
    source: 'fixed',
    matchText: existing ? existing.matchText : emi.merchant,
    endDate: emi.endDate,
    emi: { current: emi.current, total: emi.total, asOf: emi.date },
  };
}

function prettyMerchant(merchant) {
  return merchant
    .replace(/^WWW\s+/i, '')
    .replace(/\s+IN$/i, '')
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}
