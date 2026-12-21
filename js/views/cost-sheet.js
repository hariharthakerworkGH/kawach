// What a payment, or money moved, was for: the app's own short list instead of the phone's full-screen one (9.3, the owner's pick P1).
// The policies together first, then what must be paid, then what is set aside, each with what is left of it this month; one policy alone
// waits behind a row. Every group reads A to Z.
//
// A choice is one word: '' (the app works it out), 'policies', 'policies:<id>', 'savings', 'goal:<id>' or 'cost:<id>'.
import { openSheet } from '../mix-sheet.js';
import { renews, nextRenewal } from '../calendar.js';
import { isSetAside } from '../commitments.js';
import { frequencyOf, toMonthly, isoLocal } from '../frequency.js';
import { monthlySlice } from '../renewal-moves.js';
import { policiesWord } from '../put-away.js';
import { formatRupees, formatDateNice, ordinal } from '../format.js';
import { az } from '../list-order.js';
import { escapeHtml as esc } from '../ui.js';

/* The words for a choice, for the box that shows it. */
export function choiceWord(value, { commitments = [], goals = [] } = {}) {
  const [kind, ...rest] = String(value || '').split(':');
  const id = rest.join(':');
  if (kind === 'policies') return (id && commitments.find((c) => c.id === id)?.label) || policiesWord(commitments);
  if (kind === 'savings') return 'Savings';
  if (kind === 'goal') return goals.find((g) => g.id === id)?.name || 'A goal';
  if (kind === 'cost') return commitments.find((c) => c.id === id)?.label || 'A cost';
  return '';
}

/* A choice as the fields a move saves (js/put-away.js), and back again. */
export function choiceFields(value) {
  const [kind, ...rest] = String(value || '').split(':');
  const id = rest.join(':');
  if (kind === 'policies') return { putFor: 'policies', putItem: id || null };
  if (kind === 'savings') return { putFor: 'savings' };
  if (kind === 'goal') return { putFor: `goal:${id}` };
  if (kind === 'cost') return { putFor: 'cost', commitmentId: id };
  return {};
}
export function choiceOf(t) {
  if (!t || !t.putFor) return '';
  if (t.putFor === 'policies') return t.putItem ? `policies:${t.putItem}` : 'policies';
  if (t.putFor === 'cost') return `cost:${t.commitmentId || ''}`;
  return t.putFor;
}

const month = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-IN', { month: 'short' });

/* Opens the list. Resolves with the choice, or null when it is closed without one.
 *   move         the money was moved, so savings and goals are offered too
 *   policies     whether the policies together can be chosen (never for a payment from a card)
 *   figures      a promise of computeFreeToSpend(): what is left of each cost. The list opens at once and fills these in. */
export function openCostSheet({ commitments, goals = [], figures = null, value = '', move = false, policies = true, title = move ? 'What for' : 'Cost' }) {
  const today = isoLocal(new Date());
  const yearly = az(commitments.filter(renews));
  const rest = commitments.filter((c) => !renews(c));
  const [kind, picked] = [String(value).split(':')[0], String(value).split(':').slice(1).join(':')];
  const row = (v, name, sub, end = '', extra = '') =>
    `<li role="radio" tabindex="0" aria-checked="${v === value}" data-v="${esc(v)}"${extra}><span class="mx-lnm">${esc(name)}<small data-sub>${sub}</small></span><b class="cs-end mx-num" data-end>${end}</b></li>`;
  const cost = (c) => row(`cost:${c.id}`, c.label, isSetAside(c) ? 'Set aside' : c.dayOfMonth ? `Due ${ordinal(c.dayOfMonth)}` : 'Each month', formatRupees(frequencyOf(c) === 'monthly' ? c.amount : toMonthly(c.amount, frequencyOf(c))), ` data-cost="${esc(c.id)}"`);
  const group = (name, list) => (list.length ? `<p class="cs-grp">${name}</p><ul class="mxq-list cs-list">${list.join('')}</ul>` : '');
  const slice = monthlySlice(yearly);
  const word = policiesWord(commitments);
  const together = yearly.length && policies
    ? `<ul class="mxq-list cs-list cs-top">${row('policies', word, yearly.length > 1 ? `${yearly.length} together · ${formatRupees(slice)} a month` : `${formatRupees(slice)} a month`, '', ' data-together')}</ul>`
    : '';
  // One of them alone: a premium paid now, or a move meant for it only.
  const oneValue = (c) => (move ? `policies:${c.id}` : `cost:${c.id}`);
  const oneWord = /polic/i.test(word) || yearly.every((c) => c.policy) ? 'policy' : 'yearly cost';
  const oneOpen = yearly.some((c) => oneValue(c) === value);
  const alone = yearly.length > 1 || (yearly.length === 1 && !(move && policies))
    ? `<details class="cs-one"${oneOpen ? ' open' : ''}><summary class="mxq-frow"><span class="mx-lnm">One ${oneWord} only<small>${yearly.length} ${yearly.length === 1 ? oneWord : oneWord === 'policy' ? 'policies' : 'yearly costs'}</small></span><i class="mxq-chev" aria-hidden="true"></i></summary>
        <ul class="mxq-list cs-list">${yearly
          .map((c) => {
            const due = nextRenewal(c, today);
            return row(oneValue(c), c.label, due ? `Due ${formatDateNice(due)}` : 'Each year', formatRupees(c.amount));
          })
          .join('')}</ul></details>`
    : '';
  const saving = move ? [row('savings', 'Savings', 'What you keep back each month', '', ' data-saving'), ...az(goals, 'name').map((g) => row(`goal:${g.id}`, g.name, 'Goal', formatRupees(g.target)))] : [];
  const body = `<div class="cs" role="radiogroup" aria-label="${esc(title)}">
      ${together}
      ${group('Saving', saving)}
      ${group('To pay', az(rest.filter((c) => !isSetAside(c))).map(cost))}
      ${group('Set aside', az(rest.filter(isSetAside)).map(cost))}
      ${alone}
      ${move ? '' : `<ul class="mxq-list cs-list cs-app">${row('', 'App decides', 'From the name or the amount')}</ul>`}
    </div>`;
  return openSheet({
    title,
    body,
    headLabel: 'Close',
    onOpen: (box, close) => {
      const pick = (li) => close(li.dataset.v);
      box.addEventListener('click', (e) => {
        const li = e.target.closest('li[data-v]');
        if (li) pick(li);
      });
      box.addEventListener('keydown', (e) => {
        const li = e.target.closest('li[data-v]');
        if (li && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          pick(li);
        }
      });
      if (kind === 'cost' || picked) box.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' });
      Promise.resolve(figures)
        .then((f) => {
          if (!f || !box.isConnected) return;
          for (const li of box.querySelectorAll('li[data-cost]')) {
            const t = (f.tracker || []).find((x) => x.id === li.dataset.cost);
            if (!t) continue;
            const sub = li.querySelector('[data-sub]');
            if (t.setAside) sub.textContent = t.left > 0 ? `${formatRupees(t.left)} left` : 'All used';
            else if (t.status === 'paid' || t.status === 'over') sub.textContent = `Paid for ${month(today)}`;
            else if (t.status === 'part') sub.textContent = `${formatRupees(t.left)} left`;
          }
          const p = f.putAway && f.putAway.policies;
          const top = box.querySelector('li[data-together] [data-end]');
          if (p && top) top.textContent = p.extra > 0 ? `${formatRupees(p.extra)} extra` : p.left > 0 ? `${formatRupees(p.left)} left` : 'Done';
          const s = f.putAway && f.putAway.saved;
          const save = box.querySelector('li[data-saving]');
          if (s && s.held > 0 && save) save.querySelector('[data-end]').textContent = s.left > 0 ? `${formatRupees(s.left)} left` : 'Done';
        })
        .catch(() => {});
    },
  });
}
