import { getAll, put, newId } from '../db.js';
import { az, sortAccounts } from '../list-order.js';
import { isLiveCommitment } from '../commitments.js';
import { isBusinessCategory, isBusinessAccount, activeSpace, accountInSpace } from '../business.js';
import { isIncomeCategory } from '../merchant-rules.js';
import { formatRupees } from '../format.js';
import { isoLocal, clockOf } from '../frequency.js';
import { MAX_PAISE, paiseFrom } from '../records.js';
import { escapeHtml, invalidField, markFresh } from '../ui.js';
import { CASH_ACCOUNT_ID } from '../config.js';
import { sayAdded } from '../mix-money.js';

// Add several (9.2, the owner's W1 P1 on mockups/9.18-add-several): a handful of spends typed at once, one row each - amount, where,
// a category drop-down - with the account and day set once on top. A row's cost (Rent, Groceries) waits behind a tap on the row.
// Nothing is saved until "Save all"; a row left empty is left out. Then Summary says "Added 3 · ₹435" (js/app.js hv-added,
// js/mix-money.js sayAdded). Each row is saved as Add saves one payment (js/views/add.js onSubmit): the same fields, and the same
// name when no shop is typed (9.17 M1: the cost's, else the category's).

const ROWS = 3;

export async function render(container, params = {}) {
  const [categories, allAccounts, recurring, space] = await Promise.all([getAll('categories'), getAll('accounts'), getAll('recurring'), activeSpace()]);
  // As Add's account list: the lane on screen, and never a loan, the provident fund or a deposit linked to a bank account
  const accounts = allAccounts.filter(accountInSpace(space)).filter((a) => ['bank', 'card', 'cash', 'savings'].includes(a.type) && !a.depositOf);
  const today = isoLocal(new Date());
  // The same first account as Add: the cash pocket, else the first bank you spend from, else a card.
  const spendable = (a) => a.type === 'bank' && a.spending !== false;
  const firstId = accounts.some((a) => a.id === CASH_ACCOUNT_ID)
    ? CASH_ACCOUNT_ID
    : (sortAccounts(accounts).find(spendable) || sortAccounts(accounts).find((a) => ['card', 'cash'].includes(a.type)) || accounts[0] || {}).id;
  const costs = az(recurring.filter((r) => isLiveCommitment(r)));

  container.innerHTML = `<div class="mxq sv">
    <div class="sv-top">
      <label class="sv-tf"><span class="mxq-lab">Spent from</span><select id="sv-account" class="mxq-sel">${az(accounts)
        .map((a) => `<option value="${a.id}"${a.id === firstId ? ' selected' : ''}>${escapeHtml(a.label)}</option>`)
        .join('')}</select></label>
      <label class="sv-tf"><span class="mxq-lab">Day</span><input id="sv-date" class="mxq-in" type="date" value="${today}" max="${today}"></label>
    </div>
    <p class="mxq-sm sv-tip">Tap a row for its cost. Nothing is saved until Save all.</p>
    <ul class="mxq-list sv-list"></ul>
    <button type="button" class="mx-step mxq-wide sv-addrow" id="sv-addrow">+ Another</button>
    <p class="sv-tot"><span class="sv-n">No payments yet</span><b class="mx-num sv-sum"></b></p>
    <button type="button" class="mx-step mxq-fill mxq-wide sv-save" id="sv-save" disabled>Save all</button>
  </div>`;
  const root = container.querySelector('.sv');
  const list = root.querySelector('.sv-list');
  const accountSel = root.querySelector('#sv-account');
  const dateIn = root.querySelector('#sv-date');
  const saveBtn = root.querySelector('#sv-save');
  const business = () => isBusinessAccount(allAccounts.find((a) => a.id === accountSel.value));
  // A spend never takes Income; a business account takes business categories, a home one home categories (as Add).
  const catOptions = () => `<option value="">Category</option>${az(categories.filter((c) => !isIncomeCategory(c) && isBusinessCategory(c) === business()), 'name')
    .map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`)
    .join('')}`;
  const costOptions = `<option value="">No cost</option>${costs.map((r) => `<option value="${r.id}">${escapeHtml(r.label)}</option>`).join('')}`;
  let n = 0;
  const addRow = (amount = '') => {
    n += 1;
    const li = document.createElement('li');
    li.className = 'sv-row';
    li.innerHTML = `<input class="mxq-in sv-amt" type="text" inputmode="decimal" autocomplete="off" placeholder="₹" aria-label="Amount, payment ${n}" value="${escapeHtml(amount)}">
      <input class="mxq-in sv-where" type="text" autocomplete="off" maxlength="80" placeholder="Where" aria-label="Where, payment ${n}">
      <select class="mxq-sel sv-cat" aria-label="Category, payment ${n}">${catOptions()}</select>
      <label class="sv-costl" hidden><span class="mxq-lab">Cost it pays</span><select class="mxq-sel sv-cost" aria-label="Cost, payment ${n}">${costOptions}</select></label>`;
    list.append(li);
    return li;
  };
  for (let i = 0; i < ROWS; i++) addRow(i === 0 && params.amount > 0 ? String(params.amount / 100) : '');

  // What a row says now: left out (nothing in it), or a payment whose amount is null when it is not one.
  const read = (li) => {
    const typed = li.querySelector('.sv-amt').value.trim();
    const where = li.querySelector('.sv-where').value.trim();
    const cat = li.querySelector('.sv-cat').value;
    const cost = business() ? '' : li.querySelector('.sv-cost').value;
    if (!typed && !where && !cat && !cost) return { empty: true };
    return { amount: paiseFrom(typed), typed, where, cat, cost };
  };
  const tally = () => {
    const rows = [...list.children].map(read).filter((r) => !r.empty && r.amount);
    const total = rows.reduce((t, r) => t + r.amount, 0);
    root.querySelector('.sv-n').textContent = rows.length ? `${rows.length} payment${rows.length === 1 ? '' : 's'}` : 'No payments yet';
    root.querySelector('.sv-sum').textContent = rows.length ? formatRupees(total) : '';
    saveBtn.disabled = !rows.length;
    saveBtn.textContent = rows.length ? `Save all ${rows.length} · ${formatRupees(total)}` : 'Save all';
  };
  // A business account: no costs (they are the house's) and its own categories; a choice that no longer fits is cleared.
  const fit = () => {
    const html = catOptions();
    list.querySelectorAll('.sv-row').forEach((li) => {
      const sel = li.querySelector('.sv-cat');
      const was = sel.value;
      sel.innerHTML = html;
      sel.value = [...sel.options].some((o) => o.value === was) ? was : '';
      if (business()) {
        li.querySelector('.sv-costl').hidden = true;
        li.querySelector('.sv-cost').value = '';
      } else if (li.classList.contains('is-open')) li.querySelector('.sv-costl').hidden = !costs.length;
    });
    tally();
  };

  // A tap on a row opens its cost line under it, and it stays open.
  root.addEventListener('focusin', (e) => {
    const li = e.target.closest('.sv-row');
    if (!li || li.classList.contains('is-open')) return;
    li.classList.add('is-open');
    li.querySelector('.sv-costl').hidden = business() || !costs.length;
  });
  root.addEventListener('input', (e) => {
    if (e.target.matches('.sv-amt')) {
      e.target.classList.remove('is-invalid');
      e.target.removeAttribute('aria-invalid');
      e.target.parentElement.querySelector(':scope > .field-error')?.remove();
    }
    tally();
  });
  root.addEventListener('change', (e) => {
    const li = e.target.closest('.sv-row');
    if (e.target.matches('.sv-cat') && li) li.dataset.catByHand = e.target.value ? '1' : '';
    // A cost chosen fills its category unless one was chosen by hand (as Add; 9.17: else the category of the same name).
    if (e.target.matches('.sv-cost') && li && !li.dataset.catByHand) {
      const c = costs.find((r) => r.id === e.target.value);
      const named = String((c && c.label) || '').trim().toLowerCase();
      const catId = c && (c.categoryId || (categories.find((x) => String(x.name || '').trim().toLowerCase() === named) || {}).id);
      const sel = li.querySelector('.sv-cat');
      if (catId && [...sel.options].some((o) => o.value === catId)) sel.value = catId;
    }
    if (e.target === accountSel) fit();
    tally();
  });
  root.querySelector('#sv-addrow').addEventListener('click', () => {
    addRow().querySelector('.sv-amt').focus();
  });

  // One save at a time: a second tap while the first is writing would save every row twice.
  let saving = false;
  saveBtn.addEventListener('click', async () => {
    if (saving) return;
    const rows = [];
    for (const li of list.children) {
      const r = read(li);
      if (r.empty) continue;
      if (!r.amount) {
        const box = li.querySelector('.sv-amt');
        invalidField(box, Math.round(parseFloat(r.typed) * 100) > MAX_PAISE ? 'That amount is too big' : 'Enter an amount');
        box.focus();
        return;
      }
      rows.push(r);
    }
    if (!rows.length) return;
    saving = true;
    saveBtn.disabled = true;
    try {
      const day = dateIn.value && dateIn.value <= today ? dateIn.value : today;
      const now = Date.now();
      let total = 0;
      for (const [i, r] of rows.entries()) {
        const cost = costs.find((c) => c.id === r.cost);
        const cat = categories.find((c) => c.id === r.cat);
        const t = {
          id: newId(),
          accountId: accountSel.value,
          date: day,
          rawDescription: r.where || (cost && cost.label) || (cat && cat.name) || 'Payment',
          amount: r.amount,
          direction: 'debit',
          categoryId: cat ? cat.id : null,
          source: 'manual',
          importBatchId: null,
          isTransfer: false,
          notes: null,
          // in the order typed: History lists same-day payments latest first by this
          createdAt: now + i,
        };
        if (cost) t.commitmentId = cost.id;
        if (day === today) t.time = clockOf();
        await put('transactions', t);
        markFresh(t.id);
        total += r.amount;
      }
      window.dispatchEvent(new Event('hv-saved'));
      await sayAdded(`Added ${rows.length} · ${formatRupees(total)}.`);
      window.dispatchEvent(new CustomEvent('hv-added', { detail: { from: 'several' } }));
    } finally {
      saving = false;
      // a save that failed part way leaves the button usable again (rows already written are in History)
      if (root.isConnected) tally();
    }
  });
  tally();
}
