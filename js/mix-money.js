/* Mix (8.12): the owner's E, Q1-Q3 and T, only on a phone that wears the Mix look (js/mix.js).
 *
 *  E   Add (mockups/9.3-one-look frame E): Left to spend on top, the keypad with 00, "Add ₹X", and today's slip under the form
 *      that the new row prints onto while Left moves. Under it the next card bill, with "Slide: I paid it". The slide writes the
 *      bill paid through js/bill-pay.js, the one way Accounts writes it too: both ends, the money out of the account it was paid
 *      from (asked, never guessed in silence: it shows which, and can be changed) and the bill marked paid. Left stays.
 *  Q1  Summary: "In the bank", with what stayed there from last month's set-aside money. The first time Summary is seen in a new
 *      month, last month's pots drop their unused part onto that line. Left to spend does not move (page 9.3.1: it never held it).
 *  Q2  Plan: "Kept from set-aside", one jar with a layer per month.
 *  Q3  Plan asks once a month: move last month's unused set-aside to savings? Move it = one transfer, bank to savings, both ends.
 *  T   Summary: "Coming back to you". A friend's share was counted as spent, so their payback raises Left; a work claim never
 *      was, so its money lands in the bank and Left stays. "Got it" writes the payback as Add would (person / settlement).
 *
 * Every figure comes from free-to-spend (or flexReport for a finished month); nothing here works money out again. A screen that
 * shows a figure after a change reads free-to-spend again and counts to it. */
import { getAll, put, newId } from './db.js';
import { computeFreeToSpend, bankNowLines } from './free-to-spend.js';
import { cardBillDue } from './account-metrics.js';
import { cardStandings } from './card-standing.js';
import { spendsFrom } from './transfers.js';
import { accountInSpace, activeSpace } from './business.js';
import { sortAccounts, az } from './list-order.js';
import { markBillPaid, markBillUnpaid, moveBillPayment, billSources, cardName } from './bill-pay.js';
import { keptIn, keptMonths, keptAsk, moveKept, answerKept, monthBefore, movedFromKept } from './kept.js';
import { clockOf, isoLocal } from './frequency.js';
import { formatRupees } from './format.js';
import { escapeHtml, escapeAttr } from './ui.js';
import { displayName } from './views/transactions.js';
import { todayRows, dayName, num, rupees, still, EASE, MONTHS, at } from './mix.js';

const shortDay = (iso) => at(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const monthName = (key) => MONTHS[Number(key.slice(5, 7)) - 1];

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
  const work = ((f.reimbursable && f.reimbursable.items) || []).map((u) => ({ kind: 'work', key: `w:${u.id}`, name: displayName(u.description), why: 'a work claim, never counted as spent', amount: u.amount }));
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
  const shown = back.slice(0, 5);
  const html = `${bank != null ? `<div class="mx-bankr"><span><b>In the bank</b><small class="mx-keptl" hidden></small></span>${num(bank, 'mx-bk')}</div><div class="mx-jars" hidden></div>` : ''}${
    shown.length ? `<h4 class="mx-sh">Coming back to you <small>${num(back.reduce((t, b) => t + b.amount, 0))} in all</small></h4><ul class="mx-lane">${shown
      .map((b, i) => `<li data-i="${i}"><span class="mx-lnm">${escapeHtml(b.name)}<small>${escapeHtml(b.why)}</small></span><span class="mx-lrt">${num(b.amount)}<button type="button" class="mx-btn mx-got">Got it</button></span></li>`)
      .join('')}</ul>${back.length > shown.length ? `<p class="mx-more">and ${back.length - shown.length} more on Accounts</p>` : ''}` : ''}<p class="mx-said" aria-live="polite"></p>`;
  hero.insertAdjacentHTML('afterend', html);
  // "Got it" redraws the screen 2 s later; the line it said stays for a while across that redraw.
  if (lastSaid && Date.now() - lastSaid.at < 8000) sum.querySelector('.mx-said').innerHTML = lastSaid.html;
  wireKeptLine(sum, today);
  sum.querySelectorAll('.mx-got').forEach((b) => b.addEventListener('click', () => gotIt(sum, b.closest('li'), shown[Number(b.closest('li').dataset.i)], into, f, today)));
}

// Q1: the line under "In the bank", and the drop the first time this month's Summary is seen.
async function wireKeptLine(sum, today) {
  const line = sum.querySelector('.mx-keptl');
  if (!line) return;
  const key = monthBefore(today.slice(0, 7), 1);
  const kept = await keptIn(key);
  if (!(kept.total > 0) || !line.isConnected) return;
  line.innerHTML = `kept in ${monthName(key)}: <span class="mx-num mx-kept">${formatRupees(kept.total)}</span>`;
  line.hidden = false;
  const SEEN = 'kawach-mix-kept-seen';
  let seen = '';
  try { seen = localStorage.getItem(SEEN) || ''; } catch { /* private window */ }
  if (seen === key || still()) return;
  try { localStorage.setItem(SEEN, key); } catch { /* ignore */ }
  const jars = sum.querySelector('.mx-jars');
  const pots = kept.rows.slice(0, 3);
  jars.innerHTML = pots.map((p) => `<div class="mx-jarc"><div class="mx-j"><span class="mx-un" style="height:${Math.min(100, (p.left / p.aside) * 100).toFixed(1)}%"></span><span class="mx-us" style="height:${Math.max(0, 100 - (p.left / p.aside) * 100).toFixed(1)}%"></span></div><b>${escapeHtml(p.label)}</b><span>${num(p.left)} not used</span></div>`).join('');
  jars.hidden = false;
  const fig = line.querySelector('.mx-kept');
  fig.textContent = formatRupees(0);
  let got = 0;
  await Promise.all([...jars.querySelectorAll('.mx-un')].map((un, i) => {
    un.animate([{ height: un.style.height }, { height: '0%' }], { delay: 400 + i * 300, duration: 900, easing: EASE, fill: 'forwards' });
    return flyTo(un, fig, 'drop', '', 400 + i * 300).then(() => {
      const from = got;
      got += pots[i].left;
      tween(fig, from, got, formatRupees, 400);
      pulse(fig);
    });
  }));
  // Pots beyond the three shown land at once, so the line ends on the month's whole figure.
  tween(fig, got, kept.total, formatRupees, 300);
  const same = sum.querySelector('.mx-same');
  same?.classList.add('show');
  setTimeout(() => {
    same?.classList.remove('show');
    jars.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400 }).onfinish = () => { jars.hidden = true; };
  }, 2600);
}

// The payback as Add writes it: money from a person carries the person (js/people.js: it comes off what they owe, and back onto
// Left); a work claim paid back carries isSettlement (js/reimbursable.js: it settles the claim and never touches Left).
export function paybackRow(item, intoId, today, time = clockOf()) {
  return {
    id: newId(),
    accountId: intoId,
    date: today,
    time,
    rawDescription: item.kind === 'friend' ? `From ${item.name}` : `Work claim paid back · ${item.name}`,
    amount: item.amount,
    direction: 'credit',
    categoryId: null,
    source: 'manual',
    importBatchId: null,
    isTransfer: false,
    notes: null,
    createdAt: Date.now(),
    ...(item.kind === 'friend' ? { personId: item.personId } : { isSettlement: true }),
  };
}

// T: "Got it" writes the payback, then the figures count to what free-to-spend now says.
let lastSaid = null;
async function gotIt(sum, li, item, into, f, today) {
  if (!li || li.classList.contains('back')) return;
  li.classList.add('back');
  li.querySelector('.mx-got').disabled = true;
  await put('transactions', paybackRow(item, into.id, today));
  const now = await computeFreeToSpend();
  const hf = sum.querySelector('.mx-hf');
  const bk = sum.querySelector('.mx-bk');
  await flyTo(li.querySelector('.mx-num'), item.kind === 'friend' ? hf : bk || hf, 'fig', `+${formatRupees(item.amount)}`);
  const said = sum.querySelector('.mx-said');
  if (bk) { tween(bk, bankTotal(f, today), bankTotal(now, today)); pulse(bk); }
  if (now.free !== f.free) {
    tween(hf, Math.abs(f.free), Math.abs(now.free), (v) => formatRupees(v));
    pulse(hf);
  } else sum.querySelector('.mx-same')?.classList.add('show');
  const words = item.kind === 'friend'
    ? `${num(item.amount)} back from ${escapeHtml(item.name)}. Left to spend goes up.`
    : `${num(item.amount)} claim paid into the bank. Left to spend stays.`;
  lastSaid = { html: words, at: Date.now() };
  if (said) said.innerHTML = words;
  // Then the screen is drawn again from the saved rows, so every figure under the top is the new one too.
  setTimeout(() => window.dispatchEvent(new Event('hv-refresh')), still() ? 600 : 2200);
}

/* ---------------------------------------------------------------- Plan: Q2 and Q3 */

export async function mixKept(root) {
  const plan = root.querySelector('.mx-plan');
  if (!plan || root.querySelector('.mx-keptp')) return;
  const holder = document.createElement('section');
  holder.className = 'mx-keptp';
  holder.hidden = true;
  holder.setAttribute('aria-label', 'Kept from set-aside');
  plan.after(holder);
  const [months, ask, transactions] = await Promise.all([keptMonths(3), keptAsk(), getAll('transactions')]);
  const moved = movedFromKept(transactions);
  const withKept = months.filter((m) => m.total > 0);
  if (!holder.isConnected || (!withKept.length && !moved && !ask)) return;
  // A full jar is one whole month's set-aside kept (the biggest month's), or everything kept when that is more, so the layers never
  // spill over; every month with something kept shows as a layer.
  const cap = Math.max(1, ...months.map((m) => m.aside || 0), months.reduce((s, m) => s + m.total, 0));
  const layer = (m) => (m.total > 0 ? Math.max(4, Math.min(100, (m.total / cap) * 100)) : 0);
  const total = months.reduce((s, m) => s + m.total, 0);
  const first = withKept[0];
  // Into: a plain savings account first (one with no kind such as FD or PPF set), since a deposit usually takes no top-ups.
  const plain = ask && (ask.savings.find((a) => !a.savingsKind || a.savingsKind === 'Other') || az(ask.savings, 'label')[0]);
  const pick = (list, cls, word) => (list.length > 1 ? `<label class="mx-from">${word} <select class="${cls}">${az(list, 'label').map((a) => `<option value="${escapeAttr(a.id)}"${plain && a.id === plain.id ? ' selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}</select></label>` : '');
  holder.innerHTML = `<h4 class="mx-sh">Kept from set-aside <small>stayed in the bank</small></h4>${
    ask ? `<div class="mx-ask"><p>${num(ask.amount)} of last month's set-aside money was not used. It is in your bank. Move it to savings?</p>${pick(ask.banks, 'mx-askfrom', 'From')}${pick(ask.savings, 'mx-askto', 'Into')}<div class="mx-row2"><button type="button" class="mx-btn fill mx-mv">Move it</button><button type="button" class="mx-btn mx-kp">Keep it in the bank</button></div></div>` : ''}${
    withKept.length ? `<div class="mx-big"><div class="mx-bj" aria-hidden="true">${months.map((m, i) => `<span class="l${i + 3 - months.length}" style="height:${layer(m).toFixed(1)}%"></span>`).join('')}</div><ul class="mx-bl">${months
      .map((m, i) => `<li${i === months.length - 1 ? ' class="new"' : ''}><span>${monthName(m.key)}</span>${num(m.total)}</li>`)
      .join('')}<li class="tot"><span>Kept since ${monthName(first.key)}</span>${num(total)}</li></ul></div>` : ''}
    <div class="mx-pot"><span><b>Savings</b><small>moved from set-aside</small></span>${num(moved, 'mx-sv')}</div>
    <p class="mx-said" aria-live="polite"></p>`;
  holder.hidden = false;
  const top = holder.querySelector('.mx-bj span:last-child');
  if (top && !still()) top.animate([{ height: '0%' }, { height: top.style.height }], { duration: 900, easing: EASE });
  if (!ask) return;
  const box = holder.querySelector('.mx-ask');
  const said = holder.querySelector('.mx-said');
  const gone = () => { if (still()) box.remove(); else box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => box.remove(); };
  holder.querySelector('.mx-mv').addEventListener('click', async (e) => {
    // read before the first await: the event's currentTarget is empty by then
    const btn = e.currentTarget;
    box.querySelectorAll('button').forEach((b) => { b.disabled = true; });
    const fromId = holder.querySelector('.mx-askfrom')?.value || ask.banks[0].id;
    const toId = holder.querySelector('.mx-askto')?.value || plain.id;
    const done = await moveKept({ key: ask.key, amount: ask.amount, fromId, toId });
    if (!done) { said.textContent = 'Nothing moved.'; return; }
    const pot = holder.querySelector('.mx-pot');
    await flyTo(btn || box, pot.querySelector('.mx-sv'), 'fig', `+${formatRupees(ask.amount)}`);
    tween(pot.querySelector('.mx-sv'), moved, moved + ask.amount);
    pulse(pot);
    gone();
    said.innerHTML = `Moved ${num(ask.amount)}: out of the bank, into savings.`;
  });
  holder.querySelector('.mx-kp').addEventListener('click', async () => {
    await answerKept(ask.key, 'kept');
    gone();
    said.textContent = 'Kept in the bank. Nothing moved.';
  });
}

/* ---------------------------------------------------------------- Add: E */

export function mixAdd(container) {
  const form = container.querySelector('#add-form');
  const one = form && form.querySelector('.hv-addstep');
  const input = container.querySelector('#add-amount');
  const submit = form && form.querySelector('button[type="submit"]');
  if (!one || !input || !submit || container.querySelector('.mx-mini')) return;
  container.classList.add('mx-add');
  one.insertAdjacentHTML('afterbegin', '<div class="mx-mini"><small>Left to spend</small><b class="mx-num mx-lf">&nbsp;</b></div>');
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
    if (go) go.textContent = v > 0 ? `Add ₹${v.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : 'Add';
  };
  input.addEventListener('input', () => {
    if (/^0+$/.test(input.value)) input.value = '';
    else if (/^0+(?=\d)/.test(input.value)) input.value = input.value.replace(/^0+(?=\d)/, '');
    word();
  });
  word();
  const x = document.createElement('div');
  x.className = 'mx-addx';
  x.innerHTML = '<p class="mx-said" aria-live="polite"></p><h4 class="mx-sh">Today</h4><div class="mx-slot"></div><div class="mx-rw"><div class="mx-rc"></div></div><div class="mx-wslot"></div>';
  container.append(x);
  let left = null;
  const fill = async (fresh) => {
    const [accounts, transactions, batches, space, f] = await Promise.all([getAll('accounts'), getAll('transactions'), getAll('importBatches'), activeSpace(), computeFreeToSpend()]);
    if (!container.isConnected) return null;
    const lf = container.querySelector('.mx-lf');
    if (left == null || !fresh) lf.textContent = formatRupees(f.free);
    else tween(lf, left, f.free);
    left = f.free;
    const today = isoLocal(new Date());
    const rows = todayRows(transactions, accounts, today);
    const shown = rows.slice(0, 5);
    x.querySelector('.mx-rc').innerHTML = `<p class="mx-rt">Today · ${dayName(today)}</p>${shown.length ? `<ul>${shown.map((r) => `<li><span>${escapeHtml(r.name)}${r.where ? `<small>${escapeHtml(r.where)}</small>` : ''}</span>${num(r.amount)}</li>`).join('')}</ul>${rows.length > shown.length ? `<p class="mx-more">and ${rows.length - shown.length} more</p>` : ''}` : '<p class="mx-empty">Nothing paid out yet today.</p>'}<p class="mx-rtot"><span>Today</span>${num(rows.reduce((t, r) => t + r.amount, 0))}</p>`;
    if (!fresh) billCard(x.querySelector('.mx-wslot'), accounts.filter(accountInSpace(space)), transactions, batches, today, () => left);
    return f;
  };
  fill(false);
  // After a save the row prints onto the slip and Left counts down; in Mix the sheet stays open for the next one (js/haven-sheet.js).
  const onSaved = () => {
    if (!container.isConnected) { window.removeEventListener('hv-saved', onSaved); return; }
    setTimeout(async () => {
      word();
      const f = await fill(true);
      if (!f) return;
      const li = x.querySelector('.mx-rc li');
      if (li && !still()) {
        li.animate([{ maxHeight: '0px', opacity: 0, transform: 'translateY(-8px)' }, { maxHeight: '60px', opacity: 1, transform: 'none' }], { duration: 520, easing: EASE });
        x.querySelector('.mx-rc').animate([{ transform: 'translateY(-10px)' }, { transform: 'none' }], { duration: 400, easing: EASE });
      }
      x.querySelector('.mx-said').textContent = `Added. Left to spend ${formatRupees(f.free)}.`;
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

function billCard(slot, accounts, transactions, batches, today, leftNow) {
  const next = nextBill(accounts, transactions);
  const sources = billSources(accounts);
  if (!next || !sources.length) { slot.innerHTML = ''; return; }
  const { card, bill } = next;
  const st = cardStandings(accounts, transactions, batches, today).cards.find((c) => c.account.id === card.id);
  // Paid from: the account that paid this card's last bill, else the bank you spend from, else the first one it can come from.
  const last = transactions.filter((t) => t.paysCardId === card.id && t.direction === 'debit' && sources.some((a) => a.id === t.accountId)).sort((a, b) => (a.date < b.date ? 1 : -1))[0];
  const from = (last && last.accountId) || (sources.find(spendsFrom) || sources[0]).id;
  slot.innerHTML = `<div class="mx-wcard">
      <div class="mx-rowc"><span><b>${escapeHtml(cardName(card))}</b>${st && st.cycleStart ? `<small>since ${shortDay(st.cycleStart)}</small>` : ''}</span>${st ? `<span class="mx-v"><small>this cycle</small>${num(Math.max(0, st.owed))}</span>` : ''}</div>
      <div class="mx-billx"><small>${bill.dueDate ? `Bill due ${shortDay(bill.dueDate)}` : 'Bill'}</small>${num(bill.amount)}<span class="mx-pstamp" aria-hidden="true">PAID<br>${shortDay(today)}</span></div>
      <div class="mx-sl no-swipe"><span class="mx-slf"></span><span class="mx-slt">Slide: I paid it</span><button class="mx-kn" type="button" aria-label="Slide right to mark the bill paid"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
    </div>
    <div class="mx-aft"><span><b>Marked paid.</b> <span class="mx-aftt"></span><label class="mx-from">Paid from <select class="mx-src">${az(sources, 'label').map((a) => `<option value="${escapeAttr(a.id)}"${a.id === from ? ' selected' : ''}>${escapeHtml(a.label)}</option>`).join('')}</select></label><button class="mx-btn mx-undo" type="button">Undo</button></span></div>`;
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
  void leftNow;
}
