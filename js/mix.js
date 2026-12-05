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
