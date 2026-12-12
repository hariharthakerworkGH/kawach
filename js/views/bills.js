import { getAll, put, remove, newId } from '../db.js';
import { formatRupees, formatDateNice } from '../format.js';
import { mixOn } from '../mix.js';
import { isoLocal } from '../frequency.js';
import { isFixed } from '../commitments.js';
import { activeSpace, commitmentInSpace } from '../business.js';
import { categoryStyle } from '../category-style.js';
import { az } from '../list-order.js';
import { redraw } from '../redraw.js';
import { askConfirm } from '../dialog.js';
import { showToast } from '../toast.js';
import { escapeHtml, escapeAttr, sectionHead } from '../ui.js';
import { isOneTime, buildBill, markBillPaid, billState, settleBills } from '../bills.js';

// One-time bills (5.85): a payment due on one date that does not repeat. See js/bills.js. A bill is held out of Left to spend in the
// month it is due and nothing is held in the others; a payment found for it ends it. Everything stays on the phone.

let mode = 'list';
let editId = null;
let host = null;

const todayIso = () => isoLocal(new Date());
const selected = (a, b) => (a === b ? 'selected' : '');
const rupeesText = (paise) => (paise ? (paise / 100).toFixed(2).replace(/\.00$/, '') : '');

function rowHtml(r, today) {
  const { icon: mark, color } = categoryStyle(r.label);
  const s = billState(r, today);
  return `<button type="button" class="k-row bill-row" data-id="${r.id}">
    <span class="k-icon" style="--k-tint:${color}">${mark}</span>
    <span class="k-row__body"><span class="k-row__title">${escapeHtml(r.label)}</span><span class="k-row__meta bill-meta is-${s.tone}">${escapeHtml(s.text)}</span></span>
    <span class="k-row__value">${formatRupees(r.amount)}</span>
  </button>`;
}

function listHtml(open, paid, today) {
  const intro = `<p class="muted-note">A payment that is due once: a school fee, a repair, a trip balance, a supplier's invoice. Add it with its date. It is held out of Left to spend in the month it is due, and you are reminded before.</p>`;
  if (!open.length && !paid.length) return `${intro}<button type="button" class="btn-primary" id="bill-add">Add a bill</button>`;
  const owed = open.reduce((t, r) => t + r.amount, 0);
  return `${
    open.length
      ? `<div class="totals-card bill-list">
      <div class="k-row bill-total"><span class="k-row__body"><span class="k-row__title">${open.length} to pay</span></span><span class="k-row__value">${formatRupees(owed)}</span></div>
      ${open.map((r) => rowHtml(r, today)).join('')}
    </div>`
      : intro
  }
    <button type="button" class="btn-primary" id="bill-add">Add a bill</button>
    ${
      paid.length
        ? `<details class="section-fold bill-paid"><summary>Paid (${paid.length})</summary><div class="totals-card">${paid.map((r) => rowHtml(r, today)).join('')}</div></details>`
        : ''
    }`;
}

/* 9.0 Mix (the owner's O1 on page 9.13): what is still to pay in the dark top with the next one, each bill a row with Paid beside it
 * (the same question as the form's Mark as paid), then Add a bill. A row opens its form, as before. */
function mixList(open, paid, today) {
  const add = '<button type="button" class="mx-step mxq-fill mxq-wide" id="bill-add">Add a bill</button><p class="mxq-sm">A fee, a repair, a trip balance: anything due once.</p>';
  const row = (r, done) => {
    const s = billState(r, today);
    return `<li class="bill-row${done ? ' done' : ''}" role="button" tabindex="0" data-id="${r.id}"><span class="mx-lnm">${escapeHtml(r.label)}<small${s.tone === 'bad' || s.tone === 'warn' ? ' class="mxq-warn"' : ''}>${escapeHtml(s.text)}</small></span><span class="mx-num">${formatRupees(r.amount)}</span>${done ? '<span></span>' : `<button type="button" class="mx-paid" data-paid="${r.id}" aria-label="Mark ${escapeAttr(r.label)} as paid">Paid</button>`}</li>`;
  };
  if (!open.length && !paid.length) return `<div class="mxq bills-mx"><p class="mxq-sm">A school fee, a repair, a trip balance, a supplier's invoice: add it with its date. It is held out of Left to spend in its month, and you are reminded before.</p>${add}</div>`;
  const owed = open.reduce((t, r) => t + r.amount, 0);
  return `<div class="mxq bills-mx">
    ${open.length ? `<div class="mx-hero"><small>${open.length} ${open.length === 1 ? 'bill' : 'bills'} to pay</small><span class="mx-hf mx-num">${formatRupees(owed)}</span><p>Next: ${escapeHtml(open[0].label)}, ${formatDateNice(open[0].once.dueOn)}</p></div>
    <h4 class="mx-sh">To pay<small>held out of Left to spend in its month</small></h4><ul class="mx-fz">${open.map((r) => row(r)).join('')}</ul>` : '<p class="mxq-sm">Nothing due once.</p>'}
    ${add}
    ${paid.length ? `<details class="mx-drop"><summary><span>Paid · ${paid.length}</span><span class="mx-dfig"><i class="mx-ar" aria-hidden="true"></i></span></summary><div class="mx-dbody"><ul class="mx-fz">${paid.map((r) => row(r, true)).join('')}</ul></div></details>` : ''}
  </div>`;
}

function formHtml(item, accounts) {
  const o = item && item.once;
  return `${sectionHead(item ? 'Edit bill' : 'Add a bill')}
    <form class="bill-form" autocomplete="off">
      <label class="field"><span>What it is for</span>
        <input type="text" class="bf-label" placeholder="School admission" value="${escapeAttr((item && item.label) || '')}" required>
      </label>
      <label class="field"><span>Amount</span>
        <input type="number" class="bf-amount" inputmode="decimal" step="0.01" min="0.01" placeholder="12000" value="${rupeesText(item && item.amount)}" required>
      </label>
      <label class="field"><span>Due on</span>
        <input type="date" class="bf-due" value="${escapeAttr((o && o.dueOn) || '')}" required>
      </label>
      <label class="field"><span>Paid from</span>
        <select class="bf-account"><option value="">Any bank account</option>
          <option value="cash" ${selected('cash', item && item.accountId)}>Cash (from your ATM money)</option>
          ${az(accounts).filter((a) => a.type === 'bank' || a.type === 'card').map((a) => `<option value="${a.id}" ${selected(a.id, item && item.accountId)}>${escapeHtml(a.label)}</option>`).join('')}
        </select>
      </label>
      <label class="field"><span>Its line on the bank statement contains <span class="muted">(optional, so the payment is found by itself)</span></span>
        <input type="text" class="bf-match" spellcheck="false" placeholder="SCHOOL" value="${escapeAttr((item && item.matchText) || '')}">
      </label>
      <button type="submit" class="btn-primary">${item ? 'Save' : 'Add'}</button>
      ${item && !o.paidOn ? '<button type="button" class="btn-secondary btn-block bf-paid" style="margin-top:var(--space-xs)">Mark as paid</button>' : ''}
      <button type="button" class="btn-tiny bf-cancel btn-block" style="margin-top:var(--space-xs)">Cancel</button>
      ${item ? '<button type="button" class="btn-tiny bf-remove btn-block" style="margin-top:var(--space-xs);color:var(--out)">Remove this bill</button>' : ''}
    </form>`;
}

const again = (container) => redraw(container, () => render(container));

// `params` is an object when the screen is opened (a tap, the back arrow) and undefined when it redraws itself, which must keep what is open.
export async function render(container, params) {
  host = container;
  if (params) {
    editId = params.open || null;
    mode = params.open || params.add ? 'form' : 'list';
  }
  await settleBills();
  const [recurring, accounts, space] = await Promise.all([getAll('recurring'), getAll('accounts'), activeSpace()]);
  const today = todayIso();
  const inLane = commitmentInSpace(space);
  const all = recurring.filter((r) => isOneTime(r) && isFixed(r) && r.active !== false && inLane(r));
  const open = all.filter((r) => !r.once.paidOn).sort((a, b) => (a.once.dueOn < b.once.dueOn ? -1 : 1));
  const paid = all.filter((r) => r.once.paidOn).sort((a, b) => (a.once.paidOn < b.once.paidOn ? 1 : -1)).slice(0, 12);
  const item = editId ? all.find((r) => r.id === editId) : null;
  if (mode === 'form' && editId && !item) {
    mode = 'list';
    editId = null;
  }
  container.innerHTML = `<div class="bills">${mode === 'form' ? formHtml(item, accounts) : mixOn() ? mixList(open, paid, today) : listHtml(open, paid, today)}</div>`;

  container.querySelector('#bill-add')?.addEventListener('click', () => {
    editId = null;
    mode = 'form';
    again(container);
  });
  container.querySelectorAll('.bill-row').forEach((btn) => {
    const edit = () => {
      editId = btn.dataset.id;
      mode = 'form';
      again(container);
    };
    btn.addEventListener('click', (e) => {
      if (e.target.closest('[data-paid]')) return;
      edit();
    });
    if (btn.tagName === 'LI')
      btn.addEventListener('keydown', (e) => {
        if (e.target === btn && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          edit();
        }
      });
  });
  // Mix: Paid on the row asks the same question as the form's "Mark as paid"
  container.querySelectorAll('[data-paid]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const bill = all.find((r) => r.id === btn.dataset.paid);
      if (!bill) return;
      const ok = await askConfirm({
        title: 'Paid?',
        message: `${bill.label}: ${formatRupees(bill.amount)}. It stops being held out of Left to spend after this month. If the payment is not in Kawach yet, add it from Add so your balance moves.`,
        confirmLabel: 'Yes, paid',
      });
      if (!ok) return;
      await put('recurring', markBillPaid(bill, todayIso()));
      showToast('Marked as paid');
      again(container);
    })
  );
  const form = container.querySelector('.bill-form');
  if (!form) return;
  const q = (s) => form.querySelector(s);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rec = buildBill({
      existing: item,
      id: `fixed-${newId()}`,
      space: space === 'home' ? null : space,
      fields: { label: q('.bf-label').value, amount: q('.bf-amount').value, dueOn: q('.bf-due').value, accountId: q('.bf-account').value, matchText: q('.bf-match').value },
    });
    if (!rec) {
      showToast('Add what it is for, the amount and the date');
      return;
    }
    await put('recurring', item ? rec : { ...rec, addedVia: 'bills', addedAt: new Date().toISOString() });
    editId = null;
    mode = 'list';
    again(container);
  });
  q('.bf-cancel').addEventListener('click', () => {
    editId = null;
    mode = 'list';
    again(container);
  });
  q('.bf-paid')?.addEventListener('click', async () => {
    const ok = await askConfirm({
      title: 'Paid?',
      message: `${item.label}: ${formatRupees(item.amount)}. It stops being held out of Left to spend after this month. If the payment is not in Kawach yet, add it from Add so your balance moves.`,
      confirmLabel: 'Yes, paid',
    });
    if (!ok) return;
    await put('recurring', markBillPaid(item, todayIso()));
    showToast('Marked as paid');
    editId = null;
    mode = 'list';
    again(container);
  });
  q('.bf-remove')?.addEventListener('click', async () => {
    const ok = await askConfirm({ title: 'Remove this bill?', message: `"${item.label}" is taken off your plan. A payment already saved is not touched.`, confirmLabel: 'Remove', danger: true });
    if (!ok) return;
    await remove('recurring', item.id);
    editId = null;
    mode = 'list';
    again(container);
  });
}

// Back closes the form before it leaves the screen (app.js asks).
export function onBack() {
  if (mode === 'list') return false;
  mode = 'list';
  editId = null;
  if (host) again(host);
  return true;
}
