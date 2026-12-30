import { getAll, getSetting, put, putMany, remove, removeMany, setSetting } from './db.js';
import { doubledOnCard, doubledOnDeposits, joinRows } from './reconciliation.js';
import { isoLocal } from './frequency.js';
import { doubledGot, foldGot, isGot, sameDays } from './reimbursable.js';
import { homeRows } from './business.js';

// Two things that keep a wrongly read statement from hurting: what to double-check before saving, and a way to take a saved import back.
// (Kawach has no server, so nobody can see a bad import for you - the screen has to say so, and an undo has to be one tap.)

// Days an import can be taken back. After that its undo copy is dropped (it holds whole rows, and nobody undoes last month).
const UNDO_DAYS = 7;
const DAY = 864e5;

// Why this reading may be wrong, one plain line each. Empty when nothing looks off.
export function importConcerns({ parser, meta, account, accountUncertain, pickAccount, provisional }) {
  const out = [];
  if (accountUncertain && !account) out.push(`This adds a new ${parser.accountType === 'card' ? 'card' : 'account'}. If you already have it, pick it above.`);
  if (parser.general && !pickAccount && !provisional) out.push("Kawach doesn't know this bank's layout yet, so it guessed. Check the amounts, and money out against money in.");
  if (meta.reconciled === false) out.push("The rows don't add up to the statement's own totals.");
  return out;
}

// What an import has to remember to be taken back: the accounts as they were, the rows it removed or re-tagged, and what it created.
export const newUndo = () => ({ accountsBefore: [], addedAccounts: [], removed: [], retagged: [], emis: [] });

const recent = (b) => b.undo && Date.now() - Date.parse(b.importedAt) < UNDO_DAYS * DAY;

// The imports that can still be taken back, newest first, with the account's name.
export async function recentImports() {
  const [batches, accounts] = await Promise.all([getAll('importBatches'), getAll('accounts')]);
  const name = new Map(accounts.map((a) => [a.id, a.label]));
  return batches
    .filter(recent)
    .sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1))
    .map((b) => ({ id: b.id, label: name.get(b.accountId) || 'An account', importedAt: b.importedAt, count: b.txCount }));
}

// Takes one import back: its rows go, the rows it replaced return, the accounts are as they were. Limits: a category you chose on one of its
// rows goes with it, and money-moved flags it set on rows in OTHER accounts stay until the app next checks them.
export async function undoImport(id) {
  const batch = (await getAll('importBatches')).find((b) => b.id === id);
  if (!batch || !batch.undo) throw new Error('This import can no longer be taken back.');
  const u = batch.undo;
  const kept = new Set(u.retagged.map((r) => r.id));
  const rows = await getAll('transactions');
  const byId = new Map(rows.map((t) => [t.id, t]));
  // One transaction for the rows that go, one for the rows that return: a thousand rows is not a thousand saves, and stopping
  // half way cannot leave the rows gone and the accounts not restored.
  await removeMany('transactions', rows.filter((t) => t.importBatchId === id && !kept.has(t.id)).map((t) => t.id));
  await putMany('transactions', [...u.retagged.filter((r) => byId.has(r.id)).map((r) => ({ ...byId.get(r.id), importBatchId: r.importBatchId })), ...u.removed]);
  await putMany('accounts', u.accountsBefore);
  // An account this import started goes only if nothing else was saved on it since.
  const left = await getAll('transactions');
  for (const accountId of u.addedAccounts) if (!left.some((t) => t.accountId === accountId)) await remove('accounts', accountId);
  for (const e of u.emis) {
    if (e.before) await put('recurring', e.before);
    else await remove('recurring', e.id);
  }
  // "Not a monthly cost" answers given in this import are forgotten with it.
  if (Array.isArray(u.emiDeclinedBefore)) await setSetting('emiDeclined', u.emiDeclinedBefore);
  await remove('importBatches', id);
}

// Two payments again: your entry as it was (never joined or asked about again) and the statement's own line.
export async function undoJoin(t) {
  const { entry, line } = t.joined;
  await putMany('transactions', [{ ...entry, notSame: true }, { ...line, importBatchId: t.importBatchId }]);
}

// Opening the app, once: card payments that were saved twice before 9.6, a day apart, become one each.
export async function joinCardPairs() {
  if (await getSetting('cardPairsJoined', false)) return;
  const [accounts, rows, batches] = await Promise.all([getAll('accounts'), getAll('transactions'), getAll('importBatches')]);
  const read = new Map(batches.map((b) => [b.id, Date.parse(b.importedAt)]));
  await savePairs(accounts.filter((a) => a.type === 'card').flatMap((a) => doubledOnCard(rows.filter((t) => t.accountId === a.id), read)), rows, batches);
  await setSetting('cardPairsJoined', true);
}

// Opening the app, once: a bank's message saved on the account's linked deposit before 9.8, and the same payment on the statement.
export async function joinDepositPairs() {
  if (await getSetting('depositPairsJoined', false)) return;
  const [accounts, rows, batches] = await Promise.all([getAll('accounts'), getAll('transactions'), getAll('importBatches')]);
  await savePairs(doubledOnDeposits(accounts, rows, new Map(batches.map((b) => [b.id, Date.parse(b.importedAt)]))), rows, batches);
  await setSetting('depositPairsJoined', true);
}

async function savePairs(pairs, rows, batches) {
  // Stopped half way last time: the joined payments were saved and their old lines were not yet taken out.
  const inside = new Set(rows.filter((t) => t.joined?.line).map((t) => t.joined.line.id));
  const left = rows.filter((t) => inside.has(t.id)).map((t) => t.id);
  if (pairs.length) {
    // An import that can still be taken back gives the entry back too.
    for (const b of batches.filter((x) => x.undo && pairs.some((p) => p.line.importBatchId === x.id))) {
      const entries = pairs.filter((p) => p.line.importBatchId === b.id).map((p) => structuredClone(p.entry));
      await put('importBatches', { ...b, undo: { ...b.undo, removed: [...b.undo.removed, ...entries] } });
    }
    const today = isoLocal(new Date());
    await putMany('transactions', pairs.map(({ line, entry }) => joinRows(line, entry, today)));
  }
  await removeMany('transactions', [...left, ...pairs.map((p) => p.line.id)]);
}

// Opening the app, once: work money counted twice before 9.8, by "Got" and by the deposit itself, is counted once.
export async function joinGot() {
  if (await getSetting('gotJoined', false)) return 0;
  const [accounts, all] = await Promise.all([getAll('accounts'), getAll('transactions')]);
  const pairs = doubledGot(homeRows(all, accounts), isoLocal(new Date()));
  // The deposits first: stopped half way, the claims are still named by both and the next opening takes the rest.
  await putMany('transactions', pairs.map((p) => p.deposit));
  await removeMany('transactions', pairs.flatMap((p) => p.got.map((g) => g.id)));
  await setSetting('gotJoined', true);
  return pairs.length;
}

// A payback just saved with its claims ticked: a "Got" tapped for one of them, days apart at most, was this money. Returns how many.
export async function foldTapped(t) {
  if (!t.isSettlement || !(t.settles || []).length || isGot(t)) return 0;
  const got = (await getAll('transactions')).filter((r) => isGot(r) && sameDays(r, t) && t.settles.includes(r.settles[0]));
  if (!got.length) return 0;
  await put('transactions', foldGot(t, got, isoLocal(new Date())));
  await removeMany('transactions', got.map((g) => g.id));
  return got.length;
}

export async function undoFold(t) {
  const { folded, settles, ...rest } = t;
  await putMany('transactions', [folded.named ? { ...rest, settles: folded.named } : rest, ...folded.rows]);
}

// Opening the app: the undo copy of an import older than a week is dropped.
export async function forgetOldUndo() {
  for (const b of await getAll('importBatches')) {
    if (b.undo && !recent(b)) {
      const { undo, ...rest } = b;
      await put('importBatches', rest, { stamp: false });
    }
  }
}
