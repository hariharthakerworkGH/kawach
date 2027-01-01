import { getAll } from '../db.js';
import { formatCurrency, formatDateNice, formatRupees } from '../format.js';
import { sayAdded } from '../mix-money.js';
import { isDemo } from '../demo-flag.js';
import { matchCategoryForDescription, isIncomeCategory, fitsDirection } from '../merchant-rules.js';
import { flyWordsToFields } from '../haven-life.js';
import { parseAlert, resolveAccount, findExisting, alertFingerprint, dateMatch } from '../alerts.js';
import { pendingAlerts, pendingCount, addToInbox, dismissAlert, saveAlert, alreadySaved } from '../alert-inbox.js';
import { loadLearned } from '../alert-learning.js';
import { showToast } from '../toast.js';
import { commitmentField, cardPaymentField } from './add.js';
import { isLiveCommitment, byYourOrder } from '../commitments.js';
import { az } from '../list-order.js';
import { cardStandings, whatItPaid } from '../card-standing.js';
import { isoLocal } from '../frequency.js';
import { looksLikeCardPayment } from '../transfers.js';
import { redraw } from '../redraw.js';
import { escapeHtml, escapeAttr, invalidField, slidingPill } from '../ui.js';
import { MAX_PAISE, paiseFrom } from '../records.js';
import { icon } from '../icons.js';
import { moveContext, mountMove, canPutBy } from './move-fields.js';
import { costBox } from './cost-sheet.js';
import { askWhichCosts, saidLine } from './payback-sheet.js';
import { displayName } from './transactions.js';

// Bank alerts you've shared or pasted, each shown as a draft to check and
// save. Nothing here counts towards any total until you tap Save.

const KIND_LABEL = {
  'card-spend': 'Card spend',
  'atm-withdrawal': 'Cash withdrawal',
  'card-refund': 'Card refund',
  'upi-sent': 'UPI payment',
  'upi-credit': 'Money received',
  unknown: 'Bank alert · partly read',
};

let drafts = [];
let context = { accounts: [], categories: [], commitments: [] };
// Each render gets a number; only the newest may paint. Renders can overlap -
// a background sync refreshing the screen while a paste is being read - and
// without this two of them would fill the same list and show a card twice.
let generation = 0;

export async function render(container, params = {}) {
  const mine = ++generation;
  await loadLearned(); // wordings taught earlier are read silently; nothing about them is shown
  const [items, accounts, transactions, categories, recurring, importBatches] = await Promise.all([
    pendingAlerts(),
    getAll('accounts'),
    getAll('transactions'),
    getAll('categories'),
    getAll('recurring'),
    getAll('importBatches'),
  ]);

  const built = [];
  const seenKeys = new Map();
  for (const item of items) {
    const parsed = parseAlert(item.rawText);
    if (!parsed.ok) {
      built.push({ item, parsed });
      continue;
    }
    const placed = placeAlert(parsed, accounts, transactions);
    const { account } = placed;
    let { existing } = placed;
    // The same alert can reach the inbox twice by different routes (shared as
    // an SMS, then pasted from the email). The later copy is marked, so it is
    // never "ready" and can't be swept up by Save-all alongside the first.
    const key = alertFingerprint(parsed);
    if (!existing && seenKeys.has(key)) existing = { kind: 'in-inbox', transaction: seenKeys.get(key) };
    if (!seenKeys.has(key)) seenKeys.set(key, { date: parsed.date, rawDescription: parsed.description, source: 'inbox' });
    built.push({
      item,
      parsed,
      account,
      existing,
      categoryId: await matchCategoryForDescription(parsed.description, parsed.direction),
    });
  }

  const moves = built.some((d) => d.parsed.ok && !opensInAdd(d)) ? await moveContext() : null;
  // A newer render started while this one was reading; it will paint instead.
  if (mine !== generation) return;
  drafts = built;
  context = { moves, accounts, categories, transactions, importBatches, commitments: recurring.filter((r) => isLiveCommitment(r)).sort(byYourOrder) };

  // Everything sits inside a root that is rebuilt on each render. Listeners go
  // on that root, not on the shared view container - otherwise every re-render
  // would stack another handler (saving an alert twice) and the handlers would
  // keep firing on whatever screen is shown next.
  container.innerHTML = mixInbox(params);

  container.querySelectorAll('.al-direction').forEach(slidingPill);
  wire(container.querySelector('.inbox-root'), container);
  if (params.open) openFold(container, params.open);
}

// The message just pasted opens on its question, not as one more row to find and tap.
function openFold(scope, id) {
  const fold = scope.querySelector(`.alert-card[data-id="${CSS.escape(id)}"]`)?.closest('.inbox-fold');
  if (fold) fold.open = true;
}

// 9.0 (the owner's 9.15 F1): an alert that is a plain spend or money in opens in Add, filled in from the message, and is saved from
// there. One waiting alert worked out the way the list works them out (alertDraft), and whether it is that kind (opensInAdd): read,
// its account known, not saved already, and not money moved between two accounts or a card bill - those keep this screen's checking
// card, which asks where the other end is.
// Which account a message is about, and whether that payment looks saved already. When the account is not known but the payment it looks
// like was saved from a message naming the same account, that is the answer: "Yes, save it too" is then one tap (9.3).
function placeAlert(parsed, accounts, transactions) {
  const known = resolveAccount(parsed, accounts, transactions);
  const existing = findExisting(parsed, known ? known.id : null, transactions);
  const twin = !known && parsed.last4 && existing ? existing.transaction : null;
  const its = twin && accounts.find((a) => a.id === twin.accountId);
  const same = its && (its.last4 === parsed.last4 || String(twin.alertKey || '').includes(`|${parsed.last4}|`));
  return { account: known || (same ? its : null), existing };
}
export async function alertDraft(item) {
  await loadLearned();
  const [accounts, transactions] = await Promise.all([getAll('accounts'), getAll('transactions')]);
  const parsed = parseAlert(item.rawText);
  if (!parsed.ok) return { item, parsed };
  const { account, existing } = placeAlert(parsed, accounts, transactions);
  return { item, parsed, account, existing, categoryId: await matchCategoryForDescription(parsed.description, parsed.direction) };
}
export function opensInAdd(d) {
  return Boolean(d && d.parsed.ok && d.parsed.direction && d.parsed.amount > 0 && d.account && !d.existing && !d.parsed.suggestTransfer && !billPaymentLike(d.parsed));
}
// Read as the bank's exact wording (or one taught before); anything else says "partly read, check it".
export const partlyRead = (d) => d.parsed.ok && d.parsed.confidence !== 'exact' && d.parsed.confidence !== 'learned';
const titleCase = (s) => String(s || '').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
export const alertName = (d) => (d.parsed.ok ? titleCase(d.parsed.party || d.parsed.description) || 'Bank alert' : 'Could not read this one');

// Save-all for an alert drawn as a row (Mix): what its card would have read, untouched.
function editsFromDraft(d) {
  const category = (context.categories || []).find((c) => c.id === d.categoryId);
  return { otherId: null, paysCurrent: false, paysBill: false, accountId: d.account.id, direction: d.parsed.direction, amount: d.parsed.amount, date: d.parsed.date, description: d.parsed.description, categoryId: category && fitsDirection(category, d.parsed.direction) ? category.id : null, isReimbursable: false, isSettlement: false, isTransfer: false, paysCardId: null, commitmentId: null, transferDecided: false };
}

// 9.14 B1 + 9.15 P1: one big paste button first, the alerts to check as rows (a plain one opens in Add, the rest unfold their card),
// typing by hand behind a line. 9.2.1 (owner, 14 Dec 2026): "Share straight from Messages" taken out, it did not work on his phone;
// every row has a cross that takes it off the list at once.
function mixInbox(params) {
  const day = (iso) => (iso === isoLocal(new Date()) ? 'today' : iso === isoLocal(new Date(Date.now() - 864e5)) ? 'yesterday' : formatDateNice(iso));
  const rowSmall = (d) => [d.account ? escapeHtml(d.account.label) : '', d.parsed.ok && d.parsed.date ? day(d.parsed.date) : '', !d.parsed.ok || partlyRead(d) ? '<span class="mxq-warn">partly read</span>' : '', d.existing ? '<span class="mxq-warn">may be saved already</span>' : ''].filter(Boolean).join(' · ');
  const amount = (d) => (d.parsed.ok && d.parsed.amount ? `<span class="mx-num">${d.parsed.direction === 'credit' ? '+' : ''}${formatCurrency(d.parsed.amount)}</span>` : '');
  const chev = '<i class="mxq-chev" aria-hidden="true"></i>';
  // 9.2 S1 (mockups/9.18-add-several): a plain message is a row with a tick and its category, saved with the others by one Save; its
  // name still opens it in Add to change anything. A move between your accounts or a card bill stays a row that opens its question.
  const cats = (d) => `<option value="">Category</option>${az(context.categories, 'name')
    .filter((c) => fitsDirection(c, d.parsed.direction))
    .map((c) => `<option value="${c.id}"${c.id === d.categoryId ? ' selected' : ''}>${escapeHtml(c.name)}</option>`)
    .join('')}`;
  const drop = (d) => `<button type="button" class="sv-drop" data-drop-alert="${escapeAttr(d.item.id)}" aria-label="${escapeAttr(`Remove ${alertName(d)} from the list`)}">${icon('close')}</button>`;
  // 9.6: a window's list is narrower than the page was. A set column for the cross keeps the crosses in line from row to row, and less
  // room at the sides of the category box keeps "Entertainment" whole on a 320 phone.
  const row = (d) =>
    opensInAdd(d)
      ? `<li class="sv-arow" style="grid-template-columns:24px minmax(0,1fr) auto 32px" data-id="${escapeAttr(d.item.id)}"><input type="checkbox" class="sv-tick"${isReady(d) ? ' checked' : ''} aria-label="${escapeAttr(`Save ${alertName(d)}`)}"><button type="button" class="sv-open" data-open-alert="${escapeAttr(d.item.id)}"><span class="mx-lnm">${escapeHtml(alertName(d))}<small>${rowSmall(d)}</small></span></button>${amount(d)}<select class="mxq-sel sv-acat" style="padding:0 4px 0 6px" aria-label="${escapeAttr(`Category, ${alertName(d)}`)}">${cats(d)}</select>${drop(d)}</li>`
      : `<li class="mxq-fli sv-fli"><details class="inbox-fold"><summary class="mxq-frow"><span class="mx-lnm">${escapeHtml(alertName(d))}<small>${rowSmall(d)}</small></span><span class="mxq-r">${amount(d)}${chev}</span></summary><div class="mxq-fbody">${draftTemplate(d)}</div></details>${drop(d)}</li>`;
  const plain = drafts.filter(opensInAdd);
  return `<div class="inbox-root mxq inbox-mx">
    ${params.fromShare === 0 ? '<p class="mxq-sm" id="share-empty">Nothing new came through Share. It may already be in the list, or the message had no text. Copy the message and tap Paste a copied message.</p>' : ''}
    <button type="button" class="mxr-paste" id="inbox-paste">${icon('inbox')}${isDemo() ? 'Try an example message' : 'Paste a copied message'}</button>
    <p class="mxq-sm mxr-under">Reads it at once. Nothing is saved until you check it.</p>
    ${
      drafts.length
        ? `<h4 class="mx-sh">To check<small>${drafts.length} alert${drafts.length === 1 ? '' : 's'}</small></h4>
           ${plain.length ? '<p class="mxq-sm sv-asay">Read from your SMS. Untick any you do not want.</p>' : ''}
           <ul class="mxq-list">${drafts.map(row).join('')}</ul>
           ${plain.length ? '<button type="button" class="mx-step mxq-fill mxq-wide sv-save" id="inbox-save-ticked"></button>' : ''}`
        : '<p class="mxq-sm">No alerts waiting. Nothing counts until you save it.</p>'
    }
    <div>
      <details class="mx-drop" id="inbox-hand"><summary><span>Type or paste by hand</span><span class="mx-dfig"><i class="mx-ar" aria-hidden="true"></i></span></summary>
        <div class="mx-dbody"><textarea id="inbox-text" class="mxq-in" rows="4" spellcheck="false" autocomplete="off" aria-label="The bank message" placeholder="Spent Rs.329 On HDFC Bank Card 4321 At SWIGGY…"></textarea>
        <button type="button" class="mx-step mxq-fill mxq-wide" id="inbox-read" style="margin-top:8px">Read it</button></div></details>
    </div>
  </div>`;
}

// Safe to save in one tap: fully read, account known, not already in the app. A plain row starts ticked only then (9.2 S1).
function isReady(d) {
  return d.parsed.ok && (d.parsed.confidence === 'exact' || d.parsed.confidence === 'learned') && d.account && !d.existing && d.parsed.direction && !needsOtherEnd(d.parsed);
}

// Money that moved (a card bill paid, a transfer) leaves one account and reaches another: it is never saved in one tap without
// saying where the other end is. A bank's debit for a card bill names the card instead; a cash withdrawal's other end is the pocket.
function needsOtherEnd(parsed) {
  return Boolean(parsed.suggestTransfer) && parsed.kind !== 'atm-withdrawal' && !(parsed.direction === 'debit' && billPaymentLike(parsed));
}

// The accounts a move can come from or go to, and the best guess: the account that already shows the other half, else where this
// card's bills were paid from last time.
const OTHER_TYPES = new Set(['bank', 'savings', 'cash']);
function guessOther(d) {
  const mine = d.account;
  const amount = d.parsed.amount;
  const wantDirection = d.parsed.direction === 'credit' ? 'debit' : 'credit';
  const near = (t) => !t.settledWith && d.parsed.date && Math.abs((new Date(t.date) - new Date(d.parsed.date)) / 86400000) <= 3;
  const twin = (context.transactions || []).find((t) => t.amount === amount && t.direction === wantDirection && near(t) && OTHER_TYPES.has((context.accounts.find((a) => a.id === t.accountId) || {}).type) && (!mine || t.accountId !== mine.id));
  if (twin) return twin.accountId;
  if (mine && mine.type === 'card') {
    const last = (context.transactions || []).filter((t) => t.paysCardId === mine.id && t.direction === 'debit').sort((a, b) => (a.date < b.date ? 1 : -1))[0];
    if (last) return last.accountId;
  }
  return '';
}

// What a card payment most likely paid (js/card-standing.js), on this phone's own date.
// The standings are worked out once for the screen (every card alert asks), not once per alert.
let standingMemo = { for: null, cards: [] };
function guessWhat(d) {
  const mine = d.account;
  if (!mine || mine.type !== 'card') return 'bill';
  try {
    if (standingMemo.for !== context) standingMemo = { for: context, cards: cardStandings(context.accounts, context.transactions, context.importBatches || [], localDay()).cards };
    return whatItPaid(standingMemo.cards.find((c) => c.account.id === mine.id), d.parsed.amount);
  } catch {
    return 'bill';
  }
}

function otherField(d) {
  const guess = guessOther(d);
  const what = guessWhat(d);
  const options = az(context.accounts.filter((a) => OTHER_TYPES.has(a.type)))
    .map((a) => `<option value="${a.id}" ${a.id === guess ? 'selected' : ''}>${escapeHtml(a.label)}</option>`)
    .join('');
  return `<label class="field al-other-wrap" hidden>
        <span class="al-other-label">Paid from</span>
        <select class="al-other"><option value="">Choose the account</option>${options}<option value="__none">Somewhere I don't track here</option></select>
      </label>
      <label class="field al-what-wrap" hidden>
        <span>What did it pay?</span>
        <select class="al-what"><option value="bill" ${what === 'bill' ? 'selected' : ''}>The last statement's bill</option><option value="current" ${what === 'current' ? 'selected' : ''}>Paying ahead (spending since)</option></select>
      </label>
      <div class="al-move" hidden></div>`;
}

// 9.3: money moved out of a bank account, or into one, is asked where and what for, as in Add (js/views/move-fields.js). Money arriving on
// a card is that card's bill and keeps its own two questions above.
const moveForms = new WeakMap();
// The work costs each open card's payback was ticked for (9.8), kept until it is saved.
const paidBack = new WeakMap();
// "This pays back a work cost" ticked: the window asks which, at once. Closed with no answer, the tick comes off again.
async function askPaidBack(card) {
  const box = card.querySelector('.al-reimb-in input');
  const line = card.querySelector('.al-paid');
  const draft = drafts.find((d) => d.item.id === card.dataset.id);
  const typed = card.querySelector('.al-amount');
  const payback = { amount: typed ? paiseFrom(typed.value) || 0 : draft.parsed.amount, date: card.querySelector('.al-date').value || localDay(), settles: paidBack.get(card) };
  if (!box.checked) paidBack.delete(card);
  else {
    const ids = await askWhichCosts(payback, context.transactions, context.accounts);
    if (ids) paidBack.set(card, ids);
    else if (ids === null && !payback.settles) box.checked = false;
  }
  line.innerHTML = saidLine(paidBack.get(card), payback, context.transactions, context.accounts);
  line.hidden = !line.innerHTML;
}
function moveFormOf(card) {
  const host = card.querySelector('.al-move');
  if (!host || !context.moves) return null;
  if (!moveForms.has(host)) {
    const draft = drafts.find((x) => x.item.id === card.dataset.id);
    moveForms.set(host, mountMove(host, {
      ctx: context.moves,
      guess: guessOther(draft),
      read: () => ({
        id: '',
        accountId: card.querySelector('.al-account').value,
        direction: card.querySelector('.al-direction .dir-btn.active')?.dataset.dir || draft.parsed.direction,
        amount: draft.parsed.amount,
        date: card.querySelector('.al-date').value || localDay(),
      }),
    }));
  }
  return moveForms.get(host);
}

// "All policies" is offered for a payment that can be a move: not a card's bill, nor cash from a machine (the same rule as syncOther).
function mayPutBy(card) {
  const draft = drafts.find((x) => x.item.id === card.dataset.id);
  const direction = card.querySelector('.al-direction .dir-btn.active')?.dataset.dir || draft?.parsed.direction;
  const account = context.accounts.find((a) => a.id === card.querySelector('.al-account').value);
  return Boolean(context.moves && card.querySelector('.al-transfer') && canPutBy(account, direction) && !card.querySelector('.al-pays-card')?.value && draft?.parsed.kind !== 'atm-withdrawal');
}

// Shows the "other end" question when the alert is a move of money, and says which way it ran.
function syncOther(card) {
  const wrap = card.querySelector('.al-other-wrap');
  if (!wrap) return;
  const draft = drafts.find((x) => x.item.id === card.dataset.id);
  const account = context.accounts.find((a) => a.id === card.querySelector('.al-account').value);
  const direction = card.querySelector('.al-direction .dir-btn.active')?.dataset.dir || draft?.parsed.direction;
  const paysCard = card.querySelector('.al-pays-card')?.value;
  const atm = draft?.parsed.kind === 'atm-withdrawal';
  const show = Boolean(card.querySelector('.al-transfer').checked && account && !(direction === 'debit' && paysCard) && !atm);
  const host = card.querySelector('.al-move');
  const ownMove = show && account.type !== 'card' && Boolean(context.moves);
  host.hidden = !ownMove;
  // A move has a place and a reason instead of a category and a cost.
  card.classList.toggle('is-move', ownMove);
  if (ownMove) {
    wrap.hidden = true;
    card.querySelector('.al-what-wrap').hidden = true;
    moveFormOf(card).refresh();
    return;
  }
  wrap.hidden = !show;
  const what = card.querySelector('.al-what-wrap');
  if (!show) { if (what) what.hidden = true; return; }
  wrap.querySelector('.al-other-label').textContent = direction === 'credit' ? (account.type === 'card' ? 'Paid from' : 'Came from') : 'Moved to';
  const select = wrap.querySelector('.al-other');
  select.querySelectorAll('option').forEach((o) => { o.hidden = o.value === account.id; });
  card.querySelector('.al-what-wrap').hidden = !(direction === 'credit' && account.type === 'card');
  if (select.value === account.id) select.value = '';
}

function draftTemplate(d) {
  const { item, parsed } = d;
  if (!parsed.ok) {
    return `
      <div class="alert-card alert-unreadable" data-id="${item.id}">
        <p class="alert-kind">Couldn't read this one</p>
        <p class="muted-note">${escapeHtml(parsed.reason)}</p>
        <pre class="alert-raw-text">${escapeHtml(item.rawText)}</pre>
        <div class="alert-actions">
          <button type="button" class="btn-tiny alert-skip">Remove</button>
          <button type="button" class="btn-tiny primary alert-manual">Log it by hand</button>
        </div>
      </div>`;
  }

  const sign = parsed.direction === 'credit' ? '+' : parsed.direction === 'debit' ? '-' : '';
  const tone = parsed.direction === 'credit' ? 'in' : 'out';
  const partial = parsed.confidence === 'partial';
  const top = `<div class="alert-top">
        <span class="alert-kind">${KIND_LABEL[parsed.kind] || 'Bank alert'}${d.account ? ` · ${escapeHtml(d.account.label)}` : ''}</span>
        <span class="alert-amount ${tone}">${sign}${formatCurrency(parsed.amount)}</span>
      </div>`;
  // 9.3 D1 (mockups/9.19-moved-and-saved): one that looks saved already is one question with two buttons; the form waits behind a line.
  return `
    <div class="alert-card${d.existing ? ' al-twin' : ''}" data-id="${item.id}">
      ${d.existing ? `${twinQuestion(d)}
      <details class="al-more"><summary class="mxq-frow"><span class="mx-lnm">Check the details</span><i class="mxq-chev" aria-hidden="true"></i></summary>` : ''}
      ${top}
      ${partial ? partialNote(parsed) : ''}
      ${!d.account ? `<p class="alert-note">${parsed.last4 ? `Which account is ••${parsed.last4}? It'll be remembered.` : 'Pick the account.'}</p>` : ''}

      <label class="field">
        <span>What</span>
        <input type="text" class="al-desc" spellcheck="false" autocomplete="off" value="${escapeAttr(parsed.description)}">
      </label>

      <div class="alert-grid">
        <label class="field">
          <span>Date${parsed.time ? ` · ${parsed.time}` : ''}</span>
          <input type="date" class="al-date" value="${parsed.date || localDay(item.receivedAt)}">
        </label>
        ${
          partial
            ? `<label class="field">
                <span>Amount</span>
                <input type="number" class="al-amount" step="0.01" min="0.01" value="${(parsed.amount / 100).toFixed(2)}">
              </label>`
            : ''
        }
      </div>

      <label class="field">
        <span>Account</span>
        <select class="al-account">
          <option value="">Pick the account</option>
          ${az(context.accounts)
            // A deposit (savings, such as SBI's MOD), a provident fund or a loan is not where a spend or a receipt happens; the one the alert
            // was already matched to stays on the list so nothing is taken away from a choice already made.
            .filter((a) => !['savings', 'pf', 'loan'].includes(a.type) || (d.account && d.account.id === a.id))
            .map((a) => `<option value="${a.id}" ${d.account && d.account.id === a.id ? 'selected' : ''}>${escapeHtml(a.label)}</option>`)
            .join('')}
        </select>
      </label>

      ${
        partial || !parsed.direction
          ? `<div class="direction-toggle small al-direction">
              <button type="button" class="dir-btn ${parsed.direction === 'debit' ? 'active' : ''}" data-dir="debit">Spent</button>
              <button type="button" class="dir-btn ${parsed.direction === 'credit' ? 'active' : ''}" data-dir="credit">Received</button>
            </div>`
          : ''
      }

      <label class="field al-catf">
        <span>Category</span>
        <select class="al-category">
          <option value="">Needs a category</option>
          ${az(context.categories, 'name')
            // Income is not offered for money going out.
            .filter((c) => fitsDirection(c, parsed.direction))
            .map((c) => `<option value="${c.id}" ${isIncomeCategory(c) ? 'data-income="1"' : ''} ${c.id === d.categoryId ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
            .join('')}
        </select>
      </label>

      ${
        parsed.direction === 'credit'
          ? ''
          : billPaymentLike(parsed)
            ? cardPaymentField(context.accounts.filter((a) => a.type === 'card'), null, `al-pays-${item.id}`, 'class="al-pays-card"')
            : commitmentField(context.commitments, null, `al-commitment-${item.id}`, 'class="al-commitment"')
      }

      <label class="checkbox-row al-reimb-out" ${parsed.direction === 'credit' ? 'hidden' : ''}>
        <input type="checkbox">
        <span>Work cost: my employer pays this back</span>
      </label>
      <label class="checkbox-row al-reimb-in" ${parsed.direction === 'credit' ? '' : 'hidden'}>
        <input type="checkbox">
        <span>This pays back a work cost</span>
      </label>
      <div class="al-paid" hidden></div>

      <label class="checkbox-row">
        <input type="checkbox" class="al-transfer" ${parsed.suggestTransfer ? 'checked' : ''}>
        <span>Moved: to another account, cash out, or a card bill</span>
      </label>
      ${otherField(d)}

      <details class="alert-original">
        <summary>Original message</summary>
        <pre class="alert-raw-text">${escapeHtml(item.rawText)}</pre>
      </details>

      ${d.existing ? '</details>' : `<div class="alert-actions">
        <button type="button" class="btn-tiny alert-skip">Skip</button>
        <button type="button" class="btn-tiny primary alert-save">Save</button>
      </div>`}
    </div>`;
}

const money = (paise) => (paise % 100 ? formatCurrency(paise) : formatRupees(paise));
const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// The two payments side by side, each with when it reached the app, and the one question they raise. Only a pair the app cannot tell apart
// is asked as a second payment; one with the same reference or the very same message is asked the other way round.
function twinQuestion(d) {
  const { item, parsed, existing } = d;
  const t = existing.transaction;
  const today = localDay();
  const at = /^\d{2}:\d{2}/.test(t.time || '') ? t.time.slice(0, 5) : t.createdAt && localDay(t.createdAt) === t.date ? clock(t.createdAt) : '';
  const hour = Number(at.slice(0, 2));
  const part = !at ? 'today' : hour < 12 ? 'this morning' : hour < 17 ? 'this afternoon' : 'this evening';
  const saved = existing.kind === 'in-inbox' ? 'Also waiting here' : t.source === 'statement' ? 'From your statement' : t.date === today ? `Saved ${part}` : `Saved for ${formatDateNice(t.date)}`;
  const asks = existing.kind === 'likely';
  const day = t.date === today ? 'today' : `on ${formatDateNice(t.date)}`;
  const line = (head, sub) => `<li><span class="mx-lnm">${escapeHtml(head)}<small>${escapeHtml(sub)}</small></span><b class="mx-num">${money(parsed.amount)}</b></li>`;
  const got = item.receivedAt ? `${localDay(item.receivedAt) === today ? '' : `${formatDateNice(localDay(item.receivedAt))}, `}${clock(item.receivedAt)}` : '';
  return `<h4 class="al-ask">${asks ? `A second ${money(parsed.amount)} ${day}?` : existing.kind === 'in-inbox' ? 'The same message twice?' : 'This one is saved already'}</h4>
      <ul class="mxq-list al-two">
        ${line(saved, [displayName(t.rawDescription), at].filter(Boolean).join(' · '))}
        ${line('This message', [alertName(d), parsed.time ? `sent ${parsed.time}` : got ? `pasted ${got}` : ''].filter(Boolean).join(' · '))}
      </ul>
      <div class="al-yesno">
        <button type="button" class="mx-step mxq-wide${asks ? ' mxq-fill' : ''} alert-save">${asks ? 'Yes, save it too' : 'Save it anyway'}</button>
        <button type="button" class="mx-step mxq-wide${asks ? '' : ' mxq-fill'} alert-skip">${asks ? 'No, it is the same one' : 'Remove it'}</button>
      </div>`;
}

// A wording nothing here knew: say what could not be read, so the fields to fix are plain, and
// that fixing them once is all it takes (js/alert-learning.js).
function partialNote(parsed) {
  const gaps = [
    !parsed.direction ? 'whether it was spent or received' : '',
    !parsed.party ? 'who it was' : '',
    !parsed.date ? 'the date' : '',
    !parsed.last4 ? 'the account' : '',
  ].filter(Boolean);
  return `<p class="alert-note">${gaps.length ? `I could not read ${gaps.join(', ')}: fill ${gaps.length === 1 ? 'it' : 'them'} in.` : 'Check what I read.'}</p>`;
}

// The date on this phone, not in UTC. toISOString() would give yesterday for
// anything shared between midnight and 5:30am in India, filing the spend in
// the wrong day - and on the 1st, the wrong month. A message with no date in it is
// filed on the day it reached the app, not the day it is checked: alerts shared
// at night and checked next morning belong to the night before.
function localDay(ms) {
  return isoLocal(ms ? new Date(ms) : new Date());
}

// Sets the Category box to the chosen commitment's category, when it has one and it is a choice this card offers.
function followCommitment(card) {
  const commitment = context.commitments.find((r) => r.id === card.querySelector('.al-commitment')?.value);
  const pick = card.querySelector('.al-category');
  if (!commitment || !commitment.categoryId || !pick) return;
  const option = [...pick.options].find((o) => o.value === commitment.categoryId && !o.disabled && !o.hidden);
  if (option) pick.value = commitment.categoryId;
}

function wire(root, container) {
  // Guards against a double tap saving the same alert twice while the first
  // save is still writing.
  let busy = false;
  root.addEventListener('change', (e) => {
    const c = e.target.closest('.alert-card');
    if (!c) return;
    syncOther(c);
    // A category the person picked is theirs and a commitment chosen afterwards never replaces it; one the app only guessed is
    // swapped for the commitment's own (owner, 1 Dec 2026: "if I select a commitment the category should be auto assigned").
    if (e.target.matches('.al-category')) c.dataset.catByHand = '1';
    if (e.target.matches('.al-commitment') && !c.dataset.catByHand) followCommitment(c);
    if (e.target.matches('.al-reimb-in input')) askPaidBack(c);
  });
  root.addEventListener('click', (e) => {
    const again = e.target.closest('.al-paid .pb-said');
    if (again) askPaidBack(again.closest('.alert-card'));
  });
  root.querySelectorAll('.alert-card').forEach(syncOther);
  // 9.5: the cost is picked from the same list as in Add (js/views/cost-sheet.js)
  root.querySelectorAll('.alert-card select.al-commitment').forEach((select) => {
    const card = select.closest('.alert-card');
    const read = drafts.find((x) => x.item.id === card.dataset.id).parsed.amount;
    costBox(select, context.commitments, () => ({
      commitments: context.commitments,
      transactions: context.transactions,
      accounts: context.accounts,
      figures: context.moves && context.moves.figures(),
      onTogether: mayPutBy(card) ? () => {
        const box = card.querySelector('.al-transfer');
        box.checked = true;
        box.dispatchEvent(new Event('change', { bubbles: true }));
        moveFormOf(card).setPolicies();
      } : null,
      payment: {
        // the amount has a box of its own only when the message was partly read
        amount: card.querySelector('.al-amount') ? paiseFrom(card.querySelector('.al-amount').value) || 0 : read,
        date: card.querySelector('.al-date').value || localDay(),
        counts: !card.querySelector('.al-reimb-out input')?.checked,
      },
    }));
  });
  // S1: the Save under the list saves the ticked rows, and says how many and how much
  const tickedSave = root.querySelector('#inbox-save-ticked');
  const ticked = () => [...root.querySelectorAll('.sv-arow')]
    .filter((li) => li.querySelector('.sv-tick').checked)
    .map((li) => ({ li, d: drafts.find((x) => x.item.id === li.dataset.id) }))
    .filter((x) => x.d);
  const allSpent = (list) => list.every((x) => x.d.parsed.direction === 'debit');
  const tally = () => {
    if (!tickedSave) return;
    root.querySelectorAll('.sv-arow').forEach((li) => li.classList.toggle('is-off', !li.querySelector('.sv-tick').checked));
    const t = ticked();
    tickedSave.disabled = !t.length;
    tickedSave.textContent = !t.length ? 'Save' : allSpent(t) ? `Save ${t.length} · ${formatRupees(t.reduce((s, x) => s + x.d.parsed.amount, 0))}` : `Save ${t.length}`;
  };
  root.addEventListener('change', (e) => { if (e.target.matches('.sv-tick')) tally(); });
  tally();
  // Mix: a plain alert's row opens it in Add, filled in (9.15 F1)
  const openInAdd = (id) => {
    const d = drafts.find((x) => x.item.id === id);
    if (d) container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'add', alert: d.item } }));
  };
  root.addEventListener('keydown', (e) => {
    const li = e.target.closest('[data-open-alert]');
    if (li && e.target === li && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openInAdd(li.dataset.openAlert);
    }
  });
  root.addEventListener('click', async (e) => {
    if (busy) return;
    const opener = e.target.closest('[data-open-alert]');
    if (opener) return openInAdd(opener.dataset.openAlert);
    const card = e.target.closest('.alert-card');

    const dirBtn = e.target.closest('.al-direction .dir-btn');
    if (dirBtn && card) {
      card.querySelectorAll('.al-direction .dir-btn').forEach((b) => b.classList.toggle('active', b === dirBtn));
      syncOther(card);
      // Switched to Spent: Income is no longer a choice, and is cleared if it was picked.
      const spent = dirBtn.dataset.dir === 'debit';
      const pick = card.querySelector('.al-category');
      pick.querySelectorAll('option[data-income]').forEach((o) => {
        o.disabled = spent;
        o.hidden = spent;
      });
      if (spent && pick.selectedOptions[0] && pick.selectedOptions[0].dataset.income) pick.value = '';
      card.querySelectorAll('.al-reimb-out').forEach((el) => (el.hidden = !spent));
      card.querySelectorAll('.al-reimb-in').forEach((el) => (el.hidden = spent));
      const paid = card.querySelector('.al-paid');
      paid.hidden = spent || !paid.innerHTML;
      return;
    }

    if (e.target.closest('.alert-manual')) {
      container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'add' } }));
      return;
    }

    // Redraw the list afterwards - but only if it's still what's on screen. If
    // you tapped another tab while a save was writing, redrawing here would
    // paint the alert list over the screen you moved to.
    const refresh = async () => {
      if (root.isConnected) await redraw(container, () => render(container));
    };

    busy = true;
    try {
      // the cross on a row, or Skip inside its card: off the list at once, and the dot on + counts again
      const drop = e.target.closest('[data-drop-alert]');
      if (drop) e.preventDefault();
      if (drop || (e.target.closest('.alert-skip') && card)) {
        await dismissAlert(drop ? drop.dataset.dropAlert : card.dataset.id);
        showToast('Removed from the list');
        await refresh();
        (await import('../haven-ui.js')).markWaiting();
        return;
      }

      if (e.target.closest('.alert-save') && card) {
        const draft = drafts.find((d) => d.item.id === card.dataset.id);
        if (!draft) return;
        const edits = readEdits(card, draft, true);
        if (edits.error) {
          // What is wrong is in the form: open it if it is folded away.
          const more = card.querySelector('.al-more');
          if (more) more.open = true;
          if (!edits.inline) showToast(edits.error);
          return;
        }
        // Tapping Save on a card that warned it's a duplicate is a deliberate
        // choice; Save-all never makes that choice for you.
        const saved = await saveAlert(draft.item, { ...edits, allowDuplicate: Boolean(draft.existing) });
        showToast(saved ? `Saved ${edits.direction === 'credit' ? '+' : '-'}${formatCurrency(edits.amount)}` : 'Already saved - nothing added');
        await refresh();
        return;
      }

      // S1: every ticked row, as the message gave it with the category on its row. Moves and card bills are never in it: each asks
      // its own question when tapped. Nothing left to check: Summary says what was added (as Add, 9.2); else the list, shorter.
      if (e.target.closest('#inbox-save-ticked')) {
        const done = [];
        const keysThisPass = new Set();
        for (const x of ticked()) {
          const key = alertFingerprint(x.d.parsed);
          if (keysThisPass.has(key)) continue;
          const edits = { ...editsFromDraft(x.d), categoryId: x.li.querySelector('.sv-acat').value || null };
          // saveAlert re-checks the database itself, so an alert saved on another device a moment ago is caught, never saved twice
          if (await saveAlert(x.d.item, edits)) {
            done.push(x);
            keysThisPass.add(key);
          }
        }
        if (done.length && !(await pendingCount())) {
          const words = allSpent(done) ? `Added ${done.length} · ${formatRupees(done.reduce((s, x) => s + x.d.parsed.amount, 0))}.` : `Added ${done.length}.`;
          await sayAdded(words);
          window.dispatchEvent(new Event('hv-saved'));
          window.dispatchEvent(new CustomEvent('hv-added', { detail: { from: 'inbox' } }));
          return;
        }
        showToast(done.length ? `Saved ${done.length} alert${done.length === 1 ? '' : 's'}` : 'Already saved - nothing added');
        await refresh();
        return;
      }

      if (e.target.closest('#inbox-paste')) {
        let text = null;
        // The demo never reads the clipboard: it offers a made-up bank message.
        if (isDemo()) {
          await ingest((await import('../demo-data.js')).nextExampleMessage(), refresh);
          return;
        }
        try {
          text = await navigator.clipboard.readText();
        } catch {
          showToast("Couldn't read the clipboard - paste into the box below");
          root.querySelector('#inbox-text').focus();
          return;
        }
        await ingest(text, refresh);
        return;
      }

      if (e.target.closest('#inbox-read')) {
        await ingest(root.querySelector('#inbox-text').value, refresh);
      }
    } finally {
      busy = false;
    }
  });
}

async function ingest(text, refresh) {
  if (!text || !text.trim()) {
    showToast('Nothing to read yet');
    return;
  }
  // 9.2.1: a message already saved as a payment is said so, never put back on the list
  if (await alreadySaved(text)) {
    showToast('Already saved - nothing added');
    return;
  }
  const before = new Set([...document.querySelectorAll('.alert-card[data-id]')].map((c) => c.dataset.id));
  const known = new Set(drafts.map((d) => d.item.id));
  const n = await addToInbox(text, 'paste');
  await refresh();
  // 9.15 P1: one plain message read from the clipboard opens in Add at once, filled in, to check and save
  const fresh = drafts.filter((d) => !known.has(d.item.id));
  if (fresh.length === 1 && opensInAdd(fresh[0])) {
    document.dispatchEvent(new CustomEvent('navigate', { detail: { view: 'add', alert: fresh[0].item } }));
    return;
  }
  if (fresh.length === 1) openFold(document, fresh[0].item.id);
  else showToast(n ? `${n} alert${n === 1 ? '' : 's'} added to check` : 'Already in the list');
  // The message just read fills its card in front of you: each field lights
  // in turn, so you see what was taken from where. Only the new card, once.
  if (!n || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  for (const card of document.querySelectorAll('.alert-card[data-id]')) {
    if (before.has(card.dataset.id)) continue;
    card.querySelectorAll('.field, .alert-amount').forEach((f, i) => f.style.setProperty('--i', i));
    card.classList.add('is-fresh');
    setTimeout(() => card.classList.remove('is-fresh'), 2600);
    showReading(card);
  }
}

// The message itself, for a second and a half, with the words it was read from lit in turn - the
// amount, who it was, the date - while the fields below take their values in the same order and the
// same beat (css "fresh-field"). Then it folds away. The words are found by what was read, so a
// message read badly shows exactly what was misread.
function showReading(card) {
  const draft = drafts.find((d) => d.item.id === card.dataset.id);
  if (!draft || !draft.parsed.ok) return;
  const raw = draft.item.rawText;
  const p = draft.parsed;
  const marks = [];
  const money = [...raw.matchAll(/(?:Rs\.?|INR|₹|Rupees|Amt\.?:?|Amount:?)\s*([\d,]+(?:\.\d{1,2})?)/gi)].find((m) => Math.round(parseFloat(m[1].replace(/,/g, '')) * 100) === p.amount); // moneyinputs-ok: compared to a parsed amount, never stored
  if (money) marks.push({ at: money.index, len: money[0].length, kind: 'money' });
  const who = p.party ? raw.toLowerCase().indexOf(p.party.toLowerCase()) : -1;
  if (who >= 0) marks.push({ at: who, len: p.party.length, kind: 'who' });
  const day = dateMatch(raw);
  if (day) marks.push({ at: day.index, len: day.text.length, kind: 'day' });
  marks.sort((a, b) => a.at - b.at);
  let html = '';
  let from = 0;
  let k = 0;
  for (const m of marks) {
    if (m.at < from) continue;
    html += `${escapeHtml(raw.slice(from, m.at))}<mark data-kind="${m.kind}" style="--k:${k}">${escapeHtml(raw.slice(m.at, m.at + m.len))}</mark>`;
    from = m.at + m.len;
    k += 1;
  }
  html += escapeHtml(raw.slice(from));
  const box = document.createElement('p');
  box.className = 'alert-sms';
  box.innerHTML = html;
  card.querySelector('.alert-top').after(box);
  // Haven: each underlined word flies into the field it filled, one after another.
  flyWordsToFields(box, card, ['money', 'who', 'day']);
  setTimeout(async () => {
    if (box.animate) await box.animate([{ height: `${box.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0, marginTop: '0px', marginBottom: '0px' }], { duration: 200, easing: 'cubic-bezier(0.7, 0, 0.84, 0)' }).finished.catch(() => {});
    box.remove();
  }, 2600);
}

// `inline`: a field that will not do shakes and says why under itself (one card, one tap), rather
// than a toast. Save-all passes nothing: it skips a card that cannot be saved and says nothing.
function readEdits(card, draft, inline = false) {
  const { parsed } = draft;
  const refuse = (selector, message) => {
    if (inline) invalidField(card.querySelector(selector), message);
    return { error: message, inline };
  };
  const accountId = card.querySelector('.al-account').value;
  const account = context.accounts.find((a) => a.id === accountId);
  if (!account) return refuse('.al-account', 'Pick the account first');

  const activeDir = card.querySelector('.al-direction .dir-btn.active');
  const direction = activeDir ? activeDir.dataset.dir : parsed.direction;
  if (!direction) return { error: 'Choose Spent or Received' };

  const amountInput = card.querySelector('.al-amount');
  const amount = amountInput ? Math.round(parseFloat(amountInput.value) * 100) : parsed.amount;
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_PAISE) return refuse('.al-amount', 'Check the amount');

  const date = card.querySelector('.al-date').value;
  if (!date) return refuse('.al-date', 'Pick a date');

  const category = context.categories.find((c) => c.id === card.querySelector('.al-category').value);
  const paysCardId = card.querySelector('.al-pays-card') ? card.querySelector('.al-pays-card').value || null : null;
  // A card bill payment is money moved, not spending.
  const isTransfer = card.querySelector('.al-transfer').checked || Boolean(paysCardId);
  // Where the other end of a move is: asked, never assumed.
  const otherWrap = card.querySelector('.al-other-wrap');
  let otherId = null;
  if (isTransfer && otherWrap && !otherWrap.hidden) {
    const v = otherWrap.querySelector('.al-other').value;
    if (!v) return refuse('.al-other', direction === 'credit' ? 'Say which account it came from' : 'Say which account it went to');
    otherId = v === '__none' ? null : v;
  }
  const moveHost = card.querySelector('.al-move');
  let move = null;
  if (isTransfer && moveHost && !moveHost.hidden) {
    move = moveFormOf(card).value(!inline);
    if (!move) return { error: direction === 'credit' ? 'Say which account it came from' : 'Say which account it went to', inline };
  }
  const whatWrap = card.querySelector('.al-what-wrap');
  const said = isTransfer && whatWrap && !whatWrap.hidden ? whatWrap.querySelector('.al-what').value : null;
  const paysCurrent = said === 'current';
  const paysBill = said === 'bill';
  return {
    otherId,
    move,
    paysCurrent,
    paysBill,
    accountId,
    direction,
    amount,
    date,
    description: card.querySelector('.al-desc').value.trim() || parsed.description,
    // Never Income for money going out, whatever was picked or filled in.
    categoryId: !move && category && fitsDirection(category, direction) ? category.id : null,
    // A work cost to be paid back, or a payment that is one being paid back.
    isReimbursable: direction === 'debit' && Boolean(card.querySelector('.al-reimb-out input')?.checked),
    isSettlement: direction === 'credit' && Boolean(card.querySelector('.al-reimb-in input')?.checked),
    settles: paidBack.get(card),
    isTransfer,
    paysCardId,
    commitmentId: card.querySelector('.al-commitment') ? card.querySelector('.al-commitment').value || null : null,
    // Only a decision you actually made should block automatic detection later.
    transferDecided: isTransfer || isTransfer !== parsed.suggestTransfer,
  };
}

// A card bill payment: said so by the alert, or worded like one (CRED, CC
// payment).
function billPaymentLike(parsed) {
  return Boolean(parsed.billPayment) || looksLikeCardPayment({ direction: 'debit', rawDescription: `${parsed.description || ''} ${parsed.party || ''}` }, 'bank');
}

