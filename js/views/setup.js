import { getAll, put, remove, newId, getSetting, setSetting } from '../db.js';
import { icon } from '../icons.js';
import { formatCurrency } from '../format.js';
import { paiseFrom } from '../records.js';
import { isFixed } from '../commitments.js';
import { DEFAULT_KEEP_IN_BANK } from '../free-to-spend.js';
import { tellUser } from '../dialog.js';
import { redraw } from '../redraw.js';
import { BANKS as INDIAN_BANKS } from '../parsers/any-bank.js';
import { az, azWords } from '../list-order.js';
import { playTour } from '../tour.js';
import { incomeType, isVariableIncome, businesses, addBusiness } from '../business.js';
import { escapeHtml } from '../ui.js';
import { mixOn } from '../mix.js';
import { pickOne } from '../mix-sheet.js';

// First-run setup: a few short steps so a new user isn't left facing empty
// screens. Everything it saves is the same data the Plan and Cards screens
// edit, so it can be run again (Settings) or skipped entirely.
//
// Opens by itself only for someone with nothing set up yet - see needsSetup.

const HAVEN_STEPS = ['welcome', 'income', 'bank', 'cards', 'commitments', 'done'];
// 9.0 Mix (the owner's 9.16 D2): three steps, bank accounts and cards on one with a switch between them
const MIX_STEPS = ['welcome', 'income', 'accounts', 'commitments', 'done'];
const steps = () => (mixOn() ? MIX_STEPS : HAVEN_STEPS);
// which kind the accounts step is adding, kept across its redraws
let addKind = 'bank';
// Bank names as the statement readers write them, so an import recognises
// the account without asking.
const BANKS = azWords([...INDIAN_BANKS.map(([label]) => label), 'Other']);
// Card companies that aren't banks, left out of the bank account list.
const CARD_ONLY = new Set(['SBI Card', 'American Express', 'OneCard']);

let step = 0;
let shownIn = null;

// Coming back here from a screen a step opened stays on that step (app.js), even when the way in asked for a fresh start.
export function keep() {
  return { restart: false };
}

// The phone's back button goes back a step, the same as the Back button.
export function onBack() {
  if (!shownIn || !shownIn.isConnected || step === 0 || steps()[step] === 'done') return false;
  step -= 1;
  render(shownIn).then(() => window.scrollTo(0, 0));
  return true;
}

export async function needsSetup() {
  const [done, income, accounts, transactions] = await Promise.all([
    getSetting('setupDone', false),
    getSetting('monthlyIncome', null),
    getAll('accounts'),
    getAll('transactions'),
  ]);
  return !done && income == null && transactions.length === 0 && !accounts.some((a) => a.type !== 'cash');
}

export async function render(container, params = {}) {
  if (params.restart) step = 0;
  shownIn = container;
  const [accounts, recurring, income, salaryDay, keep, kind, bizList] = await Promise.all([
    getAll('accounts'),
    getAll('recurring'),
    getSetting('monthlyIncome', null),
    getSetting('salaryDay', null),
    getSetting('keepInBank', DEFAULT_KEEP_IN_BANK),
    incomeType(),
    businesses(),
  ]);
  const banks = accounts.filter((a) => a.type === 'bank');
  const cards = accounts.filter((a) => a.type === 'card');
  const commitments = recurring.filter(isFixed);
  if (step >= steps().length) step = steps().length - 1;
  const name = steps()[step];
  if (mixOn()) {
    // no tab bar until the app is set up: the steps are the whole screen (js/app.js takes the mark off when another screen shows)
    document.documentElement.classList.toggle('setup-nodock', name !== 'done');
    container.innerHTML = `<div class="setup mxq setup-mx">${
      {
        welcome: mixWelcome,
        income: () => mixIncome(kind, bizList, income, salaryDay, keep),
        accounts: () => mixAccounts([...banks, ...cards], kind, bizList.length > 0),
        commitments: () => mixCosts(commitments, [...banks, ...cards]),
        done: mixDone,
      }[name]()
    }</div>`;
    wire(container, name, { accounts, commitments });
    wireMix(container);
    return;
  }

  container.innerHTML = `
    <div class="setup">
      ${name === 'welcome' || name === 'done' ? '' : `<p class="setup-progress">Step ${step} of ${HAVEN_STEPS.length - 2}</p>`}
      ${
        {
          welcome: welcomeStep,
          income: () => incomeStep(kind, bizList, income, salaryDay, keep),
          bank: () => accountStep('bank', banks, kind, bizList.length > 0),
          cards: () => accountStep('card', cards, kind, bizList.length > 0),
          commitments: () => commitmentsStep(commitments, [...banks, ...cards]),
          done: doneStep,
        }[name]()
      }
    </div>
  `;
  wire(container, name, { accounts, commitments });
}

function welcomeStep() {
  return `
    <h2 class="setup-title">Know what you can spend</h2>
    <p class="setup-lead">Your income, minus fixed payments and savings, checked against every spend.</p>
    <ul class="setup-points">
      <li>${icon('lock')} Everything stays on this phone.</li>
      <li>${icon('key')} Sync is optional, and encrypted with a passphrase only you know.</li>
      <li>${icon('ban')} No ads, no tracking, no bank logins.</li>
    </ul>
    <p class="setup-note">A tracking tool, not financial advice.</p>
    <button type="button" class="btn-primary" data-go="next">Get started</button>
    <button type="button" class="btn-secondary btn-block" id="setup-tour">Watch the tour</button>
    <button type="button" class="btn-tiny btn-block setup-skip" data-go="finish">Skip - I'll set it up myself</button>
  `;
}

// How money comes in decides what the rest of the app plans on, and the
// words it uses. The kinds, and what each asks for, are in KINDS.
const KINDS = [
  { id: 'salary', icon: 'wallet', title: 'Salary', sub: 'A fixed amount on a set day', amount: 'Monthly salary (in hand)', day: true },
  { id: 'business', icon: 'store', title: 'Business or self-employed', sub: 'What you take home varies', amount: 'Roughly what the house needs a month', day: false },
  { id: 'contract', icon: 'bill', title: 'Paid on invoices', sub: 'Contract work: amount and day change', amount: 'Roughly what the house needs a month', day: false },
  { id: 'pension', icon: 'clock', title: 'Pension', sub: 'A fixed amount each month', amount: 'Monthly pension', day: true },
  { id: 'household', icon: 'home', title: 'Household money', sub: 'Given to you for the house', amount: 'Household money each month', day: true },
];

function incomeStep(kind, bizList, income, salaryDay, keep) {
  const chosen = KINDS.find((k) => k.id === kind) || KINDS[0];
  return `
    <h2 class="setup-title">How does money come in?</h2>
    <div class="income-kinds" role="radiogroup">
      ${KINDS.map(
        (k) => `<label class="income-kind">
          <input type="radio" name="income-kind" value="${k.id}" ${k.id === chosen.id ? 'checked' : ''}>
          ${icon(k.icon)}
          <span>${k.title}<br><span class="muted-note">${k.sub}</span></span>
        </label>`
      ).join('')}
    </div>
    <label class="switch-row setup-side" id="setup-side-row" ${chosen.id === 'business' ? 'hidden' : ''}>
      <span>I also run a business</span>
      <input type="checkbox" role="switch" class="switch" id="setup-side" ${bizList.length ? 'checked' : ''}>
    </label>
    <label class="field" id="setup-biz-field" ${chosen.id === 'business' || bizList.length ? '' : 'hidden'}>
      <span>Business name</span>
      <input type="text" id="setup-biz-name" value="${escapeHtml(bizList[0]?.name || '')}" placeholder="Shop, tiffin, tuition">
    </label>
    <label class="field">
      <span id="setup-income-label">${chosen.amount}</span>
      <input type="number" id="setup-income" inputmode="decimal" min="0" step="1" value="${income != null ? Math.round(income / 100) : ''}" placeholder="60000">
    </label>
    <label class="field" id="setup-day-field" ${chosen.day ? '' : 'hidden'}>
      <span>Day it arrives</span>
      <select id="setup-salary-day">
        ${Array.from({ length: 31 }, (_, i) => i + 1)
          .map((d) => `<option value="${d}" ${d === (salaryDay || 31) ? 'selected' : ''}>${d === 31 ? 'Last day of the month' : d}</option>`)
          .join('')}
      </select>
    </label>
    <p class="muted-note setup-field-note" id="setup-business-note" ${isVariableIncome(chosen.id) ? '' : 'hidden'}>After 3 months, Kawach plans on your lowest month.</p>
    <label class="field">
      <span>Keep in the bank each month</span>
      <input type="number" id="setup-keep" inputmode="decimal" min="0" step="1" value="${Math.round((keep ?? DEFAULT_KEEP_IN_BANK) / 100)}">
    </label>
    ${nav()}
  `;
}

function accountStep(type, list, kind, side) {
  const isCard = type === 'card';
  // Anyone with a business marks which accounts are the business's: its
  // money, and what it spends, are kept apart from the house.
  const business = kind === 'business' || side;
  return `
    <h2 class="setup-title">${isCard ? 'Your credit cards' : business ? 'Your bank accounts' : 'Your bank account'}</h2>
    ${isCard ? '<p class="setup-lead">Each card\'s billing cycle is read from its first statement.</p>' : business ? `<p class="setup-lead">${kind === 'business' ? "The business's current account, and your own savings account." : "Your own account, and the business's."}</p>` : ''}
    ${
      list.length
        ? `<div class="totals-card">${list
            .map(
              (a) => `<div class="attention-row"><span>${escapeHtml(a.label)}${a.business ? ' <span class="business-pill">Business</span>' : ''}<br><span class="muted-note">${escapeHtml(a.issuer || '')}${a.last4 ? ` ••${escapeHtml(a.last4)}` : ''}</span></span><button type="button" class="icon-btn setup-remove-account" data-id="${a.id}" aria-label="Remove">${icon('close')}</button></div>`
            )
            .join('')}</div>`
        : ''
    }
    <form class="totals-card" id="setup-account-form">
      <label class="field">
        <span>Name</span>
        <input type="text" id="setup-account-name" placeholder="${isCard ? 'Rewards card' : business ? 'Shop current account' : 'Salary account'}" required>
      </label>
      <label class="field">
        <span>Bank</span>
        <select id="setup-account-bank">${azWords(BANKS.filter((b) => isCard || !CARD_ONLY.has(b))).map((b) => `<option>${b}</option>`).join('')}</select>
      </label>
      <label class="field">
        <span>Last 4 digits</span>
        <input type="text" id="setup-account-last4" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="1234">
      </label>
      ${
        business
          ? `<label class="checkbox-row">
              <input type="checkbox" id="setup-account-business" ${kind === 'business' && !isCard && !list.some((a) => a.business) ? 'checked' : ''}>
              <span>For the business</span>
            </label>`
          : ''
      }
      <button type="submit" class="btn-secondary btn-block">Add ${isCard ? 'card' : 'account'}</button>
    </form>
    ${nav(list.length ? 'Next' : 'Skip')}
  `;
}

function commitmentsStep(commitments, payers) {
  return `
    <h2 class="setup-title">Fixed monthly commitments</h2>
    <p class="setup-lead">Rent, EMIs, subscriptions. Add the big ones now.</p>
    ${
      commitments.length
        ? `<div class="totals-card">${commitments
            .map((c) => `<div class="totals-row"><span>${escapeHtml(c.label)}</span><span class="out">${formatCurrency(c.amount)}</span></div>`)
            .join('')}</div>`
        : ''
    }
    <form class="totals-card" id="setup-commitment-form">
      <label class="field">
        <span>Name</span>
        <input type="text" id="setup-commitment-name" placeholder="e.g. Home loan EMI" required>
      </label>
      <label class="field">
        <span>Amount each month</span>
        <input type="number" id="setup-commitment-amount" inputmode="decimal" min="1" step="1" required>
      </label>
      <label class="field">
        <span>Paid from</span>
        <select id="setup-commitment-payer">
          <option value="">Bank account</option>
          ${az(payers.filter((a) => a.type === 'card')).map((a) => `<option value="${a.id}">${escapeHtml(a.label)}</option>`).join('')}
          <option value="cash">Cash</option>
        </select>
      </label>
      <label class="checkbox-row">
        <input type="checkbox" id="setup-commitment-spread">
        <span>Goes out bit by bit (ATM cash, tiffin)</span>
      </label>
      <button type="submit" class="btn-secondary btn-block">Add commitment</button>
    </form>
    ${nav(commitments.length ? 'Next' : 'Skip')}
  `;
}

function doneStep() {
  return `
    <h2 class="setup-title">All set</h2>
    <p class="setup-lead">Now bring in what you've spent.</p>
    <div class="setup-actions">
      <button type="button" class="btn-primary" data-open="import">Import a statement</button>
      <button type="button" class="btn-secondary btn-block" data-open="inbox">Paste a bank SMS</button>
      <button type="button" class="btn-secondary btn-block" data-open="settings">Set up sync or backup</button>
      <button type="button" class="btn-tiny btn-block" data-open="summary">Go to Summary</button>
    </div>
  `;
}

function nav(nextLabel = 'Next') {
  return `
    <div class="setup-nav">
      <button type="button" class="btn-tiny" data-go="back">Back</button>
      <button type="button" class="btn-primary" data-go="next">${nextLabel}</button>
    </div>
  `;
}

function wire(container, name, { accounts }) {
  const again = () => redraw(container, () => render(container));
  const open = (view) => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view } }));

  container.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.go === 'finish') {
        await setSetting('setupDone', true);
        open('summary');
        return;
      }
      if (btn.dataset.go === 'next' && name === 'income') await saveIncome(container);
      step = Math.max(0, Math.min(steps().length - 1, step + (btn.dataset.go === 'back' ? -1 : 1)));
      if (steps()[step] === 'done') await setSetting('setupDone', true);
      // A new step starts at its top, unlike a redraw of the same step.
      await render(container);
      window.scrollTo(0, 0);
    });
  });

  container.querySelectorAll('[data-open]').forEach((btn) => btn.addEventListener('click', () => open(btn.dataset.open)));
  container.querySelector('#setup-tour')?.addEventListener('click', playTour);

  // Choosing a kind of income changes what is asked for, without losing
  // what was typed.
  // The business's name is asked for whenever there is a business.
  const showBizName = () => {
    const field = container.querySelector('#setup-biz-field');
    if (!field) return;
    const kind = container.querySelector('input[name="income-kind"]:checked')?.value;
    field.hidden = !(kind === 'business' || container.querySelector('#setup-side').checked);
  };
  container.querySelector('#setup-side')?.addEventListener('change', showBizName);

  container.querySelectorAll('input[name="income-kind"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      const k = KINDS.find((x) => x.id === radio.value);
      container.querySelector('#setup-income-label').textContent = k.amount;
      container.querySelector('#setup-day-field').hidden = !k.day;
      container.querySelector('#setup-business-note').hidden = !isVariableIncome(k.id);
      container.querySelector('#setup-side-row').hidden = k.id === 'business';
      showBizName();
    });
  });

  const accountForm = container.querySelector('#setup-account-form');
  if (accountForm) {
    accountForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const type = name === 'cards' || (name === 'accounts' && addKind === 'card') ? 'card' : 'bank';
      // Mix starts with no bank chosen (the first A to Z was being saved by mistake): Add asks for it first
      let bank = container.querySelector('#setup-account-bank').value;
      if (!bank) bank = await chooseBank(container);
      if (!bank) return;
      const last4 = container.querySelector('#setup-account-last4').value.trim();
      const forBusiness = container.querySelector('#setup-account-business')?.checked ? (await businesses())[0]?.id : null;
      await put('accounts', {
        id: newId(),
        label: container.querySelector('#setup-account-name').value.trim(),
        type,
        issuer: bank === 'Other' ? null : bank,
        last4: /^\d{4}$/.test(last4) ? last4 : null,
        billingCycleDay: null,
        ...(forBusiness ? { business: true, space: forBusiness } : {}),
      });
      again();
    });
  }

  container.querySelectorAll('.setup-remove-account').forEach((btn) => {
    btn.addEventListener('click', async () => {
      // Only accounts with nothing on them can be removed here; anything with
      // transactions is deleted from Cards, which warns what goes with it.
      const account = accounts.find((a) => a.id === btn.dataset.id);
      const used = (await getAll('transactions')).some((t) => t.accountId === btn.dataset.id);
      if (used) {
        await tellUser({ title: 'It has payments', message: `${account.label} already has payments. Delete it from the Accounts screen instead.` });
        return;
      }
      await remove('accounts', btn.dataset.id);
      again();
    });
  });

  const commitmentForm = container.querySelector('#setup-commitment-form');
  if (commitmentForm) {
    commitmentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const amount = paiseFrom(container.querySelector('#setup-commitment-amount').value);
      if (amount == null) return;
      const spread = container.querySelector('#setup-commitment-spread').checked;
      await put('recurring', {
        id: `fixed-${newId()}`,
        addedVia: 'setup',
        addedAt: new Date().toISOString(),
        label: container.querySelector('#setup-commitment-name').value.trim(),
        amount,
        frequency: 'monthly',
        dayOfMonth: 1,
        categoryId: null,
        accountId: container.querySelector('#setup-commitment-payer').value || null,
        active: true,
        source: 'fixed',
        ...(spread ? { spread: true } : {}),
      });
      again();
    });
  }
}

/* ---- 9.0 Mix: the first start as drawn on page 9.16 (D2). The fields keep Haven's ids, so wire() and saveIncome() save them the same way;
 * a choice made in a sheet writes into a hidden field beside its row. ---- */
const CHEV = '<i class="mxq-chev" aria-hidden="true"></i>';
const mixStep = (n, title) =>
  `<p class="mxs-step"><span>Step ${n} of 3</span><span class="mxq-dots" aria-hidden="true">${[1, 2, 3].map((x) => `<i${x === n ? ' class="on"' : ''}></i>`).join('')}</span></p><h2 class="mxs-h">${title}</h2>`;
const mixNav = (next) => `<div class="mxs-nav"><button type="button" class="mx-step" data-go="back">Back</button><button type="button" class="mx-step mxq-fill" data-go="next">${next}</button></div>`;
const mixSw = (id, name, small, on) =>
  `<li><span class="mx-lnm">${name}${small ? `<small>${small}</small>` : ''}</span><button type="button" class="mxq-tog" role="switch" aria-checked="${on}" aria-label="${name}" data-for="${id}"></button><input type="checkbox" id="${id}" hidden ${on ? 'checked' : ''}></li>`;
const mixGo = (id, name, value, hidden) =>
  `<li role="button" tabindex="0" id="${id}"><span class="mx-lnm">${name}</span><span class="mxq-r"><span class="mxs-val">${escapeHtml(value)}</span>${CHEV}</span>${hidden}</li>`;
const dayWords = (d) => (d === 31 ? 'Last day of the month' : `The ${d}${[11, 12, 13].includes(d % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][d % 10] || 'th'}`);

function mixWelcome() {
  return `<div class="mx-hero"><small>Kawach</small><span class="mx-hf mxq-mid mxs-wrap">Know what you can spend</span><p>Your income, minus fixed payments and savings, checked against every spend.</p></div>
    <ul class="mxs-pts"><li>${icon('lock')}<span>Everything stays on this phone.</span></li><li>${icon('key')}<span>Sync is optional, locked with a passphrase only you know.</span></li><li>${icon('ban')}<span>No ads, no tracking, no bank logins.</span></li></ul>
    <div class="mxs-btns"><button type="button" class="mx-step mxq-fill mxs-big" data-go="next">Get started</button><button type="button" class="mx-step mxs-big" id="setup-tour">Watch the tour</button></div>
    <p class="mxs-link"><button type="button" class="mxq-lnk setup-skip" data-go="finish">Skip, I'll set it up myself</button></p>
    <p class="mxq-sm mxs-centre">A tracking tool, not financial advice.</p>`;
}

function mixIncome(kind, bizList, income, salaryDay, keep) {
  const chosen = KINDS.find((k) => k.id === kind) || KINDS[0];
  const day = salaryDay || 31;
  return `${mixStep(1, 'How does money come in?')}
    <ul class="mxq-list mxs-kind" role="radiogroup" aria-label="How money comes in">${KINDS.map(
      (k) => `<li><label class="mxs-kl"><input type="radio" class="mxs-radio" name="income-kind" value="${k.id}" ${k.id === chosen.id ? 'checked' : ''}>${icon(k.icon)}<span class="mx-lnm">${k.title}<small>${k.sub}</small></span><span class="mxq-dot" aria-hidden="true"></span></label></li>`
    ).join('')}</ul>
    <ul class="mxq-list" id="setup-side-row" ${chosen.id === 'business' ? 'hidden' : ''}>${mixSw('setup-side', 'I also run a business', 'Its money is kept apart from the house', bizList.length > 0)}</ul>
    <div class="mxs-fld" id="setup-biz-field" ${chosen.id === 'business' || bizList.length ? '' : 'hidden'}><label class="mxq-lab" for="setup-biz-name">Business name</label><input class="mxq-in" type="text" id="setup-biz-name" value="${escapeHtml(bizList[0]?.name || '')}" placeholder="Shop, tiffin, tuition"></div>
    <div class="mxs-fld"><label class="mxq-lab" id="setup-income-label" for="setup-income">${chosen.amount}</label><div class="mxs-rs"><i>₹</i><input class="mxq-in" type="number" id="setup-income" inputmode="decimal" min="0" step="1" value="${income != null ? Math.round(income / 100) : ''}" placeholder="60000"></div></div>
    <ul class="mxq-list" id="setup-day-field" ${chosen.day ? '' : 'hidden'}>${mixGo('setup-day-row', 'Day it arrives', dayWords(day), `<select id="setup-salary-day" hidden>${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === day ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}</ul>
    <p class="mxq-sm" id="setup-business-note" ${isVariableIncome(chosen.id) ? '' : 'hidden'}>After 3 months, Kawach plans on your lowest month.</p>
    <div class="mxs-fld"><label class="mxq-lab" for="setup-keep">Keep in the bank each month</label><div class="mxs-rs"><i>₹</i><input class="mxq-in" type="number" id="setup-keep" inputmode="decimal" min="0" step="1" value="${Math.round((keep ?? DEFAULT_KEEP_IN_BANK) / 100)}"></div></div>
    ${mixNav('Next')}`;
}

function mixAccounts(list, kind, side) {
  const isCard = addKind === 'card';
  const business = kind === 'business' || side;
  return `${mixStep(2, 'Your accounts')}
    ${
      list.length
        ? `<ul class="mxq-list">${list
            .map(
              (a) => `<li><span class="mx-lnm">${escapeHtml(a.label)}<small>${a.type === 'card' ? 'Card' : 'Bank'}${a.issuer ? ` · ${escapeHtml(a.issuer)}` : ''}${a.last4 ? ` ••${escapeHtml(a.last4)}` : ''}${a.business ? ' · business' : ''}</small></span><button type="button" class="mxs-x setup-remove-account" data-id="${a.id}" aria-label="Remove ${escapeHtml(a.label)}">${icon('close')}</button></li>`
            )
            .join('')}</ul>`
        : ''
    }
    <form class="mxs-card" id="setup-account-form" data-type="${isCard ? 'card' : 'bank'}">
      <div class="mx-vsw" role="group" aria-label="What to add"><button type="button" data-add-kind="bank" aria-pressed="${!isCard}">Bank account</button><button type="button" data-add-kind="card" aria-pressed="${isCard}">Credit card</button></div>
      <div class="mxs-fld"><label class="mxq-lab" for="setup-account-name">Name</label><input class="mxq-in" type="text" id="setup-account-name" placeholder="${isCard ? 'Rewards card' : business ? 'Shop current account' : 'Salary account'}" required></div>
      <ul class="mxq-list">${mixGo('setup-bank-row', isCard ? 'Card from' : 'Bank', 'Choose', '<input type="hidden" id="setup-account-bank" value="">')}${
        business ? mixSw('setup-account-business', 'For the business', '', kind === 'business' && !isCard && !list.some((a) => a.business)) : ''
      }</ul>
      <div class="mxs-fld"><label class="mxq-lab" for="setup-account-last4">Last 4 digits</label><input class="mxq-in" type="text" id="setup-account-last4" inputmode="numeric" maxlength="4" pattern="\\d{4}" placeholder="1234"></div>
      <button type="submit" class="mx-step mxq-wide">Add ${isCard ? 'card' : 'account'}</button>
    </form>
    <p class="mxq-sm">A card's bill day comes from its first statement.</p>
    ${mixNav(list.length ? 'Next' : 'Skip')}`;
}

// The costs most Indian homes pay, one tap to fill the name (never an amount: that is theirs to type)
const COMMON_COSTS = ['Rent', 'Home loan EMI', 'Electricity', 'Mobile recharge', 'Domestic help', 'School fees', 'Milk', 'Broadband'];
function mixCosts(commitments, payers) {
  return `${mixStep(3, 'Fixed costs each month')}
    <p class="mxq-sm">Tap one you pay, then add its amount. The big ones are enough for now.</p>
    ${commitments.length ? `<ul class="mxq-list">${commitments.map((c) => `<li><span class="mx-lnm">${escapeHtml(c.label)}</span><span class="mx-num">${formatCurrency(c.amount)}</span></li>`).join('')}</ul>` : ''}
    <div class="mxs-chips no-swipe" role="group" aria-label="Common costs">${COMMON_COSTS.map((c) => `<button type="button" data-cost="${c}" aria-pressed="false">${c}</button>`).join('')}</div>
    <form class="mxs-card" id="setup-commitment-form">
      <div class="mxs-fld"><label class="mxq-lab" for="setup-commitment-name">Name</label><input class="mxq-in" type="text" id="setup-commitment-name" placeholder="e.g. Home loan EMI" required></div>
      <div class="mxs-fld"><label class="mxq-lab" for="setup-commitment-amount">Amount each month</label><div class="mxs-rs"><i>₹</i><input class="mxq-in" type="number" id="setup-commitment-amount" inputmode="decimal" min="1" step="1" placeholder="15000" required></div></div>
      <ul class="mxq-list">${mixGo('setup-payer-row', 'Paid from', 'Bank account', `<select id="setup-commitment-payer" hidden><option value="">Bank account</option>${az(payers.filter((a) => a.type === 'card')).map((a) => `<option value="${a.id}">${escapeHtml(a.label)}</option>`).join('')}<option value="cash">Cash</option></select>`)}${mixSw('setup-commitment-spread', 'Set aside, not a bill', 'Groceries, fuel: kept back, never late', false)}</ul>
      <button type="submit" class="mx-step mxq-wide">Add</button>
    </form>
    ${mixNav(commitments.length ? 'Next' : 'Skip')}`;
}

function mixDone() {
  const row = (view, name, small) => `<li role="button" tabindex="0" data-open="${view}"><span class="mx-lnm">${name}<small>${small}</small></span><span class="mxq-r">${CHEV}</span></li>`;
  return `<div class="mx-hero"><small>Kawach is ready</small><span class="mx-hf mxq-mid mxs-wrap">All set</span><p>Now bring in what you've spent.</p></div>
    <ul class="mxq-list">${row('import', 'Import a statement', 'a PDF from your bank or card, read on this phone')}${row('inbox', 'Paste a bank SMS', 'copy it in Messages, then one tap here')}${row('settings', 'Back up to Google Drive', 'so a lost phone loses nothing')}</ul>
    <button type="button" class="mx-step mxq-fill mxs-big" data-open="summary">Go to Summary</button>`;
}

async function chooseBank(container) {
  const isCard = addKind === 'card';
  const v = await pickOne({ title: isCard ? 'Card from' : 'Bank', rows: azWords(BANKS.filter((b) => isCard || !CARD_ONLY.has(b))).map((b) => ({ value: b, label: b })) });
  if (!v) return null;
  const field = container.querySelector('#setup-account-bank');
  if (field) field.value = v;
  const shown = container.querySelector('#setup-bank-row .mxs-val');
  if (shown) shown.textContent = v;
  return v;
}

function wireMix(container) {
  // a switch writes into the checkbox beside it, which is what wire() and saveIncome() read
  container.querySelectorAll('.mxq-tog[data-for]').forEach((tog) =>
    tog.addEventListener('click', () => {
      const box = container.querySelector(`#${tog.dataset.for}`);
      if (!box) return;
      box.checked = !box.checked;
      tog.setAttribute('aria-checked', String(box.checked));
      box.dispatchEvent(new Event('change', { bubbles: true }));
    })
  );
  const tap = (el, fn) => {
    if (!el) return;
    el.addEventListener('click', fn);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
      }
    });
  };
  // wire() already opens [data-open] on a click; the rows also open from the keyboard
  container.querySelectorAll('li[data-open]').forEach((li) =>
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        li.click();
      }
    })
  );
  tap(container.querySelector('#setup-day-row'), async () => {
    const sel = container.querySelector('#setup-salary-day');
    const v = await pickOne({ title: 'Day it arrives', rows: Array.from({ length: 31 }, (_, i) => i + 1).map((d) => ({ value: String(d), label: dayWords(d), on: String(d) === sel.value })) });
    if (!v) return;
    sel.value = v;
    container.querySelector('#setup-day-row .mxs-val').textContent = dayWords(Number(v));
  });
  tap(container.querySelector('#setup-bank-row'), () => chooseBank(container));
  tap(container.querySelector('#setup-payer-row'), async () => {
    const sel = container.querySelector('#setup-commitment-payer');
    const v = await pickOne({ title: 'Paid from', rows: [...sel.options].map((o) => ({ value: o.value || 'bank', label: o.textContent, on: o.value === sel.value })) });
    if (!v) return;
    sel.value = v === 'bank' ? '' : v;
    container.querySelector('#setup-payer-row .mxs-val').textContent = sel.selectedOptions[0]?.textContent || 'Bank account';
  });
  container.querySelectorAll('[data-add-kind]').forEach((b) =>
    b.addEventListener('click', () => {
      if (addKind === b.dataset.addKind) return;
      addKind = b.dataset.addKind;
      redraw(container, () => render(container));
    })
  );
  container.querySelectorAll('[data-cost]').forEach((b) =>
    b.addEventListener('click', () => {
      container.querySelectorAll('[data-cost]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      const name = container.querySelector('#setup-commitment-name');
      name.value = b.dataset.cost;
      container.querySelector('#setup-commitment-amount')?.focus();
    })
  );
}

async function saveIncome(container) {
  const kind = container.querySelector('input[name="income-kind"]:checked')?.value || 'salary';
  const income = paiseFrom(container.querySelector('#setup-income').value);
  const keep = paiseFrom(container.querySelector('#setup-keep').value, { allowZero: true });
  const side = kind !== 'business' && container.querySelector('#setup-side').checked;
  await setSetting('incomeType', kind);
  if (income != null) await setSetting('monthlyIncome', income);
  // A business or a contract has no payday.
  await setSetting('salaryDay', isVariableIncome(kind) ? null : parseInt(container.querySelector('#setup-salary-day').value, 10));
  if (keep != null) await setSetting('keepInBank', keep);
  // A business, as what pays for Home or on the side, gets its space.
  if ((kind === 'business' || side) && !(await businesses()).length) {
    await addBusiness(container.querySelector('#setup-biz-name').value || 'My business');
  }
}

