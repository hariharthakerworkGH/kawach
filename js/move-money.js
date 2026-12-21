// Saying where moved money went, and what for (9.3): one place that writes it, changes it and takes it back, for Add, Bank alerts and History.
//
// A move is two rows: it leaves one account (the debit half) and arrives in another. Where the other account already shows its half (its own
// alert or statement came first) the two are linked; where it does not, the half is written and marked `otherHalf`, so it can follow a change
// and go when the move goes. What it was for (`putFor`, js/put-away.js) lives on the debit half alone, so it is counted once.
import { getAll, put, putMany, remove } from './db.js';
import { settleOtherSide, daysApart } from './transfers.js';
import { chooseAccount, getKeep, activeKeep } from './renewal-moves.js';
import { isoLocal } from './frequency.js';

// The kinds of account money can be moved to or from here. A card is one too: money moved to it pays its bill.
export const MOVE_TYPES = ['bank', 'savings', 'cash', 'card'];

/* The other half of a move, or null. A statement row that took one half's place has a new id, so the link is read from both ends, then by
 * what a half has to be: the other direction, the same amount, within days, on the account the move names. */
export function otherHalfOf(tx, transactions) {
  if (!tx || !tx.isTransfer) return null;
  const linked = transactions.find((t) => t.id === tx.settledWith) || transactions.find((t) => t.id !== tx.id && t.settledWith === tx.id);
  if (linked) return linked;
  const other = tx.direction === 'debit' ? tx.movedTo : tx.movedFrom;
  if (!other || !tx.settledWith) return null;
  return transactions.find((t) => t.accountId === other && t.isTransfer && t.settledWith && t.direction !== tx.direction && t.amount === tx.amount && daysApart(t.date, tx.date) <= 3) || null;
}

// A half this app wrote, that no statement or alert has confirmed. Halves written before 9.3 carry no mark but have these words.
export const isWrittenHalf = (t) => Boolean(t && t.source === 'manual' && t.settledWith && (t.otherHalf || /^(Moved (to|from) |Payment received · |Credit card payment · )/.test(t.rawDescription || '')));

/* The account at the other end, as an id, or '' when it was never said. */
export function otherEnd(tx, transactions) {
  if (!tx || !tx.isTransfer) return '';
  if (tx.direction === 'debit' && tx.paysCardId) return tx.paysCardId;
  return otherHalfOf(tx, transactions)?.accountId || (tx.direction === 'debit' ? tx.movedTo : tx.movedFrom) || '';
}

/* The half that carries what the move was for. */
export const debitHalf = (tx, transactions) => (tx.direction === 'debit' ? tx : otherHalfOf(tx, transactions));

// Everything a move's answers write, taken off a row before they are written again.
const ANSWERS = ['putFor', 'putItem', 'movedTo', 'movedFrom', 'settledWith', 'paysCardId', 'paysBill', 'paysCurrent'];
// What a payment can be that a move never is.
const NOT_A_MOVE = ['commitmentId', 'forNextMonth', 'isReimbursable', 'claimSubmitted', 'isSettlement', 'settles', 'isShareBack', 'personId', 'splits'];

// Lets go of the other half: one the app wrote goes, a real one stays as the ordinary row it was.
async function letGo(tx, all) {
  const half = otherHalfOf(tx, all);
  if (!half) return;
  if (isWrittenHalf(half)) {
    await remove('transactions', half.id);
    return;
  }
  const free = { ...half, createdAt: half.createdAt || half.updatedAt };
  for (const k of ['settledWith', 'putFor', 'putItem', 'movedTo', 'movedFrom']) delete free[k];
  if (free.wasPlain) {
    free.isTransfer = false;
    delete free.transferManual;
    delete free.wasPlain;
  }
  await put('transactions', free);
}

/* Takes both rows as they are now and gives back a function that puts them back exactly, for Undo. */
async function keepBefore(tx) {
  const all = await getAll('transactions');
  const rows = [tx, otherHalfOf(tx, all)].filter(Boolean).map((t) => structuredClone(all.find((x) => x.id === t.id) || t));
  const ids = new Set(all.map((t) => t.id));
  const known = new Map(all.map((t) => [t.id, structuredClone(t)]));
  return async () => {
    const now = await getAll('transactions');
    const mine = now.find((t) => t.id === tx.id);
    const half = mine && otherHalfOf(mine, now);
    // A half written since goes; a real row linked since is put back as it was.
    if (half && !ids.has(half.id)) await remove('transactions', half.id);
    else if (half && !rows.some((r) => r.id === half.id)) rows.push(known.get(half.id));
    await putMany('transactions', rows);
    for (const r of rows) await remove('deletions', `transactions:${r.id}`, { tombstone: false });
  };
}

/* Says a saved row is money moved: where to (or from) and what for. `tx` is brought up to date with what was written.
 *   otherId       the other account; '' or null when it is somewhere Kawach does not track
 *   putFor, putItem, commitmentId   what it was for (js/put-away.js), when it was put away
 * Returns the Undo. */
export async function setMove(tx, { otherId = null, putFor = null, putItem = null, commitmentId = null } = {}) {
  const undo = await keepBefore(tx);
  const accounts = await getAll('accounts');
  await letGo(tx, await getAll('transactions'));
  const other = accounts.find((a) => a.id === otherId) || null;
  for (const k of [...ANSWERS, ...NOT_A_MOVE]) delete tx[k];
  // The save below stamps the row; an old one keeps the place in its day it had (History sorts by this).
  if (!tx.createdAt && tx.updatedAt) tx.createdAt = tx.updatedAt;
  tx.isTransfer = true;
  // Your word on it: the app's own pairing leaves it alone from now on.
  tx.transferManual = true;
  const forWhat = {};
  if (putFor) forWhat.putFor = putFor;
  if (putFor === 'policies' && putItem) forWhat.putItem = putItem;
  if (putFor === 'cost' && commitmentId) forWhat.commitmentId = commitmentId;
  if (other && other.type === 'card' && tx.direction === 'debit') {
    // A card bill: the card is paid by the bank's own row (js/card-standing.js), nothing is written on the card.
    tx.paysCardId = other.id;
    await put('transactions', tx);
    return undo;
  }
  if (other) tx[tx.direction === 'debit' ? 'movedTo' : 'movedFrom'] = other.id;
  if (tx.direction === 'debit') Object.assign(tx, forWhat);
  await put('transactions', tx);
  if (other) {
    const done = await settleOtherSide(tx, other.id);
    const half = done && (done.created || done.linked);
    if (half) {
      if (!half.createdAt && half.updatedAt) half.createdAt = half.updatedAt;
      tx.settledWith = half.id;
      half[half.direction === 'debit' ? 'movedTo' : 'movedFrom'] = tx.accountId;
      if (half.direction === 'debit') {
        for (const k of ['putFor', 'putItem', 'commitmentId']) delete half[k];
        Object.assign(half, forWhat);
      }
      await put('transactions', half);
    }
    // The first money put towards the policies says where it is kept, if that was never answered.
    const to = tx.direction === 'debit' ? other.id : tx.accountId;
    if (putFor === 'policies' && !activeKeep(await getKeep(), accounts)) await chooseAccount(to, isoLocal(new Date()));
  }
  return undo;
}

/* Not a move after all: an ordinary payment again, with nothing left of the other half. Returns the Undo. */
export async function clearMove(tx) {
  const undo = await keepBefore(tx);
  await letGo(tx, await getAll('transactions'));
  if (tx.putFor === 'cost') delete tx.commitmentId;
  for (const k of ANSWERS) delete tx[k];
  if (!tx.createdAt && tx.updatedAt) tx.createdAt = tx.updatedAt; // keeps its place in its day, as in setMove
  tx.isTransfer = false;
  tx.transferManual = true;
  await put('transactions', tx);
  return undo;
}

/* A change to one half (the amount, the day, the account) is a change to the half the app wrote for it. A real row is the bank's: left alone.
 * Returns the half that was changed, or null. */
export async function followHalf(tx) {
  if (!tx.isTransfer || !tx.settledWith) return null;
  const all = await getAll('transactions');
  const half = all.find((t) => t.id === tx.settledWith) || all.find((t) => t.settledWith === tx.id);
  if (!half || !isWrittenHalf(half)) return null;
  const accounts = await getAll('accounts');
  const me = accounts.find((a) => a.id === tx.accountId);
  const next = { ...half, amount: tx.amount, date: tx.date };
  if (tx.time) next.time = tx.time;
  else delete next.time;
  if (me && /^Moved (to|from) /.test(half.rawDescription || '')) next.rawDescription = `Moved ${half.direction === 'debit' ? 'to' : 'from'} ${me.label}`;
  next[half.direction === 'debit' ? 'movedTo' : 'movedFrom'] = tx.accountId;
  await put('transactions', next);
  return next;
}

/* Deletes a payment with the half the app wrote for it. Deleting the written half alone only lets the other go. Returns the Undo. */
export async function removeWithHalf(tx) {
  const all = await getAll('transactions');
  const half = otherHalfOf(tx, all);
  const undo = await keepBefore(tx);
  await letGo(tx, all);
  await remove('transactions', tx.id);
  return { undo, half: half && isWrittenHalf(half) ? half : null };
}
