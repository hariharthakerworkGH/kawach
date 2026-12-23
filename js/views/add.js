import { sortCommitments, sortAccounts, az } from '../list-order.js';
import { holdFocus } from '../overlay.js';
import { put, getAll, newId, getSetting } from '../db.js';
import { icon } from '../icons.js';
import { wireHaven, saveMorph, markWaiting } from '../haven-ui.js';
import { keypadLife } from '../haven-life.js';
import { CASH_ACCOUNT_ID } from '../config.js';
import { categoryStyle } from '../category-style.js';
import { showToast } from '../toast.js';
import { FREQUENCIES, DEFAULT_FREQUENCY, toMonthly, toYearly, isoLocal, clockOf } from '../frequency.js';
import { formatCurrency, formatRupees, formatDateNice } from '../format.js';
import { unsettledCosts } from '../reimbursable.js';
import { displayName } from './transactions.js';
import { MAX_PAISE, paiseFrom } from '../records.js';
import { isLiveCommitment } from '../commitments.js';
import { isBusinessCategory, isBusinessAccount, activeSpace, accountInSpace } from '../business.js';
import { escapeHtml, invalidField, markFresh, slidingPill } from '../ui.js';
import { dragToClose } from '../sheet-drag.js';
import { brandMark } from '../brand.js';
import { peopleStanding, personNamed, updatePerson } from '../people.js';
import { isIncomeCategory } from '../merchant-rules.js';
import { bestCardFor } from '../rewards.js';
import { mixAdd } from '../mix-money.js';
import { saveAlert, pendingCount, pendingAlerts, addToInbox, dismissAlert, alreadySaved } from '../alert-inbox.js';
import { isDemo } from '../demo-flag.js';
import { moveContext, mountMove } from './move-fields.js';
import { wireCostButton } from './cost-sheet.js';
import { setMove } from '../move-money.js';
import { isLoanAccount, loanCommitment } from '../loans.js';

export async function render(container, params = {}) {
  const [categories, allAccounts, recurring, space, transactions, people] = await Promise.all([
    getAll('categories'),
    getAll('accounts'),
    getAll('recurring'),
    activeSpace(),
    getAll('transactions'),
    getSetting('people', []),
  ]);
  // NEW (5.20): lent and borrowed are the house's, so only Home offers them.
  // The people still owed or owing come first, as they are the likely ones.
  const lending = space === 'home';
  const standing = peopleStanding(transactions, people);
  const peopleOrder = [...standing].sort((a, b) => Number(b.owed !== 0) - Number(a.owed !== 0) || (b.entries[0]?.date || '').localeCompare(a.entries[0]?.date || ''));
  // The accounts of the lane on screen: Home's, or one business's.
  const accounts = allAccounts.filter(accountInSpace(space));
  // A loan's EMI is a cost too, though it is set up on its account and not on Plan (js/loans.js).
  const commitments = sortCommitments([...recurring.filter((r) => isLiveCommitment(r)), ...accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean)]);
  // The phone's own date. toISOString() is UTC, which in India is still
  // yesterday until 5:30am - so late-night spends were being dated the day
  // before, and on the 1st of the month, filed under the previous month.
  const now = new Date();
  const today = isoLocal(now);
  // With no account asked for: the cash pocket if there is one under the fixed id, else the first bank you spend from.
  // Leaving it to the list put whichever account came first, often one kept aside, so a typed-in lunch never touched Left to spend.
  const spendable = (a) => a.type === 'bank' && a.spending !== false;
  const initialAccountId = params.accountId && accounts.some((a) => a.id === params.accountId)
    ? params.accountId
    : accounts.some((a) => a.id === CASH_ACCOUNT_ID)
      ? CASH_ACCOUNT_ID
      : (sortAccounts(accounts).find(spendable) || sortAccounts(accounts).find((a) => ['card', 'cash'].includes(a.type)) || {}).id || CASH_ACCOUNT_ID;

  // The categories live in a sheet now rather than in a wall of twenty
  // chips. The list itself is unchanged, and so is the order it arrives in.
  const catList = byRecentUse(categories, transactions);

  container.classList.add('k');
  // What the person nearly always leaves alone.
  const rest = `
      <label class="k-field field">
        <span class="k-label">Account</span>
        <div class="k-picker k-picker--select">
          <span class="k-picker__mark" id="add-account-mark"></span>
          <select id="add-account" class="k-select">
            ${az(accounts)
              // A loan or the provident fund is not somewhere you spend from.
              .filter((a) => ['bank', 'card', 'cash', 'savings'].includes(a.type))
              .map((a) => `<option value="${a.id}" ${a.id === initialAccountId ? 'selected' : ''}>${escapeHtml(a.label)}</option>`)
              .join('')}
          </select>
        </div>
      </label>

      <p class="muted-note add-cash-note" id="add-cash-note" hidden></p>
      <p class="muted-note add-cash-note" id="add-aside-note" hidden>This account is kept aside, so a payment from it is not counted in Left to spend.</p>

      <label class="k-field field field-date">
        <span class="k-label">Date</span>
        <input id="add-date" class="k-input" type="date" value="${today}" max="${today}">
      </label>

      <div class="k-switch-row">
        <span class="k-switch-row__text" id="add-repeats-label">Repeats every month
          <span class="k-switch-row__sub">Counts it in your plan, not just today</span>
        </span>
        <input type="checkbox" id="add-repeats" class="k-vis-hidden" tabindex="-1" aria-hidden="true">
        <button type="button" class="k-toggle" id="add-repeats-toggle" role="switch"
                aria-checked="false" aria-labelledby="add-repeats-label"></button>
      </div>

      <div id="add-repeat-options" hidden>
        <label class="k-field field">
          <span class="k-label">How often</span>
          <select id="add-frequency" class="k-select">
            ${Object.entries(FREQUENCIES)
              .map(([key, f]) => `<option value="${key}" ${key === DEFAULT_FREQUENCY ? 'selected' : ''}>${f.label}</option>`)
              .join('')}
          </select>
        </label>
        <p class="freq-preview" id="add-freq-preview" hidden></p>
      </div>
  `;
  // Everything read is read before the screen is drawn: its buttons work from the moment they can be seen. (Until 9.5 these two were read
  // after, and Paste SMS pressed in between went to an empty Bank alerts.)
  let moveCtx = await moveContext();
  const cashRuleOn = Boolean(await getSetting('cashRuleFrom', null));
  container.innerHTML = `
    <!-- The fastest way in, so it goes first. Pasting the bank's own message
         fills in everything below, which beats typing any of it by hand. -->
    <button type="button" class="k-insight k-add-sms" id="add-from-alert">
      <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('inbox')}</span>
      <span class="k-add-sms__body">
        <span class="k-insight__title">Paste a bank message</span>
        <span class="k-insight__body">Kawach reads it and fills this in for you.</span>
      </span>
      <span class="k-add-sms__go" aria-hidden="true">→</span>
    </button>

    <form id="add-form" class="add-form">
      <section class="hero amount-hero">
        <label class="field amount-field">
          <span class="hero-label">Amount</span>
          <div class="amount-input-wrap">
            <span class="amount-prefix">₹</span>
            <input id="add-amount" class="amount-input" type="number" inputmode="decimal" step="0.01" min="0.01" placeholder="0" required>
          </div>
        </label>
        <!-- The Charts style's wave across the card: decoration only. -->
        <svg class="amount-wave" viewBox="0 0 330 56" aria-hidden="true" focusable="false"><path d="M0 30 C20 30 20 10 40 10 C61 10 61 46 82 46 C103 46 103 8 125 8 C146 8 146 40 168 40 C189 40 189 18 210 18 C231 18 231 50 252 50 C272 50 272 12 292 12 C311 12 311 34 330 34"/><circle cx="125" cy="8" r="4.5"/></svg>
        <div class="k-seg direction-toggle" role="tablist" aria-label="Which way the money went">
          <button type="button" class="k-seg__btn dir-btn active" role="tab" aria-selected="true" data-dir="debit">Spent</button>
          <button type="button" class="k-seg__btn dir-btn" role="tab" aria-selected="false" data-dir="credit">Received</button>
          ${lending ? '<button type="button" class="k-seg__btn dir-btn" role="tab" aria-selected="false" data-dir="person">Lent, borrowed</button>' : ''}
        </div>
      </section>

      <!-- NEW (5.20): money between you and a person. Which way it went and
           who; whether it was a loan or paying one back is worked out from
           where the two of you stand (js/people.js). -->
      <div id="add-person" class="add-person" hidden>
        <div class="k-field">
          <span class="k-label">Which way</span>
          <div class="k-seg add-way" role="tablist" aria-label="Which way the money went">
            <button type="button" class="k-seg__btn way-btn" role="tab" aria-selected="true" data-way="gave">I gave</button>
            <button type="button" class="k-seg__btn way-btn" role="tab" aria-selected="false" data-way="got">I got</button>
          </div>
        </div>
        <div class="k-field">
          <span class="k-label" id="add-who-label">Who</span>
          <div class="k-quick add-people" role="group" aria-labelledby="add-who-label">${peopleOrder
            .map((st) => `<button type="button" class="k-quick__chip" data-person="${st.person.id}">${brandMark(st.person.name, { size: 'sm' })}<span>${escapeHtml(st.person.name)}</span></button>`)
            .join('')}<button type="button" class="k-quick__chip" data-person="">${icon('edit')}<span>Someone new</span></button></div>
          <input id="add-person-name" class="k-input" type="text" placeholder="Their name" autocomplete="off" hidden>
        </div>
        <label class="k-field field" id="add-backby-field">
          <span class="k-label">Back by</span>
          <input id="add-backby" class="k-input" type="date">
        </label>
      </div>

      <!-- 9.17 M1: may be left empty; the payment is then named after its cost or category (onSubmit). -->
      <label class="k-field field">
        <span class="k-label">Where</span>
        <input id="add-desc" class="k-input" type="text" placeholder="Shop (optional)" autocomplete="off">
      </label>

      <!-- One row saying what is chosen. The twenty were the whole problem. -->
      <div class="k-field">
        <span class="k-label" id="add-cat-label">Category</span>
        <!-- NEW (5.12): the five used most recently, one tap each; the row
             under them shows the choice and opens the whole list. -->
        <div class="k-quick" role="group" aria-label="Recent categories">${catList
          .slice(0, 5)
          .map((c) => `<button type="button" class="k-quick__chip" data-cat="${c.id}">${categoryStyle(c.name).icon}<span>${escapeHtml(c.name)}</span></button>`)
          .join('')}</div>
        <button type="button" class="k-picker" id="add-cat-open" aria-haspopup="dialog" aria-labelledby="add-cat-label add-cat-name">
          <span class="k-picker__mark" id="add-cat-mark"></span>
          <span class="k-picker__name" id="add-cat-name">Uncategorized</span>
        </button>
      </div>

      <!-- CHANGED (5.23): work costs are on the form itself, not under More. One
           row for money out, one for money in; only the one that fits the
           Spent/Received choice is shown. -->
      ${reimbursableSwitch('add-moved', 'Moved', 'To or from another of your accounts')}
      <div id="add-move"></div>
      ${reimbursableSwitch('add-reimb', 'Work cost', 'Your employer will pay this back')}
      ${reimbursableSwitch('add-settle', 'Pays back a work cost', 'Money your employer paid back', true)}
      <div class="add-pick" id="add-pick" hidden></div>
      ${reimbursableSwitch('add-shareback', 'Someone is paying me back', 'Their share of something I paid for. It comes off what I spent', true)}

      ${rest}

      <!-- Quiet, because the app works this out on its own nearly always. -->
      <details class="k-disclose k-add-more" id="add-more-flags">
        <summary>More</summary>
        <div class="k-add-more__body">
          ${commitmentField(commitments)}
          <!-- NEW: a bill paid in the last week of a month for the next
               one. Shown only then, and works only once a commitment is
               chosen above, because it has to say which one it pays. -->
          ${reimbursableSwitch('add-nextmonth', "Apply to next month's commitments", 'Choose the commitment above first', true)}
        </div>
      </details>

      <button type="submit" class="k-btn k-btn--primary btn-primary">Save</button>
    </form>

    <!-- The category list, kept out of the way until it is asked for. -->
    <div id="add-cat-sheet" hidden>
      <div class="k-scrim" id="add-cat-scrim"></div>
      <div class="k-sheet" role="dialog" aria-modal="true" aria-label="Choose a category">
        <div class="k-sheet__grip"></div>
        <div class="k-sheet__head">
          <span class="k-sheet__title">Category</span>
          <button type="button" class="k-btn k-btn--ghost k-sheet__close" id="add-cat-close">Done</button>
        </div>
        <div class="k-sheet__scroll">
          <div class="k-rows" id="add-categories">
            <button type="button" class="k-row k-cat-row chip active" data-cat="">
              <span class="k-icon" style="--k-tint:var(--k-text-3)">${categoryStyle('Uncategorized').icon}</span>
              <span class="k-row__body"><span class="k-row__title">Uncategorized</span></span>
              <span class="k-cat-row__tick" aria-hidden="true"></span>
            </button>
            ${az(catList, 'name')
              .map(
                (c) => `<button type="button" class="k-row k-cat-row chip" data-cat="${c.id}" data-business="${isBusinessCategory(c) ? '1' : ''}" data-income="${isIncomeCategory(c) ? '1' : ''}">
                  <span class="k-icon" style="--k-tint:${categoryStyle(c.name).color}">${categoryStyle(c.name).icon}</span>
                  <span class="k-row__body"><span class="k-row__title">${escapeHtml(c.name)}</span></span>
                  <span class="k-cat-row__tick" aria-hidden="true"></span>
                </button>`
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  `;

  havenArrangeAdd(container);
  slidingPill(container.querySelector('.direction-toggle'));

  container.querySelector('#add-from-alert').addEventListener('click', () => {
    container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'inbox' } }));
  });

  let direction = 'debit';
  let categoryId = null;
  // The bank alert this form was filled from (9.15 F1), until it is saved or skipped.
  let alertItem = null;
  let stepSeq = 0; // counts step changes, so a late return to step one never undoes one made since (the next SMS opening on step two)

  // The two work-cost switches. The checkbox is what the form reads; the
  // button is what you see (the same pattern as "Repeats every month").
  const reimbEl = container.querySelector('#add-reimb');
  const settleEl = container.querySelector('#add-settle');
  const shareEl = container.querySelector('#add-shareback');
  [reimbEl, settleEl, shareEl].forEach((box) => {
    const toggle = container.querySelector(`#${box.id}-toggle`);
    toggle.addEventListener('click', () => {
      box.checked = !box.checked;
      toggle.setAttribute('aria-checked', String(box.checked));
      // Money in is one thing or the other: an employer paying back, or someone else.
      const other = box === settleEl ? shareEl : box === shareEl ? settleEl : null;
      if (box.checked && other) {
        other.checked = false;
        container.querySelector(`#${other.id}-toggle`).setAttribute('aria-checked', 'false');
      }
      if (box.checked) setMoved(false); // money moved is never a work cost, nor anyone paying you back
      paintPick();
    });
  });
  // 9.3 T1: "Moved" - the money went to another of your accounts. Cost, Category and Where give way to "Moved to" and "What for"
  // (js/views/move-fields.js), and saving writes both accounts (js/move-money.js).
  const movedEl = container.querySelector('#add-moved');
  const movedToggle = container.querySelector('#add-moved-toggle');
  let moveForm = null;
  const readMove = () => ({
    id: '',
    accountId: container.querySelector('#add-account').value,
    direction: direction === 'credit' ? 'credit' : 'debit',
    amount: paiseFrom(container.querySelector('#add-amount').value) || 0,
    date: container.querySelector('#add-date').value || today,
  });
  function setMoved(on) {
    if (movedEl.checked === on) return;
    movedEl.checked = on;
    movedToggle.setAttribute('aria-checked', String(on));
    container.classList.toggle('is-moved', on);
    if (on) {
      for (const box of [reimbEl, settleEl, shareEl]) {
        box.checked = false;
        container.querySelector(`#${box.id}-toggle`).setAttribute('aria-checked', 'false');
      }
      moveForm ||= mountMove(container.querySelector('#add-move'), { ctx: moveCtx, read: readMove });
      moveForm.refresh();
      paintPick();
    }
    container.querySelector('#add-amount').dispatchEvent(new Event('hv-moved'));
  }
  const freshMove = async () => {
    // What was just saved counts in the next line this screen says.
    moveCtx = await moveContext();
    moveForm = null;
  };
  movedToggle.addEventListener('click', () => setMoved(!movedEl.checked));
  // 9.12 P1: which work costs this payback is for. The costs still owed are listed oldest first; the one owed exactly the
  // amount typed is ticked for you until you tick something yourself. Saved as `settles` (js/reimbursable.js): what is
  // left of the payback after the ticked costs still goes on the oldest, as before.
  const pickEl = container.querySelector('#add-pick');
  const amountBox = container.querySelector('#add-amount');
  const homeIds = new Set(allAccounts.filter((a) => !isBusinessAccount(a)).map((a) => a.id));
  let picked = null; // null: the app's guess; a Set once ticked by hand
  const owedCosts = () => unsettledCosts(transactions.filter((t) => homeIds.has(t.accountId) || t.accountId === CASH_ACCOUNT_ID));
  const pickedIds = () => [...pickEl.querySelectorAll('input:checked')].map((b) => b.value);
  function paintPick() {
    const costs = settleEl.checked && direction === 'credit' ? owedCosts() : [];
    pickEl.hidden = costs.length === 0;
    if (!costs.length) {
      pickEl.innerHTML = '';
      return;
    }
    const amount = paiseFrom(amountBox.value) || 0;
    const exact = costs.find((u) => u.amount === amount);
    const on = picked || new Set(exact ? [exact.transaction.id] : []);
    pickEl.innerHTML = `<p class="add-pick__q">Which work costs does it pay back?</p>${costs
      .map((u) => `<label class="add-pick__row"><input type="checkbox" value="${escapeHtml(u.transaction.id)}"${on.has(u.transaction.id) ? ' checked' : ''}><span class="add-pick__n">${escapeHtml(displayName(u.transaction.rawDescription || u.transaction.description || ''))}<small>${formatDateNice(u.transaction.date)}${u.amount < u.transaction.amount ? ' · part paid' : ''}</small></span><b>${formatRupees(u.amount)}</b></label>`)
      .join('')}<p class="add-pick__sum" aria-live="polite"></p>`;
    paintMatched(costs);
  }
  function paintMatched(costs = owedCosts()) {
    const amount = paiseFrom(amountBox.value) || 0;
    const ids = new Set(pickedIds());
    const ticked = costs.filter((u) => ids.has(u.transaction.id)).reduce((t, u) => t + u.amount, 0);
    const line = pickEl.querySelector('.add-pick__sum');
    if (line) line.textContent = amount ? `${formatRupees(Math.min(ticked, amount))} of ${formatRupees(amount)} matched` : 'Type the amount first';
  }
  pickEl.addEventListener('change', () => {
    picked = new Set(pickedIds());
    paintMatched();
  });
  // The amount is typed after the switch as often as before it: the guess follows it until a tick is made by hand.
  amountBox.addEventListener('input', () => (picked ? paintMatched() : paintPick()));
  // Shows the row that fits the way the money went, and clears the other: a
  // payment switched from Spent to Received must not carry "Reimbursable" with it.
  // Cash is a pocket (js/cash.js): a cash spend counts today, and the screen says so. Not shown while the rule is off.
  // With a plan for ATM cash the note says how much of it is left; worked out beside the screen so Add opens at once.
  let cashPlan = null;
  const showCashNote = () => {
    const chosen = accounts.find((a) => a.id === container.querySelector('#add-account').value);
    const note = container.querySelector('#add-cash-note');
    const on = cashRuleOn && chosen && chosen.type === 'cash' && direction === 'debit';
    note.hidden = !on;
    if (!on) return;
    note.textContent = cashPlan
      ? `Comes out of your cash plan, ${formatRupees(Math.max(0, cashPlan.left))} of ${formatRupees(cashPlan.amount)} left this month. Left to spend only moves if it goes past the plan.`
      : 'Counts today: it comes off Left to spend. Cash you took out at an ATM is not counted a second time.';
  };
  if (cashRuleOn) {
    import('../free-to-spend.js')
      .then((m) => m.computeFreeToSpend())
      .then((f) => {
        cashPlan = f.cash && f.cash.plan;
        showCashNote();
      })
      .catch(() => {});
  }
  // One quiet line under the category chips: another card of theirs has a better
  // reward rate, typed by them, for this category. Never switches anything itself.
  function paintReward() {
    const box = container.querySelector('#add-reward');
    if (!box) return;
    const best = direction === 'debit' && categoryId ? bestCardFor(categoryId, accounts, container.querySelector('#add-account').value) : null;
    box.hidden = !best;
    if (!best) return;
    const cat = categories.find((c) => c.id === categoryId);
    box.querySelector('.hv-reward__line').innerHTML = `${escapeHtml(cat ? cat.name : '')} earns most on <b>${escapeHtml(best.card.label)}</b> (${Number(best.pct)}%)`;
    const use = box.querySelector('.hv-reward__use');
    use.textContent = `Use ${best.card.label}`;
    use.dataset.account = best.card.id;
  }
  container.querySelector('#add-reward')?.querySelector('.hv-reward__use').addEventListener('click', (e) => {
    const id = e.currentTarget.dataset.account;
    const select = container.querySelector('#add-account');
    if (!id || ![...select.options].some((o) => o.value === id)) return;
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    showToast(`Using ${accounts.find((a) => a.id === id)?.label || 'that card'}`);
  });
  const showWorkRows = () => {
    paintReward();
    showCashNote();
    const business = isBusinessAccount(accounts.find((a) => a.id === container.querySelector('#add-account').value));
    reimbEl.closest('.k-switch-row').hidden = business || direction !== 'debit';
    settleEl.closest('.k-switch-row').hidden = business || direction !== 'credit';
    shareEl.closest('.k-switch-row').hidden = business || direction !== 'credit';
    for (const [box, show] of [[reimbEl, direction === 'debit'], [settleEl, direction === 'credit'], [shareEl, direction === 'credit']]) {
      if (!show || business) {
        box.checked = false;
        container.querySelector(`#${box.id}-toggle`).setAttribute('aria-checked', 'false');
      }
    }
    // Money moved is out of an account, or into one; never between you and a person, and a business keeps its own way (js/business.js).
    const canMove = direction !== 'person' && !business;
    movedEl.closest('.k-switch-row').hidden = !canMove;
    if (!canMove) setMoved(false);
    else if (movedEl.checked) moveForm.refresh();
    paintPick();
  };

  // NEW: "Apply to next month's commitments". Offered for a bank payment on
  // the last week of a month, when rent or an EMI goes out early for the
  // month about to begin. It is switched off the moment any of that stops
  // being true, so it can never be saved on a payment it does not fit.
  const nextEl = container.querySelector('#add-nextmonth');
  const nextToggle = container.querySelector('#add-nextmonth-toggle');
  const nextSub = container.querySelector('#add-nextmonth-sub');
  nextToggle.addEventListener('click', () => {
    if (nextToggle.disabled) return;
    nextEl.checked = !nextEl.checked;
    nextToggle.setAttribute('aria-checked', String(nextEl.checked));
  });
  const showNextMonthRow = () => {
    const account = accounts.find((a) => a.id === container.querySelector('#add-account').value);
    const commitmentEl = container.querySelector('#add-commitment');
    const chosen = Boolean(commitmentEl && commitmentEl.value);
    const fits = direction === 'debit' && account && account.type !== 'card' && !isBusinessAccount(account) && isMonthEnd(dateInput.value || today);
    nextEl.closest('.k-switch-row').hidden = !fits;
    nextToggle.disabled = !fits || !chosen;
    nextSub.textContent = chosen ? 'Counts for next month, not this one' : 'Choose the commitment above first';
    if (!fits || !chosen) {
      nextEl.checked = false;
      nextToggle.setAttribute('aria-checked', 'false');
    }
  };

  // NEW (5.20): lent or borrowed. The merchant, category, commitment and
  // repeats make no sense for money between people, so they step aside and
  // the person's questions take their place.
  const descInput = container.querySelector('#add-desc');
  const personBox = container.querySelector('#add-person');
  const nameInput = container.querySelector('#add-person-name');
  const backByField = container.querySelector('#add-backby-field');
  let way = 'gave';
  let personId = null;
  const pickWay = (value) => {
    way = value;
    container.querySelectorAll('.way-btn').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.way === way)));
    // A day to expect it back only means something when you give.
    backByField.hidden = way !== 'gave';
  };
  const pickPerson = (id) => {
    personId = id;
    container.querySelectorAll('.add-people .k-quick__chip').forEach((q) => {
      const on = q.dataset.person === (id ?? '');
      q.classList.toggle('on', on);
      q.setAttribute('aria-pressed', String(on));
    });
    nameInput.hidden = id !== '';
    if (id === '') nameInput.focus();
  };
  container.querySelectorAll('.way-btn').forEach((b) => b.addEventListener('click', () => pickWay(b.dataset.way)));
  container.querySelectorAll('.add-people .k-quick__chip').forEach((q) => q.addEventListener('click', () => pickPerson(q.dataset.person)));
  const showPersonMode = () => {
    const person = direction === 'person';
    personBox.hidden = !person;
    descInput.closest('.k-field, .field').hidden = person;
    container.querySelector('#add-cat-open').closest('.k-field').hidden = person;
    // The cost row steps aside in fitCategories (a cost is only ever for money spent).
    container.querySelector('#add-repeats-toggle').closest('.k-switch-row').hidden = person;
    if (person && repeatsEl.checked) repeatsToggle.click();
    // Money between people moves through a bank far more than a card, so a
    // card chosen by default gives way to the first bank account you spend from.
    const chosen = accounts.find((a) => a.id === accountSelect.value);
    const bank = accounts.find((a) => a.type === 'bank' && a.spending !== false);
    if (person && chosen && chosen.type === 'card' && bank) {
      accountSelect.value = bank.id;
      accountSelect.dispatchEvent(new Event('change'));
    }
  };

  container.querySelectorAll('.dir-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      direction = btn.dataset.dir;
      container.querySelectorAll('.dir-btn').forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', String(on));
      });
      showWorkRows();
      showNextMonthRow();
      showPersonMode();
      fitCategories();
    });
  });

  // The category is chosen in a sheet, so the screen behind it stays one
  // row rather than twenty chips. Selection state is unchanged: the same
  // `.chip` elements with the same `data-cat`, only laid out as rows, so
  // everything that reads them still works.
  const sheet = container.querySelector('#add-cat-sheet');
  const catName = container.querySelector('#add-cat-name');
  const catMark = container.querySelector('#add-cat-mark');
  const openBtn = container.querySelector('#add-cat-open');

  const paintCategory = () => {
    const chosen = container.querySelector('#add-categories .chip.active');
    const name = chosen ? chosen.querySelector('.k-row__title').textContent : 'Uncategorized';
    // 9.17: nothing chosen yet reads "Choose", quietly, with no icon (saved as it always was, uncategorized)
    const none = !chosen || !chosen.dataset.cat;
    catName.textContent = none ? 'Choose' : name;
    catName.classList.toggle('is-empty', none);
    catMark.innerHTML = none ? '' : brandMark(name, { category: name, size: 'sm' });
    paintReward();
    // A category chosen lights the row (the Charts style's highlighted row).
    openBtn.classList.toggle('is-chosen', Boolean(chosen && chosen.dataset.cat));
    // The quick chips follow the list: lit when theirs is chosen, hidden
    // when theirs does not fit the account.
    container.querySelectorAll('.k-quick__chip[data-cat]').forEach((q) => {
      const row = container.querySelector(`#add-categories .chip[data-cat="${q.dataset.cat}"]`);
      q.hidden = !row || row.hidden;
      const on = Boolean(chosen && chosen === row);
      q.classList.toggle('on', on);
      q.setAttribute('aria-pressed', String(on));
    });
  };
  container.querySelectorAll('.k-quick__chip[data-cat]').forEach((q) => {
    q.addEventListener('click', () => {
      const row = container.querySelector(`#add-categories .chip[data-cat="${q.dataset.cat}"]`);
      if (row) row.click();
    });
  });

  let lastFocus = null;
  let releaseSheet = () => {};
  const openSheet = () => {
    lastFocus = document.activeElement;
    sheet.hidden = false;
    const first = sheet.querySelector('.k-cat-row.active') || sheet.querySelector('.k-cat-row');
    releaseSheet = holdFocus(sheet, { initial: first });
  };
  const closeSheet = () => {
    // A category chosen for you (a cost's own) runs this with the list never opened: moving the focus then lit the row for nothing
    if (sheet.hidden) return;
    releaseSheet();
    sheet.hidden = true;
    const back = lastFocus && lastFocus !== document.body ? lastFocus : openBtn;
    back.focus({ preventScroll: true });
  };
  openBtn.addEventListener('click', openSheet);
  container.querySelector('#add-cat-close').addEventListener('click', closeSheet);
  container.querySelector('#add-cat-scrim').addEventListener('click', closeSheet);
  dragToClose(sheet.querySelector('.k-sheet'), closeSheet, container.querySelector('#add-cat-scrim'));
  // Escape closes it, the way every other sheet on a phone does.
  sheet.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeSheet(); }
  });

  // A category the person picked is theirs; a commitment chosen afterwards fills the category only while nobody has picked one.
  let categoryByHand = false;
  let followingCommitment = false;
  container.querySelectorAll('.chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      if (!followingCommitment) categoryByHand = true;
      categoryId = chip.dataset.cat || null;
      container.querySelectorAll('.chip').forEach((c) => {
        const on = c === chip;
        c.classList.toggle('active', on);
        c.setAttribute('aria-pressed', String(on));
      });
      paintCategory();
      closeSheet();
    });
  });

  const amountInput = container.querySelector('#add-amount');
  const dateInput = container.querySelector('#add-date');
  const accountSelect = container.querySelector('#add-account');
  const form = container.querySelector('#add-form');

  // Only the categories that fit the account: business ones for a business
  // account, home ones otherwise. A choice that no longer fits is cleared.
  const fitCategories = () => {
    const business = isBusinessAccount(accounts.find((a) => a.id === accountSelect.value));
    // Commitments are the house's; a business payment never counts towards one. Only money spent pays a cost
    // (9.17: Received and Lent show no Cost row).
    const commitmentEl = container.querySelector('#add-commitment');
    if (commitmentEl) {
      const off = business || direction !== 'debit';
      commitmentEl.closest('.field').hidden = off;
      if (off && commitmentEl.value) {
        commitmentEl.value = '';
        commitmentEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    container.querySelectorAll('#add-categories .chip[data-cat]:not([data-cat=""])').forEach((chip) => {
      // Income is for money coming in: not offered for a spend.
      chip.hidden = (chip.dataset.business === '1') !== business || (direction === 'debit' && chip.dataset.income === '1');
      if (chip.hidden && chip.dataset.cat === categoryId) {
        categoryId = null;
        container.querySelectorAll('#add-categories .chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === ''));
        paintCategory();
      }
    });
    // The quick chips hide with the rows they stand for.
    paintCategory();
  };
  // The mark beside the account name: a real logo if one has been dropped
  // the category's icon, otherwise the monogram. Recognition, not decoration.
  const accountMark = container.querySelector('#add-account-mark');
  const paintAccount = () => {
    const chosen = accountSelect.options[accountSelect.selectedIndex];
    accountMark.innerHTML = brandMark(chosen ? chosen.textContent : '', { size: 'sm' });
  };
  const asideNote = container.querySelector('#add-aside-note');
  const paintAside = () => {
    const chosen = accounts.find((a) => a.id === accountSelect.value);
    asideNote.hidden = !(chosen && chosen.type === 'bank' && chosen.spending === false);
  };
  accountSelect.addEventListener('change', paintAccount);
  accountSelect.addEventListener('change', paintAside);
  paintAccount();
  paintAside();
  paintCategory();

  accountSelect.addEventListener('change', fitCategories);
  fitCategories();
  // A business account's payments are the business's, never the house's, so
  // there is nothing to claim back from an employer on them.
  accountSelect.addEventListener('change', showWorkRows);
  showWorkRows();
  // The next-month row follows the date, the account and the commitment.
  accountSelect.addEventListener('change', showNextMonthRow);
  dateInput.addEventListener('input', showNextMonthRow);
  dateInput.addEventListener('change', showNextMonthRow);
  const commitmentPick = container.querySelector('#add-commitment');
  if (commitmentPick) {
    commitmentPick.addEventListener('change', showNextMonthRow);
    commitmentPick.addEventListener('change', () => {
      const commitment = commitments.find((r) => r.id === commitmentPick.value);
      if (!commitment || categoryByHand) return;
      // 9.17: a cost typed in with no category of its own fills the category of the same name (a "Groceries" cost, Groceries)
      const named = String(commitment.label || '').trim().toLowerCase();
      const catId = commitment.categoryId || (categories.find((c) => String(c.name || '').trim().toLowerCase() === named) || {}).id;
      if (!catId) return;
      const chip = container.querySelector(`#add-categories .chip[data-cat="${catId}"]`);
      if (!chip || chip.hidden || catId === categoryId) return;
      followingCommitment = true;
      chip.click();
      followingCommitment = false;
    });
  }
  showNextMonthRow();

  // "This repeats" turns a one-off entry into a standing commitment as well,
  // so ₹120 of chai logged once becomes ₹3,650 a month in the plan without
  // you having to work that out or enter it twice.
  // The switch is what you see; the checkbox behind it is what everything
  // else reads, so nothing downstream had to change.
  const repeatsEl = container.querySelector('#add-repeats');
  const repeatsToggle = container.querySelector('#add-repeats-toggle');
  repeatsToggle.addEventListener('click', () => {
    repeatsEl.checked = !repeatsEl.checked;
    repeatsToggle.setAttribute('aria-checked', String(repeatsEl.checked));
    repeatsEl.dispatchEvent(new Event('change'));
  });
  const repeatOptions = container.querySelector('#add-repeat-options');
  const frequencyEl = container.querySelector('#add-frequency');
  const freqPreview = container.querySelector('#add-freq-preview');

  const updateRepeatPreview = () => {
    repeatOptions.hidden = !repeatsEl.checked;
    const minor = paiseFrom(amountInput.value);
    if (!repeatsEl.checked || minor == null) {
      freqPreview.hidden = true;
      return;
    }
    const monthly = toMonthly(minor, frequencyEl.value);
    const yearly = toYearly(minor, frequencyEl.value);
    freqPreview.hidden = false;
    freqPreview.innerHTML = `That's <strong>${formatCurrency(monthly)} a month</strong> - ${formatCurrency(yearly)} a year.`;
  };
  repeatsEl.addEventListener('change', updateRepeatPreview);
  frequencyEl.addEventListener('change', updateRepeatPreview);
  amountInput.addEventListener('input', updateRepeatPreview);

  // The browser's own "please fill out this field" bubble is replaced by the app's: the field shakes and says why.
  form.noValidate = true;
  // One save at a time: a second tap while the first is still being written would otherwise save the payment twice.
  let saving = false;
  const onSubmit = async (e) => {
    e.preventDefault();
    const amount = Math.round(parseFloat(amountInput.value) * 100);
    if (!Number.isFinite(amount) || amount <= 0) {
      invalidField(amountInput, 'Enter an amount');
      return;
    }
    if (amount > MAX_PAISE) {
      invalidField(amountInput, 'That amount is too big');
      return;
    }
    if (direction === 'person') {
      await savePersonMoney(amount);
      return;
    }
    // 9.17 M1: no shop typed, so it is named after what it was for - its cost, else its category - and History lists it like any other.
    const chosenCost = commitments.find((r) => r.id === container.querySelector('#add-commitment').value);
    const chosenCat = categories.find((c) => c.id === categoryId);
    // 9.3: moved money says where; nothing is saved until it does.
    const move = movedEl.checked ? moveForm.value() : null;
    if (movedEl.checked && !move) return;
    const said = move ? moveForm.words() : null;
    const name = descInput.value.trim() || (move && `Moved ${direction === 'credit' ? 'from' : 'to'} ${said.to}`) || (chosenCost && chosenCost.label) || (chosenCat && chosenCat.name) || (direction === 'credit' ? 'Money in' : 'Payment');

    const transaction = {
      id: newId(),
      accountId: accountSelect.value,
      date: dateInput.value || today,
      rawDescription: name,
      amount,
      direction,
      categoryId,
      commitmentId: container.querySelector('#add-commitment').value || null,
      source: 'manual',
      importBatchId: null,
      isTransfer: false,
      notes: null,
      // NEW: when it was recorded. History puts same-day payments latest
      // first by this (and by the bank's own time on alerts).
      createdAt: Date.now(),
    };
    // Logged on the day it happened: the time is when it was logged, and Edit shows it.
    if (transaction.date === today) transaction.time = clockOf();
    if (!transaction.commitmentId) delete transaction.commitmentId;
    // NEW: only the flag that fits the direction is ever written.
    if (direction === 'debit' && reimbEl.checked) transaction.isReimbursable = true;
    // Never Income for a spend, whatever slipped through.
    if (direction === 'debit' && categories.some((c) => c.id === transaction.categoryId && isIncomeCategory(c))) transaction.categoryId = null;
    if (direction === 'credit' && settleEl.checked) {
      transaction.isSettlement = true;
      const ids = pickEl.hidden ? [] : pickedIds();
      if (ids.length) transaction.settles = ids;
    } else if (direction === 'credit' && shareEl.checked) transaction.isShareBack = true;
    // NEW: only with a commitment to apply it to (the switch is disabled
    // without one, and this is the second lock).
    if (direction === 'debit' && nextEl.checked && transaction.commitmentId) transaction.forNextMonth = true;
    if (move) {
      for (const k of ['commitmentId', 'forNextMonth', 'isReimbursable', 'isSettlement', 'isShareBack', 'settles']) delete transaction[k];
      transaction.categoryId = null;
      transaction.isTransfer = true;
    }
    let moreAlerts = 0;
    if (alertItem) {
      // A bank alert opened here (9.15 F1) is filed as the alert: its reference, the bank's time and the balance it printed are kept,
      // so the statement later knows it and the same message pasted again is caught (js/alert-inbox.js saveAlert).
      const item = alertItem;
      leaveAlert();
      const saved = await saveAlert(item, { ...transaction, description: transaction.rawDescription, isTransfer: Boolean(move), transferDecided: Boolean(move), move });
      if (!saved) {
        showToast('Already saved - nothing added');
        return;
      }
      transactions.push(saved);
      markFresh(saved.id);
      moreAlerts = await pendingCount();
    } else {
      if (move) await setMove(transaction, move);
      else await put('transactions', transaction);
      // Kept in this screen's list too, so the next payback typed here sees this one's costs as paid.
      transactions.push(transaction);
      markFresh(transaction.id);
    }
    picked = null;

    if (move) {
      showToast(`${formatRupees(amount)} ${move.putFor ? 'put away' : direction === 'credit' ? 'moved from' : 'moved to'} ${move.putFor ? `· ${said.what}` : said.to}`);
    } else if (repeatsEl.checked) {
      const frequency = frequencyEl.value;
      await put('recurring', {
        id: `fixed-${newId()}`,
        addedVia: 'add-repeats',
        addedAt: new Date().toISOString(),
        label: transaction.rawDescription || 'Repeating expense',
        amount,
        frequency,
        dayOfMonth: new Date(transaction.date).getDate(),
        categoryId,
        accountId: transaction.accountId,
        active: true,
        source: 'fixed',
      });
      showToast(`Saved · ${formatCurrency(toMonthly(amount, frequency))} a month in your plan`);
    } else {
      // A work cost is never spending (js/free-to-spend.js), so saying so
      // here answers the question it raises: did that just eat my budget?
      const cashSpend = cashRuleOn && direction === 'debit' && (accounts.find((a) => a.id === transaction.accountId) || {}).type === 'cash' && !transaction.isReimbursable;
      const work = transaction.isReimbursable ? ' · Left to spend unchanged' : cashSpend ? (cashPlan ? ' · comes off your cash plan' : ' · counted in Left to spend') : '';
      showToast(`Saved ${direction === 'debit' ? '-' : '+'}₹${(amount / 100).toLocaleString('en-IN')}${work}`);
    }
    // More alerts waiting: the Bank alerts list takes over (below), so the sheet does not land on Summary first.
    savedFeedback(form.querySelector('button[type="submit"]'), moreAlerts ? null : params.onSaved);

    form.reset();
    // reset() clears the checkboxes but not the switches drawn for them: a Work cost left lit would say the next payment is one when it is not
    container.querySelectorAll('.k-switch-row input[type="checkbox"]').forEach((b) => container.querySelector(`#${b.id}-toggle`)?.setAttribute('aria-checked', String(b.checked)));
    container.classList.remove('is-moved');
    await freshMove();
    repeatOptions.hidden = true;
    freqPreview.hidden = true;
    direction = 'debit';
    categoryId = null;
    container.querySelectorAll('.dir-btn').forEach((b) => b.classList.toggle('active', b.dataset.dir === 'debit'));
    container.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', !c.dataset.cat));
    dateInput.value = today;
    accountSelect.value = initialAccountId;
    container.querySelector('#add-commitment').value = '';
    showWorkRows();
    showNextMonthRow();
    fitCategories();
    // Back to the amount once Save's tick has played (saveMorph: 120 ms, then 640 ms); going at once hid the tick with its button
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'still';
    const seq = stepSeq;
    setTimeout(() => { if (form.isConnected && stepSeq === seq && !alertItem) goStep(1); }, still ? 20 : 760);
    // Not back into the amount: that raised the keyboard over the very line that says it was saved.
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    // More alerts waiting: back to the list for the next one, once the Save has said it worked.
    if (moreAlerts) setTimeout(() => container.isConnected && container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'inbox' } })), 700);
  };
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (saving) return;
    saving = true;
    try { await onSubmit(e); } finally { saving = false; }
  });

  // NEW (5.20): money given to or got from a person. Saved as a payment of
  // that account like any other, carrying the person; whether it is a loan,
  // money back, borrowing or paying back is worked out from the two of you.
  const savePersonMoney = async (amount) => {
    const typed = nameInput.value.trim();
    const person = personId ? people.find((p) => p.id === personId) : typed ? await personNamed(typed) : null;
    if (!person) {
      showToast('Choose who it was');
      if (personId === '') nameInput.focus();
      return;
    }
    const transaction = {
      id: newId(),
      accountId: accountSelect.value,
      date: dateInput.value || today,
      rawDescription: `${way === 'gave' ? 'To' : 'From'} ${person.name}`,
      amount,
      direction: way === 'gave' ? 'debit' : 'credit',
      categoryId: null,
      personId: person.id,
      source: 'manual',
      importBatchId: null,
      isTransfer: false,
      notes: null,
      createdAt: Date.now(),
    };
    if (transaction.date === today) transaction.time = clockOf();
    await put('transactions', transaction);
    // The day to expect it back belongs to what they owe now; once nothing
    // is owed it goes, so the next loan never inherits an old date.
    const [now] = peopleStanding([...transactions, transaction], [person]);
    const backBy = container.querySelector('#add-backby').value;
    if (now.owed <= 0 && person.backBy) await updatePerson(person.id, { backBy: null });
    else if (way === 'gave' && backBy) await updatePerson(person.id, { backBy });
    transactions.push(transaction);
    if (!people.some((p) => p.id === person.id)) people.push(person);
    showToast(`Saved ${way === 'gave' ? '-' : '+'}₹${(amount / 100).toLocaleString('en-IN')} · ${person.name}`);
    savedFeedback(form.querySelector('button[type="submit"]'), params.onSaved);
    amountInput.value = '';
    nameInput.value = '';
    container.querySelector('#add-backby').value = '';
    dateInput.value = today;
    if (personId === '') {
      // Someone new is someone known from now on.
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'k-quick__chip';
      chip.dataset.person = person.id;
      chip.innerHTML = `${brandMark(person.name, { size: 'sm' })}<span>${escapeHtml(person.name)}</span>`;
      chip.addEventListener('click', () => pickPerson(person.id));
      container.querySelector('.add-people').prepend(chip);
    }
    pickPerson(null);
    goStep(1);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  };

  // 9.0 (the owner's 9.15 F1 and P1, Mix): a bank alert opens here filled in from the message, to check and save like any payment
  // typed in; Paste SMS reads a copied message at once. Only a plain spend or money in comes here - a move between two accounts or a
  // card bill stays on Bank alerts, which asks where the other end is (js/views/inbox.js opensInAdd).
  function leaveAlert() {
    alertItem = null;
    container.classList.remove('is-alert');
    setMoved(false);
    container.querySelectorAll('.mxr-src, .mxr-skip').forEach((el) => el.remove());
  }
  const toAlerts = (open = null) => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'inbox', ...(open ? { open } : {}) } }));
  const takeAlert = async (item) => {
    const { alertDraft, opensInAdd, partlyRead } = await import('./inbox.js');
    const d = await alertDraft(item);
    if (!container.isConnected || !opensInAdd(d) || ![...accountSelect.options].some((o) => o.value === d.account.id)) return false;
    leaveAlert();
    alertItem = item;
    container.classList.add('is-alert');
    const p = d.parsed;
    container.querySelector(`.dir-btn[data-dir="${p.direction}"]`)?.click();
    accountSelect.value = d.account.id;
    accountSelect.dispatchEvent(new Event('change', { bubbles: true }));
    if (p.date && p.date <= today) {
      dateInput.value = p.date;
      dateInput.dispatchEvent(new Event('change', { bubbles: true }));
    }
    descInput.value = p.description || '';
    descInput.dispatchEvent(new Event('input', { bubbles: true }));
    const chip = d.categoryId && container.querySelector(`#add-categories .chip[data-cat="${d.categoryId}"]`);
    if (chip && !chip.hidden) {
      chip.click();
      categoryByHand = false;
    }
    amountInput.value = String(p.amount / 100);
    amountInput.dispatchEvent(new Event('input', { bubbles: true }));
    const raw = String(item.rawText || '');
    const strip = document.createElement('details');
    strip.className = 'mxr-src';
    strip.innerHTML = `<summary><span>From a bank alert${partlyRead(d) ? ' · <b>partly read, check it</b>' : ''}<span class="mxr-q">${escapeHtml(raw.slice(0, 70))}${raw.length > 70 ? '…' : ''}</span></span><i class="mxq-chev" aria-hidden="true"></i></summary><p>${escapeHtml(raw)}</p>`;
    // 9.17 S1: the message already says how much, so it opens on "what was it for"; the message itself waits behind the top line
    (container.querySelector('#add-change') || container.querySelector('.hv-addstep') || form).prepend(strip);
    const sumSrc = container.querySelector('.add-sum__src');
    if (sumSrc) sumSrc.textContent = partlyRead(d) ? 'From your SMS · check it' : 'From your SMS';
    goStep(2);
    const waiting = await pendingCount();
    const skip = document.createElement('div');
    skip.className = 'mxr-skip';
    skip.innerHTML = `<button type="button" class="mxq-lnk">Skip this alert${waiting > 1 ? ` · 1 of ${waiting} to check` : ''}</button>`;
    skip.querySelector('button').addEventListener('click', async () => {
      const it = alertItem;
      if (!it) return;
      await dismissAlert(it.id);
      showToast('Removed from the list');
      leaveAlert();
      form.reset();
      amountInput.value = '';
      amountInput.dispatchEvent(new Event('input', { bubbles: true }));
      dateInput.value = today;
      goStep(1);
      if (await pendingCount()) toAlerts();
    });
    (container.querySelector('.lg-addbar') || form.querySelector('button[type="submit"]')).after(skip);
    return true;
  };
  // 9.17 (the owner's picks A1 S1 T1 L1 M1 and C1, mockups/9.17-add-steps): Add asks two things, one screen each - how much (step one:
  // the amount and Next), then what it was for (step two: where, a Cost drop-down, a Category drop-down, the switches as small buttons,
  // and Save). Nothing is saved until Save (T1). Every field is still the form's own, so saving, work costs and alerts are unchanged.
  const stepOne = container.querySelector('.hv-addstep[data-step="1"]');
  const stepTwo = container.querySelector('.hv-addstep2');
  const nextBtn = container.querySelector('#hv-next');
  const sumBtn = container.querySelector('#add-sum');
  const severalBtn = container.querySelector('#add-several');
  // W1: the amount typed so far goes with you as the list's first row
  severalBtn?.addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'several', amount: paiseFrom(amountInput.value) || 0 } })));
  const changeBox = container.querySelector('#add-change');
  const looksLine = container.querySelector('#add-looks');
  const costMark = container.querySelector('#add-cost-mark');
  const costName = container.querySelector('#add-cost-name');
  const costBtn = container.querySelector('#add-cost-open');
  // The cost put in the box for you because the amount is the same as its own (L1), until you choose another.
  let guessed = null;
  const rupees = (v) => `₹${(Number(v) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const paintTop = () => {
    if (!sumBtn) return;
    const acc = accounts.find((a) => a.id === accountSelect.value);
    const word = movedEl.checked ? 'Moved' : direction === 'person' ? (way === 'gave' ? 'Gave' : 'Got') : direction === 'credit' ? 'Received' : 'Spent';
    const d = dateInput.value || today;
    sumBtn.querySelector('.add-sum__amt').textContent = rupees(amountInput.value);
    // An alert's card says where it came from on its own line, so its line is only the account and the day
    sumBtn.querySelector('.add-sum__line').textContent = `${alertItem && !movedEl.checked ? '' : `${word} · `}${acc ? acc.label : 'Cash'} · ${d === today ? 'Today' : formatDateNice(d)}`;
    const go = nextBtn && nextBtn.querySelector('.go');
    if (go) go.textContent = parseFloat(amountInput.value) > 0 ? `Next · ${rupees(amountInput.value)}` : 'Next';
    // the list is for spends typed in: not for money in, a person, or a bank message being checked
    if (severalBtn) severalBtn.hidden = direction !== 'debit' || Boolean(alertItem);
  };
  const paintCost = () => {
    const c = commitmentPick && commitments.find((r) => r.id === commitmentPick.value);
    const cat = c && categories.find((x) => x.id === c.categoryId);
    if (costMark) costMark.innerHTML = c ? brandMark(cat ? cat.name : c.label, { category: cat ? cat.name : c.label, size: 'sm' }) : '';
    if (looksLine) looksLine.hidden = !(c && guessed === c.id);
    if (costName) {
      costName.textContent = c ? c.label : 'App decides';
      costName.classList.toggle('is-empty', !c);
    }
  };
  // 9.5 L2 and F1: the Cost box opens the app's own list, with what is left of each cost after this payment.
  if (costBtn) {
    wireCostButton(costBtn, commitmentPick, () => ({
      commitments,
      transactions: moveCtx.transactions,
      accounts,
      figures: moveCtx.figures(),
      payment: {
        amount: paiseFrom(amountInput.value) || 0,
        date: dateInput.value || today,
        // a work cost comes back, and money for next month is next month's: neither uses up this month's
        counts: !reimbEl.checked && !container.querySelector('#add-nextmonth').checked,
      },
    }));
  }
  // L1: a spend for exactly what one cost is put in that cost's box, chosen, with "Looks like it" under it. Only when one cost alone has
  // that amount and nothing was chosen yet; you can change it, and nothing is saved until Save.
  const guessCost = () => {
    if (!commitmentPick || commitmentPick.value || direction !== 'debit' || commitmentPick.closest('.field').hidden) return;
    const amount = paiseFrom(amountInput.value);
    const offered = new Set([...commitmentPick.options].map((o) => o.value));
    const same = commitments.filter((r) => r.amount === amount && offered.has(r.id));
    if (same.length !== 1) return;
    guessed = same[0].id;
    commitmentPick.value = guessed;
    commitmentPick.dispatchEvent(new Event('change', { bubbles: true }));
  };
  function goStep(n) {
    if (!stepOne || !stepTwo) return;
    stepSeq += 1;
    stepOne.hidden = n !== 1;
    stepTwo.hidden = n !== 2;
    form.dataset.hvStep = String(n);
    container.dataset.addStep = String(n);
    if (n === 1) {
      guessed = null;
      paintTop();
    }
    if (n === 2) {
      changeBox.hidden = true;
      sumBtn.setAttribute('aria-expanded', 'false');
      guessCost();
      paintCost();
      paintTop();
      setTimeout(() => { if (container.isConnected) moveCtx.figures(); }, 400); // worked out before Cost is tapped, once the step has slid in
      if (movedEl.checked) moveForm.refresh(); // the amount may have been changed on step one
    }
    // each step starts at its top: the sheet scrolls, not the page under it
    for (let el = container; el; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0;
  }
  if (nextBtn && stepTwo) {
    nextBtn.addEventListener('click', () => {
      const amount = paiseFrom(amountInput.value);
      if (!(amount > 0)) {
        invalidField(amountInput, 'Enter an amount');
        return;
      }
      if (amount > MAX_PAISE) {
        invalidField(amountInput, 'That amount is too big');
        return;
      }
      goStep(2);
    });
    // Enter on a hardware keyboard moves on rather than saving a payment nobody has said anything about yet
    amountInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && form.dataset.hvStep === '1') {
        e.preventDefault();
        nextBtn.click();
      }
    });
    container.querySelectorAll('#add-back, .add-amt-link').forEach((b) => b.addEventListener('click', () => goStep(1)));
    // The line under the amount opens what is nearly always left alone: the account and the day (and an alert's own message).
    sumBtn.addEventListener('click', () => {
      const open = changeBox.hidden;
      changeBox.hidden = !open;
      sumBtn.setAttribute('aria-expanded', String(open));
    });
    amountInput.addEventListener('input', paintTop);
    amountInput.addEventListener('hv-moved', paintTop);
    accountSelect.addEventListener('change', paintTop);
    dateInput.addEventListener('change', paintTop);
    dateInput.addEventListener('change', () => movedEl.checked && moveForm.refresh());
    container.querySelectorAll('.dir-btn, .way-btn').forEach((b) => b.addEventListener('click', paintTop));
    if (commitmentPick) {
      commitmentPick.addEventListener('change', () => {
        if (commitmentPick.value !== guessed) guessed = null;
        paintCost();
      });
    }
    paintTop();
  }

  const paste = container.querySelector('#add-paste-sms');
  if (paste) {
    // Caught before the shortcut's own "go to Bank alerts" (js/haven-ui.js), which keeps its count of messages waiting.
    paste.addEventListener('click', async (e) => {
      e.stopImmediatePropagation();
      let text = '';
      if (isDemo()) text = (await import('../demo-data.js')).nextExampleMessage();
      else {
        try {
          text = await navigator.clipboard.readText();
        } catch {
          text = '';
        }
      }
      if (!text || !text.trim()) {
        showToast('Nothing copied to read - paste it on Bank alerts');
        toAlerts();
        return;
      }
      // 9.2.1: the copied message is one already saved: say so here, nothing queued, Add stays as it was
      if (await alreadySaved(text)) {
        showToast('Already saved - nothing added');
        return;
      }
      const before = new Set((await pendingAlerts()).map((a) => a.id));
      const n = await addToInbox(text, 'paste');
      const fresh = (await pendingAlerts()).filter((a) => !before.has(a.id));
      if (fresh.length === 1 && (await takeAlert(fresh[0]))) return;
      if (fresh.length !== 1) showToast(n ? `${n} alert${n === 1 ? '' : 's'} added to check` : 'Already in the list');
      toAlerts(fresh.length === 1 ? fresh[0].id : null);
    }, true);
  }
  if (params.alert && !(await takeAlert(params.alert))) toAlerts();

  // Opened from a person on Accounts ("Got it back", "Paid it back"): the
  // person, the way and what is owed are filled in, to check and save.
  if (lending && params.personId && people.some((p) => p.id === params.personId)) {
    container.querySelector('.dir-btn[data-dir="person"]').click();
    pickWay(params.way === 'got' ? 'got' : 'gave');
    pickPerson(params.personId);
    if (params.amount > 0) amountInput.value = String(params.amount / 100);
  }

  amountInput.focus();
}

// The Save button says it worked: green, a tick, one soft ring, then back
// to itself for the next payment. Nothing moves for reduced motion beyond
// the colour and the tick.
function savedFeedback(btn, after) {
  window.dispatchEvent(new Event('hv-saved'));
  if (!btn) return;
  // Haven's Save button says it worked with its own motion (js/haven-ui.js saveMorph).
  if (btn.querySelector('.lbl')) {
    saveMorph(btn, after, 120);
    return;
  }
  btn.classList.remove('is-saved');
  void btn.offsetWidth;
  btn.classList.add('is-saved');
  btn.dataset.label = btn.textContent;
  btn.innerHTML = `${icon('check')}<span>Saved</span>`;
  setTimeout(() => {
    btn.classList.remove('is-saved');
    btn.textContent = btn.dataset.label || 'Save';
  }, 1300);
}

// The last week of the month a date is in. A salary that lands on the last weekday can be a week before the month's last
// day, and what it pays out that week is next month's, so the box is offered as far back as the salary can have come.
// Exported so History's Edit panel asks the same question.
export function isMonthEnd(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return false;
  return d >= new Date(y, m, 0).getDate() - 6;
}

// A switch for a work cost. Same look and same hidden-checkbox arrangement as
// "Repeats every month" above, so nothing new to learn or style. `hidden`
// starts the row out of sight; showWorkRows() decides which one is on show.
function reimbursableSwitch(id, label, sub, hidden = false) {
  return `<div class="k-switch-row" ${hidden ? 'hidden' : ''}>
      <span class="k-switch-row__text" id="${id}-label">${label}
        <span class="k-switch-row__sub" id="${id}-sub">${sub}</span>
      </span>
      <input type="checkbox" id="${id}" class="k-vis-hidden" tabindex="-1" aria-hidden="true">
      <button type="button" class="k-toggle" id="${id}-toggle" role="switch"
              aria-checked="false" aria-labelledby="${id}-label"></button>
    </div>`;
}

// Which fixed commitment a spend is for. Left on the first choice, the app
// works it out from the commitment's statement words or amount; picking one
// counts the spend towards that commitment and no other - handy for card
// spends whose wording says nothing (a wallet top-up, a shop name).
export function commitmentField(commitments, selected = null, id = 'add-commitment', attributes = '') {
  return `<label class="field">
    <span>Counts towards commitment</span>
    <select id="${id}" ${attributes}>
      <option value="">Let the app work it out</option>
      ${az(commitments).map((r) => `<option value="${r.id}" ${r.id === selected ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
    </select>
  </label>`;
}

// Which credit card a bill payment paid. A payment through CRED or UPI names
// no card, so without this the app can only guess from the amount.
export function cardPaymentField(cards, selected = null, id = 'add-pays-card', attributes = '') {
  return `<label class="field">
    <span>Which card did this pay?</span>
    <select id="${id}" ${attributes}>
      <option value="">Not a card bill / let the app work it out</option>
      ${az(cards).map((a) => `<option value="${a.id}" ${a.id === selected ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
    </select>
  </label>`;
}

// The categories you have actually used lately come first, so the usual spend
// is one tap away and the rest still follow in their own order.
function byRecentUse(categories, transactions) {
  const since = isoLocal(new Date(Date.now() - 90 * 86400000));
  const counts = new Map();
  for (const t of transactions) {
    if (!t.categoryId || t.date < since) continue;
    counts.set(t.categoryId, (counts.get(t.categoryId) || 0) + 1);
  }
  if (!counts.size) return categories;
  return [...categories].sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0));
}

/* Haven (5.52): Add as the prototype draws it (mockups/7.1-haven, "Add a payment"): the direction, the amount big, the
 * categories used lately, a keypad of its own so the phone's keyboard never covers the form, and one line - "Details" -
 * that opens everything else (merchant, account, date, category list, repeats, work costs). The same elements move, so
 * every id, value and listener is the form's own. A hardware keyboard still types in the amount. */
function havenArrangeAdd(container) {
  const form = container.querySelector('#add-form');
  const hero = form.querySelector('.amount-hero');
  const toggle = hero.querySelector('.direction-toggle');
  slidingPill(toggle);
  const input = container.querySelector('#add-amount');
  input.type = 'text';
  input.setAttribute('inputmode', 'none');
  input.setAttribute('autocomplete', 'off');
  input.classList.add('val');
  const wrap = input.closest('.amount-input-wrap');
  wrap.classList.add('hv-amountbig');
  wrap.querySelector('.amount-prefix').classList.add('hv-cur');
  // The categories used lately stay with the category (step two): a tap each.
  const quick = container.querySelector('.k-quick[aria-label="Recent categories"]');
  quick.classList.add('hv-chips');
  quick.querySelectorAll('.k-quick__chip').forEach((c) => c.classList.add('hv-chip'));
  const pad = document.createElement('div');
  pad.className = 'hv-keypad no-swipe';
  pad.setAttribute('role', 'group');
  pad.setAttribute('aria-label', 'Amount keypad');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'];
  pad.innerHTML = keys.map((k) => `<button type="button" class="hv-key${k === '.' || k === 'back' ? ' alt' : ''}" data-key="${k}" aria-label="${k === 'back' ? 'Delete the last digit' : k === '.' ? 'Point' : k}">${k === 'back' ? '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6"/></svg>' : k}</button>`).join('');
  pad.addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    if (!b) return;
    let v = input.value;
    const k = b.dataset.key;
    if (k === 'back') v = v.slice(0, -1);
    else if (k === '.') v = v.includes('.') ? v : `${v || '0'}.`;
    else if (!(v.includes('.') && v.split('.')[1].length >= 2) && v.replace('.', '').length < 9) v = v === '0' ? k : v + k;
    input.value = v;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  keypadLife(pad, input, wrap);
  // 9.17 (the owner's picks, mockups/9.17-add-steps): two steps. One: the ways in, which way the money went, the amount, the keypad and
  // Next. Two, compact, one row per question: the amount with the account and day under it (tap to change them), Where, a Cost drop-down
  // (every cost, A to Z), a Category drop-down, the switches as small buttons, and Save. The elements move; ids and listeners stay the form's.
  const person = container.querySelector('#add-person');
  const submit = form.querySelector('button[type="submit"]');
  const field = (id) => container.querySelector(`#${id}`).closest('.k-field, .field, .k-switch-row');
  const catField = container.querySelector('#add-cat-open').closest('.k-field');
  const desc = field('add-desc'), acct = field('add-account'), date = field('add-date');
  const cost = field('add-commitment');
  const pair = document.createElement('div');
  pair.className = 'add-pair';
  pair.append(acct, date);
  // Cost: the commitment list, out from under More. Left empty the app still works it out from the words or the amount, as it always has.
  cost.querySelector('span').textContent = 'Cost';
  const costSel = cost.querySelector('select');
  costSel.options[0].textContent = 'App decides';
  // What you tap opens the app's own list (js/views/cost-sheet.js); the drop-down stays behind it as what the form reads.
  costSel.classList.add('k-vis-hidden');
  costSel.tabIndex = -1;
  costSel.setAttribute('aria-hidden', 'true');
  const costBox = document.createElement('button');
  costBox.type = 'button';
  costBox.id = 'add-cost-open';
  costBox.className = 'k-picker';
  costBox.setAttribute('aria-haspopup', 'dialog');
  costBox.innerHTML = '<span class="k-picker__mark" id="add-cost-mark"></span><span class="k-picker__name is-empty" id="add-cost-name">App decides</span>';
  costSel.before(costBox);
  cost.classList.add('add-cost');
  catField.classList.add('add-catf');
  desc.classList.add('add-where');
  const move = container.querySelector('#add-move');
  cost.insertAdjacentHTML('beforeend', '<small class="add-looks" id="add-looks" hidden>Looks like it: same amount</small>');
  // Category: the one row that opens every category, A to Z, drawn as a drop-down; the chips used lately are not on screen any more.
  quick.hidden = true;
  // The switches (work cost, paid back, next month, repeats) as small buttons in one row. Each presses its own switch and follows it:
  // shown only when its switch is, lit when it is on.
  const FLAGS = { 'add-moved': 'Moved', 'add-reimb': 'Work cost', 'add-settle': 'Employer paid back', 'add-shareback': 'Someone paid back', 'add-nextmonth': 'For next month', 'add-repeats': 'Repeats' };
  const flags = document.createElement('div');
  flags.className = 'add-flags';
  const flagRows = Object.entries(FLAGS).map(([id, label]) => {
    const row = field(id);
    const tg = container.querySelector(`#${id}-toggle`);
    row.classList.add('add-flagsrc');
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'add-flag';
    chip.dataset.for = id;
    chip.textContent = label;
    const sync = () => {
      chip.hidden = row.hidden || tg.disabled;
      chip.setAttribute('aria-pressed', String(tg.getAttribute('aria-checked') === 'true'));
    };
    chip.addEventListener('click', () => tg.click());
    new MutationObserver(sync).observe(row, { attributes: true, attributeFilter: ['hidden'] });
    new MutationObserver(sync).observe(tg, { attributes: true, attributeFilter: ['aria-checked', 'disabled'] });
    sync();
    flags.append(chip);
    return row;
  });
  const moreFlags = container.querySelector('#add-more-flags');
  const rest = [...form.children].filter((n) => ![hero, person, submit, toggle, moreFlags, move].includes(n) && ![desc, acct, date, catField, cost, ...flagRows].some((f) => n === f || n.contains(f)));
  moreFlags.remove();
  const top = document.createElement('div');
  top.className = 'add-top';
  top.innerHTML = `<button type="button" class="hv-round add-back" id="add-back" aria-label="Back to the amount"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></button><button type="button" class="add-sum" id="add-sum" aria-expanded="false" aria-controls="add-change"><b class="add-sum__amt"></b><span class="add-sum__txt"><small class="add-sum__src">From your SMS</small><span class="add-sum__line"></span></span>${icon('chevdown')}</button>`;
  const change = document.createElement('div');
  change.className = 'add-change hv-stack';
  change.id = 'add-change';
  change.hidden = true;
  change.innerHTML = '<button type="button" class="lg-linkbtn add-amt-link">Change the amount</button>';
  change.prepend(pair);
  // Save is a label and a small circle with a tick that turns while it works; the label carries the amount.
  submit.className = 'hv-btn full lg-save';
  submit.innerHTML = '<span class="lbl"><span class="go">Save</span></span><span class="nest"><span class="hv-ic">' + icon('tick') + '</span></span>';
  const saying = () => {
    const v = parseFloat(input.value);
    const go = submit.querySelector('.go'); // the form may have swapped the button's words (saving, saved)
    if (go) go.textContent = v > 0 ? `Save ₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Save';
  };
  input.addEventListener('input', saying);
  const one = document.createElement('div');
  one.className = 'hv-addstep hv-stack';
  one.dataset.step = '1';
  // Other ways in than typing: a bank message, a statement, a cash spend (the same three as before on Summary).
  const ways = document.createElement('div');
  ways.className = 'hv-addrow hv-addways';
  ways.innerHTML = `<button type="button" class="lg-btn sm s" data-hv-go="inbox" id="add-paste-sms">${icon('inbox')} Paste SMS</button><button type="button" class="lg-btn sm s" data-hv-go="import">${icon('download')} Import</button><button type="button" class="lg-btn sm s" id="add-cash-way">${icon('cash')} Cash spend</button>`;
  ways.querySelector('#add-cash-way').addEventListener('click', () => {
    const select = container.querySelector('#add-account');
    select.value = CASH_ACCOUNT_ID;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    showToast('Cash');
  });
  const bar = document.createElement('div');
  bar.className = 'lg-addbar';
  bar.append(submit);
  // A typed card reward, said once under the category (js/rewards.js); hidden until a category is chosen and another card beats the account.
  const reward = document.createElement('div');
  reward.className = 'hv-reward';
  reward.id = 'add-reward';
  reward.hidden = true;
  reward.setAttribute('aria-live', 'polite');
  reward.innerHTML = '<p class="hv-reward__line"></p><button type="button" class="k-btn k-btn--secondary hv-reward__use"></button>';
  // Step one ends in Next (js/views/add.js render: goStep checks the amount first).
  const next = document.createElement('button');
  next.type = 'button';
  next.id = 'hv-next';
  next.className = 'hv-btn full lg-save lg-next';
  next.innerHTML = '<span class="lbl"><span class="go">Next</span></span>';
  // 9.2 W1 (mockups/9.18-add-several): one quiet line under Next to the list for several spends (js/views/several.js)
  const several = document.createElement('button');
  several.type = 'button';
  several.id = 'add-several';
  several.className = 'mxq-lnk add-several';
  several.textContent = 'Several to add? Add them as a list';
  one.append(ways, toggle, wrap.closest('.amount-field') || wrap, pad, next, several);
  const two = document.createElement('div');
  two.className = 'hv-addstep hv-addstep2 hv-stack';
  two.dataset.step = '2';
  two.hidden = true;
  two.append(top, change, ...(person ? [person] : []), desc, cost, catField, reward, move, flags, ...flagRows, ...rest, bar);
  markWaiting(ways);
  hero.replaceWith(one);
  one.after(two);
  form.classList.add('hv-addform');
  form.classList.add('hv-stack');
  form.dataset.hvStep = '1';
  container.dataset.addStep = '1';
  saying();
  wireHaven(container);
  // js/mix-money.js, the owner's E: Left on top, the pad's 00, "Add ₹X", today's slip and the next card bill under the form.
  mixAdd(container);
}
