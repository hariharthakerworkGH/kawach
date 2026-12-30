/* "Which work costs did this pay back?" (9.8): one floating window, opened wherever money in is said to pay back work costs:
 * Bank alerts, Add, History's edit and its press-and-hold menu, and Summary's "Yes". Until 9.8 only Add asked, so a payback
 * said anywhere else named nothing and the costs it paid stayed on "Coming back to you".
 *
 * The answer is saved on the payback as `settles` (js/reimbursable.js): the ids ticked, or [] for "None of these". */
import { unsettledCosts, isGot, sameDays, ROUNDED } from '../reimbursable.js';
import { homeRows } from '../business.js';
import { formatRupees, formatDateNice } from '../format.js';
import { escapeHtml } from '../ui.js';
import { openSheet } from '../mix-sheet.js';
import { displayName } from './transactions.js';

const sum = (costs) => costs.reduce((t, u) => t + u.amount, 0);

// What this payback can be for: every cost still owed without it, and without a "Got" tapped within days of it, which is likely this
// same money (ticked, that row goes into this one: foldTapped, js/import-safety.js).
const owedWithout = (payback, transactions, accounts) =>
  unsettledCosts(homeRows(transactions, accounts).filter((t) => t.id !== payback.id && !(payback.date && isGot(t) && sameDays(t, payback))));

// What is ticked before the person ticks anything: the one cost owed exactly this much, else every cost when they add up to it,
// else every cost handed in to the company when those do. Anything less sure is left to them.
export function guessCosts(costs, amount) {
  const near = (list) => list.length > 0 && Math.abs(sum(list) - amount) <= ROUNDED;
  const exact = costs.find((u) => u.amount === amount);
  const handedIn = costs.filter((u) => u.transaction.claimSubmitted === true);
  const list = exact ? [exact] : near(costs) ? costs : near(handedIn) ? handedIn : [];
  return list.map((u) => u.transaction.id);
}

export function matchedLine(costs, ids, amount) {
  const on = new Set(ids);
  const ticked = sum(costs.filter((u) => on.has(u.transaction.id)));
  return amount ? `${formatRupees(Math.min(ticked, amount))} of ${formatRupees(amount)} matched` : `${formatRupees(ticked)} ticked`;
}

const row = (u, on) => `<label class="add-pick__row"><input type="checkbox" value="${escapeHtml(u.transaction.id)}"${on ? ' checked' : ''}><span class="add-pick__n">${escapeHtml(displayName(u.transaction.rawDescription || u.transaction.description || ''))}<small>${formatDateNice(u.transaction.date)}${u.amount < u.transaction.amount ? ' · part paid' : ''}</small></span><b>${formatRupees(u.amount)}</b></label>`;

/* Resolves with the ids ticked, [] for "None of these", or null when it is closed with no answer (the caller then leaves the
 * payback unmarked). `undefined` when no work cost is waiting, so there was nothing to ask.
 * payback: { id?, amount, settles? }: its own ticks do not hide the costs it pays, so it can be opened again to change them. */
export async function askWhichCosts(payback, transactions, accounts) {
  const costs = owedWithout(payback, transactions, accounts);
  if (!costs.length) return undefined;
  const amount = payback.amount || 0;
  const on = new Set(payback.settles || guessCosts(costs, amount));
  return openSheet({
    title: 'Which work costs did this pay back?',
    sub: amount ? `${formatRupees(amount)} came in` : '',
    headLabel: 'Cancel',
    body: `<div class="pb-list">${costs.map((u) => row(u, on.has(u.transaction.id))).join('')}</div>
      <div class="pb-foot"><div class="pb-sum"><span aria-live="polite"></span>${costs.length > 1 ? '<button type="button" class="mxq-lnk pb-all"></button>' : ''}</div>
      <button type="button" class="mx-step mxq-fill mxq-wide pb-save">Save</button>
      <button type="button" class="mxq-lnk pb-none">None of these</button></div>`,
    onOpen: (box, close) => {
      const boxes = [...box.querySelectorAll('.pb-list input')];
      const ids = () => boxes.filter((b) => b.checked).map((b) => b.value);
      const all = box.querySelector('.pb-all');
      const paint = () => {
        box.querySelector('.pb-sum span').textContent = matchedLine(costs, ids(), amount);
        box.querySelector('.pb-save').disabled = ids().length === 0;
        if (all) all.textContent = boxes.every((b) => b.checked) ? 'Untick all' : 'Tick all';
      };
      box.addEventListener('change', paint);
      box.addEventListener('click', (e) => {
        if (e.target.closest('.pb-save')) close(ids());
        else if (e.target.closest('.pb-none')) close([]);
        else if (e.target.closest('.pb-all')) {
          const to = !boxes.every((b) => b.checked);
          boxes.forEach((b) => { b.checked = to; });
          paint();
        }
      });
      paint();
    },
  });
}

// The answer as a line on the form the payback is being filled in on: what was ticked, and a tap to change it. With no answer it is
// `unsaid`, or nothing.
export function saidLine(ids, payback, transactions, accounts, unsaid = '') {
  if (!ids) return unsaid ? `<button type="button" class="pb-said"><span>${unsaid}</span><i>Choose</i></button>` : '';
  const costs = owedWithout(payback, transactions, accounts);
  const what = ids.length ? `${ids.length} work cost${ids.length === 1 ? '' : 's'}<small>${matchedLine(costs, ids, payback.amount || 0)}</small>` : 'None of the listed work costs';
  return `<button type="button" class="pb-said"><span>${what}</span><i>Change</i></button>`;
}

// The answer put on a payback: marked, and naming what it paid. Changes `t` and returns it.
export function markPayback(t, ids) {
  t.isSettlement = true;
  if (ids) t.settles = ids;
  else delete t.settles;
  return t;
}
