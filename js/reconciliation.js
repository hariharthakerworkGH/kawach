// Matches freshly-parsed statement rows against transactions you already
// logged on the same account - by hand, or from a bank alert you shared - so
// importing a statement tells you what you missed (or what showed up that you
// didn't expect) instead of creating duplicates for everything you'd already
// tracked.
import { daysApart } from './transfers.js';
const MAX_DAYS_APART = 3;

// The shop, as letters and digits only. A card statement runs the town on to the name ("CAFE BLUEPUNE" for "Cafe Blue"), so one name
// has to begin the other; under four letters is too little to go by.
const shopOf = (x) => String(x.description ?? x.rawDescription ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function sameShop(a, b) {
  const [short, long] = [shopOf(a), shopOf(b)].sort((x, y) => x.length - y.length);
  return short.length >= 4 && long.startsWith(short);
}

// The one entry a card's statement line certainly is, a day off (9.6, his choice): the same shop and amount, exactly a day apart, and
// within three days only ONE such line and ONE such entry. Two fares alike on neighbouring days fail the "only one" and stay a question.
// shortcut: a payment never recorded, beside a real second one the next day that the statement lacks, reads as one; Undo in History parts them.
export function cardTwin(line, lines, entries) {
  if (line.direction !== 'debit' || line.isTransfer) return null;
  const alike = (a, b) => a.direction === b.direction && a.amount === b.amount && daysApart(a.date, b.date) <= MAX_DAYS_APART && sameShop(a, b);
  const mine = entries.filter((e) => e.source !== 'unbilled' && alike(e, line));
  const [entry] = mine;
  if (mine.length !== 1 || entry.notSame || entry.isTransfer || daysApart(entry.date, line.date) !== 1) return null;
  return lines.filter((l) => l && alike(l, entry)).length === 1 ? entry : null;
}

// A saved line and a saved entry as one payment: the bank's words, date and amount, everything decided on the entry, and both kept whole
// inside it so Undo can part them. It keeps the entry's id, so a payback or a move that names the entry still finds it.
export function joinRows(line, entry, at) {
  const split = Array.isArray(entry.splits) && entry.splits.length > 0;
  return {
    ...line,
    ...keptDecisions(entry),
    id: entry.id,
    categoryId: split ? null : entry.categoryId || line.categoryId || null,
    notes: entry.notes || line.notes || null,
    joined: { at, entry: structuredClone(entry), line: structuredClone(line) },
  };
}

// The lines and entries already saved side by side on one card, by the rule above. A line that carries an alert's key took an entry's
// place when it was imported, so it is spoken for; an entry saved after the statement was cannot be on it.
export function doubledOnCard(rows, importedAt = new Map()) {
  const lines = rows.filter((t) => t.source === 'statement');
  const entries = rows.filter((t) => t.source === 'manual' || t.source === 'alert');
  const pairs = [];
  for (const line of lines) {
    if (line.alertKey || line.alertRef || line.joined) continue;
    const entry = cardTwin(line, lines, entries);
    const read = importedAt.get(line.importBatchId);
    if (entry && !(entry.createdAt && read && entry.createdAt > read)) pairs.push({ line, entry });
  }
  return pairs;
}

// A deposit linked to a bank account shares its number but pays nobody, so a bank's message saved on it is about the bank account.
export const messagesOnDeposits = (accountId, accounts, rows) => {
  const deposits = new Set(accounts.filter((a) => a.type === 'savings' && a.depositOf === accountId).map((a) => a.id));
  return rows.filter((t) => deposits.has(t.accountId) && t.source === 'alert' && !t.isTransfer && !t.settledWith && !t.notSame);
};

// Those already saved beside the bank's own line for the same payment (same day, amount and direction), one line to one message: the
// money had left both the account and its deposit. A message saved after the statement was read cannot be on it.
export function doubledOnDeposits(accounts, rows, importedAt = new Map()) {
  const pairs = [];
  for (const bank of accounts.filter((a) => a.type === 'bank')) {
    const messages = messagesOnDeposits(bank.id, accounts, rows);
    for (const line of messages.length ? rows.filter((t) => t.accountId === bank.id && t.source === 'statement') : []) {
      if (line.alertKey || line.alertRef || line.joined) continue;
      const read = importedAt.get(line.importBatchId);
      const at = messages.findIndex((m) => m.date === line.date && m.amount === line.amount && m.direction === line.direction && !(m.createdAt && read && m.createdAt > read));
      if (at >= 0) pairs.push({ line, entry: messages.splice(at, 1)[0] });
    }
  }
  return pairs;
}

export function matchAgainstManualEntries(rows, loggedTxns, { cardStatement = false } = {}) {
  const pool = loggedTxns.map((t) => ({ ...t, _claimed: false }));
  const proposals = [];

  // Pass 1 - certain matches. A UPI alert carries the same reference number
  // the bank prints on the statement, so there's no need to guess by amount
  // and date; and a guess could pair the wrong two of several equal payments.
  for (const row of rows) {
    const haystack = `${row.description || ''} ${row.ref || ''}`;
    const match = pool.find(
      (m) => !m._claimed && m.alertRef && m.direction === row.direction && m.amount === row.amount && haystack.includes(m.alertRef)
    );
    if (match) claim(row, match);
  }

  // Pass 2a - same amount, direction AND date: certain enough to pair without asking. An entry you already answered "no, a different
  // payment" about (notSame) is never paired here or asked about again.
  const open = (m, row) => !m._claimed && !m.notSame && m.direction === row.direction && m.amount === row.amount;
  for (const row of rows) {
    if (row._matchedManualId) continue;
    const match = pool.find((m) => open(m, row) && m.date === row.date);
    if (match) claim(row, match);
  }

  // The app's own earlier list rows (source 'unbilled') are not something you wrote: a card list dates a spend by when it was made
  // and the statement by when it posted, a day or two later, every time. Those still pair on their own, nearest date first.
  for (const row of rows) {
    if (row._matchedManualId) continue;
    const near = pool
      .filter((m) => open(m, row) && m.source === 'unbilled' && daysApart(m.date, row.date) <= MAX_DAYS_APART)
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))[0];
    if (near) claim(row, near);
  }

  // On a card's statement, the same shop a day off and nothing else like it is that payment (cardTwin above): joined, said so, undoable.
  if (cardStatement) {
    for (const row of rows) {
      if (row._matchedManualId) continue;
      const entry = cardTwin(row, rows, pool);
      if (!entry || entry._claimed) continue;
      row._joined = { categoryId: row.categoryId || null, date: entry.date };
      claim(row, entry);
    }
  }

  // Pass 2b - same amount and direction one to three days apart (card spends often post a day or two after the alert). That is a guess,
  // not a fact: it is NOT paired. It comes back as a proposal the person answers (28 Nov 2026: the app counts, never binds). The closest
  // date is offered first, and an entry is offered for one row only, so two equal spends in a week each get their own question.
  const offered = new Set();
  for (const row of rows) {
    if (row._matchedManualId) continue;
    const near = pool
      .filter((m) => open(m, row) && !offered.has(m.id) && daysApart(m.date, row.date) <= MAX_DAYS_APART)
      .sort((a, b) => daysApart(a.date, row.date) - daysApart(b.date, row.date))[0];
    if (near) { offered.add(near.id); proposals.push({ row, entry: stripFlags(near) }); }
  }

  // An entry being asked about is not also "missing from the statement": that is the other question, for entries with no line at all.
  const unmatchedManual = pool.filter((m) => !m._claimed && !offered.has(m.id)).map(stripFlags);
  return { unmatchedManual, proposals };
}

function stripFlags({ _claimed, ...rest }) { return rest; }

// "Yes, same payment": pair the row with the entry exactly as the certain matches do (keeps the note, category, and everything decided).
export function applyProposal(row, entry) {
  claim(row, entry);
  row._matchedAsked = true;
}

// What a bank's own line says about itself. Everything ELSE on the logged row is something you or the app decided about this
// payment (the fixed cost it pays, the card bill it settles, a person, work cost, next month, a split...) and must outlive the swap:
// the statement row that replaced "House Rent" had lost its tag, so the rent counted as spending and showed late.
// Listing what to KEEP missed every field added later; listing what the bank owns cannot.
const BANKS_OWN = new Set(['id', 'accountId', 'date', 'rawDescription', 'amount', 'direction', 'source', 'importBatchId', 'bankRef', 'categoryId', 'time', 'createdAt', 'updatedAt', 'notSame']);

export function keptDecisions(match) {
  return Object.fromEntries(Object.entries(match).filter(([k, v]) => !BANKS_OWN.has(k) && !k.startsWith('_') && v !== undefined));
}

function claim(row, match) {
  match._claimed = true;
  row._matchedManualId = match.id;
  row._matchedSource = match.source;
  // The statement row replaces the logged one, so decisions you made on the
  // logged copy must survive the swap. A category you picked beats the one the
  // merchant rules guessed for the statement row.
  if (match.categoryId) row.categoryId = match.categoryId;
  row._carry = {
    kept: keptDecisions(match),
    splits: match.splits,
    isTransfer: match.isTransfer === true,
    transferManual: match.transferManual === true,
    notes: match.notes || null,
    // Kept so the same bank alert shared again later is still recognised as
    // already saved, after this row has replaced the alert's own entry.
    alertKey: match.alertKey || null,
    alertRef: match.alertRef || null,
  };
}

