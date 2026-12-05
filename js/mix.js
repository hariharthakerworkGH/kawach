/* Mix: a second look beside Haven (owner's picks on mockups/9.3-one-look, 5 Dec 2026), only on a phone where it was unlocked.
 *
 * Unlocking: Settings, tap the version 7 times. A row "This phone: Haven | Mix" then appears under the version, and 7 more taps
 * hide it again and go back to Haven. The choice lives in this phone's localStorage ('kawach-mix'): it is never synced and never
 * in a backup, so no other phone gets it. Haven stays the default for everyone.
 *
 * How it is worn: <html data-skin="mix">, set before the first paint by index.html and again here when the choice changes.
 * css/mix.css holds everything the look changes, every rule under that attribute, so Haven is not touched by a single pixel.
 * Its palette re-points the --lg-* tokens (css/v8.css), which every older token family follows (css/ledger.css).
 *
 * Summary (mockup A): the Left figure big in the figures' font, the month as a kolam (a dot a day, joined while a day stays under
 * its share, broken on a day over it), the bills still due as a row of dots counting down, and today's payments as a slip.
 * Every figure is one js/free-to-spend.js already worked out (f.free, f.perDay, f.limit, f.spendByDay, f.tracker); nothing is
 * worked out again here, only laid out.
 */

import { formatRupees } from './format.js';
import { escapeHtml, escapeAttr } from './ui.js';
import { isoLocal } from './frequency.js';
import { showToast } from './toast.js';
import { comingUp } from './views/summary-looks.js';
import { displayName } from './views/transactions.js';
import { computeFreeToSpend } from './free-to-spend.js';

const KEY = 'kawach-mix';
const TAPS = 7;

export function mixState() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function saveState(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window: the look just does not stick */ }
}
export const mixOn = () => document.documentElement.getAttribute('data-skin') === 'mix';
export function applyMix() {
  const s = mixState();
  if (s.unlocked && s.on) document.documentElement.setAttribute('data-skin', 'mix');
  else document.documentElement.removeAttribute('data-skin');
}

/* Settings: the version line counts taps, and once unlocked the row to pick the look on this phone sits under it. */
export function wireMixUnlock(container) {
  const ver = container.querySelector('#version-text');
  const line = container.querySelector('#version-line');
  if (!ver || !line) return;
  let n = 0;
  let cnt = null;
  const row = () => container.querySelector('#mx-lkrow');
  const paintRow = () => {
    const s = mixState();
    row()?.remove();
    if (!s.unlocked) return;
    line.insertAdjacentHTML('afterend', `<div class="mx-lkrow" id="mx-lkrow"><span>This phone</span><span class="mx-lk2" role="group" aria-label="Look on this phone">${[['haven', 'Haven'], ['mix', 'Mix']].map(([k, w]) => `<button type="button" data-k="${k}" aria-pressed="${(k === 'mix') === Boolean(s.on)}">${w}</button>`).join('')}</span></div>`);
    row().querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const on = b.dataset.k === 'mix';
      saveState({ ...mixState(), on });
      applyMix();
      paintRow();
      showToast(on ? 'Mix look on this phone' : 'Back to Haven');
    }));
  };
  paintRow();
  ver.addEventListener('click', () => {
    n += 1;
    const left = TAPS - n;
    // While counting, the count stands where "Up to date" was, so the line does not grow and nothing beside it wraps.
    const note = container.querySelector('#version-note');
    if (left > 0) {
      if (!cnt) { ver.insertAdjacentHTML('afterend', '<span class="mx-cnt" aria-live="polite"></span>'); cnt = ver.nextElementSibling; if (note) note.hidden = true; }
      cnt.textContent = `${left} more`;
      return;
    }
    n = 0;
    cnt?.remove();
    cnt = null;
    if (note) note.hidden = false;
    const unlocked = !mixState().unlocked;
    saveState({ unlocked, on: unlocked });
    applyMix();
    paintRow();
    showToast(unlocked ? 'Mix look is on, only on this phone' : 'Hidden again. Back to Haven');
  });
}

/* ------------------------------------------------------------------ Summary */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const rupees = (paise) => formatRupees(Math.abs(paise));
const num = (paise, cls = '') => `<span class="mx-num${cls ? ` ${cls}` : ''}">${formatRupees(paise)}</span>`;
const at = (iso) => new Date(`${iso}T12:00:00`);
const dayName = (iso) => at(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const daysFrom = (a, b) => Math.round((at(b) - at(a)) / 86400000);

// The kolam's grid: six dots a row, the line running back and forth (a serpent, as the mockup draws it).
const KX = [28, 85.2, 142.4, 199.6, 256.8, 314];
// The rows' pitch. 44 in the mockup; 34 since 8.9.1 (owner: "the summary page is too much spaced out"), which takes a month of six
// rows from 280 to 206 px. The turns at each row's end are half a pitch round.
const KP = 34;
const kpos = (d) => { const r = Math.floor(d / 6); let c = d % 6; if (r % 2) c = 5 - c; return [KX[c], 18 + r * KP]; };
function kseg(d) {
  const [x1, y1] = kpos(d);
  const [x2] = kpos(d + 1);
  if (Math.floor(d / 6) === Math.floor((d + 1) / 6)) return `M${x1} ${y1}H${x2}`;
  const R = KP / 2;
  return Math.floor(d / 6) % 2 === 0 ? `M314 ${y1}A${R} ${R} 0 0 1 314 ${y1 + KP}` : `M28 ${y1}A${R} ${R} 0 0 0 28 ${y1 + KP}`;
}

/* The month as dots, from the same day series the Haven chart draws. A day's share is the month's budget spread evenly
 * (the even pace topFigures() uses); a day over it is red and breaks the line. */
export function kolamParts(f) {
  const days = (f.spendByDay || []).map((d) => ({ date: d.date, amount: d.amount || 0 }));
  const future = Math.max(0, (f.daysToClose || 1) - 1);
  const total = days.length + future;
  const share = total > 0 && f.limit > 0 ? f.limit / total : 0;
  const over = (d) => share > 0 && d.amount > share;
  // Unbroken: the days under the share in a row, ending today; and the longest such run this month.
  let run = 0;
  let best = 0;
  for (const d of days) { run = over(d) ? 0 : run + 1; best = Math.max(best, run); }
  return { days, future, total, share, over, run, best };
}

function kolamSvg(k, monthName, past = false) {
  const max = Math.max(1, ...k.days.map((d) => d.amount));
  const last = k.days.length - 1;
  let segs = '';
  for (let d = 0; d < last; d += 1) segs += `<path class="mx-ln mx-sg${!k.over(k.days[d]) && !k.over(k.days[d + 1]) ? '' : ' br'}" d="${kseg(d)}"/>`;
  let fut = '';
  for (let d = Math.max(0, last); d < k.total - 1; d += 1) fut += `<path class="mx-fut" d="${kseg(d)}"/>`;
  const dots = k.days.map((v, d) => { const [x, y] = kpos(d); return `<circle class="${k.over(v) ? 'mx-o' : 'mx-d'}" cx="${x}" cy="${y}" r="${(3.6 + (v.amount / max) * 7).toFixed(1)}"/>`; }).join('');
  const futDots = Array.from({ length: k.future }, (_, i) => { const [x, y] = kpos(last + 1 + i); return `<circle class="mx-fut2" cx="${x}" cy="${y}" r="5"/>`; }).join('');
  const rows = Math.ceil(k.total / 6);
  const h = rows * KP + 2;
  const [tx, ty] = last >= 0 ? kpos(last) : [0, 0];
  const overN = k.days.filter(k.over).length;
  const svg = `<svg viewBox="0 0 342 ${h}" role="img" aria-label="${escapeAttr(`${monthName}, a dot a day; days under the share are joined by a line${overN ? `, ${overN} over ${overN === 1 ? 'day breaks' : 'days break'} it` : ''}`)}"><g>${segs}</g><g>${fut}</g><g class="mx-dots">${dots}</g>${futDots}${last >= 0 && !past ? `<circle class="mx-today" cx="${tx}" cy="${ty}" r="12"/>` : ''}<circle class="mx-sel" cx="0" cy="0" r="15" opacity="0"/></svg>`;
  const buttons = k.days.map((v, d) => { const [x, y] = kpos(d); return `<button class="mx-kb" type="button" style="left:${((x / 342) * 100).toFixed(2)}%;top:${((y / h) * 100).toFixed(2)}%" aria-label="${escapeAttr(dayName(v.date))}" data-d="${d}"></button>`; }).join('');
  return `<div class="mx-kw" data-h="${h}">${svg}${buttons}</div>`;
}

const FUSE = 10;
function dueRows(f, today) {
  return comingUp(f).slice(0, 3).map((c) => {
    const days = daysFrom(today, c.due);
    const hot = c.late || days <= 3;
    const lit = Math.max(0, Math.min(FUSE, FUSE - days));
    const when = days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'due today' : `in ${days} ${days === 1 ? 'day' : 'days'}`;
    const d = at(c.due);
    // Two short lines (8.9.1, was three tall ones): the name and amount, then the date with its fuse and the button.
    return `<li><div class="mx-liw"><div class="mx-fr"><span class="mx-nm">${escapeHtml(c.label)}</span>${num(c.amount)}</div>
      <div class="mx-fl"><small class="mx-when${hot ? ' hot' : ''}">${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} · ${when}</small><span class="mx-fuse${hot ? ' hot' : ''}" aria-hidden="true">${Array.from({ length: FUSE }, (_, i) => `<i class="${i < lit ? 'l' : ''}"></i>`).join('')}</span><button class="mx-paid commitment-mark-paid" type="button" data-id="${escapeAttr(c.id)}" data-key="${escapeAttr(c.cycleKey)}">I paid it</button></div>
      <span class="mx-stamp" aria-hidden="true">Paid</span></div></li>`;
  }).join('');
}

/* Today's slip: what went out today, as History lists it (payments, not moves between your own accounts). */
function todayRows(transactions, accounts, today) {
  const names = new Map(accounts.map((a) => [a.id, a.label || a.name || '']));
  return transactions
    .filter((t) => t.date === today && t.direction === 'debit' && !t.isTransfer && t.amount > 0)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map((t) => ({ name: displayName(t.rawDescription), where: names.get(t.accountId) || '', amount: t.amount }));
}

/* opts.past: a finished month (Summary's month arrows): its figure as the month closed and its kolam, nothing about today. */
export function mixSummary(f, transactions, accounts, { past = false } = {}) {
  const today = isoLocal(new Date());
  const monthName = MONTHS[at(f.cycleKey || today).getMonth()];
  const over = f.free < 0;
  const label = past ? (over ? `${monthName} went over budget by` : `${monthName} ended with this left`) : over ? `Over budget in ${monthName}` : `Left to spend in ${monthName}`;
  const hero = `<div class="mx-hero${over ? ' is-over' : ''}"><small>${label}</small><b class="mx-hf mx-num" data-v="${Math.round(Math.abs(f.free) / 100)}">${rupees(f.free)}</b>${
    !past && !over && f.daysToClose > 0 ? `<span class="mx-hd">${num(f.perDay)} a day for the last ${f.daysToClose} ${f.daysToClose === 1 ? 'day' : 'days'}</span>` : `<span class="mx-hd">${num(Math.max(0, f.spentThisCycle || 0))} spent of ${num(f.limit || 0)}</span>`}</div>`;
  const k = kolamParts(past ? { ...f, daysToClose: 1 } : f);
  // Earlier / Later step through the months as Haven's arrows do: they press those arrows (hidden with Haven's hero), so the
  // months offered, the slide and the redraw are Haven's own.
  const mnav = `<span class="mx-mnav"><button type="button" class="mx-step" data-step="-1">‹ Earlier</button>${past ? '<button type="button" class="mx-step" data-step="1">Later ›</button>' : ''}</span>`;
  const kolam = `<h4 class="mx-sh"><span>${monthName} <small>a dot a day</small></span>${mnav}</h4>${k.days.length ? `${kolamSvg(k, monthName, past)}
    <p class="mx-strk"><span class="mx-num">${past ? k.best : k.run}</span><span>${past ? `${k.best === 1 ? 'day' : 'days'} unbroken at best` : `${k.run === 1 ? 'day' : 'days'} unbroken · best this month <b class="mx-num">${k.best}</b>`}</span></p>
    <p class="mx-rd" aria-live="polite"><span class="mx-key"><i class="kln"></i>under the day's share <i></i>over · tap a day</span></p>` : ''}`;
  // 8.9.1: the "Tap any day" box and the two-line key were one line of key until a day is tapped, then that day's line.
  if (past) return `<section class="mx-sum is-past" aria-label="${escapeAttr(monthName)}" data-share="${Math.round(k.share)}">${hero}${kolam}</section>`;
  const due = dueRows(f, today);
  const paid = (f.tracker || []).filter((t) => !t.setAside && !t.skipped && t.status === 'paid').length;
  // The count of bills paid sits in the heading's place for its note (8.9.1, was a line of its own under the list).
  const bills = `<h4 class="mx-sh">Due next <small class="mx-tally">Paid this month: <b class="mx-num">${paid}</b></small></h4>${due ? `<ul class="mx-fz">${due}</ul>` : '<p class="mx-none">Nothing left to pay this month.</p>'}`;
  const rows = todayRows(transactions, accounts, today);
  const shown = rows.slice(0, 5);
  const slip = `<h4 class="mx-sh">Today</h4><div class="mx-slot"></div><div class="mx-rw"><div class="mx-rc"><p class="mx-rt">${dayName(today)}</p>${
    shown.length ? `<ul>${shown.map((r) => `<li><span>${escapeHtml(r.name)}${r.where ? `<small>${escapeHtml(r.where)}</small>` : ''}</span>${num(r.amount)}</li>`).join('')}</ul>${rows.length > shown.length ? `<p class="mx-more">and ${rows.length - shown.length} more</p>` : ''}` : '<p class="mx-empty">Nothing paid out yet today.</p>'}
    <p class="mx-rtot"><span>Paid today</span>${num(rows.reduce((t, r) => t + r.amount, 0))}</p></div></div>`;
  return `<section class="mx-sum" aria-label="This month" data-share="${Math.round(k.share)}">${hero}${kolam}${bills}${slip}</section>`;
}

/* Taps and the arrival. The arrival plays once a session for a month and budget (as Haven's figure rolls once), so a redraw after
 * "I paid it" does not replay the whole month. Nothing starts hidden: if an animation never runs, the screen is complete. */
export function wireMixSummary(root, f, { past = false } = {}) {
  const sum = root.querySelector('.mx-sum');
  if (!sum) return;
  const k = kolamParts(past ? { ...f, daysToClose: 1 } : f);
  sum.querySelectorAll('.mx-step').forEach((b) => {
    const arrow = root.querySelector(b.dataset.step === '-1' ? '#sum-month-prev' : '#sum-month-next');
    b.disabled = !arrow || arrow.disabled;
    b.addEventListener('click', () => arrow?.click());
  });
  const kw = sum.querySelector('.mx-kw');
  const rd = sum.querySelector('.mx-rd');
  const sel = sum.querySelector('.mx-sel');
  if (kw && rd && sel) {
    kw.querySelectorAll('.mx-kb').forEach((b) => b.addEventListener('click', () => {
      const d = Number(b.dataset.d);
      const v = k.days[d];
      const [x, y] = kpos(d);
      sel.setAttribute('cx', x);
      sel.setAttribute('cy', y);
      sel.setAttribute('opacity', 1);
      const diff = v.amount - k.share;
      const isToday = !past && d === k.days.length - 1;
      // One line, in the key's place: the day and what went out, then how far from the day's share.
      rd.innerHTML = `<b>${escapeHtml(dayName(v.date))}${isToday ? ', today' : ''} · ${num(v.amount)}</b>${k.share > 0 ? (diff > 0 ? ` <span class="hot">${num(diff)} over</span>` : ` ${num(-diff)} under`) : ''}`;
      if (!still()) sel.animate([{ transform: 'scale(.4)' }, { transform: 'scale(1)' }], { duration: 300, easing: EASE });
    }));
  }
  // "I paid it": the stamp lands at once; the commitment-mark-paid handler on Summary saves it and draws the screen again.
  sum.querySelectorAll('.mx-paid').forEach((b) => b.addEventListener('click', () => {
    const li = b.closest('li');
    li.classList.add('done');
    if (!still()) li.querySelector('.mx-stamp').animate([{ transform: 'rotate(-6deg) scale(2)', opacity: 0 }, { transform: 'rotate(-6deg) scale(1)', opacity: 1 }], { duration: 320, easing: EASE });
  }));
  const playKey = `${f.cycleKey || ''}|${f.limit}`;
  let played = '';
  try { played = sessionStorage.getItem('kawach-mix-played') || ''; } catch { /* ignore */ }
  // A finished month never plays an arrival (as Haven's past months do not).
  if (past || still() || played === playKey) return;
  const io = new IntersectionObserver((es) => {
    if (!es.some((e) => e.isIntersecting)) return;
    io.disconnect();
    try { sessionStorage.setItem('kawach-mix-played', playKey); } catch { /* ignore */ }
    arrive(sum);
  });
  io.observe(sum);
}

const EASE = 'cubic-bezier(.16,1,.3,1)';
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.getAttribute('data-motion') === 'still';

/* The arrival, as the mockup plays it. Every element is drawn complete first; an animation only moves it from a visible start, and
 * the figure rolls over the final text already in place, so a stalled frame never leaves the screen blank or wrong. */
function arrive(sum) {
  const fig = sum.querySelector('.mx-hf');
  if (fig) {
    const end = Number(fig.dataset.v) || 0;
    const final = fig.textContent;
    const t0 = performance.now();
    const step = (t) => {
      const p = Math.min(1, (t - t0) / 900);
      fig.textContent = p >= 1 ? final : `₹${Math.round(end * (1 - Math.pow(1 - p, 3))).toLocaleString('en-IN')}`;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const STEP = 60;
  sum.querySelectorAll('.mx-dots circle').forEach((c, d) => {
    const delay = 300 + d * STEP;
    const dur = delay + 380;
    c.animate([{ transform: 'scale(.35)', offset: 0 }, { transform: 'scale(.35)', offset: delay / dur }, { transform: 'scale(1.3)', offset: (delay + 230) / dur }, { transform: 'scale(1)' }], { duration: dur });
  });
  sum.querySelectorAll('.mx-sg').forEach((p, d) => {
    if (p.classList.contains('br')) return;
    const L = p.getTotalLength();
    const delay = 360 + d * STEP;
    p.style.strokeDasharray = L;
    p.animate([{ strokeDashoffset: L, offset: 0 }, { strokeDashoffset: L, offset: delay / (delay + STEP + 40) }, { strokeDashoffset: 0 }], { duration: delay + STEP + 40 });
  });
  const n = sum.querySelectorAll('.mx-dots circle').length;
  sum.querySelector('.mx-today')?.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.4)', opacity: 0.3 }, { transform: 'scale(1)', opacity: 1 }], { delay: 400 + n * STEP, duration: 1400, iterations: 3, easing: 'ease-in-out' });
  sum.querySelectorAll('.mx-fz li').forEach((li, r) => li.querySelectorAll('.mx-fuse i.l').forEach((dot, i) => {
    const delay = 600 + r * 160 + i * 55;
    dot.animate([{ transform: 'scale(.3)', offset: 0 }, { transform: 'scale(.3)', offset: delay / (delay + 300) }, { transform: 'none' }], { duration: delay + 300 });
  }));
  sum.querySelector('.mx-rc')?.animate([{ transform: 'translateY(-60%)' }, { transform: 'none' }], { duration: 1000, easing: EASE });
}

/* ---------------------------------------------------------------- Accounts (mockup B) */
// The top of Accounts in Mix: the bank in one line, then the cards as a pile that fans open; each card shows its own cycle as a
// rail of days and turns over to show where its money went. Every figure is the one Haven's rows show (js/card-standing.js
// through accounts.js), never worked out again here. Haven's card rows stay in the page, hidden, so a card's bill, its facts
// and its buttons are one tap away ("Bill and details of ...").
const CARD_INKS = ['#2f4f8f', '#2e5e4b', '#b4472e', '#5b4a8a', '#7a5a1e', '#3d6f7a'];
const shortDay = (iso) => at(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const nextDay = (iso) => { const d = at(iso); d.setDate(d.getDate() + 1); return isoLocal(d); };
let pileOpen = false;
let shownCard = null;
const turned = new Set();

/* cards: [{ account, standing, bill }] in the order Haven lists them; spends: Map card id -> the card's spends since its cycle
   (or last statement) began, transfers left out by the caller; catName: Map category id -> name. */
export function mixAccounts(f, cards, spends, catName, today = isoLocal(new Date())) {
  const bank = f && f.bank != null ? f.bank : null;
  const after = f && f.bankAfterBills != null ? f.bankAfterBills : null;
  const bankLine = bank == null ? '' : `<div class="mx-bank"><span><b>In the bank</b>${after == null ? '' : after < 0 ? `<small class="hot">short by ${num(-after)} for bills still due</small>` : `<small>after bills still due: ${num(after)}</small>`}</span>${num(bank)}</div>`;
  if (!cards.length) return bankLine ? `<section class="mx-acc" aria-label="Your money">${bankLine}</section>` : '';
  // The cover adds up what Haven's rows show (owed now: bills not paid plus this cycle). A card with its cycle known shows this
  // cycle's spending with any bill as a pill beside it, which together are the same owed figure; one without shows owed now.
  let total = 0;
  const faces = cards.map(({ account, standing, bill }, i) => {
    const pos = standing && standing.positioned ? standing : null;
    const owedNow = standing ? standing.owed + (standing.unpaid || 0) : 0;
    const spent = pos ? standing.owed : owedNow;
    total += owedNow;
    const from = pos && pos.lastClose ? nextDay(pos.lastClose) : null;
    const to = pos ? pos.cycleClose : null;
    const len = from && to ? daysFrom(from, to) + 1 : 0;
    const t = len ? Math.min(len, Math.max(1, daysFrom(from, today) + 1)) : 0;
    const due = bill && !bill.paid && bill.amount > 0 ? bill : null;
    const name = account.label || 'Card';
    const word = pos ? 'this cycle' : 'owed now';
    // where it went: the spends by category, the three biggest
    const by = new Map();
    for (const s of spends.get(account.id) || []) { const k = catName.get(s.categoryId) || 'Not sorted yet'; by.set(k, (by.get(k) || 0) + s.amount); }
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const back = top.length
      ? top.map(([n, v]) => `<span class="mx-br"><span>${escapeHtml(n)}</span>${num(v)}<i><b style="--w:${Math.round((v / top[0][1]) * 100)}%"></b></i></span>`).join('')
      : `<span class="mx-brn">Nothing spent on it ${pos ? 'this cycle' : 'since its last statement'} yet.</span>`;
    return `<button type="button" class="mx-pc" style="--i:${i};--c:${CARD_INKS[i % CARD_INKS.length]}" data-id="${escapeAttr(account.id)}" aria-pressed="${turned.has(account.id)}" aria-label="${escapeAttr(name)}, ${escapeAttr(rupees(spent))} ${word}. Tap to turn it over"${pileOpen ? '' : ' inert'}><span class="mx-in"><span class="mx-f">
      <span class="mx-rowc"><span><b>${escapeHtml(name)}</b><small>${from ? `${shortDay(from)} to ${shortDay(to)}` : 'add a statement to set dates'}</small></span><span class="mx-v"><small>${word}</small>${num(spent)}</span></span>
      ${due ? `<span class="mx-pill">Bill ${rupees(due.amount)}${due.dueDate ? ` · due ${shortDay(due.dueDate)}` : ''}</span>` : ''}
      ${len ? `<span class="mx-rail" aria-hidden="true">${Array.from({ length: len }, (_, k) => `<i${k < t - 1 ? ' class="l"' : k === t - 1 ? ' class="t"' : ''}></i>`).join('')}</span><span class="mx-rl"><span>day ${t} of ${len}</span><span>statement ${shortDay(to)}</span></span>` : ''}</span>
      <span class="mx-b"><b>Where it went${pos ? ' this cycle' : ''}</b>${back}</span></span></button>`;
  });
  // the bill the pile's cover names: the soonest one still to pay
  const next = cards.map((c) => c.bill).filter((b) => b && !b.paid && b.amount > 0).sort((a, b) => ((a.dueDate || '9') < (b.dueDate || '9') ? -1 : 1))[0];
  const n = cards.length;
  const cover = `<button type="button" class="mx-cover" aria-label="${n} card${n === 1 ? '' : 's'}, ${escapeAttr(rupees(total))} owed now. Tap to fan them out"${pileOpen ? ' inert' : ''}><span><small>${n} card${n === 1 ? '' : 's'}, owed now</small>${num(total)}</span>${next ? `<span class="mx-chip">${next.dueDate ? `Bill due ${shortDay(next.dueDate)}` : 'Bill to pay'}${num(next.amount)}</span>` : ''}</button>`;
  return `<section class="mx-acc" aria-label="Your money">${bankLine}
    <div class="mx-pile${pileOpen ? ' open' : ''}" style="--n:${n}">${faces.join('')}${cover}</div>
    <div class="mx-pfoot"><button type="button" class="mx-stack"${pileOpen ? '' : ' hidden'}>Stack the cards</button><button type="button" class="mx-cdet" hidden></button></div>
    <p class="mx-ph">${pileOpen ? 'Tap a card to turn it over' : 'Tap the pile, then a card'}</p></section>`;
}

export function wireMixAccounts(root) {
  const acc = root.querySelector('.mx-acc');
  const pile = acc && acc.querySelector('.mx-pile');
  if (!pile) return;
  const cover = pile.querySelector('.mx-cover');
  const stack = acc.querySelector('.mx-stack');
  const det = acc.querySelector('.mx-cdet');
  const hint = acc.querySelector('.mx-ph');
  const faces = [...pile.querySelectorAll('.mx-pc')];
  // The last card turned over offers its Haven row (bill, facts, buttons), shown and opened under the pile.
  const showDetail = () => {
    const last = faces.filter((p) => p.getAttribute('aria-pressed') === 'true').pop();
    det.hidden = !last || !pile.classList.contains('open');
    if (last) { det.dataset.id = last.dataset.id; det.textContent = `Bill and details of ${last.querySelector('.mx-rowc b').textContent}`; }
  };
  const set = (open) => {
    pileOpen = open;
    pile.classList.toggle('open', open);
    stack.hidden = !open;
    hint.textContent = open ? 'Tap a card to turn it over' : 'Tap the pile, then a card';
    faces.forEach((p) => { p.inert = !open; if (!open) { p.setAttribute('aria-pressed', 'false'); turned.delete(p.dataset.id); } });
    cover.inert = open;
    showDetail();
    if (open && !still()) faces.forEach((p, k) => p.querySelectorAll('.mx-rail i.l, .mx-rail i.t').forEach((d, i) => d.animate([{ transform: 'scaleY(.1)', opacity: 0 }, { transform: 'none', opacity: 1 }], { delay: 450 + k * 200 + i * 22, duration: 260, easing: EASE })));
  };
  cover.addEventListener('click', () => set(true));
  stack.addEventListener('click', () => { set(false); cover.focus(); });
  faces.forEach((p) => p.addEventListener('click', () => {
    const on = p.getAttribute('aria-pressed') !== 'true';
    p.setAttribute('aria-pressed', String(on));
    if (on) turned.add(p.dataset.id); else turned.delete(p.dataset.id);
    showDetail();
  }));
  const reveal = (id) => {
    const row = root.querySelector(`.account-open[data-id="${CSS.escape(id)}"]`);
    const block = row && row.closest('.account-block');
    root.querySelectorAll('.account-block.mx-show').forEach((b) => { if (b !== block) b.classList.remove('mx-show'); });
    if (block) block.classList.add('mx-show');
    return { row, block };
  };
  det.addEventListener('click', () => {
    const { row, block } = reveal(det.dataset.id);
    if (!block) return;
    shownCard = det.dataset.id;
    if (row.getAttribute('aria-expanded') !== 'true') row.click();
    block.scrollIntoView({ block: 'start', behavior: still() ? 'auto' : 'smooth' });
  });
  // a redraw (a bill marked paid, an edit) keeps the card that was shown
  if (shownCard) reveal(shownCard);
  showDetail();
}

/* ---------------------------------------------------------------- Plan (mockup C) */
// The top of Plan in Mix: the month's plan as a flower, a petal per fixed cost (bigger cost, bigger petal; a set-aside fills as
// it is spent), and the same plan as a sum: income, less each cost, less what is saved, is what there is to spend. Tap a petal
// or a line to try the month without it: only trying, nothing is saved. Every figure is free-to-spend's own (f.tracker,
// f.monthlyIncome, f.businessExtra, f.keep, f.limit), so with nothing tried the sum ends on f.limit, Haven's budget.
const planTry = new Set();

// On a narrow phone the folded line wraps: its last two words and the arrow stay together, so neither the arrow nor one word is left alone on the second line.
function foldLabel(words) {
  const cut = words.lastIndexOf(' ', words.lastIndexOf(' ') - 1);
  return `${escapeHtml(words.slice(0, cut + 1))}<span class="mx-lnw">${escapeHtml(words.slice(cut + 1))}</span>`;
}

export function mixPlan(f, monthName) {
  if (!f || f.limit == null || !f.monthlyIncome) return '';
  const income = f.monthlyIncome + (f.businessExtra || 0);
  const rows = (f.tracker || []).filter((r) => r.amount > 0).map((r) => ({
    id: r.id,
    label: r.label,
    amount: r.amount,
    kind: r.setAside ? 'aside' : r.status === 'paid' ? 'paid' : 'due',
    used: r.setAside ? Math.max(0, Math.min(1, r.used / r.amount)) : 0,
  }));
  if (f.keep > 0) rows.push({ id: 'mx-saved', label: 'Saved each month', amount: f.keep, kind: 'saved', used: 0 });
  if (!rows.length) return '';
  // biggest first round the flower, so the petals step down in size as they go round
  rows.sort((a, b) => b.amount - a.amount);
  for (const id of [...planTry]) if (!rows.some((r) => r.id === id)) planTry.delete(id);
  const big = rows[0].amount;
  const n = rows.length;
  const r0 = 49;
  const petals = rows.map((r, i) => {
    const a = (i * 360) / n - 90;
    const L = 30 + (r.amount / big) * 68;
    // many costs: narrower petals so neighbours never cover each other
    const w = Math.max(5, Math.min(12 + (r.amount / big) * 12, n > 8 ? (Math.PI * r0 * 1.6) / n : 24));
    const d = `M${r0} 0C${r0 + L * 0.3} ${-w} ${r0 + L * 0.8} ${-w * 0.9} ${r0 + L} 0C${r0 + L * 0.8} ${w * 0.9} ${r0 + L * 0.3} ${w} ${r0} 0Z`;
    const on = !planTry.has(r.id);
    const shape = r.kind === 'aside'
      ? `<clipPath id="mxc-${i}"><rect x="${r0}" y="-30" width="${(L * r.used).toFixed(1)}" height="60"/></clipPath><path class="mx-ptb" d="${d}"/><path class="mx-ptu" d="${d}" clip-path="url(#mxc-${i})"/>`
      : `<path d="${d}"/>`;
    return `<g transform="translate(150 150) rotate(${a.toFixed(2)})"><g class="mx-pt ${r.kind}${on ? '' : ' off'}" tabindex="0" role="button" aria-pressed="${on}" aria-label="${escapeAttr(r.label)}, ${escapeAttr(rupees(r.amount))}. Tap to try the month without it" data-id="${escapeAttr(r.id)}">${shape}</g></g>`;
  }).join('');
  const toSpend = income - rows.filter((r) => !planTry.has(r.id)).reduce((s, r) => s + r.amount, 0);
  const lines = rows.map((r) => `<button class="mx-pl${planTry.has(r.id) ? ' off' : ''}" type="button" aria-pressed="${!planTry.has(r.id)}" data-id="${escapeAttr(r.id)}" data-amt="${r.amount}"><span>less ${escapeHtml(r.label)}</span><span class="mx-num">− ${escapeHtml(formatRupees(r.amount))}</span></button>`).join('');
  // The lines wait folded under one (owner, 5 Dec 2026: the costs are already listed under Plan's tabs, so the sum shows them
  // only on a tap); a petal tapped still tries its cost, and the folded line's figure moves with it.
  const costsN = rows.filter((r) => r.kind !== 'saved').length;
  const foldWord = `less ${costsN} fixed cost${costsN === 1 ? '' : 's'}${f.keep > 0 ? ' and saving' : ''}`;
  const kinds = new Set(rows.map((r) => r.kind));
  const key = [['paid', 'paid'], ['due', 'still to pay'], ['aside', 'set aside, used'], ['saved', 'saved']].filter(([k]) => kinds.has(k)).map(([k, w]) => `<span><i class="${k}"></i>${w}</span>`).join('');
  return `<section class="mx-plan" aria-label="${escapeAttr(monthName)}'s plan" data-income="${income}">
    <p class="mx-ttl">${escapeHtml(monthName)}'s plan<small>Tap a petal or a line: the month without it</small></p>
    <div class="mx-flw"><svg viewBox="0 0 300 300" role="group" aria-label="Plan: one petal per fixed cost">${petals}<circle class="mx-fc0" cx="150" cy="150" r="46"/><text class="mx-ftx" x="150" y="140" text-anchor="middle">To spend</text><text class="mx-ffig" x="150" y="164" text-anchor="middle">${escapeHtml(formatRupees(toSpend))}</text></svg></div>
    <p class="mx-rd mx-prd" aria-live="polite"><span class="mx-key">${key}</span></p>
    <div class="mx-sumx">
      <p class="mx-inc"><span>Income</span>${num(income)}</p>
      <details class="mx-lnd"><summary><span>${foldLabel(foldWord)}</span><span class="mx-num mx-lnt">− ${escapeHtml(formatRupees(income - toSpend))}</span></summary><div class="mx-lns">${lines}</div></details>
      <p class="mx-tot"><span>To spend</span>${num(toSpend)}</p>
      <p class="mx-tryn"${planTry.size ? '' : ' hidden'}><span>Only trying. Nothing saved.</span><button type="button">Put back</button></p>
    </div></section>`;
}

export function wireMixPlan(root) {
  const plan = root.querySelector('.mx-plan');
  if (!plan) return;
  const income = Number(plan.dataset.income);
  const rows = [...plan.querySelectorAll('.mx-pl')].map((b) => ({ id: b.dataset.id, amount: Number(b.dataset.amt), name: b.firstElementChild.textContent.replace(/^less /, '') }));
  const tot = plan.querySelector('.mx-tot .mx-num');
  const fig = plan.querySelector('.mx-ffig');
  const tryn = plan.querySelector('.mx-tryn');
  const rd = plan.querySelector('.mx-prd');
  const keyHtml = rd.innerHTML;
  const total = () => income - rows.filter((r) => !planTry.has(r.id)).reduce((s, r) => s + r.amount, 0);
  const lnt = plan.querySelector('.mx-lnt');
  const show = (v) => { tot.textContent = formatRupees(v); fig.textContent = formatRupees(v); lnt.textContent = `− ${formatRupees(income - v)}`; };
  const flip = (id) => {
    const back = planTry.has(id);
    if (back) planTry.delete(id); else planTry.add(id);
    plan.querySelectorAll(`[data-id="${CSS.escape(id)}"]`).forEach((x) => { x.setAttribute('aria-pressed', String(back)); x.classList.toggle('off', !back); });
    const t = total();
    show(t);
    tryn.hidden = planTry.size === 0;
    const name = escapeHtml((rows.find((x) => x.id === id) || {}).name || '');
    rd.innerHTML = back ? `<b>${name}</b> back in the plan` : `<b>Without ${name}</b> ${num(t)} to spend · only trying`;
  };
  plan.addEventListener('click', (e) => {
    const t = e.target.closest('.mx-pl, .mx-pt');
    if (t) { flip(t.dataset.id); return; }
    if (e.target.closest('.mx-tryn button')) {
      planTry.clear();
      plan.querySelectorAll('.mx-pl, .mx-pt').forEach((x) => { x.setAttribute('aria-pressed', 'true'); x.classList.remove('off'); });
      show(total());
      tryn.hidden = true;
      rd.innerHTML = keyHtml;
    }
  });
  plan.addEventListener('keydown', (e) => {
    const t = e.target.closest('.mx-pt');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); flip(t.dataset.id); }
  });
  // Arrival: the petals open one after another. Each starts at once and the later ones take longer, so none waits hidden for its turn.
  if (!still() && !planTry.size) {
    const ps = [...plan.querySelectorAll('.mx-pt path')];
    const step = Math.min(160, 1200 / Math.max(1, ps.length));
    ps.forEach((p, i) => p.animate([{ transform: 'scale(.15) rotate(-25deg)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 500 + i * step, easing: EASE }));
  }
}

/* ---------------------------------------------------------------- History (mockup D) */
// The top of History in Mix: each month ends as a rangoli, big days pushing its rim out; this month and the two before sit on a
// shelf to compare. The days and the day's share are kolamParts() of free-to-spend for that month, as Summary's dots, so a day
// "over" here is the same day Summary breaks the line on. The list of payments under it is History's own.
// The shelf is the three months ending at the month History shows (`now` is a day inside it).
export async function mixHistoryParts(now = new Date()) {
  const months = [];
  const thisMonth = isoLocal(new Date()).slice(0, 7);
  for (let back = 2; back >= 0; back -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const key = isoLocal(d).slice(0, 7);
    if (key > thisMonth) continue;
    // a past month as it stood on its last day (the way Summary's Earlier draws it); this month as it stands today
    const open = key === thisMonth;
    const f = open ? await computeFreeToSpend() : await computeFreeToSpend(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
    if (f && (f.spendByDay || []).length) months.push({ key, name: MONTHS[d.getMonth()], f, open });
  }
  return rangoliParts(months);
}

export function rangoliParts(months) {
  const ms = months.map((m) => {
    const k = kolamParts(m.f);
    const v = k.days.map((d) => d.amount);
    const N = v.length;
    // a kolam is smooth: each day's reach is the average of the five days around it
    const sm = v.map((_, i) => { let t = 0; let c = 0; for (let j = i - 2; j <= i + 2; j += 1) { const x = m.open ? j : (j + N) % N; if (x >= 0 && x < N) { t += v[x]; c += 1; } } return c ? t / c : 0; });
    return { ...m, k, v, sm, n: m.open ? k.total : N, sum: v.reduce((a, b) => a + b, 0), over: k.days.filter(k.over).length };
  });
  return { ms, max: Math.max(1, ...ms.flatMap((m) => m.sm)) };
}

function rangoliSvg(m, max, small) {
  const N = m.sm.length;
  if (!N) return '';
  const TAU = Math.PI * 2;
  const S = (t) => { if (m.open) t = Math.min(t, N - 1); const i = Math.floor(t); const f = t - i; const a = m.sm[i % N]; const b = m.sm[m.open ? Math.min(i + 1, N - 1) : (i + 1) % N]; return (a + (b - a) * f) / max; };
  const pt = (t, r) => { const a = (t / m.n) * TAU - Math.PI / 2; return [120 + r * Math.cos(a), 120 + r * Math.sin(a)]; };
  const R = (t) => { const v = S(t); return 44 + v * 44 + (5 + v * 15) * Math.cos(((8 * t) / m.n) * TAU); };
  const steps = (m.open ? N - 1 : m.n) * 8;
  let out = '';
  for (let s = 0; s <= steps; s += 1) { const t = s / 8; const [x, y] = pt(t, R(t)); out += `${s ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }
  let inn = '';
  for (let s = 0; s <= m.n * 8; s += 1) { const t = s / 8; const [x, y] = pt(t, 24 + 7 * Math.cos(((8 * t) / m.n) * TAU + Math.PI)); inn += `${s ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`; }
  const dots = small ? '' : m.k.days.map((d, i) => { const [x, y] = pt(i, R(i)); const o = m.k.over(d); return `<circle class="${o ? 'mx-o' : 'mx-d'}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${o ? 4.6 : 3.2}"/>`; }).join('');
  const pulli = [[-6, -6], [6, -6], [-6, 6], [6, 6]].map(([a, b]) => `<circle class="mx-d" cx="${120 + a}" cy="${120 + b}" r="${small ? 5 : 2.6}"/>`).join('');
  return `<path class="mx-rin" d="${inn}Z" stroke-width="${small ? 4 : 1.4}"/><path class="mx-rmp" d="${out}${m.open ? '' : 'Z'}" stroke-width="${small ? 8 : 2.8}"/><g class="mx-rdots">${dots}</g>${pulli}`;
}

const statLine = (m) => `${escapeHtml(m.open ? `${m.name} so far` : m.name)}: ${num(m.sum)} · ${m.over} day${m.over === 1 ? '' : 's'} over`;
// the shelf month that is History's month (`key`, YYYY-MM), or the newest
const shelfAt = (ms, key) => { const i = ms.findIndex((m) => m.key === key); return i >= 0 ? i : ms.length - 1; };

export function mixHistory({ ms, max }, key) {
  if (!ms.length) return '';
  const i = shelfAt(ms, key);
  const shelf = ms.length > 1 ? `<div class="mx-shelf" role="group" aria-label="Compare months">${ms.map((m, j) => `<button type="button" aria-pressed="${j === i}" data-i="${j}" aria-label="${escapeAttr(m.name)}"><svg viewBox="0 0 240 240" aria-hidden="true">${rangoliSvg(m, max, true)}</svg>${escapeHtml(m.name.slice(0, 3))}</button>`).join('')}</div>` : '';
  return `<section class="mx-hist" aria-label="Each month's pattern">
    <div class="mx-rgw"><svg class="mx-rbig" viewBox="0 0 240 240" role="img" aria-label="${escapeAttr(`${ms[i].name}: a ring of days, big days push it out`)}">${rangoliSvg(ms[i], max, false)}</svg></div>
    <p class="mx-kst">${statLine(ms[i])}</p>${shelf}</section>`;
}

// A shelf tap does not redraw the rangoli by itself: it asks History to move to that month (`onPick`), and History calls the
// section's `mixShow(key)` once it is there, so the rangoli, the ring and the list below never show two different months.
export function wireMixHistory(root, { ms, max }, key, onPick) {
  const sec = root.querySelector('.mx-hist');
  if (!sec || !ms.length) return;
  const big = sec.querySelector('.mx-rbig');
  let shown = -1;
  const draw = (i, animate) => {
    const m = ms[i];
    shown = i;
    big.innerHTML = rangoliSvg(m, max, false);
    big.setAttribute('aria-label', `${m.name}: a ring of days, big days push it out`);
    sec.querySelector('.mx-kst').innerHTML = statLine(m);
    sec.querySelectorAll('.mx-shelf button').forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
    if (!animate || still()) return;
    const p = big.querySelector('.mx-rmp');
    const L = p.getTotalLength();
    p.style.strokeDasharray = L;
    p.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: 1600, easing: EASE });
    const cs = [...big.querySelectorAll('.mx-rdots circle')];
    cs.forEach((c, d) => c.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: 200 + (d / cs.length) * 1600 }));
  };
  sec.querySelectorAll('.mx-shelf button').forEach((b) => b.addEventListener('click', () => {
    const i = Number(b.dataset.i);
    if (i !== shown) onPick(ms[i].key);
  }));
  // false: that month is not on this shelf, and History draws a new one
  sec.mixShow = (k) => { const i = ms.findIndex((m) => m.key === k); if (i < 0) return false; if (i !== shown) draw(i, true); return true; };
  draw(shelfAt(ms, key), true);
}
