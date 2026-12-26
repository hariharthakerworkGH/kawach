/* One payment's cost and category, in one small window (9.6, the owner's pick R1 on mockups/9.22-windows). Summary's Today and Yesterday
 * rows open it. It shows what the payment counts in, as History does (commitmentFor), and a change is saved as it is made. */

import { getAll, getSetting, put } from '../db.js';
import { openSheet, pickOne } from '../mix-sheet.js';
import { openCostList } from './cost-sheet.js';
import { moveContext } from './move-fields.js';
import { commitmentFor, tagCost, isLiveCommitment, NO_COST } from '../commitments.js';
import { isLoanAccount, loanCommitment } from '../loans.js';
import { categoriesFor } from '../business.js';
import { fitsDirection, learnFromAssignment } from '../merchant-rules.js';
import { displayName } from './transactions.js';
import { formatRupees, formatDateNice } from '../format.js';
import { isoLocal, addDays } from '../frequency.js';
import { az } from '../list-order.js';
import { isSplit } from '../splits.js';
import { escapeHtml as esc } from '../ui.js';

/* The costs a payment can count in: the live ones on Plan and each loan's own EMI (History's list, js/views/transactions.js towardsList). */
export const allCosts = (recurring, accounts) => [...recurring.filter((r) => isLiveCommitment(r)), ...accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean)];

/* What a payment counts in, in the words a row shows. `cost` and `category` are '' when there is none; `fixed` says the row has
 * something else to say instead of a cost (money to a person, a work cost). */
export function payWords(t, { costs, categories, accounts, people = [] }) {
  const cost = commitmentFor(t, costs, accounts);
  const person = t.personId ? people.find((p) => p.id === t.personId) : null;
  return {
    cost: cost ? cost.label || 'A commitment' : '',
    category: isSplit(t) ? `Split in ${t.splits.length}` : categories.find((c) => c.id === t.categoryId)?.name || '',
    fixed: t.personId ? (person ? `With ${person.name}` : 'With a person') : t.isReimbursable ? 'Work cost' : '',
  };
}

const dayWord = (date) => {
  const today = isoLocal(new Date());
  return date === today ? 'Today' : date === addDays(today, -1) ? 'Yesterday' : formatDateNice(date);
};

/* Resolves { changed, history }: whether anything was saved, and whether "Open in History" was pressed. */
export async function openPayWindow(id) {
  const [rows, categories, accounts, recurring, people] = await Promise.all([getAll('transactions'), getAll('categories'), getAll('accounts'), getAll('recurring'), getSetting('people', [])]);
  const t = rows.find((x) => x.id === id);
  if (!t) return { changed: false, history: false };
  const costs = allCosts(recurring, accounts);
  const account = accounts.find((a) => a.id === t.accountId);
  const words = () => payWords(t, { costs, categories, accounts, people });
  let changed = false;

  const field = (name, key) => `<div class="mxw-f"><span>${name}</span><button type="button" class="mxw-bx" data-k="${key}" aria-haspopup="dialog"><span></span></button></div>`;
  const said = (name, text) => `<div class="mxw-f"><span>${name}</span><span class="mxw-st">${esc(text)}</span></div>`;
  const w = words();
  const history = await openSheet({
    title: `${displayName(t.rawDescription)} · ${formatRupees(t.amount)}`,
    sub: [account ? account.label || account.name : '', dayWord(t.date)].filter(Boolean).join(' · '),
    headLabel: 'Close',
    body: `<div class="mxw-pay">${w.fixed ? said('Cost', w.fixed) : field('Cost', 'cost')}
      ${t.personId ? '' : isSplit(t) ? said('Category', w.category) : field('Category', 'category')}
      <p class="mxw-ok" role="status" hidden></p>
      <button type="button" class="mxw-hist">Open in History</button></div>`,
    onOpen: (box, close) => {
      const note = box.querySelector('.mxw-ok');
      const paint = () => {
        const now = words();
        for (const b of box.querySelectorAll('.mxw-bx')) {
          const text = b.dataset.k === 'cost' ? now.cost || 'No cost' : now.category || 'Choose';
          b.firstElementChild.textContent = text;
          b.setAttribute('aria-label', `${b.dataset.k === 'cost' ? 'Cost' : 'Category'}: ${text}`);
          b.classList.toggle('is-empty', !now[b.dataset.k]);
        }
      };
      const save = async (word) => {
        if (!t.createdAt && t.updatedAt) t.createdAt = t.updatedAt; // the time it was recorded, kept (transactions.js save)
        await put('transactions', t);
        changed = true;
        paint();
        note.textContent = word;
        note.hidden = false;
      };
      const ask = {
        async cost() {
          const now = commitmentFor(t, costs, accounts);
          const picked = await openCostList({
            commitments: costs, transactions: rows, accounts, none: true, value: now ? now.id : '',
            figures: (await moveContext()).figures(), // read afresh: this window saves as it goes
            payment: { id, amount: t.amount || 0, date: t.date, counts: !t.forNextMonth },
          });
          if (picked === null || picked === (now ? now.id : NO_COST)) return;
          tagCost(t, picked, costs, { categories, accounts });
          await save(picked === NO_COST ? 'Saved. Counted in no cost.' : `Saved. Now counted in ${costs.find((c) => c.id === picked)?.label || 'that cost'}.`);
        },
        async category() {
          const fits = az(categoriesFor(categories, account).filter((c) => c.id === t.categoryId || fitsDirection(c, t.direction)), 'name');
          const picked = await pickOne({ title: 'Category', rows: fits.map((c) => ({ value: c.id, label: c.name, on: c.id === t.categoryId })) });
          if (!picked || picked === t.categoryId) return;
          t.categoryId = picked;
          await save(`Saved. Category is ${categories.find((c) => c.id === picked).name}.`);
          await learnFromAssignment(t.rawDescription, picked, t.direction);
        },
      };
      let busy = false;
      box.addEventListener('click', async (e) => {
        if (e.target.closest('.mxw-hist')) return close(true);
        const b = e.target.closest('.mxw-bx');
        if (!b || busy) return;
        busy = true;
        try {
          await ask[b.dataset.k]();
        } finally {
          busy = false;
        }
      });
      paint();
    },
  });
  return { changed, history: history === true };
}
