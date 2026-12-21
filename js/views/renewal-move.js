// "Move it": a small sheet that writes one move of renewal money from a bank account you spend from into the account it is kept in (8.6).
// It uses the same sheet look as Plan's add sheet. A move is two ends and both are written (js/move-money.js: the kept account shows the money
// arriving, and a later statement row for the same money is recognised as the same, never counted twice). It says it is for the yearly costs
// (9.3), whose share the budget holds back already, so only what goes beyond that share comes off Left to spend (js/put-away.js).
import { newId } from '../db.js';
import { holdFocus } from '../overlay.js';
import { dragToClose } from '../sheet-drag.js';
import { showToast } from '../toast.js';
import { escapeHtml } from '../ui.js';
import { formatRupees } from '../format.js';
import { paiseFrom } from '../records.js';
import { spendsFrom } from '../transfers.js';
import { setMove } from '../move-money.js';
import { az } from '../list-order.js';

export function openMoveSheet({ accounts, toId, amount, today, done }) {
  const to = accounts.find((a) => a.id === toId);
  const froms = az(accounts.filter((a) => spendsFrom(a) && a.id !== toId), 'label');
  if (!to || !froms.length) {
    showToast('Add the bank account the money leaves from first');
    return;
  }
  // The sheet look in css/ledger.css and v8.css hangs on the id #plan-add-sheet (58 rules), so this sheet takes that id and says what it is in its
  // class. The two are never open together: each removes the other first.
  document.querySelector('#plan-add-sheet')?.remove();
  const wrap = document.createElement('div');
  wrap.id = 'plan-add-sheet';
  wrap.className = 'k rm-sheet';
  wrap.innerHTML = `<div class="ps-back" data-close></div>
    <form class="ps-sheet" role="dialog" aria-modal="true" aria-label="Move renewal money" tabindex="-1" novalidate>
      <div class="k-sheet__grip ps-grip"></div>
      <div class="ps-top"><span></span><div class="ps-mid"><span class="ps-count">Move renewal money</span></div><button type="button" class="ps-x" data-close>Close</button></div>
      <section class="ps-step">
        <h3>To ${escapeHtml(to.label)}<small>Write the move here after you have made it in your bank app, so both accounts show it.</small></h3>
        <label class="ps-field"><span class="vh">Moved from</span><select class="rm-from" aria-label="Moved from">${az(froms, 'label').map((a) => `<option value="${a.id}">${escapeHtml(a.label)}</option>`).join('')}</select></label>
        <label class="ps-field big"><span class="cur" aria-hidden="true">₹</span><span class="vh">Amount</span><input type="number" class="rm-amount" inputmode="decimal" step="0.01" min="0.01" value="${amount > 0 ? (amount / 100).toFixed(2).replace(/\.00$/, '') : ''}" placeholder="0"></label>
        <label class="ps-field"><span>Date</span><input type="date" class="rm-date" value="${today}" max="${today}"></label>
      </section>
      <p class="ps-err" role="alert" hidden></p>
      <button type="submit" class="ps-go">Save the move</button>
    </form>`;
  document.body.append(wrap);
  const form = wrap.querySelector('form');
  const err = wrap.querySelector('.ps-err');
  const say = (t) => { err.textContent = t; err.hidden = !t; };
  let release = () => {};
  const close = () => {
    release();
    document.removeEventListener('keydown', onKey);
    wrap.remove();
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  let saving = false;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    // read everything before the first await: an event's fields are not trusted after one
    const fromId = form.querySelector('.rm-from').value;
    const paise = paiseFrom(form.querySelector('.rm-amount').value);
    const date = form.querySelector('.rm-date').value;
    if (!paise) return say(`Type an amount, like ${formatRupees(amount > 0 ? amount : 500000)}.`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) return say('Pick a day that has already come.');
    const from = froms.find((a) => a.id === fromId);
    if (!from) return say('Pick the account it left from.');
    saving = true;
    say('');
    try {
      const tx = {
        id: newId(),
        accountId: fromId,
        date,
        rawDescription: `Moved to ${to.label}`,
        amount: paise,
        direction: 'debit',
        categoryId: null,
        source: 'manual',
        importBatchId: null,
        isTransfer: true,
        transferManual: true,
        notes: 'Renewal money',
        createdAt: Date.now(),
        addedVia: 'renewal-move', // how it was made, so a report can say where a row came from
        addedAt: Date.now(),
      };
      await setMove(tx, { otherId: toId, putFor: 'policies' });
      close();
      showToast(`${formatRupees(paise)} moved to ${to.label}`);
      done?.();
    } catch {
      saving = false;
      say('It could not be saved. Try again.');
    }
  });
  dragToClose(form, close, wrap.querySelector('.ps-back'));
  release = holdFocus(wrap, { initial: matchMedia('(pointer: fine)').matches ? form.querySelector('.rm-amount') : form });
}
