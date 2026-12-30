/* Mix (8.12): the owner's E, Q1-Q3 and T, only on a phone that wears the Mix look (js/mix.js).
 *
 *  E   Add (mockups/9.3-one-look frame E): Left to spend under the title, the keypad with 00, "Add ₹X". (Today's slip left Add in
 *      9.6: Summary has it.) Under it the next card bill, one line that opens to "Slide: I paid it". The slide writes the
 *      bill paid through js/bill-pay.js, the one way Accounts writes it too: both ends, the money out of the account it was paid
 *      from (asked, never guessed in silence: it shows which, and can be changed) and the bill marked paid. Left stays.
 *  Q1  Summary: "In the bank". (Q1's "kept in <month>" line, Q2's jar and Q3's ask on Plan were taken out in 9.6, the owner's K3:
 *      "it doesn't make sense at all". Money moved to savings by Q3 stays as the move it was.)
 *  T   Summary: "Coming back to you", one line that opens (9.6 U2). A friend's share was counted as spent, so their payback raises Left; a work claim never
 *      was, so its money lands in the bank and Left stays. "Got it" writes the payback as Add would (person / settlement), unless the
 *      money is in the bank already: then it is matched to that deposit and nothing is added (9.8).
 *
 * Every figure comes from free-to-spend (or flexReport for a finished month); nothing here works money out again. A screen that
 * shows a figure after a change reads free-to-spend again and counts to it. */
import { getAll, put, newId } from './db.js';
import { computeFreeToSpend, bankNowLines, spareInBank } from './free-to-spend.js';
import { cardBillDue } from './account-metrics.js';
import { cardStandings } from './card-standing.js';
import { spendsFrom } from './transfers.js';
import { accountInSpace, activeSpace, homeRows } from './business.js';
import { sparePaybacks, isGot, GOT, ROUNDED } from './reimbursable.js';
import { openSheet } from './mix-sheet.js';
import { sortAccounts, az } from './list-order.js';
import { markBillPaid, markBillUnpaid, moveBillPayment, billSources, cardName } from './bill-pay.js';
import { clockOf, isoLocal } from './frequency.js';
import { formatRupees } from './format.js';
import { escapeHtml, escapeAttr } from './ui.js';
import { displayName } from './views/transactions.js';
import { num, still, EASE, at, dropLine } from './mix.js';

const shortDay = (iso) => at(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// A figure counts from one amount to another (paise), as the mockup's tween; at once when the phone asks for stillness.
function tween(el, from, to, fmt = formatRupees, ms = 600) {
  if (!el) return;
  if (still() || from === to) { el.textContent = fmt(to); return; }
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    el.textContent = k >= 1 ? fmt(to) : fmt(Math.round(from + (to - from) * (1 - (1 - k) ** 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const pulse = (el) => !still() && el && el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 420 });
// A drop or a figure flies from one box to another (the mockup's flyTo), drawn on the page above everything and gone after.
function flyTo(from, to, cls, text = '', delay = 0) {
  if (still() || !from || !to) return Promise.resolve();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const el = document.createElement('span');
  el.className = `mx-fly ${cls}`;
  el.setAttribute('aria-hidden', 'true');
  el.textContent = text;
  el.style.left = `${a.left + a.width / 2 - 6}px`;
  el.style.top = `${a.top}px`;
  document.body.append(el);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top - a.top;
  const rot = cls === 'drop' ? ' rotate(-45deg)' : '';
  const an = el.animate([{ transform: `translate(0,0)${rot}`, opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 30}px)${rot}`, offset: 0.55 }, { transform: `translate(${dx}px,${dy}px)${rot}`, opacity: 0.1 }], { delay, duration: 950, easing: 'ease-in-out', fill: 'both' });
  return new Promise((res) => {
    const end = () => { el.remove(); res(); };
    an.onfinish = end;
    an.oncancel = end;
  });
}
const bankTotal = (f, today) => {
  const lines = bankNowLines(f, today);
  return lines.length ? lines.reduce((s, l) => s + (l.amount || 0), 0) : null;
};
// Money paid back lands in the first home bank you spend from, as Add's own default does.
const intoBank = (accounts) => sortAccounts(accounts.filter(accountInSpace('home'))).find(spendsFrom) || null;

/* ---------------------------------------------------------------- Summary: Q1 and T */

// What is coming back: people who owe you (a friend's share or money lent, both counted as spent when they went out), then work
// claims still owed (never counted as spent).
export function comingBack(f) {
  const friends = (f.people || [])
    .filter((s) => s.owed > 0)
    .map((s) => {
      const share = s.entries.find((e) => e.direction === 'debit');
      return { kind: 'friend', key: `p:${s.person.id}`, personId: s.person.id, name: s.person.name, why: share && share.isFriendShare ? `their share of ${displayName(share.rawDescription)}, counted as spent` : 'lent to them, counted as spent', amount: s.owed };
    });
  const work = ((f.reimbursable && f.reimbursable.items) || []).map((u) => ({ kind: 'work', key: `w:${u.id}`, costId: u.id, name: displayName(u.description), why: 'a work claim, never counted as spent', amount: u.amount }));
  return [...friends, ...work];
}

export function mixMoneySummary(root, f, transactions, accounts) {
  const sum = root.querySelector('.mx-sum:not(.is-past)');
  const hero = sum && sum.querySelector('.mx-hero');
  if (!hero || sum.querySelector('.mx-bankr')) return;
  const today = isoLocal(new Date());
  const bank = bankTotal(f, today);
  const into = intoBank(accounts);
  const back = into ? comingBack(f) : [];
  hero.insertAdjacentHTML('beforeend', '<span class="mx-same" aria-hidden="true">stays the same</span>');
  // 9.10 D: over budget, one small line under the bank says what would stay in it after the bills and the next pay (Haven's
  // forecast, spareInBank, as Haven's hero says it behind "Details"); it is not budget, so it is never added to Left.
  const spare = f.free < 0 ? spareInBank(f) : 0;
  const payDay = f.salary && f.salary.dates && f.salary.dates[0];
  const spareLine = spare > 0 ? `<small class="mx-spare">${num(spare)} left after bills${payDay ? ` and ${shortDay(payDay)} pay` : ''}</small>` : '';
  if (bank != null) hero.insertAdjacentHTML('afterend', `<div class="mx-bankr${spareLine ? ' has-spare' : ''}"><span><b>In the bank</b></span>${num(bank, 'mx-bk')}${spareLine}</div>`);
  // 9.6 U2: what is coming back is one line with its total, under "Due this month", that opens to the list with Got it.
  // 9.12 W1: when work claims are in it, its last line opens Work costs (what you paid, what came back, what is owed).
  const allWork = back.some((b) => b.kind === 'work') ? '<li class="mx-allw"><button type="button" class="mx-allwb"><span class="mx-lnm">All work costs<small>what you paid, what came back, what is owed</small></span><i class="mx-wchev" aria-hidden="true"></i></button></li>' : '';
  const lane = back.length ? dropLine('mx-back', `Coming back to you · ${back.length}`, num(back.reduce((t, b) => t + b.amount, 0)), `<ul class="mx-lane">${back
    .map((b, i) => `<li data-i="${i}"><span class="mx-lnm">${escapeHtml(b.name)}<small>${escapeHtml(b.why)}</small></span>${num(b.amount)}<button type="button" class="mx-got" aria-label="${escapeAttr(`Got it from ${b.name}`)}">Got</button></li>`)
    .join('')}${allWork}</ul>`) : '';
  const after = sum.querySelector('.mx-kept') || sum.querySelector('.mx-due, .mx-none') || sum.querySelector('.mx-bankr') || hero;
  after.insertAdjacentHTML('afterend', `${lane}<p class="mx-said" aria-live="polite"></p>`);
  // "Got it" redraws the screen 2 s later; the line it said stays for a while across that redraw.
  if (lastSaid && Date.now() - lastSaid.at < 8000) sum.querySelector('.mx-said').innerHTML = lastSaid.html;
  sum.querySelectorAll('.mx-got').forEach((b) => b.addEventListener('click', () => gotIt(sum, b.closest('li'), back[Number(b.closest('li').dataset.i)], into, f, today)));
  sum.querySelector('.mx-allwb')?.addEventListener('click', (e) => e.currentTarget.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'workreport' } })));
}

// The payback as Add writes it: money from a person carries the person (js/people.js: it comes off what they owe, and back onto
// Left); a work claim paid back carries isSettlement (js/reimbursable.js: it settles the claim and never touches Left).
export function paybackRow(item, intoId, today, time = clockOf()) {
  return {
    id: newId(),
    accountId: intoId,
    date: today,
    time,
    rawDescription: item.kind === 'friend' ? `From ${item.name}` : `${GOT}${item.name}`,
    amount: item.amount,
    direction: 'credit',
    categoryId: null,
    source: 'manual',
    importBatchId: null,
    isTransfer: false,
    notes: null,
    createdAt: Date.now(),
    // A work claim names the cost it pays back, so the tapped claim is the one cleared (js/reimbursable.js, settles).
    ...(item.kind === 'friend' ? { personId: item.personId } : { isSettlement: true, ...(item.costId ? { settles: [item.costId] } : {}) }),
  };
}

// T: "Got it" writes the payback, then the figures count to what free-to-spend now says.
let lastSaid = null;
// 9.2: a save made on another screen (Add several, Bank alerts) says its line on the Summary drawn next, with Left as it now is.
export async function sayAdded(words) {
  const f = await computeFreeToSpend();
  lastSaid = { html: escapeHtml(`${words} Left to spend ${formatRupees(f.free)}.`), at: Date.now() };
}

/* The money may be in the bank already: its SMS was pasted, or its statement imported. Writing it again counted it twice (owner,
 * 30 Dec 2026), so "Got" looks first. A deposit of the last week already marked as a work payback, with enough of it unused, is
 * taken without a word. Money in that only could be it is asked about, once each. Resolves with that deposit, undefined when the
 * money is new, or null when the question was closed. */
const isNew = new Set(); // deposits he said are something else, until the app is closed
async function alreadyIn(item, rows, accounts, today) {
  const days = (t) => Math.round((at(today) - at(t.date)) / 864e5);
  const home = homeRows(rows, accounts).filter((t) => t.direction === 'credit' && !t.isTransfer && !isGot(t) && days(t) >= 0);
  const plain = home.filter((t) => !t.isSettlement && !t.personId && !t.isShareBack && !t.notRepayment);
  let maybe;
  if (item.kind === 'friend') maybe = plain.filter((t) => t.amount === item.amount && days(t) <= 14);
  else {
    const from = rows.find((t) => t.id === item.costId)?.date || '';
    const spare = sparePaybacks(homeRows(rows, accounts)).filter((s) => s.transaction.date >= from && !isGot(s.transaction)).sort((a, b) => (a.transaction.date < b.transaction.date ? 1 : -1));
    const sure = spare.find((s) => s.spare + ROUNDED >= item.amount && days(s.transaction) <= 7);
    if (sure) return sure.transaction;
    maybe = [...spare.map((s) => s.transaction).filter((t) => days(t) <= 60), ...plain.filter((t) => t.date >= from && t.amount + ROUNDED >= item.amount && days(t) <= 3)];
  }
  maybe = maybe.filter((t) => !isNew.has(t.id)).slice(0, 4);
  if (!maybe.length) return undefined;
  const id = await openSheet({
    title: 'Is it already in the bank?',
    sub: `${formatRupees(item.amount)} · ${item.name}`,
    headLabel: 'Cancel',
    body: `<div class="pb-ins">${maybe.map((t) => `<button type="button" class="pb-said" data-in="${escapeAttr(t.id)}"><span>${formatRupees(t.amount)}<small>${escapeHtml(displayName(t.rawDescription || ''))} · ${shortDay(t.date)}</small></span><i>This one</i></button>`).join('')}</div>
      <button type="button" class="mx-step mxq-fill mxq-wide pb-new">No, add ${formatRupees(item.amount)}</button>`,
    onOpen: (box, close) => box.addEventListener('click', (e) => {
      const one = e.target.closest('[data-in]');
      if (one) close(one.dataset.in);
      else if (e.target.closest('.pb-new')) close('new');
    }),
  });
  if (id === 'new') maybe.forEach((t) => isNew.add(t.id));
  return id ? maybe.find((t) => t.id === id) : null;
}

// Saves what "Got" said: on the deposit already there, or as money in of its own. 'in', 'new', or null when nothing was saved.
async function saveGot(item, into, today) {
  const [rows, accounts] = await Promise.all([getAll('transactions'), getAll('accounts')]);
  const was = await alreadyIn(item, rows, accounts, today);
  if (was === null) return null;
  if (!was) await put('transactions', paybackRow(item, into.id, today));
  else await put('transactions', { ...was, ...(item.kind === 'friend' ? { personId: item.personId } : { isSettlement: true, settles: [...(was.settles || []), item.costId] }), updatedAt: Date.now() });
  return was ? 'in' : 'new';
}
let saving = Promise.resolve(); // one at a time: two quick taps can name the same deposit

async function gotIt(sum, li, item, into, f, today) {
  const btn = li && li.querySelector('.mx-got');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  const turn = saving.then(() => saveGot(item, into, today));
  saving = turn.catch(() => {});
  const how = await turn.catch(() => null);
  if (!how) {
    btn.disabled = false;
    return;
  }
  li.classList.add('back');
  const now = await computeFreeToSpend();
  const hf = sum.querySelector('.mx-hf');
  const bk = sum.querySelector('.mx-bk');
  if (how === 'new' || item.kind === 'friend') await flyTo(li.querySelector('.mx-num'), item.kind === 'friend' ? hf : bk || hf, 'fig', `+${formatRupees(item.amount)}`);
  const said = sum.querySelector('.mx-said');
  if (bk && how === 'new') { tween(bk, bankTotal(f, today), bankTotal(now, today)); pulse(bk); }
  if (now.free !== f.free) {
    tween(hf, Math.abs(f.free), Math.abs(now.free), (v) => formatRupees(v));
    pulse(hf);
  } else sum.querySelector('.mx-same')?.classList.add('show');
  const words = item.kind === 'friend'
    ? `${num(item.amount)} back from ${escapeHtml(item.name)}. Left to spend goes up.`
    : how === 'in' ? `${num(item.amount)} matched to money already in the bank.` : `${num(item.amount)} claim paid into the bank. Left to spend stays.`;
  lastSaid = { html: words, at: Date.now() };
  if (said) said.innerHTML = words;
  // Then the screen is drawn again from the saved rows, so every figure under the top is the new one too.
  setTimeout(() => window.dispatchEvent(new Event('hv-refresh')), still() ? 600 : 2200);
}

/* ---------------------------------------------------------------- Add: E */

export function mixAdd(container) {
  const form = container.querySelector('#add-form');
  const one = form && form.querySelector('.hv-addstep');
  const input = container.querySelector('#add-amount');
  const submit = form && form.querySelector('button[type="submit"]');
  if (!one || !input || !submit || container.querySelector('.mx-addx')) return;
  container.classList.add('mx-add');
  // Left to spend stands under the window's title (js/haven-sheet.js).
  const lf = container.closest('.hv-sheet')?.querySelector('.mx-lf');
  // The keypad's point becomes 00, as the mockup's pad (rupees are whole; a hardware keyboard still types a point).
  const dot = one.querySelector('.hv-key[data-key="."]');
  if (dot) {
    dot.dataset.key = '00';
    dot.textContent = '00';
    dot.setAttribute('aria-label', 'Two zeros');
    dot.classList.remove('alt');
  }
  const word = () => {
    const go = submit.querySelector('.go');
    const v = parseFloat(input.value);
    // a bank alert being checked is saved, not added (9.15 F1)
    const verb = container.classList.contains('is-alert') ? 'Save' : 'Add';
    if (go) go.textContent = v > 0 ? `${verb} ₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : verb;
  };
  input.addEventListener('input', () => {
    if (/^0+$/.test(input.value)) input.value = '';
    else if (/^0+(?=\d)/.test(input.value)) input.value = input.value.replace(/^0+(?=\d)/, '');
    word();
  });
  word();
  const x = document.createElement('div');
  x.className = 'mx-addx';
  x.innerHTML = '<p class="mx-said" aria-live="polite"></p><div class="mx-wslot"></div>';
  container.append(x);
  let left = null;
  const fill = async (fresh) => {
    const [accounts, transactions, batches, space, f] = await Promise.all([getAll('accounts'), getAll('transactions'), getAll('importBatches'), activeSpace(), computeFreeToSpend()]);
    if (!container.isConnected) return null;
    if (left != null && fresh) tween(lf, left, f.free);
    else if (lf) lf.textContent = formatRupees(f.free);
    left = f.free;
    if (!fresh) billCard(x.querySelector('.mx-wslot'), accounts.filter(accountInSpace(space)), transactions, batches, isoLocal(new Date()));
    return f;
  };
  fill(false);
  // After a save Left counts down, then the sheet goes and Summary, which has today's list, says the same line (lastSaid).
  const onSaved = () => {
    if (!container.isConnected) { window.removeEventListener('hv-saved', onSaved); return; }
    setTimeout(async () => {
      word();
      const f = await fill(true);
      if (!f) return;
      x.querySelector('.mx-said').textContent = `Added. Left to spend ${formatRupees(f.free)}.`;
      // 9.2: Summary, drawn next, says it too (line 111 reads this for 8 s)
      lastSaid = { html: escapeHtml(`Added. Left to spend ${formatRupees(f.free)}.`), at: Date.now() };
    }, 0);
  };
  window.addEventListener('hv-saved', onSaved);
}

// The next card bill not yet paid, soonest first.
function nextBill(accounts, transactions) {
  return accounts
    .filter((a) => a.type === 'card')
    .map((card) => ({ card, bill: cardBillDue(card, transactions) }))
    .filter((c) => c.bill && !c.bill.paid && c.bill.amount > 0)
    .sort((a, b) => String(a.bill.dueDate || '9999').localeCompare(String(b.bill.dueDate || '9999')))[0] || null;
}

function billCard(slot, accounts, transactions, batches, today) {
  const next = nextBill(accounts, transactions);
  const sources = billSources(accounts);
  if (!next || !sources.length) { slot.innerHTML = ''; return; }
  const { card, bill } = next;
  const st = cardStandings(accounts, transactions, batches, today).cards.find((c) => c.account.id === card.id);
  // Paid from: the account that paid this card's last bill, else the bank you spend from, else the first one it can come from.
  const last = transactions.filter((t) => t.paysCardId === card.id && t.direction === 'debit' && sources.some((a) => a.id === t.accountId)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const from = (last && last.accountId) || (sources.find(spendsFrom) || sources[0]).id;
  // One line in the window until it is tapped (9.6): the keypad comes first.
  slot.innerHTML = dropLine('mx-billd', `${escapeHtml(cardName(card))} bill${bill.dueDate ? ` · ${shortDay(bill.dueDate)}` : ''}`, num(bill.amount), `<div class="mx-wcard">
      <div class="mx-rowc"><span><b>${escapeHtml(cardName(card))}</b>${st && st.cycleStart ? `<small>since ${shortDay(st.cycleStart)}</small>` : ''}</span>${st ? `<span class="mx-v"><small>this cycle</small>${num(Math.max(0, st.owed))}</span>` : ''}</div>
      <div class="mx-billx"><small>${bill.dueDate ? `Bill due ${shortDay(bill.dueDate)}` : 'Bill'}</small>${num(bill.amount)}<span class="mx-pstamp" aria-hidden="true">PAID<br>${shortDay(today)}</span></div>
      <div class="mx-sl no-swipe"><span class="mx-slf"></span><span class="mx-slt">Slide: I paid it</span><button class="mx-kn" type="button" aria-label="Slide right to mark the bill paid"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
    </div>
    <div class="mx-aft"><span><b>Marked paid.</b> <span class="mx-aftt"></span><label class="mx-from">Paid from <select class="mx-src">${az(sources, 'label').map((a) => `<option value="${escapeAttr(a.id)}"${a.id === from ? ' selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}</select></label><button class="mx-btn mx-undo" type="button">Undo</button></span></div>`);
  const wc = slot.querySelector('.mx-wcard');
  const sl = slot.querySelector('.mx-sl');
  const kn = slot.querySelector('.mx-kn');
  const fillEl = slot.querySelector('.mx-slf');
  const tt = slot.querySelector('.mx-slt');
  const aft = slot.querySelector('.mx-aft');
  const src = slot.querySelector('.mx-src');
  let x = 0, start = 0, moved = 0, drag = false, row = null, busy = false;
  const max = () => sl.clientWidth - kn.offsetWidth - 8;
  const put2 = (v) => { x = v; kn.style.transform = `translateX(${v}px)`; fillEl.style.width = `${v + 56}px`; };
  const reset = () => { wc.classList.remove('ok'); tt.textContent = 'Slide: I paid it'; aft.classList.remove('show'); put2(0); };
  const done = async () => {
    if (busy || wc.classList.contains('ok')) return;
    busy = true;
    put2(max());
    wc.classList.add('ok');
    tt.textContent = 'Marked paid';
    if (!still()) slot.querySelector('.mx-pstamp').animate([{ transform: 'rotate(-8deg) scale(2.2)', opacity: 0 }, { transform: 'rotate(-8deg) scale(1)', opacity: 1 }], { duration: 300, easing: EASE });
    row = await markBillPaid(card, src.value, { date: today });
    // Left does not move for a bill (it is not new spending): said with the figure free-to-spend gives now.
    const f = await computeFreeToSpend();
    slot.querySelector('.mx-aftt').innerHTML = `Left to spend stays ${num(f.free)}: a bill is not new spending. `;
    aft.classList.add('show');
    busy = false;
    window.dispatchEvent(new Event('hv-refresh'));
  };
  const nudge = () => !still() && kn.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(42px)' }, { transform: 'translateX(0)' }], { duration: 900 });
  kn.addEventListener('pointerdown', (e) => { if (wc.classList.contains('ok')) return; drag = true; moved = 0; start = e.clientX - x; kn.setPointerCapture(e.pointerId); });
  kn.addEventListener('pointermove', (e) => { if (!drag) return; const v = Math.max(0, Math.min(max(), e.clientX - start)); moved = Math.max(moved, Math.abs(v)); put2(v); });
  const up = () => {
    if (!drag) return;
    drag = false;
    if (x > max() * 0.85) done();
    else if (moved < 4) nudge();
    else tween({ set textContent(v) { put2(Number(v)); } }, x, 0, (v) => v, 300);
  };
  kn.addEventListener('pointerup', up);
  kn.addEventListener('pointercancel', up);
  // A keyboard (Enter or Space on the knob) marks it at once; a tap only nudges, so a stray touch never pays a bill.
  kn.addEventListener('click', (e) => { if (e.detail === 0 && !wc.classList.contains('ok')) done(); });
  src.addEventListener('change', async () => {
    if (!row) return;
    row = await moveBillPayment(row, src.value);
    window.dispatchEvent(new Event('hv-refresh'));
  });
  slot.querySelector('.mx-undo').addEventListener('click', async () => {
    await markBillUnpaid(card);
    row = null;
    reset();
    window.dispatchEvent(new Event('hv-refresh'));
  });
}
