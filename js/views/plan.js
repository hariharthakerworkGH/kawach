import { getAll, put, remove, newId, getSetting, setSetting } from '../db.js';
import { holdFocus } from '../overlay.js';
import { planTop, havenCommitments, asideText } from './plan-looks.js';
import { openAddSheet, moreFields, paidFromField, wirePeriod, validResetDay } from './plan-add.js';
import { wireHaven } from '../haven-ui.js';
import { paidOut, setDueDot } from '../haven-motion.js';
import { mixPlan, wireMixPlan } from '../mix.js';
import { icon } from '../icons.js';
import { formatRupees, ordinal, formatDateNice, formatMonthYear } from '../format.js';
import { detectRecurring } from '../recurring.js';
import { categoryStyle } from '../category-style.js';
import { getBudgets, setBudget, budgetStatusForMonth } from '../budgets.js';
import { DEFAULT_KEEP_IN_BANK, computeFreeToSpend } from '../free-to-spend.js';
import { currentMonthKey } from '../spending-month.js';
import { FREQUENCIES, DEFAULT_FREQUENCY, monthlyAmountOf, frequencyOf, frequencyShort, hasDueDate, toMonthly, toYearly, isoLocal } from '../frequency.js';
import { isFixed, isFinished, isLiveCommitment, coveredByFixed, commitmentFromSuggestion, isSetAside, isAtmPlan, duplicateCommitments, clearSkip, commitmentFor } from '../commitments.js';
import { displayName } from './transactions.js';
import { appearance, setAppearance } from '../appearance.js';
import { sortCommitments, sortPicker, flipOrder, az } from '../list-order.js';
import { isLoanAccount, loanCommitment } from '../loans.js';
import { redraw, spotOf, backTo, showStart } from '../redraw.js';
import { needsYou, shiftMonth } from '../free-to-spend-parts.js';
import { RENEWAL_MONTHS, renews, nextRenewal, renewalsAhead } from '../calendar.js';
import { renewalPlan } from '../renewal-plan.js';
import { monthlySlice, shownSlices, activeKeep, getKeep, chooseAccount, chooseSelf, tickMonth, renewalMonths, renewalNudge, nudgeWords, monthShort } from '../renewal-moves.js';
import { openMoveSheet } from './renewal-move.js';
import { policyPot, withPot, keptMarks, INSURANCE } from '../put-away.js';
import { getGoals, saveGoals, goalProgress, GOAL_IDEAS, countsInCushion } from '../goals.js';
import { committedBar, radialMeter } from '../charts.js';
import { categoryIcon } from '../category-icons.js';
import { bankBalance } from '../account-metrics.js';
import { incomeType, incomeWords, isVariableIncome, businessPlan, isBusinessCategory, businesses, activeSpace, commitmentInSpace, accountInSpace, businessSpace } from '../business.js';
import { subscriptionsOf } from '../subscriptions.js';
import { forecast, bankAhead } from '../forecast.js';
import { isPolicy, maturitiesAhead, policyDue, kindLabel } from '../policies.js';
import { isOneTime, settleBills } from '../bills.js';
import { escapeHtml, emptyState, sectionHead, hero } from '../ui.js';
import { askConfirm } from '../dialog.js';
import { dragToClose } from '../sheet-drag.js';
import { dragRows } from '../reorder-drag.js';
import { showToast } from '../toast.js';
import { MAX_PAISE, paiseFrom } from '../records.js';
import { getSeen, seenState, markSeen } from '../todo-seen.js';

let editingId = null;
// What the open form was opened from, and where that sat on screen (js/redraw.js spotOf).
let leftFrom = null;
let addingBudget = false;
let addingGoal = false;
let reordering = false;
// Which part of Plan is showing (7.14): costs, budget or goals. Kept while the app is open, so a redraw does not send you back to Costs.
let layer = 'costs';
// The one row of insurance premiums (8.7) is a single line until opened, and stays as you left it while the app is open.
let premiumsOpen = false;

/* What can be done about this month's premium money from that row: the same figures and the same move as Renewals below it. */
function premiumMove(moves) {
  if (!moves) return null;
  if (!moves.keep) return { act: 'choose', label: 'Choose where you keep it' };
  if (moves.nudge) return { act: 'move', left: moves.nudge.left, label: `Move ${formatRupees(moves.nudge.left)} in one go` };
  if (moves.months[0]?.status === 'moved') return { act: 'done' };
  if (moves.keep.self && moves.months[0]) return { act: 'tick', key: moves.months[0].key, label: 'Mark this month moved' };
  return null;
}

// Fixed commitments live in the `recurring` store alongside auto-detected
// bills; `source` tells them apart so detection never clobbers what you
// entered by hand.

// Cash counts as it is spent (js/cash.js): set each time the screen is drawn.
let cashRuleOn = false;

// Back closes the form that is open before it leaves Plan, the way the form's own Cancel does (and puts you back on the row).
export function onBack() {
  const cancel = [...document.querySelectorAll('#view-container :is(.ff-cancel, .goal-cancel, .bf-cancel)')].find((b) => b.getClientRects().length);
  cancel?.click();
  return Boolean(cancel);
}

export async function render(container) {
  cashRuleOn = Boolean(await getSetting('cashRuleFrom', null));
  // A one-time bill whose payment has been recorded ends here, so it is not held out of next month as well (js/bills.js). Off the
  // critical path: the screen is drawn at once, and redrawn only on the rare day a bill was just settled.
  settleBills().then((n) => { if (n && container.isConnected) redraw(container, () => render(container)); }).catch(() => {});
  const [categories, recurring, transactions, income, budgets] = await Promise.all([
    getAll('categories'),
    getAll('recurring'),
    getAll('transactions'),
    getSetting('monthlyIncome', null),
    getBudgets(),
  ]);
  const salaryDay = await getSetting('salaryDay', null);
  const kind = await incomeType();
  // In a business's lane, Plan is that business's fixed costs; Home keeps the
  // income, the household commitments and the budgets.
  const space = await activeSpace();
  const inBusiness = space !== 'home';
  const variable = isVariableIncome(kind);
  const sideBusiness = kind !== 'business' && (await businesses()).length > 0;
  const words = incomeWords(kind);

  const accounts = await getAll('accounts');
  const todayIso = isoLocal(new Date());
  // In the order you arranged them (new ones at the end).
  const inLane = commitmentInSpace(space);
  // The order is the person's choice (js/appearance.js). By day puts what is
  // coming next at the top; biggest first shows what dominates the month.
  // Either way it is only the order - nothing is added, hidden or recounted.
  const planOrder = appearance('plan');
  const liveHere = recurring.filter((r) => inLane(r) && isLiveCommitment(r, todayIso));
  // One-time bills have their own screen (js/views/bills.js); their month's share is still part of what must go out.
  const fixed = sortCommitments(liveHere.filter((r) => !isOneTime(r)), planOrder);
  const onceBills = liveHere.filter(isOneTime);
  const finished = recurring.filter((r) => inLane(r) && isFixed(r) && r.active !== false && !isOneTime(r) && isFinished(r, todayIso));
  const laneAccounts = accounts.filter(accountInSpace(space));
  const laneCategories = categories.filter((c) => isBusinessCategory(c) === inBusiness);
  // Each commitment is stored the way you entered it ("₹120 a day"); what the
  // budget needs is its monthly equivalent.
  // A loan's EMI is set up on the loan account and counted here too, so the
  // plan matches the Summary without it being typed in twice.
  const loanItems = inBusiness ? [] : accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean);
  const fixedTotal = [...fixed, ...loanItems, ...onceBills].reduce((s, r) => s + monthlyAmountOf(r), 0);
  // 8.6: where renewal money is kept, and whether each month's slice got there (js/renewal-moves.js). Home only: a business has no renewals list.
  const renewalItems = fixed.filter((f) => renews(f));
  const slices = shownSlices(renewalItems);
  const keepSaved = inBusiness ? null : activeKeep(await getKeep(), accounts);
  const keepMonths = renewalMonths({ keep: keepSaved, transactions, slice: monthlySlice(renewalItems), today: todayIso, items: renewalItems });
  const moves = {
    keep: keepSaved,
    keepName: keepSaved && !keepSaved.self ? (accounts.find((a) => a.id === keepSaved.accountId) || {}).label : '',
    months: keepMonths,
    nudge: renewalNudge({ keep: keepSaved, months: keepMonths, accounts }),
    // 9.3 S1: what is saved for them all, once a move or a mark has said so (js/put-away.js)
    pot: inBusiness ? null : policyPot({ transactions, accounts, items: renewalItems, today: todayIso, keep: keepSaved }),
    // where it can be kept: your savings accounts, A to Z
    places: az(laneAccounts.filter((a) => a.type === 'savings' || (a.type === 'bank' && a.spending === false)), 'label'),
  };

  const now = new Date();
  const monthKey = currentMonthKey(now);

  const suggestedIncome = suggestIncome(transactions, categories);
  // A business owner's month is planned on what came home (js/business.js);
  // what they typed is only the estimate it starts from.
  const plan = variable ? businessPlan(transactions, accounts, todayIso, income) : null;
  // A business on the side adds the lowest of its last three months, the
  // same as Summary; nothing until there are three.
  const sidePlan = sideBusiness ? businessPlan(transactions, accounts, todayIso, null, { outside: false }) : null;
  const sideExtra = sidePlan && sidePlan.basis === 'lowest' ? sidePlan.amount : 0;
  const incomeValue = plan ? plan.amount : income != null ? income : suggestedIncome;
  const incomeLabel = !plan
    ? words.label
    : plan.basis === 'lowest'
      ? `Taken home, lowest month (${formatMonthYear(plan.lowestMonth).split(' ')[0]})`
      : 'What the house needs';
  const disposable = incomeValue != null ? incomeValue - fixedTotal : null;

  const keepInBank = await getSetting('keepInBank', DEFAULT_KEEP_IN_BANK);
  const cashTotal = fixed
    .filter((r) => r.accountId === 'cash' || accounts.find((a) => a.id === r.accountId)?.type === 'cash')
    .reduce((s, r) => s + monthlyAmountOf(r), 0);
  // Rent and EMIs are sacrosanct; food and fun can move.
  const flexTotal = fixed.filter((r) => r.flexible).reduce((s, r) => s + monthlyAmountOf(r), 0);
  const mustTotal = fixedTotal - cashTotal - flexTotal;

  // Hide suggestions already covered by something fixed. Category match only
  // counts when both actually have one - otherwise a single uncategorised fixed
  // expense would silently hide every suggestion.
  const detected = (await detectRecurring()).filter((d) => !coveredByFixed(d, [...fixed, ...finished]));
  // The same cost written down twice. It is shown before the list, because
  // until it is settled every total below it is overstated.
  const doubled = duplicateCommitments(recurring.filter(inLane), todayIso);
  const accountName = (id) => {
    const a = accounts.find((x) => x.id === id);
    return a ? a.label : null;
  };

  const budgetRows = await budgetStatusForMonth(budgets, categories, transactions, monthKey);
  // What each goal is counted in: the savings pots picked for it.
  const goals = inBusiness ? [] : await getGoals();
  const savingsAccounts = accounts.filter((a) => a.type === 'savings' || a.type === 'pf');
  const savedIn = (ids) => (ids || []).reduce((sum, id) => sum + (bankBalance(accounts.find((a) => a.id === id) || {}, transactions) || 0), 0);
  const budgetable = categories.filter((c) => !budgets[c.id] && !isBusinessCategory(c) && !/income|transfer/i.test(c.name));

  const keep = Math.max(0, Number(keepInBank) || 0);
  const budget = disposable != null ? disposable + sideExtra + cashTotal - keep : null;

  // NEW (4.25): this month at a glance - what must go out on its day, and
  // what is left of each set-aside - read from the one calculation every
  // screen reads (its per-commitment tracker), never worked out again here.
  // If it cannot be had, Plan simply goes without the section.
  let tracker = [];
  let figures = null;
  if (!inBusiness) {
    try {
      figures = await computeFreeToSpend();
      tracker = figures.tracker || [];
      moves.away = figures.putAway?.policies || null;
    } catch {
      tracker = [];
    }
  }
  // The period a card-paid commitment counts over, for the words under "Paid from" (null in a business's lane and before any statement).
  const cardCycle = figures ? figures.cardCycle || null : null;
  // Haven: only a cost you added yourself can be marked paid from its card (the others open what can be done with them).
  const markable = (id) => fixed.some((f) => f.id === id) && tracker.some((x) => x.id === id && x.status !== 'skipped' && x.status !== 'paid');
  // Haven (home): the month's box and the one list of commitments (plan-looks.js havenCommitments) replace this month's
  // strip, the bars under it, and the separate Commitments list.
  const allItems = [...fixed, ...loanItems];
  const merged = !inBusiness
    ? havenCommitments(tracker, {
        order: new Map(allItems.map((f, i) => [f.id, i])),
        dayOf: (id) => allItems.find((f) => f.id === id)?.dayOfMonth || null,
        markable,
        // Under the cash rule the ATM plan stays set aside, and cash you write down draws it down (js/cash.js).
        note: (id) => (cashRuleOn && isAtmPlan(allItems.find((f) => f.id === id) || {}) ? 'cash you write down comes off it' : ''),
        editingId,
        form: (id) => fixedForm(laneCategories, laneAccounts, fixed.find((f) => f.id === id), cardCycle, !inBusiness),
        premiums: { items: renewalItems, slices, move: premiumMove(moves), open: premiumsOpen },
      })
    : null;
  const thisMonth = merged ? merged.box : '';

  // `k-plan` scopes the rules for classes this screen shares with Summary,
  // so styling a commitment row here cannot reach across and restyle one
  // there.
  // Whether the hero's rings and figures are on screen (they need an income).
  const shown = budget != null && (incomeValue || 0) + sideExtra > 0;
  container.classList.add('k', 'k-plan');
  // Only a set-aside that has gone past its limit is flagged at the top; everything else stays quiet.
  const over = tracker.filter((t) => t.setAside && t.status === 'over');
  // A cost skipped this month is back next month, so the coming months count it (5.50).
  const skippedItems = [...fixed, ...loanItems].filter((r) => tracker.some((t) => t.id === r.id && t.status === 'skipped'));
  const shortMonth = inBusiness ? null : comingMonths(figures, todayIso, skippedItems).find((m) => m.short);
  // The ✕ is the To do tab's "Got it" (js/todo-seen.js): a notice stays away until it has got clearly worse (more than a tenth and more than
  // Rs 100 above the size it was dismissed at) or 30 days have passed. `key` names the notice, `val` is its size in paise. Dismissed on one
  // device, hidden on all (the setting syncs).
  const seen = await getSeen().catch(() => ({}));
  const FLAG_TOL = 10000;
  const flag = (title, note, key, val) => (seenState(seen, key, val, FLAG_TOL) === 'hidden' ? '' : `<div class="k-context k-context--alert plan-flag" data-flag-key="${key}" data-flag-val="${Math.round(val)}">
        <span class="k-context__mark">${icon('alert')}</span>
        <span class="k-context__body"><span class="k-context__k">${title}</span>
        <p class="k-context__note">${note}</p></span>
        <button type="button" class="plan-flag__x" data-flag-x aria-label="Dismiss this notice">${icon('close')}</button>
      </div>`);
  const overFlag =
    (over.length ? flag('Over its limit', over.map((t) => `${escapeHtml(t.label)} by ${formatRupees(-t.left)}`).join(' · '), 'plan-over', over.reduce((s, t) => s - t.left, 0)) : '') +
    (shortMonth
      ? flag(`${monthWord(shortMonth.key)} is ${formatRupees(-shortMonth.free)} short`, `Fixed costs and saving come to ${formatRupees(shortMonth.costs + (figures.keep || 0))} against ${formatRupees(shortMonth.costs + (figures.keep || 0) + shortMonth.free)} coming in.${shortMonth.renewals.length ? ` ${escapeHtml(shortMonth.renewals[0].label)} ${formatRupees(shortMonth.renewals[0].amount)} is due.` : ''}`, `plan-short-${shortMonth.key}`, -shortMonth.free)
      : '');
  container.innerHTML = `
    ${overFlag}
    ${
      inBusiness
        ? ''
        : // Plan is a stat-led screen: the budget each month is what it
          // answers, and the sums behind it sit under it, not above it.
          (budget != null && incomeValue + sideExtra > 0
            ? planTop({
                budget,
                income: incomeValue + sideExtra,
                must: mustTotal,
                flex: flexTotal,
                keep,
                status: `After ${formatRupees(fixedTotal)} of commitments and ${formatRupees(keep)} saved.`,
              })
            : hero({
            label: '<span class="seg-dot seg-free"></span>Budget each month',
            amount: budget != null ? formatRupees(budget) : '-',
            level: budget != null && budget < 0 ? 'over' : 'ok',
            negative: budget != null && budget < 0,
            chart: budget != null ? committedBar({ must: mustTotal, flex: flexTotal, free: budget, legend: false }) : '',
            // One sentence saying what the figure is, in the screen's own
            // terms. Nothing here is calculated: it reads the same values.
            status:
              budget == null
                ? 'Add what comes in each month to see your budget.'
                : `After ${formatRupees(fixedTotal)} of commitments and ${formatRupees(keep)} saved.`,
          })) +
          `<section class="plan-sums k-pane k-pane--quiet">
      <h3 class="plan-sums__head">${shown ? 'Your amounts' : 'Where it comes from'}</h3>
      ${
        // Said once (5.3): with the rings above, what comes in, must go out
        // and can flex are in the hero, so they are not listed again here.
        shown ? '' : `<div class="totals-row"><span>${incomeLabel}</span><span class="in">${incomeValue != null ? formatRupees(incomeValue) : '-'}</span></div>`
      }
      ${
        sidePlan
          ? `<div class="totals-row"><span>From the business${sideExtra ? `, lowest month (${formatMonthYear(sidePlan.lowestMonth).split(' ')[0]})` : '<br><span class="muted-note">counted after 3 months</span>'}</span><span class="in">${sideExtra ? formatRupees(sideExtra) : '-'}</span></div>`
          : ''
      }
      ${shown ? '' : `<div class="totals-row"><span><span class="seg-dot seg-must"></span>Must go out</span><span class="out">−${formatRupees(mustTotal)}</span></div>`}
      ${flexTotal && !shown ? `<div class="totals-row"><span><span class="seg-dot seg-flex"></span>Can flex</span><span class="out">−${formatRupees(flexTotal)}</span></div>` : ''}
      <div class="totals-row"><span>Kept in the bank each month</span><span class="saved-row">${keep > 0 ? '−' : ''}${formatRupees(keep)}</span></div>
      ${cashTotal > 0 ? `<p class="muted-note">${formatRupees(cashTotal)} paid in cash comes out of your ATM money.</p>` : ''}
      <details class="fts-breakdown plan-amounts" ${income == null || (!variable && !salaryDay) ? 'open' : ''}>
        <summary>Change amounts</summary>
        <label class="field">
          <span>${variable ? 'What the house needs a month' : words.label}</span>
          <input type="number" id="plan-income" inputmode="decimal" step="1" placeholder="${suggestedIncome != null ? (suggestedIncome / 100).toFixed(0) : '60000'}" value="${income != null ? (income / 100).toFixed(0) : ''}">
        </label>
        ${
          variable
            ? ''
            : `<label class="field">
          <span>Day it arrives <span class="muted">(31 = last day)</span></span>
          <input type="number" id="plan-salary-day" inputmode="numeric" min="1" max="31" step="1" placeholder="31" value="${salaryDay || ''}">
        </label>`
        }
        <label class="field">
          <span>Keep in the bank each month</span>
          <input type="number" id="plan-keep" inputmode="decimal" step="1" min="0" placeholder="10000" value="${(keep / 100).toFixed(0)}">
        </label>
      </details>
    </section>`
    }

    ${thisMonth ? `${sectionHead('This month')}<div class="totals-card plan-month">${thisMonth}</div>` : ''}
    ${
      // How much of the month is spoken for, from the same figures the hero
      // above is made of. No second calculation.
      // Without the rings above (no income yet), the meter still says it.
      !inBusiness && incomeValue && budget == null
        ? `<section class="plan-meter k-pane k-pane--quiet">${radialMeter({ committed: fixedTotal + keep, income: incomeValue + sideExtra })}</section>`
        : ''
    }
    ${
      doubled.length
        // An id, not only a class: redraw() puts a folded section back open by its id, and its heading changes
        // as pairs go ("2 costs" to "1 cost"), which made the line close itself after the first removal.
        ? `<details class="section-fold dupe-fold" id="dupe-fold"><summary>${doubled.length} cost${doubled.length === 1 ? '' : 's'} may be on your list twice</summary>
           <div class="totals-card">
             <p class="muted-note dupe-note">${
               doubled.some((p) => p.counted)
                 ? 'On your list twice, so your fixed costs read higher than they are.'
                 : 'You already have these. Adding one would count the same cost twice.'
             }</p>
             ${doubled
               .map(
                 (p, i) => `<div class="dupe-pair">
                   <span class="dupe-amount">${formatRupees(p.amount)} a month${
                     p.counted ? ' <span class="dupe-flag">counted twice</span>' : ''
                   }</span>
                   ${[p.a, p.b]
                     .map(
                       (r) => `<div class="attention-row dupe-row">
                         <span>${escapeHtml(r.label)}<br><span class="muted-note">${
                           r.dayOfMonth ? `around the ${ordinal(r.dayOfMonth)}` : 'no set day'
                         }${isFixed(r) ? ' · you added this' : ' · Kawach spotted this'}</span></span>
                         <span class="attention-actions">
                           <button type="button" class="btn-tiny dupe-remove${r === p.suggested ? ' primary' : ''}" data-id="${r.id}" data-pair="${i}">Remove</button>
                         </span>
                       </div>`
                     )
                     .join('')}
                   <button type="button" class="btn-tiny dupe-see" data-pair="${i}">See these payments</button>
                   <button type="button" class="btn-tiny dupe-keep" data-pair="${i}">They are different, keep both</button>
                 </div>`
               )
               .join('')}
           </div></details>`
        : ''
    }
    ${sectionHead(
      inBusiness ? 'Fixed costs' : 'Commitments',
      (fixed.length > 1 ? sortPicker('plan-sort', 'plan', 'Order of your commitments') : '') +
        (fixed.length > 1 && planOrder === 'yours'
          ? `<button type="button" class="icon-btn" id="plan-reorder">${reordering ? 'Done' : 'Reorder'}</button>`
          : '')
    )}
    ${
      merged && !reordering && (fixed.length || loanItems.length)
        ? merged.list
        : fixed.length
        ? `<div class="totals-card ${reordering ? 'reordering' : ''}">${fixed
            .map((f, i) => (editingId === f.id ? fixedForm(laneCategories, laneAccounts, f, cardCycle, !inBusiness) :fixedRow(f, categories, accountName(f.accountId), i, fixed.length)))
            .join('')}${loanItems.map((l) => loanRow(l, accountName(l.accountId))).join('')}</div>`
        : loanItems.length
          ? `<div class="totals-card">${loanItems.map((l) => loanRow(l, accountName(l.accountId))).join('')}</div>`
          : // The "Add a commitment" button is right underneath, so this says
            // what and why and leaves the doing to it: one action, never two.
            emptyState({
              what: 'Nothing fixed yet.',
              why: inBusiness
                ? 'Shop rent, staff wages and electricity come out whatever the month brings.'
                : 'Without rent, EMIs and bills, your whole income looks free to spend.',
            })
    }
    <button type="button" id="plan-add-btn" class="lg-btn s block">${icon('add')} ${inBusiness ? 'Add a fixed cost' : 'Add a commitment'}</button>
    ${moreLines(fixed, recurring.filter((r) => inLane(r) && isOneTime(r) && !r.once.paidOn), todayIso, moves, Boolean(merged?.list.includes('data-premiums-group')), inBusiness)}
    ${inBusiness ? '' : subscriptionsList(subscriptionsOf(fixed, new Set(accounts.filter((a) => a.type === 'card').map((a) => a.id)), transactions, todayIso))}
    ${
      finished.length
        ? `<details class="fts-breakdown"><summary>Finished (${finished.length})</summary><div class="totals-card">${finished
            .map((f) => `<div class="attention-row"><span>${escapeHtml(f.label)}<br><span class="muted-note">Last payment ${formatDateNice(f.endDate)}</span></span><button type="button" class="icon-btn fixed-delete" data-id="${f.id}" aria-label="Remove">${icon('close')}</button></div>`)
            .join('')}</div></details>`
        : ''
    }

    ${
      inBusiness
        ? ''
        : `<div class="plan-goals">${sectionHead('Goals', addingGoal ? '' : `<button type="button" id="goal-add-btn" class="lg-addlink">Add ${icon('add')}</button>`)}
    ${goals.length || addingGoal ? '' : '<p class="muted-note ps-none">No goals yet. Add one to see what saving a month gets you there.</p>'}
    ${goals.length ? '<div class="goals-list">' : ''}
    ${goals
      .map((g) => {
        const p = goalProgress(g, savedIn(g.accountIds), todayIso);
        const share = g.target > 0 ? Math.max(0, Math.min(1, p.saved / g.target)) : 0;
        return `<div class="lg-card goal-card">
          <span class="lg-ico t1">${categoryIcon('shield')}</span>
          <div class="goal-text">
            <span class="goal-top"><b class="goal-name">${escapeHtml(g.name)}</b><span>${formatRupees(p.saved)} of ${formatRupees(g.target)}</span></span>
            <span class="lg-pbar"><i style="width:${(share * 100).toFixed(0)}%"></i></span>
            <span class="muted-note">${p.done ? 'There already.' : `by ${formatMonthYear(`${g.by}-01`)} · ${formatRupees(p.monthly)} a month gets you there`}</span>
          </div>
          <button type="button" class="icon-btn goal-delete" data-id="${g.id}" aria-label="Remove ${escapeHtml(g.name)}">${icon('close')}</button>
        </div>`;
      })
      .join('')}
    ${goals.length ? '</div>' : ''}
    ${
      addingGoal
        ? `<form class="totals-card" id="goal-form">
            <label class="field">
              <span>What for</span>
              <input type="text" class="gf-name" placeholder="Child's education" required>
            </label>
            <div class="common-costs">${GOAL_IDEAS.map((g) => `<button type="button" class="plan-chip goal-idea">${g}</button>`).join('')}</div>
            <label class="field">
              <span>How much</span>
              <input type="number" class="gf-target" inputmode="decimal" min="1" step="1" placeholder="1000000" required>
            </label>
            <label class="field">
              <span>By when</span>
              <input type="month" class="gf-by" value="${todayIso.slice(0, 7)}" required>
            </label>
            ${
              savingsAccounts.length
                ? `<div class="field"><span>Counted in</span>${savingsAccounts
                    .map((a) => `<label class="checkbox-row"><input type="checkbox" class="gf-account" value="${a.id}" checked><span>${escapeHtml(a.label)}</span></label>`)
                    .join('')}</div>`
                : '<p class="muted-note">Add your PPF, FD or gold on Accounts to count what is already saved.</p>'
            }
            <button type="submit" class="btn-primary">Save goal</button>
            <button type="button" class="btn-tiny btn-block goal-cancel">Cancel</button>
          </form>`
        : ''
    }
    </div>

    ${
      detected.length
        ? `<details class="section-fold" id="repeat-fold"><summary>${detected.length} payment${detected.length === 1 ? '' : 's'} look like they repeat</summary>
           <div class="totals-card">
             ${detected
               .map(
                 (d) => `<div class="attention-row">
                   <span>${escapeHtml(d.label)}<br><span class="muted-note">${formatRupees(d.amount)} · ${d.spread ? 'a month, taken out bit by bit' : `around the ${ordinal(d.dayOfMonth)}`}${
                     accountName(d.accountId) ? ` · ${escapeHtml(accountName(d.accountId))}` : ''
                   }</span></span>
                   <span class="attention-actions">
                     <button type="button" class="btn-tiny primary promote-detected" data-id="${d.id}">Add</button>
                     <button type="button" class="btn-tiny dismiss-detected" data-id="${d.id}">Dismiss</button>
                   </span>
                 </div>`
               )
               .join('')}
           </div></details>`
        : ''
    }

    ${budgetRows.length || budgetable.length || addingBudget ? sectionHead('Category budgets', addingBudget || !budgetable.length ? '' : `<button type="button" id="budget-add-btn" class="lg-addlink">Add ${icon('add')}</button>`) : ''}
    ${budgetRows.map((b) => budgetCard(b)).join('')}
    ${addingBudget ? budgetForm(budgetable) : ''}`
    }
  `;

  if (!inBusiness) {
    // Mix groups the costs by kind: an insurance policy is Insurance, then the category the person gave it; with neither, js/mix.js
    // planGroups goes by the cost's name
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    havenArrange(container, figures && { ...figures, slices }, todayIso, skippedItems, new Map(recurring.map((r) => [r.id, isPolicy(r) ? 'Insurance' : catName.get(r.categoryId) || ''])));
    // Plan in three parts (7.14), so one scroll no longer holds fifteen blocks. What is being edited or added is always in sight.
    if (editingId) layer = 'costs';
    if (addingBudget) layer = 'budget';
    if (addingGoal) layer = 'goals';
    // Short counts beside the part names (8.0: "Costs · 8"); the budget figure is on the screen's own card, so Budget carries none.
    const count = (n) => (n ? String(n) : '');
    const showLayer = layerPlan(container, {
      costs: count(fixed.length + loanItems.length),
      budget: '',
      goals: count(goals.length),
    });
    // Show me (js/guide.js) asks for a part when the thing it points at is in one that is out of sight.
    if (container._plLayer) container.removeEventListener('plan-layer', container._plLayer);
    container._plLayer = (e) => showLayer(e.detail);
    container.addEventListener('plan-layer', container._plLayer);
  }
  // A business (the owner's 9.16 P1): what it is committed to each month as the dark top, with what comes next, and each fixed
  // cost saying paid or due this month (business.js businessSpace: the same paid amounts the business's Summary shows).
  if (inBusiness && fixed.length && !container.querySelector('.biz-plan-mx')) {
    const b = businessSpace(transactions, accounts, recurring, categories, space, todayIso);
    const total = b.fixed.reduce((s, f) => s + f.amount, 0);
    const dayOf = new Map(fixed.map((f) => [f.id, f.dayOfMonth || 0]));
    const next = b.fixed.filter((f) => f.due > 0).sort((x, y) => (dayOf.get(x.id) || 99) - (dayOf.get(y.id) || 99))[0];
    container.insertAdjacentHTML('afterbegin', `<div class="mxq biz-plan-mx"><div class="mx-hero"><small>Fixed each month</small><span class="mx-hf mx-num">${formatRupees(total)}</span><p>${b.fixed.length} cost${b.fixed.length === 1 ? '' : 's'} · ${next ? `next: ${escapeHtml(next.label)}${dayOf.get(next.id) ? `, the ${ordinal(dayOf.get(next.id))}` : ''}` : 'all paid this month'}</p></div></div>`);
    // the costs as one-line rows (day · account · paid or due); a tap opens the cost's own form, where Remove is, through its Haven
    // button, so editing works as it always has. While a cost is being edited its form shows in Haven's card instead.
    const card = container.querySelector('.biz-plan-mx ~ .totals-card');
    const chev = '<i class="mxq-chev" aria-hidden="true"></i>';
    if (card && !editingId && !reordering) {
      const st = new Map(b.fixed.map((f) => [f.id, f.due > 0]));
      const rows = fixed
        .map((f) => {
          const row = card.querySelector(`.fixed-edit[data-id="${CSS.escape(f.id)}"]`);
          if (!row) return '';
          // paid or due beside the day, before the account's name, so a narrow phone wraps the name and not a lone "due"
          const parts = (row.querySelector('.k-row__meta')?.textContent.trim() || '').split(' · ').map((s) => escapeHtml(s));
          const due = st.get(f.id);
          if (due != null) parts.splice(1, 0, due ? '<span class="mxq-warn">due</span>' : 'paid');
          return `<li role="button" tabindex="0" data-biz-edit="${escapeHtml(f.id)}"><span class="mx-lnm">${escapeHtml(f.label)}<small>${parts.join(' · ')}</small></span><span class="mxq-r">${row.querySelector('.k-row__value')?.innerHTML || ''}${chev}</span></li>`;
        })
        .join('');
      card.hidden = true;
      card.insertAdjacentHTML('afterend', `<ul class="mxq-list biz-plan-rows">${rows}</ul>`);
    }
    // insurance and one-time bills as one line each until there is something in them (9.16 P1)
    const ins = container.querySelector('.plan-ins');
    const noPolicies = ins && ins.querySelector('.ps-none');
    const noBills = ins && !recurring.some((r) => inLane(r) && isOneTime(r) && !r.once.paidOn);
    if (ins && noPolicies && noBills) {
      ins.hidden = true;
      ins.insertAdjacentHTML('afterend', `<ul class="mxq-list biz-plan-more"><li role="button" tabindex="0" data-biz-go="#plan-policies"><span class="mx-lnm">Insurance and renewals<small>shop, stock, vehicle cover</small></span><span class="mxq-r">None${chev}</span></li><li role="button" tabindex="0" data-biz-go="#plan-bills"><span class="mx-lnm">One-time bills<small>a supplier, a repair: due once</small></span><span class="mxq-r">None${chev}</span></li></ul>`);
    }
    const press = (li) => (li.dataset.bizEdit ? container.querySelector(`.fixed-edit[data-id="${CSS.escape(li.dataset.bizEdit)}"]`) : container.querySelector(li.dataset.bizGo))?.click();
    container.querySelectorAll('[data-biz-edit], [data-biz-go]').forEach((li) => {
      li.addEventListener('click', () => press(li));
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          press(li);
        }
      });
    });
  }
  // The ✕ on a notice: remember it as dismissed at its current size, then take it off the screen (no redraw: scroll and open sections stay).
  container.querySelectorAll('[data-flag-x]').forEach((btn) => btn.addEventListener('click', () => {
    const el = btn.closest('.plan-flag');
    if (!el) return;
    markSeen([{ key: el.dataset.flagKey, val: Number(el.dataset.flagVal) }], true).catch(() => {});
    el.remove();
  }));
  const incomeEl = container.querySelector('#plan-income');
  incomeEl?.addEventListener('change', async () => {
    const raw = parseFloat(incomeEl.value);
    // A minus sign or an extra zero too many is a slip, not an income: treated as left empty.
    await setSetting('monthlyIncome', Number.isFinite(raw) && raw >= 0 && raw * 100 <= 1e12 ? Math.round(raw * 100) : null);
    redraw(container, () => render(container));
  });

  const keepEl = container.querySelector('#plan-keep');
  keepEl?.addEventListener('change', async () => {
    await setSetting('keepInBank', paiseFrom(keepEl.value, { allowZero: true }) ?? DEFAULT_KEEP_IN_BANK);
    redraw(container, () => render(container));
  });

  const salaryDayEl = container.querySelector('#plan-salary-day');
  if (salaryDayEl) {
    salaryDayEl.addEventListener('change', async () => {
      const day = parseInt(salaryDayEl.value, 10);
      await setSetting('salaryDay', Number.isInteger(day) && day >= 1 && day <= 31 ? day : null);
      redraw(container, () => render(container));
    });
  }

  // The one way a fixed cost is written, for the edit form and for the stepped Add sheet (js/views/plan-add.js), so the two can never
  // disagree about a record. `v.day` is NaN when the cost has no day to ask for; the day it had before is then kept.
  const saveFixed = async (v, existing) => {
    // A renewal's date gives its day as well, so everything that reads the day keeps working.
    const renewsOn = RENEWAL_MONTHS[v.frequency] ? v.renewsOn || null : null;
    const dayOfMonth = renewsOn ? Number(renewsOn.slice(8, 10)) : Number.isInteger(v.day) && v.day >= 1 && v.day <= 31 ? v.day : existing ? existing.dayOfMonth : 1;
    const record = {
      ...(existing || {}),
      id: existing ? existing.id : `fixed-${newId()}`,
      label: v.label,
      amount: v.amount,
      frequency: v.frequency,
      dayOfMonth,
      renewsOn,
      // One question on screen, the two fields the app has always used.
      // `spread` is what actually stops a thing being called late (it has
      // no due date), and `flexible` is what puts it in the "can flex"
      // half of the budget. Asking twice is what let a set-aside be
      // entered as a dated bill and then be reported overdue.
      spread: v.frequency === 'monthly' && v.aside,
      flexible: v.aside,
      categoryId: v.categoryId || null,
      accountId: v.accountId || null,
      // The day a set-aside paid from "any card or account" resets (2 to 28); nothing, or 1, is the calendar month. A card or a named
      // account decides the period itself, so a day typed before choosing one is dropped here rather than kept to disagree with it.
      resetDay: v.frequency === 'monthly' && v.aside && !v.accountId && validResetDay(v.resetDay) && v.resetDay > 1 ? v.resetDay : null,
      matchText: v.matchText || null,
      endDate: v.endMonth ? lastPaymentInMonth(v.endMonth, dayOfMonth) : null,
      active: true,
      source: 'fixed',
      // The safety cushion's tick, kept only once the box on the edit form was changed (js/goals.js has the rule until then).
      ...(typeof v.cushion === 'boolean' ? { cushion: v.cushion } : {}),
      // A business's fixed cost belongs to its lane.
      ...(existing ? {} : inBusiness ? { space } : {}),
      // How a new one arrived, kept for the diagnostic report (never shown).
      ...(existing ? {} : { addedVia: 'plan-add', addedAt: new Date().toISOString() }),
      // What a set-aside was planned at until today, so a month already finished is judged by its own plan (planOn, 9.4).
      ...(existing && isSetAside(existing) && v.amount !== existing.amount ? { planWas: [...(existing.planWas || []), { on: todayIso, amount: existing.amount }].slice(-12) } : {}),
      // A statement re-import leaves figures you changed by hand alone.
      amountEdited: existing ? existing.amountEdited || v.amount !== existing.amount : undefined,
      dayEdited: existing ? existing.dayEdited || dayOfMonth !== existing.dayOfMonth : undefined,
      // A policy's own premium date follows the date typed here, so the two never disagree.
      ...(existing && existing.policy ? { policy: { ...existing.policy, dueOn: renewsOn || existing.policy.dueOn || null, day: renewsOn ? Number(renewsOn.slice(8, 10)) : existing.policy.day } } : {}),
    };
    await put('recurring', record);
    return record;
  };

  const goalAddBtn = container.querySelector('#goal-add-btn');
  if (goalAddBtn) {
    goalAddBtn.addEventListener('click', () => {
      leftFrom = spotOf(container, '#goal-add-btn');
      addingGoal = true;
      redraw(container, () => render(container)).then(() => showStart(container.querySelector('#goal-form')));
    });
  }
  const closeGoal = () => {
    addingGoal = false;
    const spot = leftFrom;
    leftFrom = null;
    return redraw(container, () => render(container)).then(() => backTo(container, spot));
  };
  container.querySelectorAll('.goal-idea').forEach((chip) => {
    chip.addEventListener('click', () => {
      container.querySelector('.gf-name').value = chip.textContent;
    });
  });
  container.querySelector('.goal-cancel')?.addEventListener('click', () => closeGoal());
  container.querySelector('#goal-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = container.querySelector('.gf-name').value.trim();
    const target = Math.round(parseFloat(container.querySelector('.gf-target').value) * 100);
    if (!name || !Number.isFinite(target) || target <= 0 || target > MAX_PAISE) return;
    await saveGoals([
      ...(await getGoals()),
      {
        id: `goal-${newId()}`,
        name,
        target,
        by: container.querySelector('.gf-by').value,
        accountIds: [...container.querySelectorAll('.gf-account:checked')].map((c) => c.value),
      },
    ]);
    closeGoal();
  });
  container.querySelectorAll('.goal-delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await saveGoals((await getGoals()).filter((g) => g.id !== btn.dataset.id));
      redraw(container, () => render(container));
    });
  });

  const addBtn = container.querySelector('#plan-add-btn');
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      openAddSheet({
        inBusiness,
        categories: laneCategories,
        accounts: laneAccounts,
        cardCycle,
        taken: [...fixed, ...loanItems].map((f) => f.label),
        save: (v) => saveFixed(v, null),
        done: (rec) => {
          // Said in one line, with a way back: an added cost changes the budget, so it is never silent.
          const redrawn = () => redraw(container, () => render(container));
          showToast(`${rec.label} added`, { ms: 6000, action: { label: 'Undo', run: async () => { await remove('recurring', rec.id); redrawn(); } } });
          // A yearly cost lands inside the premiums row: open it, or the new line would be marked where nobody can see it.
          if (renews(rec)) premiumsOpen = true;
          redrawn().then(() => {
            const hit = container.querySelector(`[data-month-item="${rec.id}"], .plan-row[data-id="${rec.id}"]`);
            // The row's own wrapper takes the mark: the button inside it draws no shadow of its own.
            const row = hit && (hit.closest('.hv-bill') || hit);
            if (!row) return;
            row.scrollIntoView({ block: 'center' });
            row.classList.add('ps-new');
            setTimeout(() => row.classList.remove('ps-new'), 3000);
          });
        },
      });
    });
  }

  // NEW (5.23): the month's steps are tappable: mark one paid, skip it, see its
  // payments or edit it. Paid and skipped are saved against this month, the same
  // as Summary's buttons (a per-cycle choice kept on the commitment).
  const openMonthItem = (id) => {
    const t = tracker.find((x) => x.id === id);
    if (!t) return;
    document.querySelector('#month-sheet')?.remove();
    // A note still up from the last tap sat over this sheet's buttons at 320 wide.
    document.getElementById('toast')?.classList.remove('visible');
    const sheet = document.createElement('div');
    sheet.id = 'month-sheet';
    sheet.className = 'k';
    // Ticked by the move itself: to take it back, change or delete that move in History.
    const movedWords = ({ date, accountId }) => {
      const to = accounts.find((a) => a.id === accountId)?.label;
      return date ? `Moved${to ? ` to ${escapeHtml(to)}` : ''} on ${formatDateNice(date)}` : 'Put by this month';
    };
    const state = t.status === 'skipped' ? 'Skipped this month: not in the budget' : t.status === 'late' ? 'Not seen yet. If it was paid another way, mark it paid' : t.status === 'paid' ? (t.moved ? movedWords(t.moved) : t.marked ? 'Marked paid' : 'Paid') : t.status === 'part' ? `Part paid, ${formatRupees(t.left)} to go` : t.setAside ? asideText(t) : 'Still to pay';
    // A set-aside that starts lower because the period before went past its plan (9.4, page 9.20 K1): the sum, and one button that lets it go.
    const into = t.carriedFrom ? monthWord(shiftMonth(t.carriedFrom, 1)) : '';
    const sum = (label, value, total) => `<div class="month-carry__row${total ? ' is-total' : ''}"><span>${label}</span><b>${value}</b></div>`;
    const carryHtml = t.carried && !t.marked && t.status !== 'skipped'
      ? `<div class="month-carry">${sum('Planned each month', formatRupees(t.amount))}${sum(`Went in ${monthWord(t.carriedFrom)}`, `−${formatRupees(t.carried)}`)}${t.used > 0 ? sum('Used', `−${formatRupees(t.used)}`) : ''}${t.used + t.carried > t.amount ? sum('Off Left to spend', formatRupees(t.used + t.carried - t.amount), true) : sum(`Left for ${into}`, formatRupees(t.left), true)}<button type="button" class="k-btn month-carry__go">Start ${into} at ${formatRupees(t.amount)}</button></div>`
      : '';
    const own = t.kind !== 'loan' && fixed.some((f) => f.id === t.id);
    const btn = (cls, text, hint) => `<button type="button" class="k-row month-act ${cls}"><span class="k-row__body"><span class="k-row__title">${text}</span><span class="k-row__meta">${hint}</span></span></button>`;
    // The last three payments counted towards it, newest first: a glance to see the latest ones are in. The rule is History's own
    // (commitmentFor, same list and order), so this sheet and the line under each History payment never disagree.
    const every = [...sortCommitments(recurring.filter((r) => isLiveCommitment(r, todayIso))), ...accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean)];
    const lastThree = [];
    for (const x of [...transactions].sort((a, b) => b.date.localeCompare(a.date))) {
      if (commitmentFor(x, every, accounts)?.id === t.id) lastThree.push(x);
      if (lastThree.length === 3) break;
    }
    const lastHtml = `<div class="month-last"><p class="month-last__h">Last payments</p>${lastThree.length
      ? lastThree.map((x) => `<div class="month-last__row"><span class="month-last__d">${formatDateNice(x.date)}</span><span class="month-last__n">${escapeHtml(displayName(x.rawDescription))}</span><b>${formatRupees(x.amount)}</b></div>`).join('')
      : '<p class="month-last__none">No payment matched yet.</p>'}</div>`;
    sheet.innerHTML = `<div class="k-scrim" data-close></div>
      <div class="k-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(t.label)}">
        <div class="k-sheet__grip"></div>
        <div class="k-sheet__head"><span class="k-sheet__title">${escapeHtml(t.label)}</span><button type="button" class="k-btn k-btn--ghost k-sheet__close" data-close>Done</button></div>
        ${carryHtml || `<p class="month-sheet__line"><b>${formatRupees(slices.get(t.id) ?? t.amount)}</b> · ${state}</p>`}
        ${lastHtml}
        <div class="k-rows">
          ${t.letGo && t.status !== 'skipped' ? btn('month-carry-back', `Take off ${monthWord(t.carriedFrom)}'s ${formatRupees(t.letGo)}`, `${into} started whole`) : ''}
          ${own && t.status !== 'skipped' && !t.moved ? (t.marked ? btn('month-unpaid', 'Back to unpaid', 'You had marked it paid') : t.status === 'paid' ? '' : btn('month-paid', 'Mark paid', 'Paid in cash or elsewhere')) : ''}
          ${own ? (t.status === 'skipped' ? btn('month-unskip', 'Count it again', 'Back in this month') : btn('month-skip', 'Skip this month', 'Out of this month’s budget')) : ''}
          ${btn('month-see', 'See its payments', 'In History')}
          ${own ? btn('month-edit', 'Edit', 'Amount, day or what it matches') : ''}
        </div>
      </div>`;
    // On the page itself, not the screen: the screen sits below the tab bar, and a
    // sheet inside it left its last button behind the bar.
    document.body.append(sheet);
    let release = () => {};
    const close = () => {
      release();
      sheet.remove();
    };
    sheet.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
    sheet.addEventListener('keydown', (e) => e.key === 'Escape' && close());
    dragToClose(sheet.querySelector('.k-sheet'), close, sheet.querySelector('.k-scrim'));
    release = holdFocus(sheet, { initial: sheet.querySelector('.k-sheet .month-act, .k-sheet .k-sheet__close') });
    const cycle = (field, on, message) => async () => {
      const item = (await getAll('recurring')).find((r) => r.id === t.id);
      if (!item) return;
      const set = new Set(item[field] || []);
      if (on) set.add(t.cycleKey);
      else set.delete(t.cycleKey);
      const kept = !on && field === 'skippedCycles' ? clearSkip([...set], t.cycleKey) : [...set];
      await put('recurring', { ...item, [field]: field === 'paidCycles' ? keptMarks(kept, item) : kept.sort().slice(-12) });
      showToast(message(item.label));
      close();
      redraw(container, () => render(container));
    };
    const on = (cls, fn) => sheet.querySelector(cls)?.addEventListener('click', fn);
    const carryGo = async (go) => {
      const item = (await getAll('recurring')).find((r) => r.id === t.id);
      if (!item) return;
      const others = (item.carryLetGo || []).filter((k) => k < t.periodStart || k > t.cycleKey);
      await put('recurring', { ...item, carryLetGo: (go ? [...others, t.cycleKey] : others).sort().slice(-12) });
      redraw(container, () => render(container));
    };
    on('.month-carry__go', async () => {
      close();
      await carryGo(true);
      showToast(`${into} starts at ${formatRupees(t.amount)}`, { ms: 5000, action: { label: 'Undo', run: () => carryGo(false) } });
    });
    on('.month-carry-back', async () => {
      close();
      await carryGo(false);
      showToast(`${formatRupees(t.letGo)} comes off ${into}`, { ms: 5000, action: { label: 'Undo', run: () => carryGo(true) } });
    });
    on('.month-paid', cycle('paidCycles', true, (l) => `${l} marked paid`));
    on('.month-unpaid', cycle('paidCycles', false, (l) => `${l}: back to unpaid`));
    on('.month-skip', cycle('skippedCycles', true, (l) => `${l} skipped this month`));
    on('.month-unskip', cycle('skippedCycles', false, (l) => `${l} is back for this month`));
    on('.month-see', () => {
      close();
      // exactly the payments counted towards it (the rule "Last payments" above uses), never a search on its name: "Entertainment"
      // found every payee with that word in it, a salary credit included (12 Dec 2026)
      container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'transactions', commitmentId: t.id } }));
    });
    on('.month-edit', () => {
      close();
      leftFrom = spotOf(container, `[data-month-item="${t.id}"]`);
      editingId = t.id;
      redraw(container, () => render(container)).then(() => showStart(container.querySelector('#fixed-form')));
    });
  };
  // Haven's "Mark paid" on a card: the card has already said it worked; this saves it, as the sheet's own button does.
  if (container._hvPay) container.removeEventListener('hv-pay', container._hvPay);
  container._hvPay = async (e) => {
    const t = tracker.find((x) => x.id === e.detail.id);
    const item = (await getAll('recurring')).find((r) => r.id === e.detail.id);
    if (!t || !item) return;
    // The row fades and the bar above slides across first (js/haven-motion.js); a tap on the tick has started it already.
    await paidOut(container, e.detail.id);
    const set = new Set(item.paidCycles || []);
    set.add(t.cycleKey);
    await put('recurring', { ...item, paidCycles: keptMarks(set, item) });
    showToast(`${item.label} marked paid`);
    redraw(container, () => render(container));
  };
  container.addEventListener('hv-pay', container._hvPay);
  // A swipe to the left: skip it this month, with five seconds to take it back (the toast counts them down in a ring).
  if (container._hvSkip) container.removeEventListener('hv-skip', container._hvSkip);
  container._hvSkip = async (e) => {
    const t = tracker.find((x) => x.id === e.detail.id);
    const item = (await getAll('recurring')).find((r) => r.id === e.detail.id);
    if (!t || !item) return;
    const change = async (on) => {
      const fresh = (await getAll('recurring')).find((r) => r.id === item.id) || item;
      const set = new Set(fresh.skippedCycles || []);
      if (on) set.add(t.cycleKey);
      else set.delete(t.cycleKey);
      await put('recurring', { ...fresh, skippedCycles: (on ? [...set] : clearSkip([...set], t.cycleKey)).sort().slice(-12) });
      redraw(container, () => render(container));
    };
    await change(true);
    showToast(`${item.label} skipped this month`, { ms: 5000, action: { label: 'Undo', run: () => change(false) } });
  };
  container.addEventListener('hv-skip', container._hvSkip);
  container.querySelectorAll('[data-month-item]').forEach((el) => {
    el.addEventListener('click', () => openMonthItem(el.dataset.monthItem));
    el.addEventListener('keydown', (e) => {
      if (el.tagName === 'g' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openMonthItem(el.dataset.monthItem);
      }
    });
  });

  container.querySelectorAll('.policy-open').forEach((btn) => {
    btn.addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'policies', open: btn.dataset.id } })));
  });
  container.querySelector('#plan-policies')?.addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'policies' } })));
  container.querySelector('#plan-bills')?.addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'bills' } })));

  // 8.6: where renewal money is kept (asked once), the ticks for a person who keeps it somewhere Kawach cannot see, and the way to move it.
  // 8.8: once answered the question waits behind "change".
  const keepField = () => {
    const field = container.querySelector('.renewal-keep');
    if (field) field.hidden = false;
    container.querySelector('.renewal-change')?.setAttribute('aria-expanded', 'true');
    return container.querySelector('#renewal-keep');
  };
  container.querySelector('.renewal-change')?.addEventListener('click', (e) => {
    const field = container.querySelector('.renewal-keep');
    if (field.hidden) return keepField().focus({ preventScroll: true });
    field.hidden = true;
    e.currentTarget.setAttribute('aria-expanded', 'false');
  });
  container.querySelector('#renewal-keep')?.addEventListener('change', async (e) => {
    const v = e.target.value;
    if (!v) return;
    if (v === 'self') await chooseSelf(todayIso); else await chooseAccount(v, todayIso);
    redraw(container, () => render(container));
  });
  container.querySelectorAll('.renewal-tick').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const key = btn.dataset.key;
      const on = btn.dataset.on === '1';
      await tickMonth(key, on);
      redraw(container, () => render(container));
    });
  });
  const moveRenewals = () => {
    const n = moves.nudge;
    if (n) openMoveSheet({ accounts, toId: n.accountId, amount: n.left, today: todayIso, done: () => redraw(container, () => render(container)) });
  };
  container.querySelector('.renewal-move-btn')?.addEventListener('click', moveRenewals);
  const group = container.querySelector('.hv-group__d');
  group?.addEventListener('toggle', () => { premiumsOpen = group.open; });
  container.querySelector('[data-premiums]')?.addEventListener('click', async (e) => {
    const { premiums: act, key } = e.currentTarget.dataset;
    if (act === 'move') return moveRenewals();
    if (act === 'tick') {
      await tickMonth(key, true);
      return redraw(container, () => render(container));
    }
    const keepSelect = keepField();
    keepSelect?.scrollIntoView({ block: 'center' });
    keepSelect?.focus({ preventScroll: true });
  });

  container.querySelectorAll('.fixed-edit').forEach((btn) => {
    btn.addEventListener('click', async () => {
      // A yearly cost is a row in two places: come back to the one tapped.
      leftFrom = spotOf(container, `${btn.classList.contains('renewal-row') ? '.renewal-row' : ''}.fixed-edit[data-id="${btn.dataset.id}"]`);
      editingId = btn.dataset.id;
      await redraw(container, () => render(container));
      showStart(container.querySelector('#fixed-form'));
    });
  });

  // Save, Cancel and Remove all put you back on what you opened the form from.
  const closeForm = () => {
    editingId = null;
    const spot = leftFrom;
    leftFrom = null;
    return redraw(container, () => render(container)).then(() => backTo(container, spot));
  };

  const form = container.querySelector('#fixed-form');
  if (form) {
    // Show what the entered figure works out to per month as it's typed - the
    // whole point of asking for a frequency is that you see the real cost.
    const amountEl = form.querySelector('.ff-amount');
    const freqEl = form.querySelector('.ff-frequency');
    const previewEl = form.querySelector('#ff-preview');
    const dayField = form.querySelector('.ff-day-field');
    const renewsField = form.querySelector('.ff-renews-field');
    const periodLine = form.querySelector('[data-period]');
    const kindEls = [...form.querySelectorAll('.ff-kind')];
    const setAside = () => form.querySelector('.ff-kind:checked')?.value === 'aside';
    // Money set aside is monthly only (saveFixed), so a yearly one never reads as a reset.
    const refreshPeriod = wirePeriod(form, laneAccounts, cardCycle, () => ({ aside: setAside() && freqEl.value === 'monthly', resetDay: parseInt(form.querySelector('.ff-reset').value, 10) }));

    const updatePreview = () => {
      const minor = paiseFrom(amountEl.value);
      const freq = freqEl.value;
      // Money set aside has no day to be late on, so there is no day to ask
      // for. A thing that must be paid keeps its day.
      dayField.hidden = !hasDueDate(freq) || (freq === 'monthly' && setAside()) || Boolean(RENEWAL_MONTHS[freq]);
      renewsField.hidden = !RENEWAL_MONTHS[freq];
      periodLine.hidden = Boolean(RENEWAL_MONTHS[freq]);
      refreshPeriod();
      if (minor == null || freq === 'monthly') {
        previewEl.hidden = true;
        return;
      }
      const monthly = toMonthly(minor, freq);
      const yearly = toYearly(minor, freq);
      previewEl.hidden = false;
      previewEl.innerHTML = `That's <strong>${formatRupees(monthly)} a month</strong> - ${formatRupees(yearly)} a year.`;
    };
    amountEl.addEventListener('input', updatePreview);
    freqEl.addEventListener('change', updatePreview);
    for (const el of kindEls) el.addEventListener('change', updatePreview);
    updatePreview();

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const existing = editingId ? recurring.find((r) => r.id === editingId) : null;
      const label = form.querySelector('.ff-label').value.trim();
      const amount = paiseFrom(amountEl.value);
      if (!label || amount == null) return;
      const box = form.querySelector('.ff-cushion');
      await saveFixed(
        {
          cushion: box && box.checked !== box.defaultChecked ? box.checked : undefined,
          label,
          amount,
          frequency: freqEl.value,
          aside: setAside(),
          day: parseInt(form.querySelector('.ff-day').value, 10),
          renewsOn: form.querySelector('.ff-renews').value,
          categoryId: form.querySelector('.ff-category').value,
          accountId: form.querySelector('.ff-account').value,
          resetDay: parseInt(form.querySelector('.ff-reset').value, 10),
          matchText: form.querySelector('.ff-match').value.trim(),
          endMonth: form.querySelector('.ff-end').value, // YYYY-MM or ''
        },
        existing
      );
      closeForm();
    });
    // Removing is asked about first, and lives here (in the edit form) rather than as a cross on every row.
    form.querySelector('.ff-remove')?.addEventListener('click', async (e) => {
      // Read before the question: the browser clears e.currentTarget when the handler first waits, and the
      // removal after a confirmed hold then threw and removed nothing (owner, 29 Nov 2026).
      const id = e.currentTarget.dataset.id;
      const going = recurring.find((r) => r.id === id);
      const ok = await askConfirm({ title: 'Remove this commitment?', message: `"${going ? going.label : 'It'}" comes off your plan. Payments already saved are not touched.`, confirmLabel: 'Remove', danger: true });
      if (!ok) return;
      await remove('recurring', id);
      closeForm();
    });
    form.querySelector('.ff-cancel').addEventListener('click', () => closeForm());
  }

  const budgetAddBtn = container.querySelector('#budget-add-btn');
  if (budgetAddBtn) {
    budgetAddBtn.addEventListener('click', () => {
      leftFrom = spotOf(container, '#budget-add-btn');
      addingBudget = true;
      redraw(container, () => render(container)).then(() => showStart(container.querySelector('#budget-form')));
    });
  }
  const closeBudget = () => {
    addingBudget = false;
    const spot = leftFrom;
    leftFrom = null;
    return redraw(container, () => render(container)).then(() => backTo(container, spot));
  };

  const budgetFormEl = container.querySelector('#budget-form');
  if (budgetFormEl) {
    budgetFormEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const categoryId = budgetFormEl.querySelector('.bf-category').value;
      const amount = Math.round(parseFloat(budgetFormEl.querySelector('.bf-amount').value) * 100);
      if (!categoryId || !Number.isFinite(amount) || amount <= 0 || amount > MAX_PAISE) return;
      await setBudget(categoryId, amount);
      closeBudget();
    });
    budgetFormEl.querySelector('.bf-cancel').addEventListener('click', () => closeBudget());
  }

  container.querySelectorAll('.budget-remove').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await setBudget(btn.dataset.id, null);
      redraw(container, () => render(container));
    });
  });

  // Move a commitment up or down the list. Every commitment gets its place
  // number; only the ones whose number changed are saved.
  const sortBy = container.querySelector('#plan-sort');
  if (sortBy) {
    sortBy.addEventListener('change', () => {
      setAppearance('plan', sortBy.value);
      reordering = false;
      redraw(container, () => render(container));
    });
  }
  container.querySelector('#plan-sort-dir')?.addEventListener('click', () => {
    flipOrder('plan');
    reordering = false;
    redraw(container, () => render(container));
  });
  const reorderBtn = container.querySelector('#plan-reorder');
  if (reorderBtn) {
    reorderBtn.addEventListener('click', () => {
      reordering = !reordering;
      redraw(container, () => render(container));
    });
  }

  // Or drag a row by its grip: it lifts, the rows it passes slide aside, it settles in the gap.
  const gripped = [...container.querySelectorAll('.plan-row[data-id]')];
  if (gripped.length) {
    dragRows(gripped, [...container.querySelectorAll('.fixed-grip')], async (ids, changed) => {
      if (changed) {
        for (const [index, id] of ids.entries()) {
          const item = fixed.find((f) => f.id === id);
          if (item && item.sortOrder !== index) await put('recurring', { ...item, sortOrder: index });
        }
      }
      redraw(container, () => render(container));
    });
  }

  container.querySelectorAll('.fixed-move').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const order = fixed.map((f) => f.id);
      const from = order.indexOf(btn.dataset.id);
      const to = from + Number(btn.dataset.step);
      if (from < 0 || to < 0 || to >= order.length) return;
      [order[from], order[to]] = [order[to], order[from]];
      for (const [index, id] of order.entries()) {
        const item = fixed.find((f) => f.id === id);
        if (item.sortOrder !== index) await put('recurring', { ...item, sortOrder: index });
      }
      redraw(container, () => render(container));
    });
  });

  // Removing one of a pair. A commitment is a thing the person put there, so
  // it is asked about before it goes, the same as any other delete.
  container.querySelectorAll('.dupe-remove').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pair = doubled[Number(btn.dataset.pair)];
      const going = pair && [pair.a, pair.b].find((r) => r.id === btn.dataset.id);
      if (!going) return;
      const ok = await askConfirm({
        title: 'Remove this one?',
        message: isFixed(going)
          ? `"${going.label}" comes off your fixed costs. The payments themselves are untouched.`
          : `"${going.label}" stops being suggested. The payments themselves are untouched.`,
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
      // A cost the person typed in is theirs to delete. One Kawach spotted
      // cannot be: detectRecurring() writes its findings back on every Plan
      // and Summary render, so a deleted one returns on the next draw and
      // nothing appears to happen. Setting it aside is what makes a
      // suggestion stay gone, the same as Dismiss does below.
      if (isFixed(going)) await remove('recurring', going.id);
      else await put('recurring', { ...going, active: false });
      redraw(container, () => render(container));
    });
  });

  // Only the person can tell these apart, so send them to the evidence: every
  // payment of that size, across every month. One a month means it is on the
  // list twice; two a month means they are two real costs.
  container.querySelectorAll('.dupe-see').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pair = doubled[Number(btn.dataset.pair)];
      if (!pair) return;
      // payments of exactly that size (a typed number also matched any line with those digits in it)
      const detail = { view: 'transactions', amount: pair.amount };
      container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail }));
    });
  });

  // Two real costs can be the same size on the same day. Saying so keeps the
  // pair off this list without changing either of them.
  container.querySelectorAll('.dupe-keep').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const pair = doubled[Number(btn.dataset.pair)];
      if (!pair) return;
      await put('recurring', { ...pair.a, notDuplicateOf: [...(pair.a.notDuplicateOf || []), pair.b.id] });
      await put('recurring', { ...pair.b, notDuplicateOf: [...(pair.b.notDuplicateOf || []), pair.a.id] });
      redraw(container, () => render(container));
    });
  });

  container.querySelectorAll('.fixed-delete').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await remove('recurring', btn.dataset.id);
      redraw(container, () => render(container));
    });
  });

  container.querySelectorAll('.go-loan').forEach((btn) => {
    btn.addEventListener('click', () => {
      container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'accounts' } }));
    });
  });

  // Dismissing keeps it out of the suggestions for good, without touching
  // the payments themselves.
  container.querySelectorAll('.dismiss-detected').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = detected.find((x) => x.id === btn.dataset.id);
      if (!d) return;
      await put('recurring', { ...d, active: false });
      redraw(container, () => render(container));
    });
  });

  container.querySelectorAll('.promote-detected').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const d = detected.find((x) => x.id === btn.dataset.id);
      await put('recurring', commitmentFromSuggestion(d, `fixed-${newId()}`, 'plan-suggestion'));
      redraw(container, () => render(container));
    });
  });
}

function budgetCard(b) {
  const { icon: mark, color } = categoryStyle(b.name);
  const width = Math.min(100, Math.round(b.pct * 100));
  return `
    <div class="budget-card">
      <div class="k-row budget-row">
        <span class="k-icon" style="--k-tint:${color}">${mark}</span>
        <span class="k-row__body">
          <span class="k-row__title">${escapeHtml(b.name)}</span>
          <span class="k-row__meta">${
            b.state === 'over' ? `Over by ${formatRupees(-b.left)}` : `${formatRupees(b.left)} left this month`
          }</span>
        </span>
        <span class="k-row__value budget-nums">${formatRupees(b.spent)}<span class="muted"> / ${formatRupees(b.limit)}</span></span>
        <span class="plan-row__actions">
          <button type="button" class="icon-btn budget-remove" data-id="${b.categoryId}" aria-label="Remove the budget for ${escapeHtml(b.name)}">${icon('close')}</button>
        </span>
      </div>
      <div class="k-meter budget-meter"><div class="k-meter__fill budget-fill ${b.state === 'ok' ? '' : b.state}" style="width:${width}%"></div></div>
    </div>
  `;
}

function budgetForm(categories) {
  return `
    <form class="totals-card" id="budget-form">
      <label class="field">
        <span>Category</span>
        <select class="bf-category" required>
          ${az(categories, 'name').map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span>Monthly limit</span>
        <input type="number" class="bf-amount" inputmode="decimal" step="0.01" min="0.01" placeholder="8000" required>
      </label>
      <button type="submit" class="btn-primary">Set budget</button>
      <button type="button" class="btn-tiny bf-cancel btn-block" style="margin-top:var(--space-xs)">Cancel</button>
    </form>
  `;
}

// A loan's EMI, shown with the rest so the list adds up. It's changed on the
// loan account itself, not here.
function loanRow(item, paidFrom) {
  return `
    <div class="plan-row-wrap">
      <button type="button" class="k-row plan-row plan-row__main go-loan" aria-label="Edit ${escapeHtml(item.label)} on Accounts">
        <span class="k-icon" style="--k-tint:var(--k-violet)">${icon('accounts')}</span>
        <span class="k-row__body">
          <span class="k-row__title">${escapeHtml(item.label)}</span>
          <span class="k-row__meta">${ordinal(item.dayOfMonth)} · ${paidFrom ? escapeHtml(paidFrom) : 'bank'} · loan</span>
        </span>
        <span class="k-row__value plan-row__amount out">${formatRupees(item.amount)}</span>
      </button>
    </div>`;
}

// 8.5: the plan for a yearly cost, in the budget's own terms (js/renewal-plan.js): the slice, what is kept back so far, and what is short.
// A policy shows these on its own page (js/views/policies.js).
function planLines(item, today, slice, pot) {
    const p = withPot(renewalPlan(item, today), item, pot);
    if (!p) return '';
    // Non-breaking spaces keep "so far" and "added 20 Nov" whole, so a wrap never leaves half of either on its own line.
    // Short on purpose (owner, 30 Nov 2026: "too much text"): one line of figures, and one more only when a cost added late is short.
    const lines = [`${formatRupees(slice ?? p.slice)} a month · ${formatRupees(p.heldSoFar)} so far`];
    if (p.shortBy) lines.push(`${formatRupees(p.shortBy)} short by ${formatDateNice(p.due).replace(/ /g, ' ')}`);
    return lines.map((l, i) => `<span class="k-row__meta renewal-plan${i ? ' is-short' : ''}">${escapeHtml(l)}</span>`).join('');
}

/* 8.6: "Where do you keep it?", asked once; once answered it is one line with "change", and under it this month: moved, part or not yet,
 * worked out from the real payments into that account (js/renewal-moves.js), or ticked by the person when it is kept somewhere Kawach
 * cannot see. Earlier months wait behind a tap (8.8). */
function renewalKeep({ keep, months, places, keepName }) {
  const val = !keep ? '' : keep.self ? 'self' : keep.accountId;
  const select = `<label class="renewal-keep"${keep ? ' hidden' : ''}><span>Where do you keep it?</span><select id="renewal-keep" aria-label="Where renewal money is kept">${keep ? '' : '<option value="">Choose one</option>'}${az(places, 'label').map((a) => `<option value="${a.id}"${val === a.id ? ' selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}<option value="self"${val === 'self' ? ' selected' : ''}>Somewhere else: I tick it myself</option></select></label>`;
  if (!keep) return `<div class="renewal-keepbox">${select}<p class="renewal-hint">Your savings accounts, A to Z. Or "Somewhere else" for a chit fund, gold or cash.</p></div>`;
  const when = (m) => (m.date ? ` on ${formatDateNice(m.date)}` : '');
  // This month is in the box above (savedBoxes) unless it is ticked by hand; earlier months are the short record behind "All months".
  const row = (m, now) => {
    let sub;
    let st = '';
    if (m.byMove) {
      sub = now ? 'moved' : `${formatRupees(m.moved)} moved`;
      st = '<span class="st y">moved ✓</span>';
    } else if (keep.self) {
      sub = m.status === 'moved' ? (now ? 'moved' : 'ticked') : now ? 'not ticked yet' : 'not ticked';
      st = m.status === 'moved'
        ? `<button type="button" class="renewal-tick st y" data-key="${m.key}" data-on="0" aria-label="Untick ${monthShort(m.key)}">done ✓</button>`
        : `<button type="button" class="renewal-tick st" data-key="${m.key}" data-on="1">Tick it</button>`;
    } else if (m.status === 'moved' && m.marked && !m.date) {
      // No move that month: you marked them paid yourself.
      sub = `${formatRupees(m.moved)} marked paid`;
      st = '<span class="st y">paid ✓</span>';
    } else if (m.status === 'moved') {
      sub = `${formatRupees(m.moved)}${now ? '' : ' moved'}${when(m)}`;
      st = '<span class="st y">moved ✓</span>';
    } else if (m.status === 'part') {
      sub = `${formatRupees(m.moved)} of ${formatRupees(m.slice)}${when(m)}`;
      st = '<span class="st pa">part</span>';
    } else if (m.status === 'missed') {
      sub = 'nothing moved';
      st = '<span class="st n">missed</span>';
    } else {
      sub = 'not moved yet';
    }
    return now
      ? `<div class="renewal-month is-now"><div>${monthWord(m.key)}: ${sub}</div>${st}</div>`
      : `<div class="renewal-month"><div>${monthShort(m.key)}<small>${sub}</small></div>${st}</div>`;
  };
  const [current, ...older] = months;
  return `<div class="renewal-keepbox"><p class="renewal-where">Kept ${keep.self ? 'somewhere else' : `in ${escapeHtml(keepName || '')}`} · <button type="button" class="renewal-change" aria-expanded="false">change</button></p>${select}${current && keep.self ? row(current, true) : ''}${older.length ? `<details class="renewal-older"><summary>All months</summary>${older.map((m) => row(m)).join('')}</details>` : ''}</div>`;
}

/* 9.3 (the owner's pick S1, mockups/9.19-moved-and-saved): how much is saved for the yearly costs and how much is left, this month and for
 * all of them. The month reads the same sum Left to spend uses (figures.putAway); until a move has said it was for them, what reached the
 * account they are kept in, never beyond the share. The year waits for the first such move: before it there is nothing to add up. */
function savedBoxes(saving, today, { away, pot, months }) {
  const need = away ? away.held : monthlySlice(saving);
  // the record below can know more than the moves do: a month ticked by hand, or moved by "Move it" before 9.3
  const put = Math.max(pot && away ? away.put : 0, Math.min(need, months[0]?.moved || 0));
  const left = Math.max(0, need - put);
  const extra = pot && away ? away.extra : 0;
  const over = Math.max(0, put - need);
  const bar = (got, more, all) => `<div class="pv-bar" aria-hidden="true"><i style="width:${((got / Math.max(1, all)) * 100).toFixed(1)}%"></i>${more > 0 ? `<i class="x" style="width:${((more / Math.max(1, all)) * 100).toFixed(1)}%"></i>` : ''}</div>`;
  const cell = (word, value, cls = '') => `<span${cls ? ` class="${cls}"` : ''}>${word}<b class="mx-num">${value}</b></span>`;
  // More than the month's share is extra, unless it makes up for months that moved less (js/put-away.js).
  const third = extra > 0 ? cell('Extra', formatRupees(extra), 'ok') : over > 0 ? cell('Caught up', formatRupees(over), 'ok') : '';
  const ahead = pot && away && away.ahead >= 100 && pot.next?.due ? `<p class="mv-say">${formatRupees(Math.min(away.ahead, pot.saved))} ahead. It fills the ${INSURANCE.test(pot.next.item.label || '') || pot.next.item.policy ? 'policy' : 'one'} due first, ${formatDateNice(pot.next.due).replace(/ /g, ' ')}.</p>` : '';
  const all = saving.every((i) => i.policy || INSURANCE.test(i.label || '')) ? 'All policies' : 'All of them';
  return `<div class="pv pv-month"><div class="pv-big"><span>${monthWord(today.slice(0, 7))}</span><b class="mx-num">${formatRupees(put)}</b></div>${bar(put - over, over, Math.max(put, need))}
      <div class="pv-three">${cell('Needed', formatRupees(need))}${cell('Left', formatRupees(left))}${third}</div>${ahead}</div>
    ${pot
      ? `<div class="pv pv-year"><div class="pv-big"><span>Saved for the year</span><b class="mx-num">${formatRupees(pot.saved)}</b></div>${bar(Math.min(pot.saved, pot.all), 0, pot.all)}
      <div class="pv-three">${cell(all, formatRupees(pot.all))}${cell('Left to save', formatRupees(pot.left))}${pot.next?.due ? cell('Next due', formatDateNice(pot.next.due)) : ''}</div></div>`
      : ''}`;
}

/* 8.8 (the owner's pick, 4 Dec 2026): insurance and renewals are ONE list - the same policies sat in two, one for what to save and one
 * for when they renew. A policy opens its own page, where "saved so far" and "short by" now are; any other yearly cost keeps its plan
 * lines here and opens its form. Under it, the one-time bills (5.85).
 * `moveInRow`: the premiums row above already offers this month's move, so the line offering it a second time is left out (4 Dec). */
function moreLines(items, unpaidBills, today, moves, moveInRow, inBusiness = false) {
  const saving = items.filter(renews);
  const slices = shownSlices(saving);
  const listed = [...saving, ...items.filter((f) => isPolicy(f) && !renews(f))];
  const ahead = new Map(renewalsAhead(saving, today).map((r) => [r.item.id, r.due]));
  const at = (iso) => new Date(`${iso}T12:00:00`).getTime();
  const when = (days) => (days < 0 ? `${-days} day${days === -1 ? '' : 's'} ago` : days === 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 60 ? `in ${days} days` : '');
  const rows = listed
    .map((item) => {
      const due = ahead.get(item.id) || (isPolicy(item) ? policyDue(item) : null);
      return { item, due, days: due ? Math.round((at(due) - at(today)) / 86400000) : null };
    })
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'))
    .map(({ item, due, days }) => {
      const policy = isPolicy(item);
      const first = due ? [formatDateNice(due), when(days)].filter(Boolean).join(' · ') : renews(item) ? 'Add the date it renews' : kindLabel(item);
      const part = !policy ? '' : renews(item) ? ` · ${formatRupees(slices.get(item.id))} a month` : ' · paid every month';
      return `<button type="button" class="k-row renewal-row ${policy ? 'policy-open' : 'fixed-edit'}${due && days <= 7 ? ' is-soon' : ''}" data-id="${item.id}">
          <span class="lg-ico t4">${categoryStyle(policy ? 'insurance' : item.label).icon}</span>
          <span class="k-row__body"><span class="k-row__title">${escapeHtml(item.label)}</span><span class="k-row__meta">${escapeHtml(first + part)}</span>${policy ? '' : planLines(item, today, slices.get(item.id), moves?.pot)}</span>
          <span class="k-row__value">${formatRupees(item.amount)}</span>
        </button>`;
    })
    .join('');
  const owed = unpaidBills.reduce((t, r) => t + r.amount, 0);
  const next = [...unpaidBills].sort((a, b) => (a.once.dueOn < b.once.dueOn ? -1 : 1))[0];
  // Two headings, one card each: the bills card used to sit straight under "Insurance" and read as part of it.
  return `<div class="plan-ins">${sectionHead('Insurance and renewals', `<button type="button" id="plan-policies" class="lg-addlink">Add ${icon('add')}</button>`)}
    ${
      listed.length
        ? `${saving.length && moves && !inBusiness ? savedBoxes(saving, today, moves) : ''}${moves && moves.nudge && !moveInRow ? `<div class="renewal-nudge"><span>${escapeHtml(nudgeWords(moves.nudge))}</span><button type="button" class="renewal-move-btn">Move it</button></div>` : ''}
      <div class="lg-card renewals plan-policies-card">${
        !saving.length ? '' : inBusiness ? `<div class="renewal-total"><span>Save each month</span><strong>${formatRupees(monthlySlice(saving))}</strong></div>${renewalKeep(moves)}` : renewalKeep(moves)
      }${rows}</div>`
        : '<p class="muted-note ps-none">No policies yet. Add one to see when its premium is due.</p>'
    }
    ${sectionHead('One-time bills')}
    <div class="lg-card plan-bills-card"><button type="button" class="lg-row two" id="plan-bills"><span class="lg-ico t2">${icon('bill')}</span><span class="nm"><span class="n">${
      unpaidBills.length ? `${unpaidBills.length} to pay · ${formatRupees(owed)}` : 'Nothing due once'
    }</span><span class="m">${
      unpaidBills.length
        ? `next ${escapeHtml(next.label)} ${formatDateNice(next.once.dueOn)}`
        : inBusiness
          ? 'A supplier, a repair, a licence: due once, held out of the month it falls in'
          : 'A school fee, a repair, a wedding gift: due once, held out of Left to spend in its month'
    }</span></span><span class="amt">${icon('forward')}</span></button></div></div>`;
}

/* NEW (5.32): the three months after this one - what is left of the money coming in once the
 * fixed costs and your saving are out - with the renewals that make a month heavy named.
 * A month that comes up short says so in words and in red. Fixed costs only: everyday
 * spending is what the figure is for (js/forecast.js). */
/* The coming months. A cost skipped for this month is not in this month's figures but is back in the next, so
 * `skipped` (its items) is counted in every month ahead: skipping once must not hide a short month. */
export function comingMonths(figures, today, skipped = [], count = 3) {
  if (!figures || figures.limit == null) return [];
  const income = figures.limit + figures.budgetItems.reduce((t, b) => t + b.amount, 0) + (figures.keep || 0);
  const items = [...figures.budgetItems.map((b) => b.item), ...skipped.filter((s) => !figures.budgetItems.some((b) => b.item.id === s.id))];
  return forecast({ items, income, keep: figures.keep || 0, today, months: count });
}

/* Months that say the same thing (nothing due, the same amount free) are shown once; a month that differs brings them all back. */
export const monthsAlike = (months) => months.length > 1 && months.every((m) => !m.short && !m.renewals.length && m.free === months[0].free && m.costs === months[0].costs);

const monthWord = (key) => new Date(`${key}-01T12:00`).toLocaleDateString('en-IN', { month: 'long' });

/* Haven (5.52): Plan in the prototype's order - what is short, what is still to pay, the commitments, the next three
 * months - and then the rest of what Plan has (the budget, its parts, goals, budgets), which the prototype does not
 * show. The pieces are the screen's own; they are moved, not rebuilt, so every button keeps working. */
function havenArrange(container, figures, todayIso, skipped, kindOf) {
  const kids = () => [...container.children];
  const headBefore = (el) => (el && el.previousElementSibling && el.previousElementSibling.classList.contains('section-head') ? el.previousElementSibling : null);
  const notes = kids().filter((n) => n.classList.contains('plan-flag'));
  const month = container.querySelector('[data-hv-box]');
  const monthWrap = container.querySelector('.plan-month');
  const commitHead = kids().find((n) => n.classList.contains('section-head') && /^(Commitments|Fixed costs)$/.test(n.querySelector('h3')?.textContent.trim() || ''));
  const commitList = commitHead && commitHead.nextElementSibling;
  // What sits under the list: the Add button. (Until 7.14 the form took its place while adding and had to be carried up with it, or it opened
  // at the bottom of the page; adding is a sheet now.)
  const addEls = [];
  for (let n = commitList && commitList.nextElementSibling; n && n.id === 'plan-add-btn'; n = n.nextElementSibling) addEls.push(n);
  // the budget, its amounts, the goals and the insurance follow the months, in the order of the shown screens
  const budget = kids().find((n) => n.classList.contains('pl-top') || n.classList.contains('hero'));
  const sums = container.querySelector(':scope > .plan-sums');
  const goals = container.querySelector(':scope > .plan-goals');
  // the old headings and wrappers that the prototype's blocks replace
  const oldMonthHead = headBefore(monthWrap);
  const hvForecast = document.createElement('div');
  hvForecast.className = 'hv-screen hv-plan-forecast';
  hvForecast.innerHTML = havenForecast(figures, todayIso, skipped);
  const ordered = [...notes.map((n) => { n.classList.add('hv-note-wrap'); return n; })];
  if (month) ordered.push(month);
  if (commitHead && commitList) ordered.push(commitHead, commitList, ...addEls);
  // In the Budget part (7.14) the month's budget comes first, then the amounts behind it, then the months ahead.
  ordered.push(...[budget, sums].filter(Boolean));
  if (hvForecast.innerHTML.trim()) ordered.push(hvForecast);
  // Insurance and one-time bills are bills, so they stay where the source puts them, under the commitments (7.16), not with the goals.
  ordered.push(...[goals].filter(Boolean));
  if (month && monthWrap) monthWrap.before(month); // keep it inside the page while the wrapper is checked
  const keepWrap = monthWrap && [...monthWrap.children].some((c) => c !== month);
  if (!keepWrap) monthWrap?.remove();
  else monthWrap.classList.add('hv-month-extra');
  if (!keepWrap) oldMonthHead?.remove();
  container.prepend(...ordered);
  // js/mix.js: the month's plan as a bar or a flower of the costs by kind, in the place of the "This month" box, which css/mix.css
  // hides under it. The notices stay above it and the tabs below.
  if (figures && month && !container.querySelector('.mx-plan')) {
    month.insertAdjacentHTML('beforebegin', mixPlan(figures, new Date(`${todayIso}T12:00`).toLocaleDateString('en-GB', { month: 'long' }), kindOf));
    wireMixPlan(container);
  }
  wireHaven(container);
  // The Plan tab carries a dot only while a cost needs you (js/free-to-spend-parts.js, the same rule Summary uses).
  setDueDot(needsYou(figures && figures.tracker, isoLocal(new Date())));
}

/* Plan in three parts (7.14). "This month" and anything that needs attention stay on top whatever is chosen; below them a switch
 * shows Costs (the commitments, adding one, renewals, insurance, one-time bills, subscriptions, what may be listed twice), Budget (the
 * month's budget, the amounts behind it, the next months, category budgets) or Goals (only what is being saved towards: a trip, a thing
 * to buy; an insurance premium or a one-time bill is a bill, so it is a cost). Blocks are tagged, never moved, so every
 * button keeps working, and a block that is not named here lands in Costs rather than vanishing. Drawn first as mockups/7.18-plan-steps.
 * Returns the function that shows a part by name. */
const LAYERS = [['costs', 'Costs'], ['budget', 'Budget'], ['goals', 'Goals']];
function layerPlan(container, counts) {
  const kids = [...container.children];
  const layers = new Map();
  // Backwards, so a heading takes the part of what follows it.
  for (let i = kids.length - 1; i >= 0; i--) {
    const n = kids[i];
    const head = n.classList.contains('section-head') ? n.querySelector('h3')?.textContent.trim() : null;
    let l = 'costs';
    if (n.matches('.plan-flag, .hv-note-wrap, .mx-plan, [data-hv-box], .plan-month, .hv-month-extra') || head === 'This month') l = null;
    else if (n.matches('.pl-top, .hero, .plan-sums, .plan-meter, .hv-plan-forecast, #budget-form, .budget-card') || head === 'Category budgets') l = 'budget';
    else if (n.matches('.plan-goals')) l = 'goals';
    else if (head) l = layers.get(kids[i + 1]) || 'costs';
    layers.set(n, l);
  }
  const bar = document.createElement('div');
  bar.className = 'pl-layers';
  bar.id = 'plan-layers';
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Parts of Plan');
  bar.innerHTML = LAYERS.map(([key, name]) => `<button type="button" data-layer-tab="${key}" aria-pressed="false">${name}${counts[key] ? `<small>${escapeHtml(counts[key])}</small>` : ''}</button>`).join('');
  container.insertBefore(bar, kids.find((n) => layers.get(n)) || null);
  const show = (name) => {
    layer = LAYERS.some(([key]) => key === name) ? name : 'costs';
    container.dataset.layer = layer;
    for (const n of kids) {
      const l = layers.get(n);
      if (l) n.dataset.pl = l;
      n.classList.toggle('pl-off', Boolean(l) && l !== layer);
    }
    bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layerTab === layer)));
  };
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    show(b.dataset.layerTab);
    // The part is shorter or longer than the one before: bring its top into view when the switch has scrolled out of it.
    if (bar.getBoundingClientRect().top < 0) bar.scrollIntoView({ block: 'start' });
  });
  show(layer);
  return show;
}

/* The rest of the year (5.84), behind the "The whole year" link: the same calm rows, each month with its year, and the money a policy pays back
 * (an endowment, a money-back plan) in the month it arrives. That money is shown, never counted, until it is in the bank. */
function yearFold(rest, figures, today, skipped, row) {
  const items = [...figures.budgetItems.map((b) => b.item), ...skipped.filter((s) => !figures.budgetItems.some((b) => b.item.id === s.id))];
  const coming = maturitiesAhead(items, today, 12);
  const monthYear = (iso) => new Date(`${iso.slice(0, 7)}-01T12:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const pays = coming
    .map((c) => `<div class="lg-yrow"><span class="n">${monthYear(c.on)}<i>${escapeHtml(c.item.label)} pays back, counted only when it arrives</i></span><b class="hv-amt">${c.amount ? `+${formatRupees(c.amount)}` : ''}</b></div>`)
    .join('');
  return `<div class="hv-fold" id="hv-year"><div><div class="lg-card lg-yearlist">${rest.map((m) => row(m, true)).join('')}${pays}</div></div></div>`;
}

function havenForecast(figures, today, skipped) {
  const whole = comingMonths(figures, today, skipped, 12);
  const months = whole.slice(0, 3);
  const rest = whole.slice(3);
  if (!months.length) return '';
  const ahead = bankAhead({ bankAfter: figures.bankAfterBills, freeNow: figures.free, months, keep: figures.keep || 0 });
  const long = (key) => new Date(`${key}-01T12:00`).toLocaleDateString('en-IN', { month: 'long' });
  const short = (key) => new Date(`${key}-01T12:00`).toLocaleDateString('en-IN', { month: 'short' });
  const keep = figures.keep || 0;
  const usedOf = (m) => { const income = m.costs + keep + m.free; return income > 0 ? Math.min(1, (m.costs + keep) / income) : 1; };
  const what = (m) => (m.renewals.length ? `${escapeHtml(m.renewals[0].label)} ${formatRupees(m.renewals[0].amount)} due${m.renewals.length > 1 ? ` and ${m.renewals.length - 1} more` : ''}` : 'usual month');
  // One calm column a month: what is left after fixed costs and saving (or how much more they are than what comes in), and a little bar
  // for how much of what comes in they take. No alarm: it is arithmetic, and what to do about it is Plan's own.
  const col = (m) => `<div class="lg-m${m.short ? ' over' : ''}"><span class="mn">${short(m.key)}</span><b class="hv-amt">${formatRupees(m.short ? -m.free : m.free)}</b><span class="lg-pbar"><i style="width:${(usedOf(m) * 100).toFixed(0)}%"></i></span><span class="cap" title="${m.short ? 'over' : 'free'} · ${what(m)}">${m.short ? 'over' : 'free'} · ${what(m)}</span></div>`;
  const yrow = (m) => `<div class="lg-yrow${m.short ? ' over' : ''}"><span class="n">${long(m.key)} ${m.key.slice(0, 4)}<i>${what(m)}</i></span><b class="hv-amt">${m.short ? `${formatRupees(-m.free)} over` : `${formatRupees(m.free)} free`}</b><span class="lg-edge" aria-hidden="true"><i style="width:${(usedOf(m) * 100).toFixed(0)}%"></i></span></div>`;
  const last = ahead ? ahead.spend[months.length - 1] : null;
  const alike = monthsAlike(months);
  const one = `<div class="lg-m"><span class="mn">${short(months[0].key)} to ${short(months[months.length - 1].key)}</span><b class="hv-amt">${formatRupees(months[0].free)}</b><span class="lg-pbar"><i style="width:${(usedOf(months[0]) * 100).toFixed(0)}%"></i></span><span class="cap">free each month, nothing due</span></div>`;
  const refund = figures.refundInBankCheck || 0;
  const over = months.filter((m) => m.short);
  const why = over.length
    ? `<p class="hv-muted hv-monthnote">${over.length === months.length ? 'Each of these months' : `${over.map((m) => long(m.key)).join(' and ')}`}: fixed costs and saving come to more than comes in. Saving less, or trimming a flexible cost, closes it.</p>`
    : '';
  const bank = ahead && last < 0 ? `<p class="hv-muted hv-monthnote">Your bank by then, if you spend what is free: ${formatRupees(-last)} short${refund > 0 ? `, before the ${formatRupees(refund)} your employer owes you` : ''}.</p>` : '';
  return `<div class="lg-sec"><h2>Next 3 months</h2>${whole.length > 3 ? `<button type="button" class="lg-linkbtn" data-hv-fold="hv-year" aria-expanded="false">The whole year ${icon('forward')}</button>` : ''}</div>
    <div class="lg-card lg-months${alike ? ' lg-months--one' : ''}">${alike ? one : months.map(col).join('')}</div>${why || bank ? `<div class="hv-notes">${why}${bank}</div>` : ''}${whole.length > 3 ? yearFold(rest, figures, today, skipped, yrow) : ''}`;
}

/* NEW (5.30): the repeating payments you could cancel, biggest year first: what each
 * costs a month, when it last billed, and the year's cost. A monthly one that has not
 * billed for over 45 days says so. Each opens its form, where it can be ended. */
function subscriptionsList({ list, yearly }) {
  if (!list.length) return '';
  return `${sectionHead('Subscriptions')}
    <div class="totals-card subscriptions subs-card">
      <div class="k-row subs-total"><span class="k-row__body"><span class="k-row__title">${list.length} on your cards</span></span><span class="k-row__value">${formatRupees(yearly)} a year</span></div>
      ${list
        .map(({ item, monthly, yearly: y, last, stale }) => `<button type="button" class="k-row subs-row fixed-edit${stale ? ' is-stale' : ''}" data-id="${item.id}">
          <span class="k-row__body"><span class="k-row__title">${escapeHtml(item.label)}</span><span class="k-row__meta">${formatRupees(monthly)} a month · ${last ? `${stale ? 'not charged since' : 'last charged'} ${formatDateNice(last)}` : 'no charge seen yet'}</span></span>
          <span class="k-row__value">${formatRupees(y)}</span>
        </button>`)
        .join('')}
    </div>`;
}

function fixedRow(f, categories, paidFrom, index, count) {
  const cat = categories.find((c) => c.id === f.categoryId);
  const { icon: mark, color } = categoryStyle(cat?.name || f.label);
  const freq = frequencyOf(f);
  const monthly = monthlyAmountOf(f);
  const isMonthly = freq === 'monthly';

  // For anything that isn't already monthly, show both figures: what you
  // actually pay, and what it costs you per month. The second number is the
  // one people never work out for themselves.
  const when = isMonthly
    ? f.spread
      ? 'bit by bit'
      : ordinal(f.dayOfMonth)
    : renews(f)
      ? `${formatRupees(f.amount)} ${frequencyShort(freq)} · ${f.renewsOn ? `next ${formatDateNice(nextRenewal(f, isoLocal(new Date())))}` : 'date not set'}`
      : `${formatRupees(f.amount)} ${frequencyShort(freq)}${hasDueDate(freq) ? ` · around the ${ordinal(f.dayOfMonth)}` : ''}`;
  const parts = [when];
  if (f.emi) parts.push(`EMI ${f.emi.current}/${f.emi.total}`);
  parts.push(f.accountId === 'cash' ? 'cash' : paidFrom ? escapeHtml(paidFrom) : 'bank');
  // Under the cash rule the ATM plan stays set aside, and cash you write down draws it down (js/cash.js).
  if (cashRuleOn && isAtmPlan(f)) {
    parts.length = 0;
    parts.push('cash', 'cash you write down comes off it');
  }

  const inner = `
      <span class="k-icon" style="--k-tint:${color}">${mark}</span>
      <span class="k-row__body">
        <span class="k-row__title">${escapeHtml(f.label)}</span>
        <span class="k-row__meta">${parts.join(' · ')}</span>
      </span>
      <span class="k-row__value plan-row__amount out">${formatRupees(monthly)}${isMonthly ? '' : '<span class="muted freq-per-month">/mo</span>'}</span>`;

  if (reordering) {
    return `
      <div class="k-row plan-row" data-id="${f.id}">
        ${inner}
        <span class="plan-row__actions">
          <button type="button" class="icon-btn fixed-grip" aria-label="Drag ${escapeHtml(f.label)} to move it" title="Drag to move">${icon('grip')}</button>
          <button type="button" class="icon-btn fixed-move" data-id="${f.id}" data-step="-1" aria-label="Move ${escapeHtml(f.label)} up" ${index === 0 ? 'disabled' : ''}>${icon('up')}</button>
          <button type="button" class="icon-btn fixed-move" data-id="${f.id}" data-step="1" aria-label="Move ${escapeHtml(f.label)} down" ${index === count - 1 ? 'disabled' : ''}>${icon('arrow-down')}</button>
        </span>
      </div>`;
  }

  return `
    <div class="plan-row-wrap">
      <button type="button" class="k-row plan-row plan-row__main fixed-edit" data-id="${f.id}" aria-label="Edit ${escapeHtml(f.label)}">
        ${inner}
      </button>
      <button type="button" class="icon-btn plan-row__remove fixed-delete" data-id="${f.id}" aria-label="Remove ${escapeHtml(f.label)}">${icon('close')}</button>
    </div>
  `;
}

// `item` is the commitment being edited, or null when adding a new one.
// `inCushion` is true at home when editing: the safety cushion is a home figure, and a new cost starts on the app's own rule.
function fixedForm(categories, accounts, item, cardCycle = null, inCushion = false) {
  const v = item || {};
  const freqNow = item ? frequencyOf(item) : DEFAULT_FREQUENCY;
  const selected = (a, b) => (a === b ? 'selected' : '');
  return `
    <form class="totals-card" id="fixed-form">
      <label class="field">
        <span>What is it</span>
        <input type="text" class="ff-label" placeholder="e.g. House loan EMI, School fees, ATM cash" value="${escapeHtml(v.label || '')}" required>
      </label>
      ${item && item.policy ? `<p class="muted-note">This is an insurance policy: <button type="button" class="btn-tiny policy-open" data-id="${item.id}">open its details</button></p>` : ''}
      <label class="field">
        <span>Amount each time</span>
        <input type="number" class="ff-amount" inputmode="decimal" step="0.01" min="0.01" placeholder="68000" value="${v.amount ? (v.amount / 100).toFixed(2).replace(/\.00$/, '') : ''}" required>
      </label>
      <label class="field">
        <span>How often</span>
        <select class="ff-frequency">
          ${Object.entries(FREQUENCIES)
            .map(([key, f]) => `<option value="${key}" ${selected(key, freqNow)}>${f.label}</option>`)
            .join('')}
        </select>
      </label>
      <p class="freq-preview" id="ff-preview" hidden></p>
      ${paidFromField(accounts, v, cardCycle, { withReset: true })}
      <fieldset class="type-field">
        <legend>What kind of money is this</legend>
        <label class="type-choice">
          <input type="radio" name="ff-kind" value="must" class="ff-kind" ${isSetAside(v) ? '' : 'checked'}>
          <span><strong>Must be paid</strong><span class="muted-note">Rent, an EMI, a bill. It has a day, and Kawach tells you if it has not been seen yet.</span></span>
        </label>
        <label class="type-choice">
          <input type="radio" name="ff-kind" value="aside" class="ff-kind" ${isSetAside(v) ? 'checked' : ''}>
          <span><strong>Set aside</strong><span class="muted-note">Money kept back for groceries, fuel, Amazon Pay and the like. Spend all of it, some of it or none of it. It has no day to miss.</span></span>
        </label>
      </fieldset>
      <label class="field ff-day-field">
        <span>Day of month it goes out</span>
        <input type="number" class="ff-day" min="1" max="31" placeholder="1" value="${v.dayOfMonth || ''}">
      </label>
      <!-- NEW (5.21): what renews every three, six or twelve months has a
           date, not a day: which month it falls in is the whole point. -->
      <label class="field ff-renews-field">
        <span>Next due</span>
        <input type="date" class="ff-renews" value="${v.renewsOn ? nextRenewal(v, isoLocal(new Date())) : ''}">
      </label>
      <details class="k-disclose ff-more" ${v.endDate || v.matchText || v.categoryId ? 'open' : ''}>
      <summary>More details <span class="muted">(optional)</span></summary>
      ${moreFields(categories, accounts, v)}
      </details>
      ${inCushion && item ? `<label class="checkbox-row"><input type="checkbox" class="ff-cushion" ${countsInCushion(item) ? 'checked' : ''}><span>Count in safety cushion</span></label>` : ''}
      <button type="submit" class="btn-primary">${item ? 'Save' : 'Add'}</button>
      <button type="button" class="btn-tiny ff-cancel btn-block" style="margin-top:var(--space-xs)">Cancel</button>
      ${item ? '<button type="button" class="btn-tiny ff-remove btn-block" data-id="' + item.id + '" style="margin-top:var(--space-xs);color:var(--out)">Remove this commitment</button>' : ''}
    </form>
  `;
}

// "2027-04" and due on the 8th -> 2027-04-08, clamped to the month's end.
function lastPaymentInMonth(yearMonth, dayOfMonth) {
  const [y, m] = yearMonth.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  return isoLocal(new Date(y, m - 1, Math.min(dayOfMonth || 1, lastDay)));
}

// A rough read on typical income: the average of whatever landed in the
// Income category over the last few months. Only a starting point.
function suggestIncome(transactions, categories) {
  const incomeCat = categories.find((c) => c.name.toLowerCase() === 'income');
  if (!incomeCat) return null;
  const now = new Date();
  const cutoff = isoLocal(new Date(now.getFullYear(), now.getMonth() - 3, 1));
  const credits = transactions.filter((t) => t.categoryId === incomeCat.id && t.direction === 'credit' && !t.isTransfer && t.date >= cutoff);
  if (credits.length === 0) return null;
  const months = new Set(credits.map((t) => t.date.slice(0, 7))).size || 1;
  return Math.round(credits.reduce((s, t) => s + t.amount, 0) / months);
}

