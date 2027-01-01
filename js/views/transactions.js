import { getAll, put, remove, getSetting, setSetting, onLocalChange } from '../db.js';
import { holdFocus } from '../overlay.js';
import { isMoney, paiseFrom } from '../records.js';
import { countsFor, nextMonthKey, salaryLike, monthKeyOf } from '../spending-month.js';
import { isLoanAccount, loanCommitment } from '../loans.js';
import { personNamed, friendShareEvents } from '../people.js';
import { openSplitSheet } from '../split-sheet.js';
import { learnFromAssignment, fitsDirection, isIncomeCategory } from '../merchant-rules.js';
import { filingSwipe } from '../haven-life.js';
import { formatCurrency, formatRupees, formatMonthYear, formatDateNice } from '../format.js';
import { categoryStyle } from '../category-style.js';

// The month stepper is drawn in the header (js/haven-ui.js moves it there once the screen is on show); until then it is in the screen.
const navEl = (container, selector) => container.querySelector(selector) || document.querySelector(`.app-header ${selector}`);
import { mixHistoryFigures, drawMixHistory, wireMixHistory, mixHistorySay, historyView, REST } from '../mix.js';
import { monthParts, businessSpends } from '../month-parts.js';
import { categoryIcon } from '../category-icons.js';
import { isSplit, categorySlices, needsCategory, splitTotal } from '../splits.js';
import { showToast } from '../toast.js';
import { askConfirm } from '../dialog.js';
import { dragToClose } from '../sheet-drag.js';
import { isLiveCommitment, salaryDayPayments, aheadPayments, commitmentFor, tagCost } from '../commitments.js';
import { markOf } from '../marker.js';
import { commitmentField, cardPaymentField, isMonthEnd } from './add.js';
import { looksLikeCardPayment, cashSide, spendMoves } from '../transfers.js';
import { bankBalance, balanceAt } from '../account-metrics.js';
import { isoLocal } from '../frequency.js';
import { icon } from '../icons.js';
import { categoriesFor, activeSpace, accountInSpace, isBusinessAccount, isVariableIncome, moveToAccount } from '../business.js';
import { sortCommitments, sortCategories, usageCounts, az } from '../list-order.js';
import { tidyFlags } from '../reimbursable.js';
import { undoJoin, undoFold, foldTapped } from '../import-safety.js';
import { inOutBars, cashRiver } from '../charts.js';
import { escapeHtml, escapeAttr, emptyState, monthSwap, foldAway, takeFresh, washRow, slidingPill } from '../ui.js';
import { putWord } from '../put-away.js';
import { setMove, clearMove, followHalf, removeWithHalf, otherEnd, debitHalf, otherHalfOf, isWrittenHalf } from '../move-money.js';
import { moveContext, mountMove, canPutBy, keptEnd, NOWHERE } from './move-fields.js';
import { choiceOf, costBox } from './cost-sheet.js';
import { askWhichCosts, saidLine, markPayback } from './payback-sheet.js';
import { getGoals } from '../goals.js';
import { openSheet } from '../mix-sheet.js';
import { refundPairs } from '../card-refunds.js';
import { upiShape, upiPeopleRows, groupGuess, oneTap } from '../upi-people.js';

// History: one month at a time, newest first, grouped by day, one line per
// payment. It used to be every transaction ever in one list, with a category
// box under each row, fifty more at a time - an endless scroll where finding
// last month meant scrolling past this one.
//
// A search, or "need a category", looks across every month instead: those
// are questions about all your payments, not one month's.
//
// Tapping a payment opens it: its category, what it is, and what can be done
// with it. Tick boxes appear only after tapping Select.

// A search across years shows this many and then offers more.
const PAGE_SIZE = 150;

// commitmentId and amount are exact filters another screen asks for ("See its payments" on Plan, "See both" for a cost listed twice):
// a typed search on a name matched every payee with that word in it (12 Dec 2026: "Entertainment" opened a salary credit).
const filters = { search: '', accountId: '', categoryId: '', commitmentId: '', amount: 0, month: '', shown: PAGE_SIZE };
let cache = { transactions: [], categories: [], accounts: [], commitments: [], quick: [], people: [] };
let selected = new Set();
let selecting = false;
let expanded = null;
// The last field change still being kept, so Save can wait for it.
let inflight = Promise.resolve();
// Draft splits for the row being split, kept out of the database until saved
// so a half-finished split never affects any total.
let splitDraft = null;
// The payment being told it was moved (9.3): its two questions are open, and nothing is saved until where it went is answered.
let moveDraft = null;
let moveForm = null; // the two questions of the open payment (js/views/move-fields.js)
let moveSaving = Promise.resolve(); // their last answer still being written, so Save can wait for it
let shownIn = null;

// The top of History (js/mix.js, page 9.24). `pick` is what is tapped in its picture, and the list follows it. `parts` is what the
// month on screen went on (js/month-parts.js): null while it is being read, false when there is nothing to draw (a month still to
// come). `before` is the month before's, for "more than Nov". Searching and filtering (`finding`) take the picture's place;
// `foundHere` when they were opened on this screen and not by another one, so back closes them.
const pick = { cat: '', day: '', all: false };
let parts = null;
let before = null;
let finding = false;
let foundHere = false;
let lane = 'home';
const picking = () => !finding && Boolean(pick.cat || pick.day);
const pickKey = () => (picking() ? `${pick.cat}|${pick.day}` : '');
let listedFor = ''; // the pick the list was last drawn for
// The payments under a tapped category (or under Bills, moved) and how much of each is in it.
const pickedIds = () => (picking() && pick.cat && parts ? (pick.cat === REST ? parts.rest : parts.cats.find((c) => c.name === pick.cat))?.ids || new Map() : null);

// The phone's back button closes what is open here first: a payment, then
// Select, then what is tapped at the top, then a search opened here. Filters
// stay: arriving from Summary with one set, back should return to Summary.
// The payment this screen was opened on (from Accounts): it is open because you tapped it over there, so back leaves the screen
// instead of first closing it.
let openedFor = null;

// What this screen is showing, so that coming back to it from another puts it the way it was left (app.js).
export function keep() {
  return { search: filters.search, accountId: filters.accountId, categoryId: filters.categoryId, commitmentId: filters.commitmentId, amount: filters.amount, filter: null, month: filters.month, pick: { ...pick }, finding, foundHere };
}

export function onBack() {
  if (!shownIn || !shownIn.isConnected) return false;
  if (expanded && expanded === openedFor && !splitDraft && !selecting) return false;
  // As Close does: only the payment's own row is drawn again, not the whole list.
  if (expanded || splitDraft) {
    shutOpen(shownIn);
    return true;
  }
  if (selecting) {
    selecting = false;
    selected.clear();
  } else if (picking() || (finding && foundHere)) {
    showAll(shownIn);
    return true;
  } else {
    return false;
  }
  renderList(shownIn);
  return true;
}

export async function render(container, params = {}) {
  shownIn = container;
  const [allTransactions, categories, allAccounts, recurring, space, people, goals] = await Promise.all([getAll('transactions'), getAll('categories'), getAll('accounts'), getAll('recurring'), activeSpace(), getSetting('people', []), getGoals()]);
  moveDraft = null;
  lane = space;
  // Only the lane on screen: Home's payments, or one business's.
  const accounts = allAccounts.filter(accountInSpace(space));
  const inLane = new Set(accounts.map((a) => a.id));
  const transactions = allTransactions.filter((t) => inLane.has(t.accountId));
  cache = {
    transactions,
    categories,
    accounts,
    commitments: sortCommitments(recurring.filter((r) => isLiveCommitment(r))),
    quick: quickCategories(transactions),
    people,
    goals,
  };
  selected = new Set();
  selecting = false;
  expanded = null;
  openedFor = null;
  splitDraft = null;
  await fileSalaries(allAccounts);

  // Opening the screen always starts from a clean slate - a filter left over
  // from last time silently hides transactions with no obvious reason why.
  filters.search = params.search || '';
  filters.accountId = params.accountId || '';
  filters.categoryId = params.filter === 'uncategorized' ? 'uncategorized' : params.categoryId || '';
  filters.commitmentId = params.commitmentId || '';
  filters.amount = Number.isInteger(params.amount) && params.amount > 0 ? params.amount : 0;
  // A month asked for by another screen (Summary's "See September's payments")
  // opens on that month, if it is a real one and not in the future.
  filters.month = /^\d{4}-\d{2}$/.test(params.month || '') && params.month <= latestMonth(transactions) ? params.month : thisMonth();
  // Opened for one account (from Accounts): its latest month, so an account
  // with nothing yet this month doesn't open on an empty page.
  if (filters.accountId) {
    const latest = transactions.filter((t) => t.accountId === filters.accountId).reduce((m, t) => (t.date > m ? t.date : m), '');
    if (latest && latest.slice(0, 7) < filters.month) filters.month = latest.slice(0, 7);
  }
  filters.shown = PAGE_SIZE;
  // Opened from a payment on Accounts: that month, with the payment open for editing.
  const openAfter = params.open || null;
  if (openAfter) {
    const hit = transactions.find((x) => x.id === openAfter);
    if (hit) filters.month = hit.date.slice(0, 7);
    expanded = openAfter;
    openedFor = openAfter;
  }
  Object.assign(pick, { cat: '', day: '', all: false }, params.pick);
  parts = null;
  before = null;
  foundHere = Boolean(params.foundHere);
  finding = Boolean(params.finding || acrossMonths() || filters.accountId || filters.categoryId);

  container.classList.add('k');
  container.innerHTML = `
    <div class="hist-month lg-stepper flat" id="hist-month">
      <button type="button" id="month-prev" aria-label="Month before">${icon('back')}</button>
      <span class="hist-month-name" id="month-name"></span>
      <button type="button" id="month-next" aria-label="Month after">${icon('forward')}</button>
    </div>
    <div id="hist-salary"></div>
    <section class="mx-hist" aria-label="Spending" aria-busy="true" style="--mxh-h:${topRoom()}px"></section>
    <div class="hist-top mxh-3">
      <label class="lg-search">${icon('search')}<input type="search" id="txn-search" class="hist-search" placeholder="Name or amount" value="${escapeAttr(filters.search)}" aria-label="Search all months"></label>
      <span id="hist-say"></span>
      <span>
        <button type="button" id="txn-find" class="mxh-ic" aria-label="Search and filter" title="Search and filter">${icon('search')}</button>
        <button type="button" id="txn-select" class="mxh-ic hist-select-btn" aria-label="Select payments to change together" title="Select payments" aria-pressed="false">${icon('tick')}</button>
        <button type="button" id="hist-off" class="mxh-ic" aria-label="Show all payments" title="Show all payments" hidden>${icon('close')}</button>
      </span>
    </div>
    <div id="hist-tools" hidden>
      <div class="hist-chips">
        <button type="button" id="txn-needs" class="hist-chip hist-needs lg-tag warn" hidden></button>
        <button type="button" id="txn-scope" class="hist-chip hist-scope lg-tag" hidden></button>
        <span class="lg-pick"><select id="txn-account" class="hist-chip" aria-label="Account">
          <option value="">All accounts</option>
          ${az(accounts).map((a) => `<option value="${a.id}">${escapeHtml(a.label)}</option>`).join('')}
        </select></span>
        <span class="lg-pick"><select id="txn-category" class="hist-chip" aria-label="Category">
          <option value="">All categories</option>
          <option value="uncategorized">Need a category</option>
          ${categoryOptions(null)}
        </select></span>
        <button type="button" id="hist-charts" class="lg-tag hist-charts" aria-expanded="false">In and out ${icon('chevdown')}</button>
      </div>
      <details class="section-fold hv-histfold" id="hist-fold">
        <summary>In and out, month by month</summary>
        <section class="hero" id="hist-hero">
          <div class="hero-top"><span class="hero-label">Net this month</span><span class="hero-label" id="hist-period"></span></div>
          <p class="hero-amount" id="hist-net">&nbsp;</p>
          <div class="hero-under" id="hist-stats"></div>
          <p class="hero-status" id="txn-count"></p>
          <p class="hist-carry" id="hist-carry" hidden></p>
          ${sixMonthCharts(lastSixMonths(transactions, accounts))}
        </section>
      </details>
    </div>
    <div class="txn-summary-row" id="select-row" hidden>
      <span id="select-note"></span>
      <button type="button" id="txn-select-all" class="btn-tiny">Select all</button>
      <button type="button" id="txn-select-done" class="btn-tiny">Done</button>
    </div>
    <div id="upi-card"></div>
    <div id="txn-list" class="hist-list"></div>
    <button type="button" id="txn-more" class="btn-secondary btn-block" hidden></button>
    <button type="button" id="month-older" class="link-btn hist-older" hidden></button>
    <div id="bulk-bar" class="bulk-bar" hidden>
      <span id="bulk-count"></span>
      <button type="button" id="bulk-change" class="bulk-go">Change…</button>
      <button type="button" id="bulk-delete" class="bulk-del">Delete</button>
    </div>
  `;
  const fold = container.querySelector('#hist-fold');
  container.querySelector('#hist-charts').addEventListener('click', () => { fold.open = !fold.open; });
  fold.addEventListener('toggle', () => container.querySelector('#hist-charts').setAttribute('aria-expanded', String(fold.open)));
  // Redrawing the screen on show: its month box already sits in the header, so the new one takes its place there. A screen being
  // built out of sight keeps its own, for havenHeader to move once it is swapped in: handing it to the old header lost it when the
  // header was rebuilt (tapping History while on History emptied it, 4 Dec 2026).
  const shownNav = container.id === 'view-container' && document.querySelector('.app-header #hist-month');
  if (shownNav) shownNav.replaceWith(container.querySelector('#hist-month'));
  syncControls(container);

  // The button pressed goes away, so a keyboard is handed the one in its place. A finger is not: it would leave a ring behind.
  const byKey = (e) => e.detail === 0;
  // A tap in the picture, or on the words under it.
  const changed = () => {
    drawTop(container);
    if (pickKey() !== listedFor) resetPage(container);
  };
  wireMixHistory(container.querySelector('.mx-hist'), { pick, parts: () => parts, changed });
  container.querySelector('#hist-say').addEventListener('click', (e) => {
    if (!e.target.closest('#hist-rest')) return;
    pick.cat = REST;
    pick.day = '';
    changed();
    if (byKey(e)) container.querySelector('#hist-off').focus({ preventScroll: true });
  });
  container.querySelector('#hist-off').addEventListener('click', (e) => {
    showAll(container);
    if (byKey(e)) container.querySelector('#txn-find').focus({ preventScroll: true });
  });
  container.querySelector('#txn-find').addEventListener('click', () => {
    finding = true;
    foundHere = true;
    drawTop(container);
    renderList(container);
    container.querySelector('#txn-search').focus({ preventScroll: true });
  });

  const searchEl = container.querySelector('#txn-search');
  searchEl.addEventListener('input', () => {
    filters.search = searchEl.value;
    resetPage(container);
  });
  container.querySelector('#txn-account').addEventListener('change', (e) => {
    filters.accountId = e.target.value;
    resetPage(container);
  });
  container.querySelector('#txn-category').addEventListener('change', (e) => {
    filters.categoryId = e.target.value;
    resetPage(container);
  });
  container.querySelector('#txn-needs').addEventListener('click', () => {
    filters.categoryId = filters.categoryId === 'uncategorized' ? '' : 'uncategorized';
    syncControls(container);
    resetPage(container);
  });
  container.querySelector('#txn-scope').addEventListener('click', () => {
    filters.commitmentId = '';
    filters.amount = 0;
    syncControls(container);
    resetPage(container);
  });

  const step = (delta) => {
    // The slide's direction only (8.10's Mix shelf could jump two months at once; the sign is kept, harmless).
    monthSwap(Math.sign(delta), () => ['#hist-month', '.mx-hist', '.hist-top', '#txn-list'].map((q) => navEl(container, q)), () => {
      filters.month = shiftMonth(filters.month, delta);
      expanded = null;
      splitDraft = null;
      Object.assign(pick, { cat: '', day: '', all: false });
      const sec = container.querySelector('.mx-hist');
      if (sec.offsetHeight) sec.style.setProperty('--mxh-h', `${sec.offsetHeight}px`);
      sec.innerHTML = '';
      sec.setAttribute('aria-busy', 'true');
      parts = null;
      before = null;
      drawTop(container);
      resetPage(container);
      loadTop(container);
      // A new month is a new page: start at its top.
      const top = (finding ? container.querySelector('.hist-top') : sec).getBoundingClientRect().top + window.scrollY - 120;
      if (window.scrollY > top) window.scrollTo(0, Math.max(0, top));
    });
  };
  navEl(container, '#month-prev').addEventListener('click', () => step(-1));
  navEl(container, '#month-next').addEventListener('click', () => step(1));
  container.querySelector('#month-older').addEventListener('click', () => step(-1));

  container.querySelector('#txn-select').addEventListener('click', () => {
    selecting = !selecting;
    if (!selecting) selected.clear();
    expanded = null;
    splitDraft = null;
    renderList(container);
  });

  container.querySelector('#txn-more').addEventListener('click', () => {
    filters.shown += PAGE_SIZE;
    renderList(container);
  });
  container.querySelector('#txn-select-all').addEventListener('click', () => {
    const rows = matching();
    if (selected.size === rows.length) selected.clear();
    else rows.forEach((t) => selected.add(t.id));
    renderList(container);
  });

  // 7.13.1: one sheet for everything a pile of ticked payments can become (category, spending or moved, a fixed cost), each with an Undo.
  container.querySelector('#bulk-change').addEventListener('click', () => openChangeSheet(container));
  container.querySelector('#txn-select-done').addEventListener('click', () => {
    selecting = false;
    selected.clear();
    renderList(container);
  });

  container.querySelector('#bulk-delete').addEventListener('click', async () => {
    const rows = [...selected].map((id) => cache.transactions.find((x) => x.id === id)).filter(Boolean);
    const halves = rows.some((t) => isWrittenHalf(otherHalfOf(t, cache.transactions)));
    const sure = await askConfirm({ title: `Delete ${selected.size} transaction${selected.size === 1 ? '' : 's'}?`, message: `${halves ? 'Money moved goes from both accounts. ' : ''}This can't be undone.`, confirmLabel: 'Delete', danger: true });
    if (!sure) return;
    // Both halves of a move ticked: the first takes the other with it, which is then nothing left to do.
    for (const t of rows) await removeWithHalf(t);
    selected.clear();
    await reread();
    renderList(container);
  });

  const listEl = container.querySelector('#txn-list');
  // The empty state's one button is the only thing on this screen that leaves it.
  listEl.addEventListener('click', (e) => {
    const go = e.target.closest('[data-go]');
    if (go) container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: go.dataset.go } }));
  });
  listEl.addEventListener('click', (e) => handleClick(e, container));
  listEl.addEventListener('change', (e) => { inflight = handleChange(e, container); });
  listEl.addEventListener('input', (e) => { inflight = handleChange(e, container); });
  wireQuick(listEl, container);
  container.querySelector('#upi-card').addEventListener('click', (e) => { inflight = handleUpiCard(e, container); });

  drawTop(container);
  renderList(container);
  loadTop(container);
  watchTop(container);
}

/* ---- The top (page 9.24): the month in one line, one picture, and the words under it ------------------------------------------- */

// The room kept for the top while its figures are read, so the list does not jump when they arrive.
const topRoom = () => { const v = historyView(); return v.shut ? 92 : v.view === 'cal' ? 316 : v.view === 'days' ? 200 : 188; };

// What a month's spending went on, from the one calculation Summary reads; a business's own month is what its accounts paid out.
// Null for a month still to come.
async function partsOf(key) {
  const now = isoLocal(new Date());
  if (key > now.slice(0, 7)) return null;
  const [y, m] = key.split('-').map(Number);
  const rows = cache.transactions.filter((t) => countsFor(t) === key);
  const month = { month: key, today: key === now.slice(0, 7) ? now : isoLocal(new Date(y, m, 0)), all: cache.transactions, rows, nameOf: catName };
  if (lane !== 'home') {
    const spends = businessSpends(rows);
    return monthParts({ ...month, spends, spent: spends.reduce((s, x) => s + x.amount, 0) });
  }
  const f = await mixHistoryFigures(key);
  return monthParts({ ...month, spends: f.spends, spent: f.spentThisCycle, left: f.free, skip: new Set([...f.returned.map((r) => r.sent.id), ...(cache.cancelled || [])]) });
}

// Reads the figures of the month on screen and draws them; the list is on show already. Called again after a save, when the old
// figures stay up until the new ones are ready.
let topRun = 0;
async function loadTop(container) {
  topRun += 1;
  const run = topRun;
  const key = filters.month;
  try {
    const now = await partsOf(key);
    if (run !== topRun) return;
    parts = now || false;
    // The category that was tapped can be gone after a change.
    if (parts && pick.cat && pick.cat !== REST && !parts.cats.some((c) => c.name === pick.cat)) pick.cat = '';
    drawTop(container);
    if (picking() || pickKey() !== listedFor) {
      if (!expanded && !splitDraft) renderList(container);
    } else {
      paintList(container);
    }
    const then = await partsOf(shiftMonth(key, -1));
    if (run !== topRun) return;
    before = then;
    drawSay(container);
  } catch (err) {
    if (run !== topRun) return;
    console.warn('The top of History could not be drawn', err);
    parts = false;
    drawTop(container);
  }
}

// Anything saved while History is on show (a category, a new amount, a payment deleted) can change the top.
let offWatch = () => {};
function watchTop(container) {
  offWatch();
  let wait = 0;
  const off = onLocalChange(() => {
    clearTimeout(wait);
    wait = setTimeout(() => {
      if (!container.isConnected || shownIn !== container) off();
      else loadTop(container);
    }, 300);
  });
  offWatch = off;
}

function drawSay(container) {
  container.querySelector('#hist-say').innerHTML = !finding && parts ? mixHistorySay(parts, pick, before) : '';
}

// The picture or the search, never both; one X undoes whichever is on.
function drawTop(container) {
  const sec = container.querySelector('.mx-hist');
  sec.hidden = finding || parts === false || !cache.transactions.length;
  sec.dataset.key = filters.month;
  if (!sec.hidden && parts) drawMixHistory(sec, parts, pick);
  drawSay(container);
  const picked = picking();
  container.querySelector('.hist-top').classList.toggle('finding', finding);
  container.querySelector('.hist-top').hidden = !cache.transactions.length;
  container.querySelector('#hist-tools').hidden = !finding;
  container.querySelector('#txn-find').hidden = finding || picked;
  container.querySelector('#txn-select').hidden = picked;
  container.querySelector('#hist-off').hidden = !finding && !picked;
}

// Back to the whole month: nothing tapped, nothing searched for.
function showAll(container) {
  Object.assign(pick, { cat: '', day: '' });
  if (finding) Object.assign(filters, { search: '', accountId: '', categoryId: '', commitmentId: '', amount: 0 });
  finding = false;
  foundHere = false;
  syncControls(container);
  drawTop(container);
  resetPage(container);
}

// The controls show the filters as they are, so what you are looking at is
// never a mystery - including filters arrived at from another screen.
function syncControls(container) {
  container.querySelector('#txn-search').value = filters.search;
  container.querySelector('#txn-account').value = filters.accountId;
  container.querySelector('#txn-category').value = filters.categoryId;
  // An exact filter from another screen says what it is in one chip; a tap takes it off.
  const scope = container.querySelector('#txn-scope');
  if (!scope) return;
  const c = filters.commitmentId && towardsList().find((x) => x.id === filters.commitmentId);
  const what = filters.commitmentId ? `${c ? c.label || 'This commitment' : 'This commitment'}: its payments` : filters.amount ? `Payments of ${formatRupees(filters.amount)}` : '';
  scope.hidden = !what;
  scope.innerHTML = what ? `${escapeHtml(what)} ${icon('close')}` : '';
  scope.setAttribute('aria-label', what ? `${what}. Tap to show all payments` : '');
}

function resetPage(container) {
  filters.shown = PAGE_SIZE;
  selected.clear();
  renderList(container);
}

// `list`: the categories to offer; a payment is offered the ones that fit
// its account (business or home), the filters every one.
function categoryOptions(selectedId, list = cache.categories) {
  return az(list, 'name')
    .map((c) => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
    .join('');
}

// The categories you use most lately, offered as one-tap choices when a
// payment is opened; everything else is in the list beside them.
function quickCategories(transactions) {
  const since = isoLocal(new Date(Date.now() - 90 * 86400000));
  const counts = new Map();
  for (const t of transactions) {
    if (t.date < since || !t.categoryId) continue;
    counts.set(t.categoryId, (counts.get(t.categoryId) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

// Search and "need a category" look at every month; otherwise one month.
function acrossMonths() {
  return Boolean(filters.search.trim()) || filters.categoryId === 'uncategorized' || Boolean(filters.commitmentId) || filters.amount > 0;
}

// What a search matches. Words on the line, and - when a number is typed -
// the amount itself, because a bank line rarely says what it cost: "30000"
// has to find a 30,000 payment whose line reads "IMPS-900000000001-01".
// That is what makes two costs of the same size comparable by eye.
export function searchHit(t, needle) {
  if (String(t.rawDescription || '').toLowerCase().includes(needle)) return true;
  return /^[0-9]+$/.test(needle) && String(Math.round(t.amount / 100)) === needle;
}

// Every edit saves through here. put() stamps updatedAt, and for a payment
// saved before 4.16 (no createdAt) that stamp was the only record of when it
// was recorded - so one tap on a category would send it to the top of its day.
// The earlier stamp is kept as createdAt first, once, before it is overwritten.
function save(t) {
  cache.moves = null; // a payment marked moved or not changes which moves stay inside
  if (!t.createdAt && t.updatedAt) t.createdAt = t.updatedAt;
  return put('transactions', t);
}
// After a move is written, changed or taken back, two rows are different and one may be new or gone: read them again.
async function reread() {
  const inLane = new Set(cache.accounts.map((a) => a.id));
  cache.transactions = (await getAll('transactions')).filter((t) => inLane.has(t.accountId));
  cache.moves = null;
}

// Money moved between your accounts, or about to be said so. A card bill keeps its own question (which card), and a cash withdrawal its own
// rule (js/cash.js); a payment that arrived on a card is that card's bill.
const isAtm = (t) => /\b(ATW|NWD|ATM)\b/i.test(t.rawDescription || '');
function canMove(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  return Boolean(account) && account.type !== 'card' && !cardBill(t) && !isAtm(t) && !isBusinessAccount(account);
}
const showsMove = (t) => canMove(t) && (t.isTransfer || moveDraft === t.id);

// 9.5: the open payment's cost is picked from the same list as in Add (js/views/cost-sheet.js).
function wireCost(container) {
  const select = container.querySelector('.hist-row.open select[data-field="commitmentId"]');
  if (!select) return;
  const id = select.closest('.hist-row').dataset.id;
  costBox(select, cache.commitments, async () => {
    const t = cache.transactions.find((x) => x.id === id) || {};
    const ctx = await moveContext(); // read afresh: this screen's edits save as they are made
    return {
      commitments: cache.commitments,
      transactions: cache.transactions,
      accounts: cache.accounts,
      figures: ctx.figures(),
      onTogether: canMove(t) && canPutBy(cache.accounts.find((a) => a.id === t.accountId), t.direction) ? () => putByForPolicies(t, ctx.keep, container) : null,
      payment: { id, amount: t.amount || 0, date: t.date, counts: !t.isReimbursable && !t.forNextMonth },
    };
  });
}

// "All policies" in the cost list: saved at once as money moved for them when it is known where that money is kept, else "Moved to" is asked.
let forPolicies = null;
async function putByForPolicies(t, keep, container) {
  const end = keptEnd(keep, t.accountId);
  if (end === undefined) {
    forPolicies = t.id;
    moveDraft = t.id;
    splitDraft = null;
    return swapRows(container, t.id);
  }
  // The open payment says where it went and what for, and "Counts as spending" under it takes it back: a toast would only cover them.
  await setMove(t, { otherId: end, putFor: 'policies' });
  await reread();
  renderList(container);
}

// Puts the two questions into the open payment, filled in with what is saved.
async function wireMove(container) {
  const host = container.querySelector('.hist-row.open .hist-move');
  moveForm = null;
  if (!host || host.dataset.on) return;
  host.dataset.on = '1';
  const id = host.closest('.hist-row').dataset.id;
  const ctx = await moveContext();
  const t = cache.transactions.find((x) => x.id === id);
  if (!t || !host.isConnected) return;
  const saved = t.isTransfer ? debitHalf(t, ctx.transactions) || t : null;
  const other = saved && (otherEnd(t, ctx.transactions) || (saved.putFor ? NOWHERE : ''));
  moveForm = mountMove(host, {
    ctx,
    read: () => ({ id: t.id, settledWith: t.settledWith, accountId: t.accountId, direction: t.direction, amount: t.amount, date: t.date }),
    start: saved ? { otherId: other, choice: choiceOf(saved) } : null,
    // Like every other field of the panel, an answer keeps itself as it is given.
    onPick: () => { moveSaving = moveSaving.catch(() => {}).then(() => keepMove(t.id, container)); },
  });
  if (forPolicies === id && !t.isTransfer) moveForm.setPolicies();
  forPolicies = null;
}

// Writes the answer of the open payment. `quiet`: not answered yet is not a mistake.
async function keepMove(id, container, quiet = true) {
  const t = cache.transactions.find((x) => x.id === id);
  const answer = t && moveForm && moveForm.value(quiet);
  if (!answer) return !moveForm;
  await setMove(t, answer);
  moveDraft = null;
  await reread();
  const row = container.querySelector(`.hist-row[data-id="${id}"]`);
  const now = cache.transactions.find((x) => x.id === id);
  if (row && now) {
    refreshRowLines(row, now);
    row.querySelector('.txn-amount')?.classList.replace(now.direction === 'credit' ? 'in' : 'out', 'muted');
  }
  return true;
}

// The two questions for payments that are not open (press and hold, or several ticked), in a sheet of their own.
async function askMove(rows, container) {
  const ctx = await moveContext();
  const first = rows[0];
  const same = rows.every((t) => t.accountId === first.accountId);
  const total = rows.reduce((s, t) => s + t.amount, 0);
  const saved = rows.length === 1 && first.isTransfer ? debitHalf(first, ctx.transactions) || first : null;
  const answer = await openSheet({
    title: rows.length === 1 ? 'Where did it go?' : `Where did these ${rows.length} go?`,
    headLabel: 'Cancel',
    body: '<div class="hist-movesheet"></div><button type="button" class="mx-step mxq-fill mxq-wide hist-movego">Save</button>',
    onOpen: (box, close) => {
      const form = mountMove(box.querySelector('.hist-movesheet'), {
        ctx,
        read: () => ({ id: first.id, settledWith: first.settledWith, accountId: same ? first.accountId : '', direction: first.direction, amount: total, date: first.date }),
        start: saved && otherEnd(first, ctx.transactions) ? { otherId: otherEnd(first, ctx.transactions), choice: choiceOf(saved) } : null,
      });
      if (first.direction === 'credit') box.querySelector('.mxq-shead b').textContent = rows.length === 1 ? 'Where did it come from?' : `Where did these ${rows.length} come from?`;
      box.querySelector('.hist-movego').addEventListener('click', () => {
        const v = form.value();
        if (v) close({ ...v, said: form.words() });
      });
    },
  });
  if (!answer) return;
  const undos = [];
  // One that is already in the account named has not moved there.
  for (const t of rows.filter((x) => x.accountId !== answer.otherId)) undos.push(await setMove(t, answer));
  selected.clear();
  await reread();
  renderList(container);
  showToast(`${undos.length > 1 ? `${undos.length} payments` : formatRupees(first.amount)} ${answer.putFor ? `put away · ${answer.said.what}` : `moved to ${answer.said.to}`}`, {
    ms: 6000,
    action: { label: 'Undo', run: () => takeBack(undos, container) },
  });
}

async function takeBack(undos, container) {
  for (const undo of undos.slice().reverse()) await undo();
  await reread();
  renderList(container);
}

function matching() {
  const needle = filters.search.trim().toLowerCase();
  // What is tapped at the top: the payments its figure is made of, whichever day they carry; or one day's.
  const only = pickedIds();
  const day = picking() ? pick.day : '';
  const month = acrossMonths() || only ? null : filters.month;
  return cache.transactions
    .filter((t) => {
      if (only && !only.has(t.id)) return false;
      if (day && t.date !== day) return false;
      // A payment is on the day it happened as well as in the month it counts for (tagged "For Nov"): what you did today is
      // always in today's list, whichever month the salary it was paid from belongs to.
      if (month && countsFor(t) !== month && t.date.slice(0, 7) !== month) return false;
      if (filters.accountId && t.accountId !== filters.accountId) return false;
      if (filters.categoryId === 'uncategorized' && !needsCategory(t)) return false;
      if (filters.categoryId && filters.categoryId !== 'uncategorized') {
        if (!categorySlices(t).some((s) => s.categoryId === filters.categoryId)) return false;
      }
      if (needle && !searchHit(t, needle)) return false;
      // the same rule as the commitment line under each payment and Plan's "Last payments" (commitmentFor), so all three agree
      if (filters.commitmentId && commitmentFor(t, towardsList(), cache.accounts)?.id !== filters.commitmentId) return false;
      if (filters.amount && t.amount !== filters.amount) return false;
      return true;
    })
    .sort(newestFirst);
}

// FIXED: this used to compare dates only, so payments sharing a day kept
// whatever order the database handed them back in (random ids), and a payment
// added a minute ago could sit below one from the morning.
//
// Within a day, latest first, by the time of day it happened:
//   - the bank's own time, where an alert carried one (`time`, "23:23");
//   - otherwise the moment it was recorded (`createdAt`), counted only when
//     that was the same day - a payment typed in later for an earlier day has
//     no time of day to speak of;
//   - rows with neither (statement imports, anything from before this change)
//     sit at the bottom of their day, then by when they were recorded, then by
//     id, so the order is the same every time the screen is drawn.
// Every step compares one fixed value, so this is a proper ordering and never
// shuffles. Exported so it can be tested.
// Called by the app once this screen is on show: when it was opened for one payment, that payment is in the middle of the
// screen and lights up for a moment.
export function arrive(container, params = {}) {
  if (!params.open) return;
  const row = container.querySelector('.hist-row.open') || container.querySelector(`[data-id="${CSS.escape(params.open)}"]`);
  if (!row) return;
  row.scrollIntoView({ block: 'center' });
  row.classList.add('hist-row--found');
  setTimeout(() => row.classList.remove('hist-row--found'), 1800);
}

export function newestFirst(a, b) {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  const ta = secondOfDay(a);
  const tb = secondOfDay(b);
  if (ta !== tb) return tb - ta;
  const ca = a.createdAt || 0;
  const cb = b.createdAt || 0;
  if (ca !== cb) return cb - ca;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

// The time of day a payment happened, as best it is known:
//   1. a time set on it - the bank's own on an alert, or one you typed in Edit;
//   2. the moment it was recorded (createdAt);
//   3. for a payment saved before createdAt existed, the moment it was last
//      saved (updatedAt). Right for one never edited, which is nearly all of
//      the alerts saved the day they arrived; a payment edited since has lost
//      its first time, and the Time box in Edit is how to give it back.
// 2 and 3 count only when that was the day of the payment itself: one typed in
// later for an earlier day has no time of day to speak of.
function secondOfDay(t) {
  const m = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(t.time || '');
  if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0);
  for (const when of [t.createdAt, t.updatedAt]) {
    if (!when) continue;
    const d = new Date(when);
    if (isoLocal(d) === t.date) return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    // A createdAt on another day is a firm "no time of day": do not fall
    // through to a later updatedAt that only says when it was last touched.
    if (t.createdAt) break;
  }
  return -1;
}

// Money in and out, leaving out money moved between your own accounts.
// In or out for this screen: what left or reached the bank (cashSide). With
// one card picked in the account filter, that card's own purchases and
// refunds instead, or a card would always read nothing.
function sideOf(t) {
  const byId = (id) => cache.accounts.find((a) => a.id === id);
  const picked = byId(filters.accountId);
  if (picked && picked.type === 'card') return t.isTransfer ? null : t.direction === 'credit' ? 'in' : 'out';
  if (!cache.moves) cache.moves = spendMoves(cache.transactions, cache.accounts);
  return cashSide(t, byId(t.accountId), cache.moves);
}

function totals(rows) {
  const sum = (side) => rows.filter((t) => sideOf(t) === side).reduce((s, t) => s + t.amount, 0);
  return { out: sum('out'), in: sum('in') };
}

function renderList(container) {
  // A card refund for exactly what was charged cancels that purchase (js/card-refunds.js): both rows
  // carry a tag saying so, and their icon and amount go quiet.
  const cardIds = new Set(cache.accounts.filter((a) => a.type === 'card').map((a) => a.id));
  cache.cancelled = new Set(refundPairs(cache.transactions, cardIds, isoLocal(new Date())).flatMap((p) => [p.purchase.id, p.refund.id]));
  const rows = matching();
  const across = acrossMonths();
  listedFor = pickKey();
  // A month is always shown whole; only a search across years is shown in
  // parts.
  const visible = across ? rows.slice(0, filters.shown) : rows;
  const earliest = cache.transactions.reduce((m, t) => (!m || t.date < m ? t.date : m), null);
  const hasOlder = Boolean(earliest && earliest.slice(0, 7) < filters.month);

  // The month bar steps between months; while searching it says what is shown.
  // (the stepper is in the header while History is on show; a save finishing after you have left finds none, and that is fine)
  const nameEl = navEl(container, '#month-name');
  if (nameEl) {
    nameEl.textContent = across ? 'All months' : formatMonthYear(`${filters.month}-01`);
    navEl(container, '#month-prev').disabled = across || !hasOlder;
    navEl(container, '#month-next').disabled = across || filters.month >= latestMonth();
  }

  // What the month came to. Net is the one answer: in minus out. A month
  // that kept money reads in the ordinary ink, a month that ate into savings
  // reads red, and zero is neither. In and out sit under it as
  // the two figures that make it up, the same stacked pair Summary uses.
  // Totals count each payment once, in the month it counts for; a row shown here for its date alone is not added.
  const counted = across ? rows : rows.filter((t) => countsFor(t) === filters.month);
  const sum = totals(counted);
  const net = sum.in - sum.out;
  const netEl = container.querySelector('#hist-net');
  const statsEl = container.querySelector('#hist-stats');
  const periodEl = container.querySelector('#hist-period');
  const heroEl = container.querySelector('#hist-hero');
  periodEl.textContent = across
    ? `${rows.length} found`
    : `${rows.length} payment${rows.length === 1 ? '' : 's'}`;
  if (rows.length) {
    netEl.textContent = `${net < 0 ? '−' : net > 0 ? '+' : ''}${formatRupees(Math.abs(net))}`;
    netEl.className = `hero-amount${net < 0 ? ' negative' : ''}`;
    heroEl.className = `hero${net < 0 ? ' level-over' : ''}`;
    statsEl.innerHTML = `
      <div class="stat"><span class="stat-k">In</span><span class="stat-v in">+${formatRupees(sum.in)}</span></div>
      <div class="stat"><span class="stat-k">Out</span><span class="stat-v out">−${formatRupees(sum.out)}</span></div>`;
  } else {
    netEl.textContent = '-';
    netEl.className = 'hero-amount';
    heroEl.className = 'hero';
    statsEl.innerHTML = '';
  }
  const carried = carryLine(container, across, net);
  salaryQuestion(container, across);
  // The month in one sentence, said once (the six months below used to say
  // it again). Where the balance is known it also says where the difference
  // went: taken from what last month left, or carried into the next.
  const prev = monthName(shiftMonth(filters.month, -1));
  const next = monthName(shiftMonth(filters.month, 1));
  const nothing = filters.categoryId === 'uncategorized'
    ? 'Every payment has a category'
    : across || filters.accountId || filters.categoryId
      ? 'Nothing matches'
      : picking()
        ? pick.day ? 'Nothing paid this day' : 'Carried over, no payment of its own'
        : 'Nothing this month';
  container.querySelector('#txn-count').textContent = rows.length
    ? net > 0
      ? carried != null ? `${formatRupees(net)} more came in than went out, carried into ${next}.` : 'More came in than went out.'
      : net < 0
        ? carried == null
          ? 'More went out than came in.'
          : carried + net >= 0
            ? `${formatRupees(-net)} more went out than came in, taken from what ${prev} left.`
            : `${formatRupees(-net)} more went out than came in, more than ${prev} left.`
        : 'In and out came to the same.'
    : '';

  // The "need a category" chip counts across everything, so it shows whether
  // or not this month has any.
  // (Only this account's, when History is open for one account: another card's payments are not what you are looking at.)
  const needing = cache.transactions.filter((t) => needsCategory(t) && (!filters.accountId || t.accountId === filters.accountId)).length;
  const needsChip = container.querySelector('#txn-needs');
  needsChip.hidden = needing === 0 && filters.categoryId !== 'uncategorized';
  needsChip.textContent = filters.categoryId === 'uncategorized' ? 'Showing: need a category' : `${needing} need a category`;
  needsChip.classList.toggle('on', filters.categoryId === 'uncategorized');

  container.querySelector('#txn-select').setAttribute('aria-pressed', String(selecting));
  container.dataset.selecting = selecting ? '1' : '';
  container.querySelector('#select-row').hidden = !selecting || rows.length === 0;
  container.querySelector('#select-note').textContent = selected.size ? `${selected.size} ticked` : 'Tick to change';
  container.querySelector('#txn-select-all').textContent = selected.size === rows.length && rows.length ? 'Clear' : `Select all ${rows.length}`;

  container.querySelector('#txn-list').innerHTML = cache.transactions.length
    ? visible.length ? groupTemplate(visible, across) : `<p class="hist-none">${nothing}</p>`
    : emptyState({
        what: 'No payments yet.',
        why: 'Kawach is empty until it sees your spending. Import a statement and the budget, the categories and the months all fill in.',
        action: { label: 'Import a statement', go: 'import' },
      });

  container.querySelectorAll('.hist-row.open .direction-toggle').forEach(slidingPill);
  wireMove(container);
  wireCost(container);
  holdOpen(container);
  // A payment just saved: shown in place with a soft wash, once.
  const fresh = takeFresh();
  if (fresh) {
    const el = container.querySelector(`.hist-row[data-id="${fresh}"]`);
    if (el) washRow(el);
  }

  const moreBtn = container.querySelector('#txn-more');
  moreBtn.hidden = rows.length <= visible.length;
  moreBtn.textContent = `Show ${Math.min(PAGE_SIZE, rows.length - visible.length)} more`;

  const older = container.querySelector('#month-older');
  older.hidden = across || !hasOlder;
  older.innerHTML = `${icon('back')} ${formatMonthYear(`${shiftMonth(filters.month, -1)}-01`)}`;

  const bar = container.querySelector('#bulk-bar');
  bar.hidden = selected.size === 0;
  container.querySelector('#bulk-count').textContent = `${selected.size} selected`;
  // Haven: a payment that needs a category comes with a guess, and a swipe right accepts it.
  const shape = upiShape(cache.transactions);
  renderUpiCard(container, shape);
  filingSwipe(container, { find: (id) => cache.transactions.find((x) => x.id === id), needs: needsCategory, nameOf: catName, fallback: shape, apply: (t, categoryId, rowEl) => setCategory(t, categoryId, container, rowEl) });
}

/* ---- UPI payments to people (7.13): one card above the list, one tap files the lot --------------------------------------------- */
// What the card files is what the list shows: this month's (or the search's) payments to people that still have no category.
function upiState(shape = upiShape(cache.transactions)) {
  const rows = selecting || picking() ? [] : upiPeopleRows(matching());
  return { rows, guess: groupGuess(rows, shape), tap: oneTap(rows, shape) };
}

function renderUpiCard(container, shape) {
  const host = container.querySelector('#upi-card');
  const { rows, guess, tap } = upiState(shape);
  // One payment has its own row and its own "Looks like"; a card is for the pile.
  if (rows.length < 2) {
    host.innerHTML = '';
    return;
  }
  const amounts = rows.map((t) => t.amount);
  const [lo, hi] = [Math.min(...amounts), Math.max(...amounts)];
  const days = rows.map((t) => t.date).sort();
  const [first, last] = [days[0], days[days.length - 1]];
  const range = first === last ? formatDateNice(last) : first.slice(0, 7) === last.slice(0, 7) ? `${Number(first.slice(8))} to ${formatDateNice(last)}` : `${formatDateNice(first)} to ${formatDateNice(last)}`;
  const name = tap && catName(tap);
  // A guess that is not safe to file in one tap (a big payment among them, or one that looks like something else) still opens the sheet with it picked.
  const act = name
    ? `<button type="button" class="upi-go" data-upi="all">${escapeHtml(name)} for all ${rows.length}</button><button type="button" class="upi-pick" data-upi="pick">Choose…</button>`
    : `<button type="button" class="upi-go" data-upi="pick">${guess ? `Review ${rows.length}…` : 'Choose a category…'}</button>`;
  host.innerHTML = `<div class="upi-card" role="group" aria-label="UPI payments to people">
    <div class="upi-card__top"><span class="lg-ico t3">${icon('accounts')}</span><div class="upi-card__txt"><b>${rows.length} UPI payments to people</b><span>${lo === hi ? `${formatRupees(lo)} each` : `${formatRupees(lo)} to ${formatRupees(hi)} each`} · ${range} · no category yet</span></div></div>
    <div class="upi-card__act">${act}</div>
  </div>`;
}

async function handleUpiCard(e, container) {
  const btn = e.target.closest('[data-upi]');
  if (!btn) return;
  const { rows, guess, tap } = upiState();
  if (btn.dataset.upi === 'all' && tap) await fileUpi(rows, tap, container);
  else openUpiSheet(container, rows, guess);
}

// One category for these payments, with an Undo: a pile filed in one tap can be taken back in one tap.
// (The merchant rules learn only each person's own id, so this never spreads to strangers: see learnText in js/upi-people.js.)
async function fileUpi(rows, categoryId, container) {
  for (const t of rows) {
    t.categoryId = categoryId;
    await save(t);
    await learnFromAssignment(t.rawDescription, categoryId, t.direction);
  }
  expanded = null;
  renderList(container);
  showToast(`${rows.length} payment${rows.length === 1 ? '' : 's'} filed as ${catName(categoryId)}`, {
    ms: 6000,
    action: {
      label: 'Undo',
      run: async () => {
        for (const t of rows) {
          t.categoryId = null;
          await save(t);
        }
        renderList(container);
      },
    },
  });
}

// The sheet: pick the category, untick any payment that was not one of these (a friend, not a driver), file the rest.
function openUpiSheet(container, rows, guess) {
  document.querySelector('#upi-sheet')?.remove();
  const off = new Set();
  let chosen = guess;
  let all = false;
  const fits = sortCategories(cache.categories.filter((c) => rows.every((t) => fitting(t).some((x) => x.id === c.id))), 'used', usageCounts(cache.transactions));
  const ordered = [...fits.filter((c) => c.id === guess), ...fits.filter((c) => c.id !== guess)];
  const accountName = (t) => cache.accounts.find((a) => a.id === t.accountId)?.label || '';
  const wrap = document.createElement('div');
  wrap.id = 'upi-sheet';
  wrap.innerHTML = `<div class="upi-back" data-close></div>
    <div class="upi-sheet" role="dialog" aria-modal="true" aria-label="File ${rows.length} UPI payments">
      <div class="upi-sheet__grip k-sheet__grip"></div>
      <h3 class="k-sheet__head">File ${rows.length} UPI payments<small>Pick one category for all the ticked ones</small></h3>
      <div class="upi-chips"></div>
      <div class="upi-list">${rows
        .map((t) => `<button type="button" role="checkbox" aria-checked="true" class="upi-row" data-id="${escapeAttr(t.id)}"><span class="upi-tick">${icon('tick')}</span><span class="upi-row__n"><b>${escapeHtml(displayName(t.rawDescription))}</b><span>${formatDateNice(t.date)} · ${escapeHtml(accountName(t))}</span></span><span class="upi-row__a">−${formatRupees(t.amount)}</span></button>`)
        .join('')}</div>
      <button type="button" class="upi-file"></button>
    </div>`;
  document.body.append(wrap);
  const chipsEl = wrap.querySelector('.upi-chips');
  const drawChips = () => {
    const shown = all ? ordered : ordered.slice(0, 5);
    chipsEl.classList.toggle('all', all);
    chipsEl.innerHTML = shown.map((c) => `<button type="button" class="upi-chip" data-cat="${escapeAttr(c.id)}">${escapeHtml(c.name)}</button>`).join('') + (!all && ordered.length > 5 ? '<button type="button" class="upi-chip" data-more>More…</button>' : '');
  };
  const sync = () => {
    const k = rows.length - off.size;
    chipsEl.querySelectorAll('[data-cat]').forEach((b) => {
      const on = b.dataset.cat === chosen;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    wrap.querySelectorAll('.upi-row').forEach((r) => {
      const skip = off.has(r.dataset.id);
      r.classList.toggle('skip', skip);
      r.setAttribute('aria-checked', String(!skip));
      r.querySelector('.upi-tick').classList.toggle('off', skip);
    });
    const file = wrap.querySelector('.upi-file');
    file.disabled = !chosen || k === 0;
    file.textContent = !chosen ? 'Pick a category' : k === 0 ? 'Nothing ticked' : `File ${k} as ${catName(chosen)}`;
  };
  drawChips();
  sync();
  let release = () => {};
  const close = () => {
    release();
    wrap.remove();
  };
  wrap.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  wrap.querySelector('.upi-back').addEventListener('click', close);
  chipsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.more !== undefined) {
      all = true;
      drawChips();
    } else chosen = b.dataset.cat;
    sync();
  });
  wrap.querySelector('.upi-list').addEventListener('click', (e) => {
    const r = e.target.closest('.upi-row');
    if (!r) return;
    if (off.has(r.dataset.id)) off.delete(r.dataset.id);
    else off.add(r.dataset.id);
    sync();
  });
  wrap.querySelector('.upi-file').addEventListener('click', async () => {
    const mine = rows.filter((t) => !off.has(t.id));
    if (!chosen || !mine.length) return;
    close();
    await fileUpi(mine, chosen, container);
  });
  dragToClose(wrap.querySelector('.upi-sheet'), close, wrap.querySelector('.upi-back'));
  release = holdFocus(wrap, { initial: '.upi-chip.on' });
}

/* ---- Change many (7.13.1) ---------------------------------------------------------------------------------------------------- */
// Every change here goes to the ticked payments it fits, at once, and comes with an Undo: nothing in this sheet is a one-way door
// (before 7.13.1 "Moved" could be put on many payments but taken off only one at a time, in a panel nobody found).
async function applyBulk(rows, change, said, container) {
  const before = rows.map((t) => ({ t, was: structuredClone(t) }));
  for (const t of rows) {
    await change(t);
    await save(t);
  }
  selected.clear();
  renderList(container);
  showToast(said, {
    ms: 6000,
    action: {
      label: 'Undo',
      run: async () => {
        for (const { t, was } of before) {
          for (const k of Object.keys(t)) delete t[k];
          Object.assign(t, was);
          await save(t);
        }
        renderList(container);
      },
    },
  });
}

function openChangeSheet(container) {
  document.querySelector('#chg-sheet')?.remove();
  const rows = [...selected].map((id) => cache.transactions.find((x) => x.id === id)).filter(Boolean);
  if (!rows.length) return;
  const some = (n) => `${n} payment${n === 1 ? '' : 's'}`;
  // A split was set up on purpose and is left as it is; a payment out is never Income (fitting() knows).
  const forCat = rows.filter((t) => !isSplit(t));
  const fitCats = cache.categories.filter((c) => forCat.every((t) => fitting(t).some((x) => x.id === c.id)));
  // Closed: the six most used, so a tap is quick; open: every category A to Z. Both read A to Z within themselves (the owner's rule, 26 Nov 2026).
  const usedFirst = sortCategories(fitCats, 'used', usageCounts(cache.transactions)).slice(0, 6);
  const cats = [...sortCategories(usedFirst, 'name'), ...sortCategories(fitCats.filter((c) => !usedFirst.includes(c)), 'name')];
  const catsAZ = sortCategories(fitCats, 'name');
  const movable = rows.filter((t) => !cardBill(t));
  const forCost = rows.filter((t) => t.direction === 'debit' && !t.isTransfer && !paysCardLike(t) && !t.personId);
  const costs = cache.commitments;
  const open = { cat: false, cost: false };
  const wrap = document.createElement('div');
  wrap.id = 'chg-sheet';
  wrap.innerHTML = `<div class="upi-back" data-close></div>
    <div class="upi-sheet chg-sheet" role="dialog" aria-modal="true" aria-label="Change ${some(rows.length)}">
      <div class="upi-sheet__grip k-sheet__grip"></div>
      <h3 class="k-sheet__head">Change ${some(rows.length)}<small>A choice applies at once, and Undo is offered after it</small></h3>
      <div class="chg-body">
        ${forCat.length && cats.length ? '<section class="chg-sec"><h4>Category</h4><div class="upi-chips" data-sec="cat"></div></section>' : ''}
        ${movable.length ? '<section class="chg-sec"><h4>Counts as</h4><div class="chg-seg" data-sec="moved"><button type="button" data-v="0">Spending</button><button type="button" data-v="1">Moved</button></div><p class="chg-hint">Moved asks which account it went to, and what for.</p></section>' : ''}
        ${forCost.length && costs.length ? '<section class="chg-sec"><h4>Pays a fixed cost</h4><div class="upi-chips" data-sec="cost"></div></section>' : costs.length && rows.some((t) => t.direction === 'debit' && t.isTransfer && !cardBill(t)) ? '<section class="chg-sec"><h4>Pays a fixed cost</h4><p class="chg-hint">Moved for a cost? Choose Moved above and say which.</p></section>' : ''}
      </div>
      <button type="button" class="upi-pick chg-done" data-close>Done</button>
    </div>`;
  document.body.append(wrap);
  const chips = (sec, items, on) => {
    const el = wrap.querySelector(`[data-sec="${sec}"]`);
    if (!el) return;
    const shown = open[sec] ? items : items.slice(0, 6);
    el.classList.toggle('all', open[sec]);
    el.innerHTML = shown.map(([id, name]) => `<button type="button" class="upi-chip${on(id) ? ' on' : ''}" aria-pressed="${on(id)}" data-id="${escapeAttr(id)}">${escapeHtml(name)}</button>`).join('') + (!open[sec] && items.length > 6 ? '<button type="button" class="upi-chip" data-more>More…</button>' : '');
  };
  const drawCat = () => chips('cat', (open.cat ? catsAZ : cats).map((c) => [c.id, c.name]), (id) => forCat.every((t) => t.categoryId === id));
  const drawCost = () => chips('cost', [['', 'None']].concat(costs.map((c) => [c.id, c.label])), (id) => forCost.every((t) => (t.commitmentId || '') === id));
  const drawMoved = () =>
    wrap.querySelectorAll('.chg-seg button').forEach((b) => {
      const on = movable.every((t) => Boolean(t.isTransfer) === (b.dataset.v === '1'));
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  drawCat();
  drawCost();
  drawMoved();
  let release = () => {};
  const close = () => {
    release();
    wrap.remove();
  };
  wrap.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  wrap.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  wrap.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    const sec = b?.closest('[data-sec]')?.dataset.sec;
    if (!b || !sec) return;
    if (b.dataset.more !== undefined) {
      open[sec] = true;
      (sec === 'cat' ? drawCat : drawCost)();
      return;
    }
    if (sec === 'cat') {
      const id = b.dataset.id;
      close();
      await applyBulk(forCat, async (t) => {
        t.categoryId = id;
        await learnFromAssignment(t.rawDescription, id, t.direction);
      }, `${some(forCat.length)} filed as ${catName(id)}${rows.length > forCat.length ? ` (${some(rows.length - forCat.length)} with a split left as it was)` : ''}`, container);
    } else if (sec === 'moved') {
      const want = b.dataset.v === '1';
      const todo = movable.filter((t) => Boolean(t.isTransfer) !== want);
      close();
      if (!want) {
        if (!todo.length) return showToast('Already counted as spending');
        const undos = [];
        for (const t of todo) undos.push(await clearMove(t));
        selected.clear();
        await reread();
        renderList(container);
        showToast(`${some(todo.length)} count as spending again`, { ms: 6000, action: { label: 'Undo', run: () => takeBack(undos, container) } });
        return;
      }
      // Asked for all of them at once. Money out and money in ticked together have two different answers, so those are asked apart.
      const list = movable.filter(canMove);
      if (!list.length) return showToast('Cash and card payments are already kept apart from spending');
      if (new Set(list.map((t) => t.direction)).size > 1) return showToast('Tick money out and money in separately');
      await askMove(list, container);
    } else if (sec === 'cost') {
      const id = b.dataset.id;
      close();
      await applyBulk(forCost, (t) => {
        if (id) {
          t.commitmentId = id;
          // Picking it overrides an earlier "Not this" for the same commitment, as the single-payment field does.
          if (t.notCommitmentIds) t.notCommitmentIds = t.notCommitmentIds.filter((x) => x !== id);
        } else {
          delete t.commitmentId;
          delete t.forNextMonth;
        }
      }, id ? `${some(forCost.length)} count towards ${costs.find((c) => c.id === id)?.label || 'that cost'}` : `Fixed cost cleared on ${some(forCost.length)}`, container);
    }
  });
  dragToClose(wrap.querySelector('.upi-sheet'), close, wrap.querySelector('.upi-back'));
  release = holdFocus(wrap, { initial: '.chg-done' });
}

// Day by day, each day's payments in one card under its date and total.
// Across months, each month is named above its days.
function groupTemplate(rows, across) {
  let html = '';
  let month = null;
  for (const [day, list] of groupBy(rows, (t) => t.date)) {
    if (across && day.slice(0, 7) !== month) {
      month = day.slice(0, 7);
      html += `<h3 class="hist-month-head">${formatMonthYear(day)}</h3>`;
    }
    // One day tapped at the top: the words above the list name it and its total already.
    const head = picking() && pick.day ? '' : `<div class="hist-day-head"><span>${dayLabel(day)}</span><span class="hist-day-sum">${daySum(list)}</span></div>`;
    html += `
      <div class="hist-day" data-day="${day}">
        ${head}
        <div class="hist-day-card">${list.map(rowTemplate).join('')}</div>
      </div>`;
  }
  return html;
}

// What a day came to, said only when it has more than one payment: the part of each that counts as spending (card purchases too), or the
// part that is in what is tapped at the top. A search can reach other months, whose spending is not worked out here: there it is what
// was paid, less money moved.
function daySum(list) {
  if (list.length < 2) return '';
  const own = pickedIds();
  const part = own
    ? (t) => own.get(t.id) || 0
    : parts && list[0].date.startsWith(parts.month)
      ? (t) => parts.counted.get(t.id) || 0
      : (t) => (finding && t.direction === 'debit' && !t.isTransfer && !cardBill(t) ? t.amount : 0);
  const sum = list.reduce((s, t) => s + part(t), 0);
  return sum > 0 ? formatRupees(sum) : '';
}

// The list is on show before the month's figures are read. When they arrive, only what depends on them is written again: each day's
// total, and the payments that count towards a cost (part of one can be past its plan).
function paintList(container) {
  const byId = new Map(cache.transactions.map((t) => [t.id, t]));
  for (const dayEl of container.querySelectorAll('.hist-day')) {
    const rows = [...dayEl.querySelectorAll('.hist-row')];
    const list = rows.map((r) => byId.get(r.dataset.id)).filter(Boolean);
    const sum = dayEl.querySelector('.hist-day-sum');
    if (sum) sum.textContent = daySum(list);
    for (const r of rows) {
      const t = byId.get(r.dataset.id);
      if (t && costOf(t)) refreshRowLines(r, t);
    }
  }
}

// Opening or closing a payment redraws that payment alone (and the one it replaces). Redrawing the whole
// month for it froze a long month for a third of a second and starved the opening animation of frames.
function swapRows(container, ...ids) {
  for (const id of new Set(ids.filter(Boolean))) {
    const t = cache.transactions.find((x) => x.id === id);
    const el = container.querySelector(`.hist-row[data-id="${id}"]`);
    if (!t || !el) continue;
    const tpl = document.createElement('template');
    tpl.innerHTML = rowTemplate(t).trim();
    const next = tpl.content.firstElementChild;
    el.replaceWith(next);
    next.querySelectorAll('.direction-toggle').forEach(slidingPill);
  }
  wireMove(container);
  wireCost(container);
  holdOpen(container);
}

function groupBy(rows, keyOf) {
  const groups = new Map();
  for (const r of rows) {
    const k = keyOf(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return groups;
}

function catName(id) {
  return cache.categories.find((c) => c.id === id)?.name || null;
}

let offLongPressScroll = null;
// A purchase and the refund that undid it.
function cancelledClass(t) {
  return cache.cancelled && cache.cancelled.has(t.id) ? ' is-cancelled' : '';
}

function rowTemplate(t) {
  const isOpen = expanded === t.id;
  const picture = isSplit(t) ? categoryIcon('split') : t.categoryId ? categoryStyle(catName(t.categoryId)).icon : categoryIcon(needsCategory(t) ? 'question' : 'transfer');
  const tone = t.isTransfer ? 'muted' : t.direction === 'credit' ? 'in' : 'out';
  return `
    <div class="hist-row ${isOpen ? 'open' : ''} ${selected.has(t.id) ? 'selected' : ''}${cancelledClass(t)}${isQuiet(t) ? ' is-quiet' : ''}" data-id="${t.id}">
      <div class="hist-line">
        ${selecting ? `<input type="checkbox" class="txn-check" ${selected.has(t.id) ? 'checked' : ''} aria-label="Select">` : ''}
        <button type="button" class="txn-main hist-main" aria-expanded="${isOpen}">
          <span class="hist-ic" aria-hidden="true">${picture}</span>
          <span class="hist-text">
            <span class="hist-name">${escapeHtml(displayName(t.rawDescription))}</span>
            <span class="hist-sub">${subHtml(t)}</span>
          </span>
          <span class="txn-amount ${tone}">${amountHtml(t)}</span>
        </button>
      </div>
      ${!selecting && !isOpen && (t.folded || t.joined)?.at >= weekAgo() ? joinedLine(t) : ''}
      ${isOpen ? `<div class="win-dim" data-keep-live></div><section class="win hist-win${held.id === t.id ? ' still' : ''}" role="dialog" aria-modal="true" aria-label="Edit a payment"><div class="win-hd"><b>Edit a payment</b><button type="button" class="mxq-lnk win-shut">Close</button></div><div class="win-in">${t.folded || t.joined ? joinedLine(t) : ''}${expandedTemplate(t)}</div></section>` : ''}
    </div>
  `;
}

// A card payment the app joined with your entry by itself (cardTwin, js/reconciliation.js). On the list for a week, then only in the
// opened payment.
const weekAgo = () => isoLocal(new Date(Date.now() - 7 * 864e5));
const joinedLine = (t) =>
  `<div class="hist-joined"><span>${t.folded ? `${t.folded.rows.length} &quot;Got&quot; ${t.folded.rows.length === 1 ? 'entry' : 'entries'} joined into this` : `Joined with your entry of ${formatDateNice(t.joined.entry.date)}`}</span><button type="button" class="mxq-lnk hist-unjoin">Undo</button></div>`;

/* The open payment is a window over the list (9.6, the look of js/window.js), drawn inside its own row so that everything that
 * looks for the row's fields finds them. Called after every drawing: focus stays in it, and it stays scrolled where it was. */
let held = { id: null, top: 0, release: () => {} };
function holdOpen(container) {
  const box = container.querySelector('.hist-win');
  const was = held;
  was.release();
  held = { id: box ? expanded : null, top: 0, release: () => {} };
  if (!box) {
    if (was.id && !selecting) container.querySelector(`.hist-row[data-id="${CSS.escape(was.id)}"] .hist-main`)?.focus({ preventScroll: true });
    return;
  }
  const mine = held;
  const pane = box.querySelector('.win-in');
  if (was.id === mine.id) pane.scrollTop = mine.top = was.top;
  pane.addEventListener('scroll', () => { mine.top = pane.scrollTop; }, { passive: true });
  mine.release = holdFocus(box, { initial: '.win-shut' });
}
function shutOpen(container) {
  const was = expanded;
  expanded = null;
  splitDraft = null;
  moveDraft = null;
  swapRows(container, was);
}

// The small words beside a payment's name (9.7: one line a row). The Edit panel refreshes them in place. In order: money that moved
// says where to; a payment towards a cost on Plan says which; anything else says its category, unless that category is what is tapped at
// the top. A tag (counts for another month, a person, owed back) takes the category's place and follows a cost's name. The account is
// in the opened payment.
function subHtml(t) {
  const person = t.personId && !t.isTransfer ? cache.people.find((p) => p.id === t.personId) : null;
  const elsewhere = countsFor(t) !== t.date.slice(0, 7);
  const workTag = t.isTransfer
    ? ''
    : elsewhere
      ? `<span class="hist-tag hist-tag--in">For ${formatMonthYear(`${countsFor(t)}-01`).split(' ')[0]}</span>`
    : person
      ? `<span class="hist-tag${t.direction === 'credit' ? ' hist-tag--in' : ''}">${escapeHtml(person.name)}</span>`
    : friendShareEvents([t]).length
      ? `<span class="hist-tag">Split ${friendShareEvents([t]).length + 1} ways</span>`
    : t.direction === 'debit' && t.isReimbursable
      ? '<span class="hist-tag">Owed back</span>'
      : t.direction === 'credit' && t.isSettlement
        ? '<span class="hist-tag hist-tag--in">Paid back</span>'
        : t.direction === 'credit' && t.isShareBack
          ? '<span class="hist-tag hist-tag--in">Paid back by someone</span>'
          : '';
  // A purchase and the refund that undid it say so in a tag (a line through the row hid the words and the amount).
  const refundTag = cache.cancelled && cache.cancelled.has(t.id) ? `<span class="hist-tag">${t.direction === 'credit' ? 'Refund' : 'Refunded'}</span>` : '';
  const tags = [workTag, refundTag].filter(Boolean).join(', ');
  const then = tags && `, ${tags}`;
  const cost = costOf(t);
  if (cardBill(t)) return `Card bill${then}`;
  if (t.isTransfer) return `${escapeHtml(putWord(t, { commitments: towardsList(), goals: cache.goals }) || 'Moved')}${then}`;
  if (cost) {
    const name = cost.label || 'A commitment';
    const same = name.trim().toLowerCase() === displayName(t.rawDescription).trim().toLowerCase();
    // What went past the plan comes first: on a narrow phone the end of the line is what is cut.
    const over = parts && parts.counted.get(t.id) > 0 && parts.counted.get(t.id) < t.amount ? `${formatRupees(parts.counted.get(t.id))} over ` : '';
    return `<span class="hist-towards">${over}${same ? (over ? 'plan' : 'On Plan') : escapeHtml(name)}</span>${then}`;
  }
  if (tags) return tags;
  const own = isSplit(t) ? 'Split' : catName(t.categoryId);
  if (own && picking() && pick.cat === own) return '';
  return own ? `<span class="hist-word">${escapeHtml(own)}</span>` : needsCategory(t) ? '<span class="hist-word">No category</span>' : '';
}

// The cost on Plan a payment counts towards, if there is one.
function costOf(t) {
  if (t.direction !== 'debit' || t.isTransfer || cardBill(t) || (cache.cancelled && cache.cancelled.has(t.id))) return null;
  return commitmentFor(t, towardsList(), cache.accounts) || null;
}

// Not day-to-day spending: money moved, a card's bill, a cost already set aside on Plan, a bill someone owes you back.
function isQuiet(t) {
  if (t.isTransfer || cardBill(t)) return true;
  if (t.direction !== 'debit') return false;
  return Boolean(t.isReimbursable) || (Boolean(costOf(t)) && !(parts && parts.counted.get(t.id) > 0));
}

// Money out carries no sign; money in does. With something tapped at the top, a payment that is only partly in it shows that part.
function amountHtml(t) {
  const sign = t.direction === 'credit' ? '+' : '';
  const own = pickedIds()?.get(t.id);
  if (own === undefined || Math.abs(own) === t.amount) return `${sign}${formatRupees(t.amount)}`;
  return `<small>of ${formatRupees(t.amount)}</small> ${sign}${formatRupees(Math.abs(own))}`;
}

// Every cost a payment can count towards: Plan's, and each loan's EMI. Built once per set of records, not per row.
let towardsFor = { commitments: null, accounts: null, list: [] };
function towardsList() {
  if (towardsFor.commitments !== cache.commitments || towardsFor.accounts !== cache.accounts) {
    const loans = cache.accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean);
    towardsFor = { commitments: cache.commitments, accounts: cache.accounts, list: [...cache.commitments, ...loans] };
  }
  return towardsFor.list;
}

// Redraws a row's small words and amount in place after an edit, so an open Edit panel keeps the finger's place.
function refreshRowLines(rowEl, t) {
  rowEl.querySelector('.hist-sub').innerHTML = subHtml(t);
  rowEl.querySelector('.hist-main .txn-amount').innerHTML = amountHtml(t);
  rowEl.classList.toggle('is-quiet', isQuiet(t));
}

// The categories that fit a payment's account: business or home.
function fitting(t) {
  // Income is not a choice for a payment out - except where it already has one,
  // so it can be seen and changed.
  return categoriesFor(cache.categories, cache.accounts.find((a) => a.id === t.accountId)).filter((c) => c.id === t.categoryId || fitsDirection(c, t.direction));
}

function expandedTemplate(t) {
  if (splitDraft && splitDraft.id === t.id) return splitTemplate(t);
  const split = isSplit(t);
  const account = cache.accounts.find((a) => a.id === t.accountId);
  const fits = fitting(t);
  const timeValue = /^\d{2}:\d{2}/.test(t.time || '') ? t.time.slice(0, 5) : '';
  const moving = showsMove(t);
  const commitment = t.direction === 'debit' && !moving && !paysCardLike(t) && !t.personId ? commitmentField(cache.commitments, t.commitmentId, `commitment-${t.id}`, 'class="rv-field" data-field="commitmentId"') : '';
  const card = !moving && paysCardLike(t) ? cardPaymentField(cache.accounts.filter((a) => a.type === 'card'), t.paysCardId, `pays-card-${t.id}`, 'class="rv-field" data-field="paysCardId"') : '';
  const more = (moving ? [reportField(t)] : [card, commitment, workFlagField(t), nextMonthField(t), salaryMonthField(t), personField(t), reportField(t)]).filter(Boolean).join('');
  // What you came to change comes first and is open: the amount, what it was for, the day. One Save at the end
  // says it is kept (every field also keeps itself as it is changed, so nothing is lost if you walk away).
  return `
    <div class="txn-expanded">
      <p class="muted-note hist-raw">${[t.isTransfer && account ? account.label : '', t.rawDescription].filter(Boolean).map(escapeHtml).join(' · ')}</p>
      <div class="hist-edit">
        <div class="hist-edit__top">
          <label class="hist-amount"><span aria-hidden="true">₹</span>
            <input type="number" step="0.01" inputmode="decimal" class="rv-field rv-amount-input" data-field="amount" value="${(t.amount / 100).toFixed(2)}" aria-label="Amount">
          </label>
          ${moving ? '' : `<div class="direction-toggle small">
            <button type="button" class="dir-btn rv-dir ${t.direction === 'debit' ? 'active' : ''}" data-dir="debit">Spent</button>
            <button type="button" class="dir-btn rv-dir ${t.direction === 'credit' ? 'active' : ''}" data-dir="credit">Received</button>
          </div>`}
        </div>
        ${
          split
            ? `<p class="muted-note">${t.splits
                .map((x) => `${categoryStyle(catName(x.categoryId)).icon} ${escapeHtml(catName(x.categoryId) || 'Needs a category')} ${formatRupees(x.amount)}`)
                .join(' · ')}</p>`
            : t.personId || moving
              ? '' // a person's money is under them, not in a category; money moved has a place and a reason instead
              : `<select class="txn-cat hist-catsel ${t.categoryId ? '' : 'needs-category'}" data-field="categoryId" aria-label="Category">
                  <option value="">${t.categoryId ? 'No category' : 'Needs a category'}</option>
                  ${categoryOptions(t.categoryId, fits)}
                </select>`
        }
        ${
          // A move between your own accounts has two ends: its account is not changed from here.
          moving
            ? '<div class="hist-move"></div>'
            : t.isTransfer
            ? ''
            : `<select class="hist-catsel" data-field="accountId" aria-label="Paid from or into">
                ${az(cache.accounts.filter((a) => a.type !== 'loan' && a.type !== 'pf' || a.id === t.accountId)).map((a) => `<option value="${a.id}" ${a.id === t.accountId ? 'selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}
              </select>`
        }
        <div class="hist-edit__pair">
          <input type="date" class="rv-field" data-field="date" value="${t.date}" aria-label="Date">
          <input type="time" class="rv-field" data-field="time" value="${timeValue}" aria-label="Time of day">
        </div>
        <input type="text" class="rv-field rv-desc" data-field="rawDescription" value="${escapeAttr(t.rawDescription)}" aria-label="Description">
        ${more ? `<details class="loan-detail hist-more"><summary>More</summary>${more}</details>` : ''}
      </div>
      <div class="hist-actions">
        <div class="hist-actions__more">
          ${moving ? '' : `<button type="button" class="link-btn txn-split-btn">${split ? 'Edit split' : 'Split'}</button>`}
          ${!moving && canSplitWithFriends(t) ? `<button type="button" class="link-btn txn-friends-btn">${friendShareEvents([t]).length ? 'Edit friends split' : 'Split with friends'}</button>` : ''}
          ${cardBill(t) ? '' : `<button type="button" class="link-btn review-transfer-toggle">${t.isTransfer || moving ? 'Counts as spending' : 'Moved'}</button>`}
          <button type="button" class="link-btn danger txn-delete">Delete</button>
        </div>
        <button type="button" class="k-btn k-btn--primary hist-save">Save</button>
      </div>
    </div>
  `;
}

// The short code that names this payment in a diagnostic report (js/marker.js), and a box to flag it as the one that looks
// wrong: the report then lists it first. Behind More, so the row stays as short as it was.
function reportField(t) {
  const code = markOf('t', t.id);
  if (!code) return '';
  return `<label class="hist-flag">
      <input type="checkbox" class="rv-field" data-field="reportFlag" ${t.reportFlag ? 'checked' : ''}>
      <span>Flag this in the diagnostic report</span>
    </label>
    <p class="muted-note hist-ref">Code <b>${code}</b></p>`;
}

// NEW: the work-cost checkbox in a payment's Edit panel. It reads the saved
// flag, so what was ticked when the payment was added is ticked here, and
// saving writes the same field back. Money out can be Reimbursable; money in
// can settle one. Neither is offered on money moved between your own accounts
// or on a business account, where the app would ignore the flag anyway.
const paidLine = (t) => (t.isSettlement ? saidLine(t.settles, t, cache.transactions, cache.accounts, 'Paid the oldest work costs first') : '');

function workFlagField(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  if (t.isTransfer || (account && isBusinessAccount(account))) return '';
  const debit = t.direction === 'debit';
  const field = debit ? 'isReimbursable' : 'isSettlement';
  const work = `<label class="hist-flag">
      <input type="checkbox" class="rv-field" data-field="${field}" ${t[field] ? 'checked' : ''}>
      <span>${debit ? 'Work cost: my employer pays this back' : 'This pays back a work cost'}</span>
    </label>${debit ? '' : `<div class="hist-paid">${paidLine(t)}</div>`}`;
  // Money in can also be someone paying back their share of what you paid up front: it comes off what you spent.
  return debit || t.personId
    ? work
    : `${work}<label class="hist-flag">
      <input type="checkbox" class="rv-field" data-field="isShareBack" ${t.isShareBack ? 'checked' : ''}>
      <span>Someone paying me back their share: comes off what I spent</span>
    </label>`;
}

// A card bill paid from the bank: out the day it is paid (cashSide), so
// "Moved" has nothing to change on it.
function cardBill(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  return Boolean(account && account.type !== 'card' && t.direction === 'debit' && (t.paysCardId || looksLikeCardPayment(t, 'bank')));
}

// NEW (5.21.5): what the month started with and ends with, in the accounts
// you spend from, so Net adds up to the balance: brought forward + in − out.
// A payment counted in another month than its date (salary at a month's end)
// is counted where History counts it. Left out where it cannot be trusted:
// an account with no statement balance, or a month before its first payment.
function carryLine(container, across, net) {
  const el = container.querySelector('#hist-carry');
  const picked = cache.accounts.find((a) => a.id === filters.accountId);
  const banks = (picked ? [picked] : cache.accounts).filter((a) => cashSide({ direction: 'credit' }, a) === 'in' && a.knownBalance != null);
  const month = filters.month;
  const start = `${month}-01`;
  const reaches = (a) => cache.transactions.some((t) => t.accountId === a.id && t.date < start);
  // About whole accounts, so not while a category or a search narrows the list.
  if (across || filters.categoryId || filters.search.trim() || !banks.length || !banks.every(reaches)) {
    el.hidden = true;
    return null;
  }
  const [y, m] = month.split('-').map(Number);
  const today = isoLocal(new Date());
  const current = month === thisMonth();
  const end = current ? today : isoLocal(new Date(y, m, 0));
  const ids = new Set(banks.map((a) => a.id));
  const signed = (t) => (t.direction === 'credit' ? t.amount : -t.amount);
  // Payments on these accounts by the day: before it but counted from this
  // month on, or after it but counted before - each moves the line.
  const moved = (day, from) =>
    cache.transactions
      .filter((t) => ids.has(t.accountId) && ((t.date <= day && countsFor(t) >= from) || (t.date > day && countsFor(t) < from)))
      .reduce((s, t) => s + (t.date <= day ? signed(t) : -signed(t)), 0);
  const sum = (day) => banks.reduce((s, a) => s + (current && day === today ? bankBalance(a, cache.transactions, today) : balanceAt(a, cache.transactions, day)), 0);
  const left = Math.round((sum(end) - moved(end, nextMonthKey(month))) / 100) * 100;
  // From the two rounded figures, so the line adds up to the rupee on screen
  // (worked out on its own it can be a rupee off from rounding).
  const brought = left - Math.round(net / 100) * 100;
  el.hidden = false;
  el.innerHTML = `<span>Brought from ${monthName(shiftMonth(month, -1))} <b>${formatRupees(brought)}</b></span><span>${current ? 'In the bank now' : 'Left at the end'} <b>${formatRupees(left)}</b></span>`;
  // What it brought, for the sentence above the line.
  return brought;
}

// NEW (5.22): salary at the end of a month. History asks once, the first time
// it sees one; after a yes every salary is filed under the month it pays for
// as it arrives, and after a no none is. Either way any one payment can be
// switched in its Edit panel.
let salaryAsk = null;
async function fileSalaries(accounts) {
  const [income, kind, choice] = await Promise.all([getSetting('monthlyIncome', null), getSetting('incomeType', 'salary'), getSetting('salaryNextMonth', null)]);
  salaryAsk = null;
  if (isVariableIncome(kind)) return;
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const found = cache.transactions.filter((t) => salaryLike(t, byId.get(t.accountId), income)).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (choice === null || choice === undefined) salaryAsk = found[0] || null;
  if (choice === true) {
    for (const t of found) {
      t.countsFor = nextMonthKey(t.date.slice(0, 7));
      await save(t);
    }
  }
  // And what is paid for the month after, from the account it landed in: from a salary filed ahead to the month's end
  // (salaryDayPayments), and what went out ahead of a due day whatever the salary did (aheadPayments). The same rule Summary
  // and Plan use (free-to-spend.js), worked out again every time so a mark made under an older rule (a ₹240 UPI) is taken off.
  const homeBanks = new Set(accounts.filter((a) => a.type === 'bank' && a.spending !== false && !a.business).map((a) => a.id));
  const commitments = [...cache.commitments.filter((c) => !c.space || c.space === 'home'), ...accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean)];
  const want = new Set(aheadPayments(cache.transactions, commitments, homeBanks).map((t) => t.id));
  for (const s of cache.transactions.filter((t) => t.direction === 'credit' && t.countsFor && t.countsFor === nextMonthKey(t.date.slice(0, 7)) && homeBanks.has(t.accountId))) {
    const [y, m] = s.date.split('-').map(Number);
    const monthEnd = `${s.date.slice(0, 8)}${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`;
    for (const t of salaryDayPayments(cache.transactions, commitments, s.date, monthEnd, new Set([s.accountId]))) want.add(t.id);
  }
  for (const t of cache.transactions) {
    if (t.direction !== 'debit' || t.forNextMonth) continue;
    const next = nextMonthKey(t.date.slice(0, 7));
    if (want.has(t.id) && t.countsFor !== next) t.countsFor = next;
    else if (!want.has(t.id) && t.countsFor === next) delete t.countsFor;
    else continue;
    await save(t);
  }
}

// The question, on the month it landed in and on the month it pays for.
function salaryQuestion(container, across) {
  const box = container.querySelector('#hist-salary');
  const t = salaryAsk;
  const own = t && t.date.slice(0, 7);
  if (!t || across || (filters.month !== own && filters.month !== nextMonthKey(own))) {
    box.innerHTML = '';
    return;
  }
  const next = monthName(nextMonthKey(own));
  box.innerHTML = `<div class="hist-salary">
      <p><b>${formatRupees(t.amount)}</b> came in on ${formatDateNice(t.date)}. Is it your salary for ${next}?</p>
      <div class="hist-salary__go">
        <button type="button" class="k-btn k-btn--primary" data-answer="yes">Yes, count it in ${next}</button>
        <button type="button" class="k-btn k-btn--ghost" data-answer="no">No</button>
      </div>
    </div>`;
  box.querySelectorAll('button').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const yes = btn.dataset.answer === 'yes';
      await setSetting('salaryNextMonth', yes);
      if (yes) await fileSalaries(cache.accounts);
      salaryAsk = null;
      showToast(yes ? `Salary now counts in the month it pays for` : 'Left in the month it came in');
      // Drawn again whole: the six months above move with it.
      render(container, { month: filters.month });
    })
  );
}

const monthName = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString('en-IN', { month: 'long' });

// The switch in a payment's Edit panel: money in during a month's last week.
function salaryMonthField(t) {
  if (t.isTransfer || t.personId) return '';
  // Money out is worked out (fileSalaries), never switched by hand: the same rule as Summary and Plan.
  if (t.direction === 'debit') return '';
  const [y, m, d] = t.date.split('-').map(Number);
  if (d <= new Date(y, m, 0).getDate() - 7) return '';
  const next = nextMonthKey(t.date.slice(0, 7));
  return `<label class="hist-flag">
      <input type="checkbox" class="rv-field" data-field="countsNext" ${t.countsFor === next ? 'checked' : ''}>
      <span>Count in ${monthName(next)}</span>
    </label>`;
}

// A payment you made that someone shared (7.25): money out, not a move, not already one person's, not on a business account.
function canSplitWithFriends(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  return t.direction === 'debit' && !t.isTransfer && !t.personId && !cardBill(t) && !(account && isBusinessAccount(account));
}

// NEW (5.20): lent to or borrowed from a person. A name typed here, or one
// picked from the people already known, puts the payment under them
// (js/people.js); clearing it takes it back out. Not on money moved between
// your own accounts or a business's, which are never a person's.
function personField(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  if (t.isTransfer || (account && isBusinessAccount(account))) return '';
  const person = cache.people.find((p) => p.id === t.personId);
  return `<label class="field hist-person">
      <span>${t.direction === 'debit' ? 'Lent to or paid back to' : 'Borrowed from or paid back by'}</span>
      <input type="text" class="rv-field" data-field="personName" list="hist-people-${t.id}" value="${person ? escapeAttr(person.name) : ''}" placeholder="Nobody" autocomplete="off">
      <datalist id="hist-people-${t.id}">${az(cache.people, 'name').map((p) => `<option value="${escapeAttr(p.name)}"></option>`).join('')}</datalist>
    </label>`;
}

// NEW: "Apply to next month's commitments" for a bank payment made in the last
// two days of a month. It needs a commitment to apply to, so it is greyed out
// until one is chosen above (handleChange keeps that in step).
function nextMonthField(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  if (t.direction !== 'debit' || t.isTransfer || !account || account.type === 'card' || isBusinessAccount(account) || !isMonthEnd(t.date)) return '';
  // Never greyed out: a box that cannot be ticked and does not say why is a box nobody can use. Ticking it before a
  // commitment is chosen says what to do (handleChange) and the line under it goes once one is.
  return `<label class="hist-flag">
      <input type="checkbox" class="rv-field" data-field="forNextMonth" ${t.forNextMonth ? 'checked' : ''}>
      <span>Apply to next month's commitments</span>
    </label>
    <p class="muted-note hist-nextnote" ${t.commitmentId ? 'hidden' : ''}>Choose the commitment above first.</p>`;
}

// A bank payment that could be a credit card bill: worded like one (CRED, CC
// payment), already marked as money moved, or already assigned to a card.
function paysCardLike(t) {
  const account = cache.accounts.find((a) => a.id === t.accountId);
  if (!account || account.type !== 'bank' || t.direction !== 'debit') return false;
  return Boolean(t.paysCardId) || looksLikeCardPayment(t, 'bank') || (t.isTransfer && !/\b(ATW|NWD|ATM)\b/i.test(t.rawDescription || ''));
}

function splitTemplate(t) {
  const assigned = splitTotal(splitDraft.rows);
  const remainder = t.amount - assigned;
  return `
    <div class="txn-expanded">
      <span class="split-badge">Split ${formatCurrency(t.amount)}</span>
      <div class="split-list">
        ${splitDraft.rows
          .map(
            (row, i) => `
          <div class="split-row" data-index="${i}">
            <select class="split-cat">
              <option value="">Pick a category</option>
              ${categoryOptions(row.categoryId, fitting(t))}
            </select>
            <input type="number" step="0.01" class="split-amount" value="${row.amount ? (row.amount / 100).toFixed(2) : ''}" placeholder="0.00">
            <button type="button" class="icon-btn danger split-remove" aria-label="Remove">${icon('close')}</button>
          </div>`
          )
          .join('')}
      </div>
      <div class="split-remainder ${remainder === 0 ? 'good' : 'bad'}">
        ${remainder === 0 ? 'Adds up exactly' : remainder > 0 ? `${formatCurrency(remainder)} still unassigned` : `${formatCurrency(-remainder)} over the payment amount`}
      </div>
      <div class="txn-edit-row">
        <button type="button" class="btn-tiny split-add">Add a part</button>
        <button type="button" class="btn-tiny primary split-save" ${remainder === 0 ? '' : 'disabled'}>Save split</button>
        <button type="button" class="icon-btn split-cancel">Cancel</button>
        ${isSplit(t) ? '<button type="button" class="icon-btn danger split-clear">Remove split</button>' : ''}
      </div>
    </div>
  `;
}

async function setCategory(t, categoryId, container, rowEl) {
  t.categoryId = categoryId;
  await save(t);
  if (categoryId) await learnFromAssignment(t.rawDescription, categoryId, t.direction);
  // Working through "need a category": the row goes once it has one.
  if (filters.categoryId === 'uncategorized' && categoryId) {
    expanded = null;
    rowEl.remove();
    showToast(`${catName(categoryId)}`);
  }
  renderList(container);
}

async function handleChange(e, container) {
  const rowEl = e.target.closest('.hist-row');
  if (!rowEl) return;
  const t = cache.transactions.find((x) => x.id === rowEl.dataset.id);
  if (!t) return;

  if (e.target.classList.contains('txn-check')) {
    if (e.target.checked) selected.add(t.id);
    else selected.delete(t.id);
    rowEl.classList.toggle('selected', e.target.checked);
    container.querySelector('#bulk-bar').hidden = selected.size === 0;
    container.querySelector('#bulk-count').textContent = `${selected.size} selected`;
    container.querySelector('#select-note').textContent = selected.size ? `${selected.size} ticked` : 'Tick to change';
    container.querySelector('#txn-select-all').textContent = selected.size === matching().length ? 'Clear' : `Select all ${matching().length}`;
    return;
  }

  // Split editor fields live only in the draft until saved.
  const splitRow = e.target.closest('.split-row');
  if (splitRow && splitDraft) {
    const i = Number(splitRow.dataset.index);
    if (e.target.classList.contains('split-cat')) splitDraft.rows[i].categoryId = e.target.value || null;
    if (e.target.classList.contains('split-amount')) {
      // A cleared, negative or enormous box counts as 0, so the split cannot be saved on a slip.
      splitDraft.rows[i].amount = paiseFrom(e.target.value) ?? 0;
      e.target.classList.toggle('is-invalid', e.target.value.trim() !== '' && paiseFrom(e.target.value) == null);
      updateRemainder(container, t);
    }
    return;
  }

  const field = e.target.dataset.field;
  if (!field) return;

  if (field === 'categoryId') {
    if (e.type !== 'change') return;
    await setCategory(t, e.target.value || null, container, rowEl);
    return;
  }

  if (field === 'accountId') {
    if (e.type !== 'change') return;
    const account = cache.accounts.find((a) => a.id === e.target.value);
    if (!account || account.id === t.accountId) return;
    const moved = moveToAccount(t, account, cache.categories);
    const lostCategory = Boolean(t.categoryId) && !moved.categoryId;
    Object.assign(t, moved);
    await save(t);
    showToast(lostCategory ? `Moved to ${account.label}. Pick a category: this account has its own` : `Moved to ${account.label}`);
    renderList(container);
    return;
  }

  // NEW: a ticked box saves the flag; unticked removes it, so a payment that
  // was never flagged carries no field at all. Saved on 'change' only: a
  // checkbox also fires 'input', which would save twice.
  // NEW (5.22): money in near a month's end, counted in the next month or
  // in its own. Unticked is saved as its own month, so it is never filed
  // ahead again by itself.
  if (field === 'countsNext') {
    if (e.type !== 'change') return;
    const own = t.date.slice(0, 7);
    t.countsFor = e.target.checked ? nextMonthKey(own) : own;
    await save(t);
    render(container, { month: filters.month });
    return;
  }

  if (field === 'isReimbursable' || field === 'isSettlement' || field === 'isShareBack' || field === 'forNextMonth' || field === 'reportFlag') {
    if (e.type !== 'change') return;
    // "Next month" has to say which commitment it pays: without one, say so and take the user to the box, instead of
    // refusing to tick.
    if (field === 'forNextMonth' && e.target.checked && !t.commitmentId) {
      e.target.checked = false;
      showToast('Choose the commitment first');
      const pick = rowEl.querySelector('select[data-field="commitmentId"]');
      const box = pick?.parentElement.querySelector('.cs-open') || pick;
      box?.scrollIntoView({ block: 'center' });
      box?.focus();
      return;
    }
    const box = e.target;
    if (field === 'isSettlement' && box.checked) {
      // which work costs it paid (9.8); closed with no answer, the tick comes off again
      const ids = await askWhichCosts(t, cache.transactions, cache.accounts);
      if (ids === null) {
        box.checked = false;
        return;
      }
      markPayback(t, ids);
    } else if (box.checked) t[field] = true;
    else delete t[field];
    // No longer a work cost: it has nothing to be handed in for (js/work-report.js).
    if (field === 'isReimbursable' && !box.checked) delete t.claimSubmitted;
    // No longer a payback: the costs it was for are owed again (js/reimbursable.js, settles).
    if (field === 'isSettlement' && !box.checked) delete t.settles;
    // Money in is an employer paying back or someone else, never both.
    if (box.checked && field === 'isSettlement') delete t.isShareBack;
    if (box.checked && field === 'isShareBack') { delete t.isSettlement; delete t.settles; }
    await save(t);
    if (await foldTapped(t)) {
      await reread();
      renderList(container);
      return;
    }
    const paid = rowEl.querySelector('.hist-paid');
    if (paid) paid.innerHTML = paidLine(t);
    // Refreshed in place, so the Edit panel stays open under the finger.
    refreshRowLines(rowEl, t);
    return;
  }

  // NEW (5.20): the person. Saved when the box is left; a work flag goes, as
  // money between people is never also a work cost or its refund.
  if (field === 'personName') {
    if (e.type !== 'change') return;
    const person = await personNamed(e.target.value);
    if (person) {
      t.personId = person.id;
      delete t.isReimbursable;
      delete t.claimSubmitted;
      delete t.isSettlement;
      delete t.settles;
      if (!cache.people.some((p) => p.id === person.id)) cache.people.push(person);
    } else delete t.personId;
    await save(t);
    // Drawn again: the category and commitment come and go with the person.
    renderList(container);
    showToast(person ? `Under ${person.name} in Accounts` : 'No longer lent or borrowed');
    return;
  }

  // NEW: a time of day, typed in Edit. It decides where the payment sits among
  // the others of its day. Saved when you finish ('change'), and the list is
  // drawn again so the payment moves to where it now belongs.
  if (field === 'time') {
    if (e.type !== 'change') return;
    if (/^\d{2}:\d{2}$/.test(e.target.value)) t.time = e.target.value;
    else delete t.time;
    await save(t);
    await followEdit(t);
    renderList(container);
    return;
  }

  if (field === 'paysCardId') {
    const paysCardId = e.target.value || null;
    if (paysCardId) {
      t.paysCardId = paysCardId;
      // Paying a card bill is money moved, and that's your decision now.
      t.isTransfer = true;
      t.transferManual = true;
    } else {
      delete t.paysCardId;
    }
    await save(t);
    showToast(paysCardId ? "Counted as that card's bill payment" : 'Card cleared');
    return;
  }

  if (field === 'commitmentId') {
    const commitmentId = e.target.value || null;
    tagCost(t, commitmentId || '', cache.commitments, { categories: cache.categories, accounts: cache.accounts });
    const pick = rowEl.querySelector('select[data-field="categoryId"]');
    if (pick && t.categoryId) pick.value = t.categoryId;
    await save(t);
    refreshRowLines(rowEl, t);
    // The next-month box follows the choice, in place.
    const nextBox = rowEl.querySelector('input[data-field="forNextMonth"]');
    if (nextBox && !t.commitmentId) nextBox.checked = false;
    const nextNote = rowEl.querySelector('.hist-nextnote');
    if (nextNote) nextNote.hidden = Boolean(t.commitmentId);
    showToast(commitmentId ? 'Counts towards that commitment' : 'The app will work it out');
    return;
  }

  // Typed edits save as you go and update the row's line in place, without
  // redrawing it and closing the keyboard.
  if (field === 'amount') {
    const parsed = Math.round(parseFloat(e.target.value) * 100);
    // Cleared or mistyped (empty, 0, -500): keep the amount it had rather than save Rs 0 or throw.
    e.target.classList.toggle('is-invalid', !(parsed > 0 && isMoney(parsed)));
    if (!(parsed > 0 && isMoney(parsed))) return;
    t.amount = parsed;
    const amountEl = rowEl.querySelector('.txn-amount');
    if (amountEl) amountEl.textContent = `${t.direction === 'credit' ? '+' : '−'}${formatRupees(t.amount)}`;
  } else if (field === 'date') {
    if (!e.target.value) return;
    t.date = e.target.value;
    // Moved out of the month's last days, "next month" no longer fits.
    if (t.forNextMonth && !isMonthEnd(t.date)) {
      delete t.forNextMonth;
      const nextBox = rowEl.querySelector('input[data-field="forNextMonth"]');
      if (nextBox) nextBox.checked = false;
    }
  } else if (field === 'rawDescription') {
    t.rawDescription = e.target.value;
    const nameEl = rowEl.querySelector('.hist-name');
    if (nameEl) nameEl.textContent = displayName(t.rawDescription);
  }
  await save(t);
  if (t.isTransfer && field !== 'rawDescription') await followEdit(t);
  // The line under "What for" goes by the amount and the day.
  if (field !== 'rawDescription') moveForm?.refresh();
  // A new amount, day or wording can change which commitment the payment fits.
  refreshRowLines(rowEl, t);
}

// The other half of a move follows a change to this one, on screen as well.
async function followEdit(t) {
  const half = await followHalf(t);
  if (!half) return;
  const at = cache.transactions.findIndex((x) => x.id === half.id);
  if (at >= 0) cache.transactions[at] = half;
}

// Live feedback while typing split amounts, without re-rendering the row and
// stealing focus from the input being typed into.
function updateRemainder(container, t) {
  const el = container.querySelector('.split-remainder');
  if (!el) return;
  const remainder = t.amount - splitTotal(splitDraft.rows);
  el.classList.toggle('good', remainder === 0);
  el.classList.toggle('bad', remainder !== 0);
  el.textContent =
    remainder === 0
      ? 'Adds up exactly'
      : remainder > 0
        ? `${formatCurrency(remainder)} still unassigned`
        : `${formatCurrency(-remainder)} over the payment amount`;
  const saveBtn = container.querySelector('.split-save');
  if (saveBtn) saveBtn.disabled = remainder !== 0;
}

async function deletePayment(t, container) {
  // The half this app wrote for a move goes with it, so the two accounts never disagree.
  const pair = otherHalfOf(t, cache.transactions);
  const both = isWrittenHalf(pair) || isWrittenHalf(t) ? cache.accounts.find((a) => a.id === pair?.accountId)?.label : '';
  const sure = await askConfirm({ title: 'Delete this payment?', message: `${t.rawDescription.slice(0, 80)}. ${isWrittenHalf(pair) && both ? `It goes from ${both} too. ` : ''}This can't be undone.`, confirmLabel: 'Delete', danger: true });
  if (!sure) return false;
  await foldAway(container.querySelector(`.hist-row[data-id="${t.id}"]`));
  const { undo } = await removeWithHalf(t);
  await reread();
  selected.delete(t.id);
  expanded = null;
  moveDraft = null;
  renderList(container);
  // Held for five seconds, so a slip can be taken back: the payment returns whole and the deletion
  // note it left for the other device goes with it.
  showToast('Payment deleted', {
    ms: 5000,
    action: {
      label: 'Undo',
      run: async () => {
        await takeBack([undo], container);
        showToast('Payment back');
      },
    },
  });
  return true;
}

// "Moved" on an open payment opens the two questions in it; "Counts as spending" takes a move back, both halves (js/move-money.js).
async function toggleMoved(t, container) {
  if (moveDraft === t.id) {
    moveDraft = null;
    return swapRows(container, t.id);
  }
  if (t.isTransfer) {
    const undo = await clearMove(t);
    await reread();
    renderList(container);
    showToast('Counts as spending', { ms: 6000, action: { label: 'Undo', run: () => takeBack([undo], container) } });
    return;
  }
  if (!canMove(t)) {
    // A cash withdrawal, or money in on a card: there is no other account to ask for.
    t.isTransfer = true;
    t.transferManual = true;
    await save(t);
    return renderList(container);
  }
  moveDraft = t.id;
  splitDraft = null;
  swapRows(container, t.id);
}

// Press and hold a payment (5.36) for what is most often wanted of it, without opening it: a work
// cost or not, moved or spent, open it to edit, delete. A press that moves is a scroll and does
// nothing; the tap that ends a long press does not also open the row.
const HOLD_OPEN_MS = 480;
function wireQuick(listEl, container) {
  let timer = 0;
  let fired = false;
  let x0 = 0;
  let y0 = 0;
  let pressed = null;
  // The row sinks and a hairline fills along its edge while the press is held: the menu is on its way.
  const cancel = () => {
    clearTimeout(timer);
    timer = 0;
    if (pressed) pressed.classList.remove('is-pressing');
    pressed = null;
  };
  listEl.addEventListener('pointerdown', (e) => {
    const main = e.target.closest('.hist-main');
    fired = false;
    if (!main || selecting || (e.button != null && e.button > 0)) return;
    const rowEl = main.closest('.hist-row');
    const id = rowEl.dataset.id;
    x0 = e.clientX;
    y0 = e.clientY;
    pressed = rowEl;
    rowEl.classList.add('is-pressing');
    timer = setTimeout(() => {
      timer = 0;
      fired = true;
      if (pressed) pressed.classList.remove('is-pressing');
      pressed = null;
      // If the finger lifts over the sheet, no click ever reaches the row: do not keep waiting for one.
      setTimeout(() => (fired = false), 1500);
      navigator.vibrate?.(12);
      openQuick(id, container);
    }, HOLD_OPEN_MS);
  });
  listEl.addEventListener('pointermove', (e) => {
    if (timer && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancel();
  });
  ['pointerup', 'pointercancel'].forEach((type) => listEl.addEventListener(type, cancel));
  // One scroll listener on the window for the screen on show: the one from the screen before is taken off, or every visit to
  // History would keep its whole page in memory for ever.
  offLongPressScroll?.();
  window.addEventListener('scroll', cancel, { passive: true });
  offLongPressScroll = () => window.removeEventListener('scroll', cancel);
  listEl.addEventListener('contextmenu', (e) => e.target.closest('.hist-main') && e.preventDefault());
  // Captured, so the row's own click handler never sees the tap that ended a long press.
  listEl.addEventListener(
    'click',
    (e) => {
      if (!fired) return;
      fired = false;
      e.stopPropagation();
      e.preventDefault();
    },
    true
  );
}

function openQuick(id, container) {
  const t = cache.transactions.find((x) => x.id === id);
  if (!t) return;
  document.querySelector('#quick-sheet')?.remove();
  const account = cache.accounts.find((a) => a.id === t.accountId);
  const debit = t.direction === 'debit';
  const flag = debit ? 'isReimbursable' : 'isSettlement';
  const canFlag = !t.isTransfer && !t.personId && !(account && isBusinessAccount(account));
  const row = (cls, text, hint) => `<button type="button" class="k-row month-act ${cls}"><span class="k-row__body"><span class="k-row__title">${text}</span><span class="k-row__meta">${hint}</span></span></button>`;
  const sheet = document.createElement('div');
  sheet.id = 'quick-sheet';
  sheet.className = 'k';
  sheet.innerHTML = `<div class="k-scrim" data-close></div>
    <div class="k-sheet" role="dialog" aria-modal="true" aria-label="Actions for ${escapeAttr(displayName(t.rawDescription))}">
      <div class="k-sheet__grip"></div>
      <div class="k-sheet__head"><span class="k-sheet__title">${escapeHtml(displayName(t.rawDescription))}</span><button type="button" class="k-btn k-btn--ghost k-sheet__close" data-close>Done</button></div>
      <p class="month-sheet__line"><b>${formatCurrency(t.amount)}</b> · ${formatDateNice(t.date)}</p>
      <div class="k-rows">
        ${canFlag ? row('q-flag', t[flag] ? (debit ? 'Not a work cost' : 'Not a payback') : debit ? 'Work cost' : 'Pays back a work cost', debit ? 'Your employer pays this back' : 'Counts as that money coming back') : ''}
        ${cardBill(t) ? '' : row('q-moved', t.isTransfer ? 'Counts as spending' : 'Moved', t.isTransfer ? 'Put it back in your spending' : 'To another of your accounts: say which, and what for')}
        ${row('q-edit', 'Open and edit', 'Category, date, time, amount, split')}
        ${row('q-delete', 'Delete', 'Hold the button to confirm')}
      </div>
    </div>`;
  document.body.append(sheet);
  let release = () => {};
  const close = () => {
    release();
    sheet.remove();
  };
  sheet.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
  sheet.addEventListener('keydown', (e) => e.key === 'Escape' && close());
  dragToClose(sheet.querySelector('.k-sheet'), close, sheet.querySelector('.k-scrim'));
  release = holdFocus(sheet, { initial: '.month-act' });
  const on = (cls, fn) => sheet.querySelector(cls)?.addEventListener('click', fn);
  on('.q-flag', async () => {
    if (t[flag]) {
      delete t[flag];
      delete t[debit ? 'claimSubmitted' : 'settles'];
    } else if (debit) t[flag] = true;
    else {
      close(); // the question has a window of its own
      const ids = await askWhichCosts(t, cache.transactions, cache.accounts);
      if (ids === null) return;
      markPayback(t, ids);
      delete t.isShareBack;
    }
    await save(t);
    if (await foldTapped(t)) await reread();
    close();
    renderList(container);
    showToast(t[flag] ? (debit ? 'Marked as a work cost' : 'Marked as paying one back') : 'Marked as ordinary');
  });
  on('.q-moved', async () => {
    close();
    if (t.isTransfer || !canMove(t)) {
      const was = t.isTransfer;
      await toggleMoved(t, container);
      if (!was) showToast('Moved');
    } else await askMove([t], container);
  });
  on('.q-edit', () => {
    close();
    const was = expanded;
    expanded = t.id;
    splitDraft = null;
    swapRows(container, was, t.id);
  });
  on('.q-delete', async () => {
    if (await deletePayment(t, container)) close();
  });
}

async function handleClick(e, container) {
  const rowEl = e.target.closest('.hist-row');
  if (!rowEl) return;
  const t = cache.transactions.find((x) => x.id === rowEl.dataset.id);
  if (!t) return;

  if (e.target.closest('.hist-main')) {
    // In Select, a tap ticks the row rather than opening it.
    if (selecting) {
      if (selected.has(t.id)) selected.delete(t.id);
      else selected.add(t.id);
      renderList(container);
      return;
    }
    const was = expanded;
    expanded = expanded === t.id ? null : t.id;
    splitDraft = null;
    moveDraft = null;
    swapRows(container, was, expanded);
    return;
  }

  // the work costs a payback was for, chosen again
  const paidBox = e.target.closest('.hist-paid');
  if (paidBox) {
    if (!e.target.closest('.pb-said')) return;
    const ids = await askWhichCosts(t, cache.transactions, cache.accounts);
    if (!ids) return;
    markPayback(t, ids);
    await save(t);
    if (await foldTapped(t)) {
      await reread();
      renderList(container);
    } else paidBox.innerHTML = paidLine(t);
    return;
  }
  if (e.target.closest('.hist-unjoin')) {
    await inflight;
    await (t.folded ? undoFold(t) : undoJoin(t));
    await reread();
    expanded = null;
    splitDraft = null;
    moveDraft = null;
    renderList(container);
    showToast(t.folded ? 'Separate payments again' : 'Two payments again');
    return;
  }
  if (e.target.closest('.win-shut')) return void shutOpen(container);
  // Beside the window: closes it, unless a split or a move is half said.
  if (e.target.closest('.win-dim')) return void ((splitDraft || moveDraft) ? 0 : shutOpen(container));

  if (e.target.closest('.hist-save')) {
    // A field still being typed in is taken first (blurring fires its change), then everything in flight is waited for.
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    await inflight;
    await moveSaving;
    // Told it was moved and not where: the box says so and the payment stays open.
    if (moveDraft === t.id && !(await keepMove(t.id, container, false))) return;
    expanded = null;
    splitDraft = null;
    moveDraft = null;
    renderList(container);
    const row = container.querySelector(`.hist-row[data-id="${t.id}"]`);
    if (row) {
      washRow(row);
      row.scrollIntoView({ block: 'nearest' });
    }
    showToast(`Saved ${t.direction === 'debit' ? '-' : '+'}${formatRupees(t.amount)}`);
    return;
  }

  if (e.target.closest('.txn-friends-btn')) {
    const was = Array.isArray(t.friendShares) ? t.friendShares : null;
    const keep = async (next) => {
      if (next) t.friendShares = next;
      else delete t.friendShares;
      await save(t);
      renderList(container);
    };
    openSplitSheet({
      t,
      title: displayName(t.rawDescription),
      people: cache.people,
      apply: async (shares) => {
        await keep(shares);
        showToast(shares ? `Split ${shares.length + 1} ways: ${formatRupees(shares.reduce((s, x) => s + x.amount, 0))} owed to you` : 'Split removed', {
          ms: 6000,
          action: { label: 'Undo', run: () => keep(was) },
        });
      },
    });
    return;
  }

  if (e.target.closest('.txn-split-btn')) {
    splitDraft = {
      id: t.id,
      rows: isSplit(t)
        ? t.splits.map((s) => ({ ...s }))
        : [
            { categoryId: t.categoryId || null, amount: t.amount },
            { categoryId: null, amount: 0 },
          ],
    };
    renderList(container);
    return;
  }

  if (e.target.closest('.split-add')) {
    splitDraft.rows.push({ categoryId: null, amount: 0 });
    renderList(container);
    return;
  }

  const removeBtn = e.target.closest('.split-remove');
  if (removeBtn) {
    const i = Number(removeBtn.closest('.split-row').dataset.index);
    splitDraft.rows.splice(i, 1);
    if (splitDraft.rows.length === 0) splitDraft.rows.push({ categoryId: null, amount: 0 });
    renderList(container);
    return;
  }

  if (e.target.closest('.split-cancel')) {
    splitDraft = null;
    renderList(container);
    return;
  }

  if (e.target.closest('.split-clear')) {
    delete t.splits;
    await save(t);
    splitDraft = null;
    renderList(container);
    return;
  }

  if (e.target.closest('.split-save')) {
    const rows = splitDraft.rows.filter((r) => r.amount > 0);
    if (splitTotal(rows) !== t.amount) return;
    t.splits = rows;
    // The top-level category becomes meaningless once split, and leaving a
    // stale one there would double-count in anything that misses the splits.
    t.categoryId = null;
    await save(t);
    for (const r of rows) {
      if (r.categoryId) await learnFromAssignment(t.rawDescription, r.categoryId, t.direction);
    }
    splitDraft = null;
    renderList(container);
    return;
  }

  if (e.target.closest('.txn-delete')) {
    await deletePayment(t, container);
    return;
  }

  if (e.target.closest('.review-transfer-toggle')) {
    await toggleMoved(t, container);
    return;
  }

  const dirBtn = e.target.closest('.rv-dir');
  if (dirBtn) {
    t.direction = dirBtn.dataset.dir;
    // NEW: Spent to Received (or back) drops the flag that no longer fits, so
    // a refund never stays marked "Reimbursable".
    tidyFlags(t);
    // And a payment out is never Income.
    if (t.direction === 'debit' && cache.categories.some((c) => c.id === t.categoryId && isIncomeCategory(c))) t.categoryId = null;
    await save(t);
    renderList(container);
  }
}

// A name you can recognise from a bank narration: the merchant, without the
// channel, reference numbers and codes around it. "UPI-SWIGGY-swiggy@icici-
// 123456789012-PAYMENT" reads as "Swiggy". The whole narration is one tap away.
const NOISE = /^(upi|neft|imps|rtgs|pos|ach|ecs|nach|mb|ib|inb|ft|trf|tfr|to|by|from|dr|cr|txn|ref|payment|paid|via|p2m|p2a|debit|credit|card|purchase|the|of|and|for|in|at|on|ltd|limited|pvt|private|india|com|co|ok|oksbi|okaxis|okhdfcbank|okicici|ybl|ibl|axl|paytm)$/i;

export function displayName(raw) {
  const text = String(raw || '').trim();
  if (!text) return 'Payment';
  // The app's own words for the other half of a move (js/transfers.js) are read as they are: cleaned, "Moved from Test Bank" lost its "from".
  if (/^(Moved (to|from) |Payment received · |Credit card payment · )/.test(text)) return text;
  const words = text
    // A UPI id ("swiggy@icici"), but not the words hyphenated before it.
    .replace(/[a-z0-9._]+@[a-z]+/gi, ' ')
    .split(/[^A-Za-z0-9&']+/)
    .filter((w) => w.length > 1 && !/^\d+$/.test(w) && !(w.length >= 7 && /\d/.test(w)) && !NOISE.test(w));
  const name = words.slice(0, 3).join(' ');
  if (!name) return text.slice(0, 32);
  // Statements shout; names read better in ordinary case.
  return name === name.toUpperCase() ? name.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : name;
}

function thisMonth() {
  return isoLocal(new Date()).slice(0, 7);
}

// The last month the stepper may reach: this one, or the next when a month-end salary (and what was paid from it) counts there.
function latestMonth(list = cache.transactions) {
  return list.reduce((m, t) => (countsFor(t) > m ? countsFor(t) : m), thisMonth());
}

function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  return isoLocal(new Date(y, m - 1 + delta, 1)).slice(0, 7);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Thu 18 Sep", or "Today" and "Yesterday".
function dayLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const today = isoLocal(new Date());
  if (iso === today) return 'Today';
  if (iso === isoLocal(new Date(Date.now() - 86400000))) return 'Yesterday';
  return `${DAYS[date.getDay()]} ${d} ${MONTHS[m - 1]}`;
}

// Six months of money in and out, for the drawing above the list: is this
// month normal for me? Transfers between your own accounts are money moved,
// never money in or out.
// The bars first, and what was kept folded under them, so the two never compete.
function sixMonthCharts(months) {
  const bars = inOutBars({ months });
  const river = cashRiver({ months });
  if (!river) return bars;
  return bars
    ? `${bars}<details class="section-fold river-fold"><summary>What you kept, month by month</summary>${river}</details>`
    : river;
}

export function lastSixMonths(transactions, accounts = []) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const moves = spendMoves(transactions, accounts);
  const now = new Date();
  const months = [];
  for (let back = 5; back >= 0; back -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const key = monthKeyOf(d);
    const rows = transactions.filter((t) => countsFor(t) === key);
    const sum = (side) => rows.filter((t) => cashSide(t, byId.get(t.accountId), moves) === side).reduce((s, t) => s + t.amount, 0);
    months.push({ label: d.toLocaleDateString('en-IN', { month: 'short' }), in: sum('in'), out: sum('out') });
  }
  return months;
}
