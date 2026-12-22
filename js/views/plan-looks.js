/* Plan's top and its month, in each style other than Charts (5.14).
 *
 * As on Summary (summary-looks.js), a style changes how Plan looks, never
 * what it says. The top always gives the budget each month, what comes in,
 * and how that splits - must go out, can flex, free and saved - each as an
 * amount and a share, with the same one-line status. The month always gives
 * each must-go-out on its day, with its name, amount and whether it is paid,
 * still to pay or late, and today. Every figure comes from plan.js, which
 * worked it out for the Charts drawing; nothing is calculated again.
 */

import { formatRupees, ordinal } from '../format.js';
import { escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import { categoryStyle } from '../category-style.js';
import { lgIco, keptBack } from './summary-looks.js';
import { asShown, monthWord } from '../renewal-moves.js';
import { INSURANCE } from '../put-away.js';

// Where a set-aside stands, in one short line: on its row on Plan and at the top of its sheet.
// Set-aside money is spent in full, in part or not at all, and spending more is just spending: no "over", no red. What is not used
// stays set aside (the budget took the whole amount out at the start of the month); it is NOT handed back to Left, so never say it returns.
// An untracked set-aside has nothing matched to it, so "left" would be a guess; Summary says the same ("Not tracked").
export function asideText(t, money = formatRupees) {
  if (t.left < 0) return `${money(t.used)} used · ${t.nextMonth ? `${money(t.extra)} comes off ${monthWord(t.nextMonth)}` : `${money(-t.left)} more than planned`}`;
  if (t.status === 'untracked') return 'Not tracked';
  if (t.carried) return `${t.left > 0 ? `${money(t.left)} left · ` : t.used > 0 ? 'Used up · ' : ''}${money(t.carried)} went in ${monthWord(t.carriedFrom)}`;
  if (!(t.left > 0)) return 'Used up';
  return t.used > 0 ? `${money(t.left)} left` : `${money(t.left)} still set aside`;
}
// How much of its plan is gone: used, and what the last period took.
export const asideShare = (t) => (t.amount > 0 ? Math.max(0, Math.min(1, (t.used + (t.carried || 0)) / t.amount)) : 0);

const share = (v, of) => (of > 0 ? Math.max(0, Math.min(1, v / of)) : 0);

/* The four parts of what comes in, in the order every style shows them. */
export function planParts({ income, must, flex, budget, keep }) {
  return [
    { id: 'must', label: 'Must go out', amount: must },
    { id: 'flex', label: 'Can flex', amount: flex },
    { id: 'free', label: 'Free', amount: Math.max(0, budget || 0) },
    { id: 'saved', label: 'Kept', amount: keep || 0 }, // 7.20: "Saved" read like a savings plan; it is the amount kept in the bank
  ].map((p) => ({ ...p, share: share(p.amount, income) }));
}

export function planTop(f) {
  const parts = planParts(f);
  const bar = (cls) => `<div class="${cls}" role="img" aria-label="${parts.map((p) => `${p.label} ${formatRupees(p.amount)}`).join(', ')}">${parts
    .filter((p) => p.amount > 0)
    .map((p) => `<i class="is-${p.id}" style="flex:${p.amount}"></i>`)
    .join('')}</div>`;
  const amount = `<span class="${f.budget != null && f.budget < 0 ? 'is-negative' : ''}">${f.budget != null ? formatRupees(f.budget) : '-'}</span>`;
  return `<section class="pl-top pl-top--tactile">
      <div class="tl-top"><span class="tl-k">Budget each month</span><span class="tl-period">comes in ${formatRupees(f.income)}</span></div>
      <div class="tl-big">${amount}</div>
      ${bar('pl-seg')}
      <div class="pl-legend">${parts.filter((p) => p.amount > 0).map((p) => `<span><i class="is-${p.id}"></i>${p.label}<em><b>${formatRupees(p.amount)}</b></em></span>`).join('')}</div>
      <p class="tl-line">${escapeHtml(f.status)}</p>
    </section>`;
}

/* --- Haven (5.55): Plan's two lists as one -------------------------------------------------------------------
 * "This month" (what is left of each set-aside) and "Commitments" were two lists of the same things. Here they are one:
 * a box that says how the month stands (paid, to pay, kept aside; tap a figure to see only those), and under it every
 * commitment once. A bill says Paid, Due 21st or Late, and has a tick when it can be marked paid from here. A set-aside
 * says what is left and has a thin line for how much is used. Bills not yet paid come first, then the rest; inside each
 * group the order is the one chosen on the sort control (A to Z unless changed). Tapping a row opens what can be done with
 * it (mark paid, skip, see its payments, edit). `tracker` is free-to-spend.js's own list; nothing is calculated again.
 * Exported for a test. */
// A skipped set-aside has left 0 and nothing used, so as a "progress" row it read "Used up" with a full bar; it belongs with the skipped bills.
const isProgress = (t) => !t.skipped && (t.setAside || ['ok', 'heading-over', 'over'].includes(t.status));
const UNPAID = new Set(['late', 'due', 'part']);

/* One amount, one payment (8.7): every cost that comes once, twice or four times a year, in one row under "Set aside this month",
 * with the one move that puts all of them by. `premiums` is { items: those costs, move: what can be done about this month, open }.
 * `move` is null or { act: 'move'|'choose'|'tick'|'done', label, left, key }; nothing here counts any money again. */
function premiumGroup(members, { items, move, open }, rowOf, money, shown) {
  const mine = members.map((t) => items.find((i) => i.id === t.id));
  const insurance = mine.every((i) => i.policy || INSURANCE.test(i.label || ''));
  const name = insurance ? 'Insurance premiums' : 'Renewals';
  // The rows as shown (renewal-moves.js shownSlices), so what is opened adds up to the row above it.
  const sum = members.reduce((s, t) => s + shown(t), 0);
  const state = move?.act === 'done' ? 'moved this month' : move?.act === 'move' ? `${money(move.left)} to move` : move?.act === 'tick' ? `${money(sum)} to move` : `${money(sum)} a month`;
  const line = `${members.length} ${insurance ? 'policies' : 'costs'} · ${state}`;
  const action = !move ? '' : move.act === 'done'
    ? '<p class="hv-group__done">Moved this month</p>'
    : `<button type="button" class="hv-group__move" data-premiums="${move.act}"${move.key ? ` data-key="${move.key}"` : ''}>${escapeHtml(move.label)}</button>`;
  return `<div class="hv-group" data-kind="aside" data-premiums-group>
      <details class="hv-group__d"${open ? ' open' : ''}>
        <summary class="hv-bill__open lg-row two" aria-label="${escapeHtml(`${name}, ${money(sum)} set aside, ${line}. Tap to see them.`)}">${lgIco('Insurance')}<span class="nm"><span class="n">${name}</span><span class="m">${line}</span></span><span class="amt hv-amt">${money(sum)}</span></summary>
        <div class="hv-group__in">${members.map(rowOf).join('')}</div>
        ${action}
      </details>
    </div>`;
}

export function havenCommitments(tracker, { order = new Map(), dayOf = () => null, markable = () => false, note = () => '', editingId = null, form = () => '', premiums = null } = {}) {
  const at = (t) => (order.has(t.id) ? order.get(t.id) : 1e9);
  const byOrder = (a, b) => at(a) - at(b) || String(a.label).localeCompare(String(b.label), undefined, { sensitivity: 'base' });
  const rows = tracker.filter((t) => t.amount > 0 || t.skipped);
  const progress = rows.filter(isProgress).sort(byOrder);
  const bills = rows.filter((t) => !isProgress(t));
  const unpaid = bills.filter((t) => UNPAID.has(t.status)).sort(byOrder);
  const done = bills.filter((t) => !UNPAID.has(t.status)).sort(byOrder);
  const money = (p) => `₹${Math.round(Math.abs(p) / 100).toLocaleString('en-IN')}`;
  const day = (t) => (dayOf(t.id) ? ordinal(dayOf(t.id)) : '');
  const word = (t) => {
    const d = day(t);
    if (t.status === 'paid') return `${d ? `${d} · ` : ''}Paid`;
    if (t.status === 'late') return `${d ? `${d} · ` : ''}Not seen yet`;
    if (t.status === 'due') return d ? `Due ${d}` : 'Due';
    if (t.status === 'part') return `${d ? `${d} · ` : ''}${money(t.left)} to go`;
    if (t.skipped || t.status === 'skipped') return 'Skipped this month';
    return d;
  };
  // The state of a bill is one tag in one word, never colour alone (the Ledger's tags).
  const tag = (t) => {
    const d = day(t);
    if (t.status === 'paid') return `<span class="lg-tag ok"><span class="lg-tick">${icon('tick')}</span>${d || 'Paid'}</span>`;
    // A cost has no deadline to miss: the app has not seen it paid yet (it may have gone another way), so a quiet note, not a red "Late" (8.1).
    if (t.status === 'late') return `<span class="lg-tag">${d ? `${d} · ` : ''}Not seen yet</span>`;
    if (t.status === 'due') return `<span class="lg-tag warn">${d ? `Due ${d}` : 'Due'}</span>`;
    if (t.status === 'part') return `<span class="lg-tag warn">${money(t.left)} to go</span>`;
    if (t.skipped || t.status === 'skipped') return '<span class="lg-tag">Skipped</span>';
    return d ? `<span class="lg-tag">${d}</span>` : '<span></span>';
  };
  const said = (t, w) => `${t.label}, ${formatRupees(t.amount)}${w ? `: ${w}` : ''}. Tap for more.`;
  const bill = (t) => {
    if (editingId === t.id) return form(t.id);
    const w = word(t);
    const kind = UNPAID.has(t.status) ? 'topay' : 'paid';
    const check = UNPAID.has(t.status) && markable(t.id)
      ? `<button type="button" class="hv-paycheck" data-pay-step="${escapeHtml(t.id)}" aria-label="Mark ${escapeHtml(t.label)} paid" title="Mark paid"><span class="nest"><span class="hv-ic">${icon('tick')}</span></span></button>`
      : '<span class="hv-paycheck-gap"></span>';
    return `<div class="hv-bill${t.status === 'late' ? ' late' : ''}${kind === 'topay' ? ' no-swipe' : ''}" data-kind="${kind}" data-step="${escapeHtml(t.id)}" data-amt="${t.status === 'part' ? Math.max(0, t.left) : t.amount}" data-can-pay="${check.includes('data-pay-step') ? 1 : 0}">
      <button type="button" class="hv-bill__open lg-row${t.status === 'late' ? ' two' : ''}" data-month-item="${escapeHtml(t.id)}" aria-label="${escapeHtml(said(t, w))}">${lgIco(t.label)}${
        // Not seen yet is a sentence, not a tag: in a tag it squeezed the name down to "Re..." (8.1 shot). The day stays in the spoken label.
        t.status === 'late' ? `<span class="nm"><span class="n">${escapeHtml(t.label)}</span><span class="m">Not seen yet. Paid another way? Tap to say</span></span>` : `<span class="lg-nt"><span class="n">${escapeHtml(t.label)}</span>${tag(t)}</span>`
      }<span class="amt hv-amt">${money(t.amount)}</span></button>${check}</div>`;
  };
  const aside = (t) => {
    if (editingId === t.id) return form(t.id);
    const used = asideShare(t);
    const extra = note(t.id);
    const text = asideText(t, money) + (extra ? ` · ${extra}` : '');
    return `<div class="hv-bill hv-bill--aside" data-kind="aside" data-step="${escapeHtml(t.id)}"${t.left > 0 && used >= 0.9 ? ' data-near' : ''}>
      <button type="button" class="hv-bill__open lg-row two" data-month-item="${escapeHtml(t.id)}" aria-label="${escapeHtml(`${t.label}, ${money(t.amount)} set aside, ${text}. Tap for more.`)}">${lgIco(t.label)}<span class="nm"><span class="n">${escapeHtml(t.label)}</span><span class="m">${text}</span></span><span class="amt hv-amt">${money(t.amount)}</span></button><span class="hv-paycheck-gap"></span>
      <div class="lg-edge hv-usedline${t.left <= 0 ? ' full' : ''}" aria-hidden="true"><i style="width:${(used * 100).toFixed(0)}%"></i></div></div>`;
  };
  // The yearly, half-yearly and quarterly ones are gathered into one row at the end of what is set aside, when there are two or more.
  const grouped = premiums ? progress.filter((t) => premiums.items.some((i) => i.id === t.id)) : [];
  const together = grouped.length > 1;
  const alone = together ? progress.filter((t) => !grouped.includes(t)) : progress;
  const shown = (t) => asShown(t, premiums?.slices).amount;
  const inGroup = (t) => {
    if (editingId === t.id) return form(t.id);
    const extra = t.used > 0 ? `<span class="m">${money(t.used)} paid</span>` : '';
    return `<div class="hv-bill hv-bill--aside hv-in" data-kind="aside" data-step="${escapeHtml(t.id)}"><button type="button" class="hv-bill__open hv-in__row" data-month-item="${escapeHtml(t.id)}" aria-label="${escapeHtml(`${t.label}, ${money(shown(t))} a month. Tap for more.`)}"><span class="nm"><span class="n">${escapeHtml(t.label)}</span>${extra}</span><span class="amt hv-amt">${money(shown(t))}</span></button></div>`;
  };
  const asideRows = alone.map(aside).join('')
    + (together ? premiumGroup(grouped, { ...premiums, open: premiums.open || grouped.some((t) => t.id === editingId) }, inGroup, money, shown) : '');
  const paid = done.filter((t) => t.status === 'paid').reduce((s, t) => s + t.amount, 0);
  const toPay = unpaid.reduce((s, t) => s + (t.status === 'part' ? Math.max(0, t.left) : t.amount), 0);
  // Summary's own Kept back rule, not a second copy: an untracked or skipped set-aside is left out of both, or the screens differ by its amount.
  const kept = keptBack({ tracker });
  // The month's three figures, as data only: js/mix.js draws them as the strip that filters the list (9.0.1; until then a whole
  // "This month" box was built here and hidden under Mix). It also marks where Mix's top goes, and is left out when all three are nothing.
  const box = paid + toPay + kept > 0
    ? `<div data-hv-box hidden data-paid="${escapeHtml(money(paid))}" data-topay="${escapeHtml(money(toPay))}" data-aside="${escapeHtml(money(kept))}"></div>`
    : '';
  // What is still to do comes first (bills not yet paid, then what is set aside and being used), what is finished comes last.
  const list = `<div class="lg-card lg-clist hv-clist">${unpaid.map(bill).join('')}${progress.length ? `<div class="hv-clabel" data-g="aside">Set aside this month</div>${asideRows}` : ''}${done.length ? `<div class="hv-clabel" data-g="paid">Paid and skipped</div>${done.map(bill).join('')}` : ''}</div>`;
  return { box, list };
}
