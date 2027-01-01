// What a payment, or money moved, was for: the app's own lists instead of the phone's full-screen one.
//
//   openCostList    a payment's cost, in Add, on Bank alerts and in History (9.5, the owner's 9.21 picks L2 and F1): search, the costs used most
//                   first, each with what is left of it after this payment; bills already paid and yearly costs wait behind one row.
//   openCostSheet   what money moved was for (9.3 P1): the policies together, savings, goals, then the costs.
//
// A choice is one word: '' (the app works it out), 'policies', 'policies:<id>', 'savings', 'goal:<id>' or 'cost:<id>'.
import { openSheet } from '../mix-sheet.js';
import { renews, nextRenewal } from '../calendar.js';
import { isSetAside, commitmentFor, NO_COST } from '../commitments.js';
import { frequencyOf, toMonthly, isoLocal, addDays } from '../frequency.js';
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
const monthly = (c) => (frequencyOf(c) === 'monthly' ? c.amount : toMonthly(c.amount, frequencyOf(c)));

// A tap, Enter or Space on a row picks it.
function wirePick(box, close) {
  box.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-v]');
    if (li) close(li.dataset.v);
  });
  box.addEventListener('keydown', (e) => {
    const li = e.target.closest('li[data-v]');
    if (li && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      close(li.dataset.v);
    }
  });
}

/* ---- a payment's cost -------------------------------------------------- */

const USED_DAYS = 90; // how far back "most used" looks
const SEARCH_FROM = 9; // fewer costs than this are all on screen at once: nothing to search
const TICK = '<svg class="cl-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/* The costs in the order the list shows them, each with its figure. Pure, so it is tested without a screen (tests/unit.test.js `costlist:`).
 *   tracker   computeFreeToSpend().tracker, or null when the figures could not be worked out
 *   payment   { id, amount, date, counts }: `id` when it is saved already (its cost holds it, so it is not taken off twice);
 *             `counts` false when it takes nothing from a cost this month (a work cost, money for next month) */
export function costRows({ commitments, transactions = [], accounts = [], tracker = null, payment = {}, today = isoLocal(new Date()) }) {
  const since = addDays(today, -USED_DAYS);
  const uses = new Map();
  for (const t of transactions) {
    if (t.direction !== 'debit' || !t.date || t.date < since) continue;
    const c = commitmentFor(t, commitments, accounts);
    if (c) uses.set(c.id, (uses.get(c.id) || 0) + 1);
  }
  const all = tracker || [];
  // A payment saved already may count for less than its amount (split with a friend): the figure its own cost holds is the one to move.
  const held = payment.id ? all.flatMap((t) => t.matches || []).find((m) => m.id === payment.id) : null;
  const amount = held ? held.amount : payment.amount || 0;
  const row = (c) => {
    const t = all.find((x) => x.id === c.id);
    const base = { id: c.id, label: c.label, uses: uses.get(c.id) || 0 };
    if (renews(c)) {
      const due = nextRenewal(c, today);
      return { ...base, group: 'yearly', end: due ? `due ${month(due)}` : 'each year' };
    }
    if (t && t.skipped) return { ...base, group: 'skipped', end: 'skipped' };
    if (isSetAside(c)) {
      if (!t) return { ...base, group: 'aside', end: `${formatRupees(monthly(c))} planned` };
      // What there is to use this period, less what is used; below zero it comes off Left to spend.
      const left = (t.room ?? t.amount) - t.used;
      // Paid before this cost's own month or cycle began, or in a month to come: it takes nothing from what is left now.
      const inPeriod = !payment.date || ((!t.periodStart || payment.date >= t.periodStart) && payment.date.slice(0, 7) <= today.slice(0, 7));
      const after = amount > 0 && payment.counts !== false && inPeriod;
      const own = held && (t.matches || []).some((m) => m.id === payment.id);
      return { ...base, group: 'aside', after, value: after && !own ? left - amount : left };
    }
    if (!t) return { ...base, group: 'due', end: `${formatRupees(monthly(c))} planned` };
    if (t.marked || t.status === 'paid' || t.left <= 0) return { ...base, group: 'paid', end: formatRupees(t.used || t.amount) };
    return { ...base, group: 'due', end: `${formatRupees(t.left)} to pay` };
  };
  const rows = commitments.map(row);
  const of = (g) => az(rows.filter((r) => r.group === g));
  const aside = of('aside').sort((a, b) => b.uses - a.uses); // sort keeps A to Z between equals
  return { aside, due: of('due'), paid: of('paid'), yearly: of('yearly'), skipped: of('skipped'), used: aside.some((r) => r.uses), after: aside.some((r) => r.after) };
}

/* Opens the list for one payment. Resolves with a commitment's id, '' for "App decides", or null when it is closed without a choice.
 *   figures   a promise of computeFreeToSpend(), or null; value: the id chosen now
 *   none      the second row says "No cost" and gives NO_COST: the small window on Summary shows what a payment counts in, not who chose it
 *   together  one row for every policy at once (9.8.1). It gives TOGETHER, and the caller saves the payment as money moved for them all:
 *             no one policy can hold it, and what is put by for them is counted from moves (js/put-away.js) */
export const TOGETHER = 'policies';
export async function openCostList({ commitments, transactions, accounts, figures = null, value = '', payment = {}, none = false, together = false }) {
  const f = await Promise.resolve(figures).catch(() => null);
  const today = isoLocal(new Date());
  const rows = costRows({ commitments, transactions, accounts, tracker: f && f.tracker, payment, today });
  const costs = [...rows.aside, ...rows.due, ...rows.paid, ...rows.yearly, ...rows.skipped];
  const yearlyOnes = commitments.filter(renews);
  const all = together && yearlyOnes.length > 1 ? [{ id: TOGETHER, label: policiesWord(commitments), group: 'together', end: `${formatRupees(monthlySlice(yearlyOnes))} a month` }] : [];
  const every = [...costs, ...all];
  // `alone`: away from the line that says what the figures are, so the figure says it itself.
  const figure = (r, alone) => {
    if (r.end !== undefined) return r.group === 'paid' && alone ? 'paid' : esc(r.end);
    if (r.value < 0) return `<span class="cl-over">${formatRupees(-r.value)} over</span>`;
    if (!r.after && r.value === 0) return 'all used';
    return `${formatRupees(r.value)}${alone || r.after !== rows.after ? ' left' : ''}`;
  };
  const line = (r, alone = false) =>
    `<li role="radio" tabindex="0" aria-checked="false" data-v="${esc(r.id)}"><span class="mx-lnm">${esc(r.label)}</span><b class="cs-end mx-num" data-end>${figure(r, alone)}</b></li>`;
  const list = (html, cls = '') => (html ? `<ul class="mxq-list cs-list ${cls}">${html}</ul>` : '');
  const label = (a, b = '') => `<p class="cl-lab"><span>${a}</span><span>${b}</span></p>`;

  // The choice as it is now, ticked, on top; "App decides" is always the row under it.
  const now = every.find((r) => r.id === value) || null;
  const chosen = now
    ? `<li role="radio" tabindex="0" aria-checked="true" data-v="${esc(now.id)}"><span class="mx-lnm">${esc(now.label)}</span><span class="cl-now"><b class="cs-end mx-num" data-end>${figure(now, true)}</b>${TICK}</span></li>`
    : '';
  const app = `<li role="radio" tabindex="0" aria-checked="${!now}" data-v="${none ? NO_COST : ''}"><span class="mx-lnm">${none ? 'No cost' : 'App decides'}</span>${now ? '' : TICK}</li>`;

  const others = (g) => rows[g].filter((r) => r !== now);
  const [aside, due, paid, yearly, skipped] = ['aside', 'due', 'paid', 'yearly', 'skipped'].map(others);
  const amount = payment.amount || 0;
  const unit = rows.after ? `after ${formatRupees(amount)}` : f ? 'left now' : '';
  const more = paid.length + yearly.length + skipped.length;
  const whole = `${aside.length ? label(rows.used ? 'Most used' : 'Set aside', unit) : due.length ? label('To pay') : ''}
      ${list([...aside, ...due, ...all.filter((r) => r !== now)].map((r) => line(r)).join(''))}
      ${more
        ? `<details class="cl-more"><summary class="mxq-frow"><span class="mx-lnm">${more} more</span><i class="mxq-chev" aria-hidden="true"></i></summary>
        ${paid.length ? label(`Paid for ${month(today)}`) + list(paid.map((r) => line(r)).join('')) : ''}
        ${yearly.length ? label('Yearly') + list(yearly.map((r) => line(r)).join('')) : ''}
        ${skipped.length ? label('Skipped') + list(skipped.map((r) => line(r)).join('')) : ''}</details>`
        : ''}`;
  const search = costs.length >= SEARCH_FROM;
  const title = amount > 0 ? `Cost for ${formatRupees(amount)}` : 'Cost';
  return openSheet({
    title,
    headLabel: 'Close',
    body: `<div class="cs cl" role="radiogroup" aria-label="${esc(title)}">
      ${search ? `<input type="search" class="cl-find" placeholder="Search ${costs.length} costs" aria-label="Search ${costs.length} costs" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search">` : ''}
      ${list(chosen + app, 'cl-top')}
      <div class="cl-body">${whole}</div>
    </div>`,
    onOpen: (box, close) => {
      wirePick(box, close);
      const find = box.querySelector('.cl-find');
      const body = box.querySelector('.cl-body');
      const top = box.querySelector('.cl-top');
      find?.addEventListener('input', () => {
        const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
        // The sheet keeps its height, so the search box does not drop down the screen under your thumb as the rows go.
        if (!box.style.minHeight) box.style.minHeight = `${box.offsetHeight}px`;
        top.hidden = words.length > 0;
        if (!words.length) {
          body.innerHTML = whole;
          return;
        }
        const hits = every.filter((r) => words.every((w) => r.label.toLowerCase().includes(w)));
        body.innerHTML = hits.length ? list(hits.map((r) => line(r, true)).join('')) : `<p class="cl-none" role="status">No cost called "${esc(find.value.trim())}"</p>`;
      });
    },
  });
}

/* Puts a button that opens the list over a cost drop-down. The drop-down stays behind it: it is what the form reads and what a choice changes.
 *   ask   what openCostList needs, read when the button is pressed */
export function costBox(select, commitments, ask) {
  const field = select.closest('.field');
  if (!field || field.querySelector('.cs-open')) return;
  field.classList.add('cs-field');
  select.classList.add('k-vis-hidden');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'k-picker cs-open';
  button.setAttribute('aria-haspopup', 'dialog');
  button.innerHTML = '<span class="k-picker__name"></span>';
  select.before(button);
  const name = button.firstElementChild;
  const paint = () => {
    const c = commitments.find((r) => r.id === select.value);
    name.textContent = c ? c.label : 'App decides';
    name.classList.toggle('is-empty', !c);
  };
  select.addEventListener('change', paint);
  paint();
  wireCostButton(button, select, ask);
}

/* The button's tap: one list at a time, and the choice goes through the drop-down's own "change". `onTogether` from `ask`, when this payment
 * can be money moved for every policy, offers that row and is called when it is picked. */
export function wireCostButton(button, select, ask) {
  let busy = false;
  button.addEventListener('click', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    try {
      const { onTogether = null, ...asked } = await ask();
      const picked = await openCostList({ value: select.value, ...asked, together: Boolean(onTogether) });
      if (picked === TOGETHER && button.isConnected) return void (await onTogether());
      if (picked === null || !button.isConnected || picked === select.value) return;
      select.value = picked;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } finally {
      busy = false;
    }
  });
}

/* ---- what money moved was for ------------------------------------------ */

/* Opens the list. Resolves with the choice, or null when it is closed without one.
 *   figures   a promise of computeFreeToSpend(): what is left of each cost. The list opens at once and fills these in. */
export function openCostSheet({ commitments, goals = [], figures = null, value = '' }) {
  const title = 'What for';
  const today = isoLocal(new Date());
  const yearly = az(commitments.filter(renews));
  const rest = commitments.filter((c) => !renews(c));
  const row = (v, name, sub, end = '', extra = '') =>
    `<li role="radio" tabindex="0" aria-checked="${v === value}" data-v="${esc(v)}"${extra}><span class="mx-lnm">${esc(name)}<small data-sub>${sub}</small></span><b class="cs-end mx-num" data-end>${end}</b></li>`;
  const cost = (c) => row(`cost:${c.id}`, c.label, isSetAside(c) ? 'Set aside' : c.dayOfMonth ? `Due ${ordinal(c.dayOfMonth)}` : 'Each month', formatRupees(monthly(c)), ` data-cost="${esc(c.id)}"`);
  const group = (name, list) => (list.length ? `<p class="cs-grp">${name}</p><ul class="mxq-list cs-list">${list.join('')}</ul>` : '');
  const slice = monthlySlice(yearly);
  const word = policiesWord(commitments);
  const together = yearly.length
    ? `<ul class="mxq-list cs-list cs-top">${row('policies', word, yearly.length > 1 ? `${yearly.length} together · ${formatRupees(slice)} a month` : `${formatRupees(slice)} a month`, '', ' data-together')}</ul>`
    : '';
  // One of them alone: a move meant for it only.
  const oneWord = /polic/i.test(word) || yearly.every((c) => c.policy) ? 'policy' : 'yearly cost';
  const oneOpen = yearly.some((c) => `policies:${c.id}` === value);
  const alone = yearly.length > 1
    ? `<details class="cs-one"${oneOpen ? ' open' : ''}><summary class="mxq-frow"><span class="mx-lnm">One ${oneWord} only<small>${yearly.length} ${oneWord === 'policy' ? 'policies' : 'yearly costs'}</small></span><i class="mxq-chev" aria-hidden="true"></i></summary>
        <ul class="mxq-list cs-list">${yearly
          .map((c) => {
            const due = nextRenewal(c, today);
            return row(`policies:${c.id}`, c.label, due ? `Due ${formatDateNice(due)}` : 'Each year', formatRupees(c.amount));
          })
          .join('')}</ul></details>`
    : '';
  const saving = [row('savings', 'Savings', 'What you keep back each month', '', ' data-saving'), ...az(goals, 'name').map((g) => row(`goal:${g.id}`, g.name, 'Goal', formatRupees(g.target)))];
  const body = `<div class="cs" role="radiogroup" aria-label="${title}">
      ${together}
      ${group('Saving', saving)}
      ${group('To pay', az(rest.filter((c) => !isSetAside(c))).map(cost))}
      ${group('Set aside', az(rest.filter(isSetAside)).map(cost))}
      ${alone}
    </div>`;
  return openSheet({
    title,
    body,
    headLabel: 'Close',
    onOpen: (box, close) => {
      wirePick(box, close);
      if (value.includes(':')) box.querySelector('[aria-checked="true"]')?.scrollIntoView({ block: 'nearest' });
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
