/* A card's bill marked paid, from any screen (8.12): Accounts' "Mark bill paid" and Mix's "Slide: I paid it" on Add both come
 * here, so the money is written one way only. Both ends: one exact-amount payment out of the account it was paid from, and the
 * card's bill marked paid. The card's own "payment received" is not written: it arrives with the card's next list or statement,
 * and the app already pairs the two (js/free-to-spend.js, bank-only payments), so writing both sides would count it twice. */
import { getAll, put, remove, newId } from './db.js';
import { billPayments, statementKey } from './account-metrics.js';
import { isoLocal } from './frequency.js';

export const cardName = (account) => String(account.label || '').replace(/^CC\s+/i, '').trim() || String(account.label || '');

// The accounts a card bill can be paid from, as Accounts offers them: a bank, cash or a savings account, not a deposit inside one.
export const billSources = (accounts, inSpace = () => true) => accounts.filter((a) => ['bank', 'cash', 'savings'].includes(a.type) && !a.depositOf && inSpace(a));

// Returns the payment row (the one already written for this bill when there is one: a second tap, or a second device, never pays twice).
export async function markBillPaid(card, sourceId, { date = isoLocal(new Date()), fromMessage = {} } = {}) {
  const key = statementKey(card);
  const transactions = await getAll('transactions');
  let row = transactions.find((t) => t.paysStatement === key) || null;
  if (!row) {
    row = {
      id: newId(),
      accountId: sourceId,
      date,
      rawDescription: `Card bill · ${cardName(card)}`,
      // The statement's own figure, to the paisa: never rounded.
      amount: card.statementDue,
      direction: 'debit',
      categoryId: null,
      source: 'manual',
      importBatchId: null,
      // Money moved to pay a card is not spending, and that is a decision made here, so nothing automatic undoes it.
      isTransfer: true,
      transferManual: true,
      paysCardId: card.id,
      paysStatement: key,
      notes: null,
      createdAt: Date.now(),
      ...fromMessage,
    };
    await put('transactions', row);
  }
  const fresh = (await getAll('accounts')).find((a) => a.id === card.id) || card;
  await put('accounts', { ...fresh, statementDuePaid: true });
  return row;
}

// Paid from another account than first chosen: the one payment moves, nothing is added.
export async function moveBillPayment(row, sourceId) {
  if (!row || !sourceId || row.accountId === sourceId) return row;
  const moved = { ...row, accountId: sourceId };
  await put('transactions', moved);
  return moved;
}

// Mark unpaid takes back what Mark paid did: the payment recorded for it goes too, or the account would stay short of money that
// never left it.
export async function markBillUnpaid(card) {
  const transactions = await getAll('transactions');
  for (const t of billPayments(card, transactions)) await remove('transactions', t.id);
  const fresh = (await getAll('accounts')).find((a) => a.id === card.id) || card;
  await put('accounts', { ...fresh, statementDuePaid: false });
}
