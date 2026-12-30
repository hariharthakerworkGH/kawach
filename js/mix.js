/* Mix: the look (owner's picks on mockups/9.3-one-look, 5 Dec 2026). Until 9.0 it was a second look a phone unlocked with 7 taps on
 * the version in Settings; since 9.0 (the owner's A1 on page 9.16) it is everyone's, with no way back to Haven and no switch.
 *
 * How it is worn: <html data-skin="mix">, set before the first paint by index.html.
 * css/mix.css holds everything the look changes, every rule under that attribute, so Haven is not touched by a single pixel.
 * Its palette re-points the --lg-* tokens (css/v8.css), which every older token family follows (css/ledger.css).
 *
 * Summary (mockup A): the Left figure big in the figures' font, the month as a kolam (a dot a day, joined while a day stays under
 * its share, broken on a day over it), the bills still due as a row of dots counting down, and today's payments as a slip.
 * Every figure is one js/free-to-spend.js already worked out (f.free, f.perDay, f.limit, f.spendByDay, f.tracker); nothing is
 * worked out again here, only laid out.
 */

import { formatRupees, shortRupees } from './format.js';
import { escapeHtml, escapeAttr } from './ui.js';
import { isoLocal } from './frequency.js';
import { comingUp, keptItems, tideMood, tideSvg, topFigures } from './views/summary-looks.js';
import { asShown } from './renewal-moves.js';
import { displayName } from './views/transactions.js';
import { payWords } from './views/pay-window.js';
import { icon } from './icons.js';
import { computeFreeToSpend } from './free-to-spend.js';
import { againstLast } from './month-parts.js';
import { limitUse, daysToPay, usePct, useBand, payToReport, SAFE_USE } from './card-smarts.js';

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

/* A line that opens (9.6, the owner's U2 and S3): a <details>, so js/redraw.js keeps it open across a redraw ("I paid it"). */
export const dropLine = (cls, label, figure, body) => `<details class="mx-drop ${cls}"><summary><span>${label}</span><span class="mx-dfig">${figure}<i class="mx-ar" aria-hidden="true"></i></span></summary><div class="mx-dbody">${body}</div></details>`;

// One line each (9.6 U2, was two lines with a row of fuse dots and a wide button): the name over its date, the amount, a round Paid.
function dueRows(f, today) {
  return comingUp(f).map((c) => {
    const days = daysFrom(today, c.due);
    const hot = c.late || days <= 3;
    const when = days < 0 ? `${-days} ${days === -1 ? 'day' : 'days'} late` : days === 0 ? 'due today' : `in ${days} ${days === 1 ? 'day' : 'days'}`;
    return `<li><span class="mx-lnm">${escapeHtml(c.label)}<small class="${hot ? 'hot' : ''}">${shortDay(c.due)} · ${when}</small></span>${num(c.amount)}<button class="mx-paid commitment-mark-paid" type="button" data-id="${escapeAttr(c.id)}" data-key="${escapeAttr(c.cycleKey)}" aria-label="${escapeAttr(`I paid ${c.label}`)}">Paid</button></li>`;
  }).join('');
}

// This week, Monday to Sunday (9.6 S2): a dot a day as the month's dots draw it; a day before the month's first is left empty.
function weekDots(k, today) {
  const t = at(today);
  const mon = new Date(t);
  mon.setDate(t.getDate() - ((t.getDay() + 6) % 7));
  const byDate = new Map(k.days.map((d) => [d.date, d]));
  return `<div class="mx-week" role="img" aria-label="${escapeAttr(`This week: ${k.days.filter((d) => d.date <= today && d.date >= isoLocal(mon)).filter(k.over).length} days over the day's share`)}">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => {
    const d = new Date(mon);
    d.setDate(mon.getDate() + i);
    const iso = isoLocal(d);
    const v = byDate.get(iso);
    const cls = iso > today ? 'f' : !v ? 'x' : k.over(v) ? 'o' : '';
    return `<span><small>${w}</small><i class="${cls}${iso === today ? ' t' : ''}"></i></span>`;
  }).join('')}</div>`;
}

/* Today's slip: what went out today, as History lists it (payments, not moves between your own accounts). */
function todayRows(transactions, today) {
  return transactions
    .filter((t) => t.date === today && t.direction === 'debit' && !t.isTransfer && t.amount > 0)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/* One of them as a row (9.6, the owner's pick R1 on mockups/9.22-windows): the cost and the category it counts in, under its name, so a
 * wrong one is seen here and not only in History. A tap opens the small window that changes both (js/views/pay-window.js). */
function payRow(t, known) {
  const w = payWords(t, known);
  const part = (ico, words, cls = '') => `<em${cls ? ` class="${cls}"` : ''}>${icon(ico)}<i>${escapeHtml(words)}</i></em>`;
  const under = !w.fixed && !w.cost && !w.category
    ? part('tag', 'Choose cost and category', 'none')
    : `${part(w.fixed ? '' : 'bill',w.fixed || w.cost || 'No cost', w.cost ? 'co' : '')}${t.personId ? '' : part('tag', w.category || 'No category')}`;
  return `<button type="button" class="mx-pay" data-pay="${escapeAttr(t.id)}"><span class="mx-pn">${escapeHtml(displayName(t.rawDescription))}</span>${num(t.amount)}<span class="mx-tw">${under}</span></button>`;
}

/* known: { costs, categories, accounts, people }, what today's rows name (js/views/pay-window.js payWords).
 * opts.past: a finished month (Summary's month arrows): its figure as the month closed and its kolam, nothing about today. */
export function mixSummary(f, transactions, known, { past = false } = {}) {
  const today = isoLocal(new Date());
  const monthName = MONTHS[at(f.cycleKey || today).getMonth()];
  const over = f.free < 0;
  const label = past ? (over ? `${monthName} went over budget by` : `${monthName} ended with this left`) : over ? `Over budget in ${monthName}` : `Left to spend in ${monthName}`;
  const x = topFigures(f);
  const spentOf = `${num(x.spent)} spent of ${num(f.limit || 0)}`;
  // 9.10 (owner's picks on mockups/9.10-mix-compact, 6 Dec 2026): B, what is spent of the budget on a line of its own under the
  // day's amount (Haven's Spent and Budget); E, a finished month says under or over budget on the same line as its spending.
  const hd = !past && !over && f.daysToClose > 0
    ? `<span class="mx-hd">${num(f.perDay)} a day for the last ${f.daysToClose} ${f.daysToClose === 1 ? 'day' : 'days'}</span><span class="mx-hd mx-hd2">${spentOf}</span>`
    : `<span class="mx-hd">${spentOf}${past ? `<span class="mx-nw"> · ${over ? 'over' : 'under'} budget</span>` : ''}</span>`;
  // 9.10 C: Haven's shield, small, in the hero's top corner: the water at what is left of the budget, its colour the month's mood.
  // It only shows; it is not dragged, and the "today you kept" line is not drawn with it (owner: "don't add today you kept").
  let shield = '';
  if (!past) {
    const [mood, word] = tideMood(x, over);
    const lvl = x.limit > 0 ? Math.max(0, Math.min(1, x.left / x.limit)) : 0;
    shield = `<div class="mx-shd"><div class="tide" data-mood="${mood}" style="--lvl:${lvl.toFixed(3)}" role="img" aria-label="${escapeAttr(word)}">${tideSvg(lvl, 0)}</div></div>`;
  }
  // a figure in lakhs is drawn a size smaller, so it never runs under the shield at 320
  const long = !past && rupees(f.free).length > 8 ? ' mx-long' : '';
  const hero = `<div class="mx-hero${over ? ' is-over' : ''}${long}"><small>${label}</small><b class="mx-hf mx-num" data-v="${Math.round(Math.abs(f.free) / 100)}">${rupees(f.free)}</b>${hd}${shield}</div>`;
  const k = kolamParts(past ? { ...f, daysToClose: 1 } : f);
  // Earlier / Later step through the months as Haven's arrows do: they press those arrows (hidden with Haven's hero), so the
  // months offered, the slide and the redraw are Haven's own.
  const mnav = `<span class="mx-mnav"><button type="button" class="mx-step" data-step="-1">‹ Earlier</button>${past ? '<button type="button" class="mx-step" data-step="1">Later ›</button>' : ''}</span>`;
  const dots = k.days.length ? `${kolamSvg(k, monthName, past)}
    <p class="mx-rd" aria-live="polite"><span class="mx-key"><i class="kln"></i>under the day's share <i></i>over · tap a day</span></p>` : '';
  // 8.9.1: the "Tap any day" box and the two-line key were one line of key until a day is tapped, then that day's line.
  if (past) {
    const kolam = `<h4 class="mx-sh"><span>${monthName} <small>a dot a day</small></span>${mnav}</h4>${dots}${k.days.length ? `<p class="mx-strk"><span class="mx-num">${k.best}</span><span>${k.best === 1 ? 'day' : 'days'} unbroken at best</span></p>` : ''}`;
    return `<section class="mx-sum is-past" aria-label="${escapeAttr(monthName)}" data-share="${Math.round(k.share)}">${hero}${kolam}</section>`;
  }
  // 9.6 (owner's S2 with S3's drop-down): this week's seven dots and the run, then the month folded into one line that opens to its
  // dots as they were (and the way to earlier months). Was five rows of dots, most of them days still to come.
  const overN = k.days.filter(k.over).length;
  const week = k.days.length ? `<h4 class="mx-sh"><span>This week</span><small class="mx-run"><b class="mx-num">${k.run}</b> ${k.run === 1 ? 'day' : 'days'} unbroken</small></h4>${weekDots(k, today)}
    ${dropLine('mx-mon', `${monthName} · ${k.days.length - overN} ${k.days.length - overN === 1 ? 'day' : 'days'} under${overN ? `, ${overN} over` : ''}`, '', `<div class="mx-mtop"><small>a dot a day · best run <b class="mx-num">${k.best}</b></small>${mnav}</div>${dots}`)}` : `<h4 class="mx-sh"><span>${monthName}</span>${mnav}</h4>`;
  const due = comingUp(f);
  // 9.6 U2: what is still to pay is one line with its total that opens to the list (was a card of two-line rows).
  const bills = due.length ? dropLine('mx-due', `Due this month · ${due.length}`, num(due.reduce((t, c) => t + c.amount, 0)), `<ul class="mx-fz">${dueRows(f, today)}</ul>`) : '<p class="mx-none">Nothing left to pay this month.</p>';
  // 9.10 B: what is kept back, one line under the bills that opens to each set-aside with something left (Haven's Kept back list
  // and total, keptItems and asShown, so the two looks never say two things)
  const keptLeft = keptItems(f).left;
  const keptTotal = keptLeft.reduce((s, t) => s + t.left, 0);
  const kept = keptTotal > 0 ? dropLine('mx-kept', `Kept back · ${keptLeft.length}`, num(keptTotal), `<ul class="mx-fz">${keptLeft.map((line) => {
    const t = asShown(line, f.slices);
    return `<li><span class="mx-lnm">${escapeHtml(t.label)}<small>of ${rupees(t.amount)}</small></span><span class="mx-num">${rupees(t.left)} ${t.left < 0 ? 'over' : 'left'}</span></li>`;
  }).join('')}</ul>`) : '';
  const kolam = week;
  const rows = todayRows(transactions, today);
  // 9.12 M1 (owner's pick, 11 Dec 2026): "and n more" opens the rest in place under the first five and "Show fewer" closes them;
  // the Paid today total stays at the bottom (wireMixSummary)
  const slip = `<h4 class="mx-sh">Today</h4><div class="mx-slot"></div><div class="mx-rw"><div class="mx-rc"><p class="mx-rt">${dayName(today)}</p>${
    rows.length ? `<ul>${rows.map((r, i) => `<li${i >= 5 ? ' class="mx-x" hidden' : ''}>${payRow(r, known)}</li>`).join('')}</ul>${rows.length > 5 ? `<button type="button" class="mx-more" aria-expanded="false" data-n="${rows.length - 5}">and ${rows.length - 5} more</button>` : ''}` : '<p class="mx-empty">Nothing paid out yet today.</p>'}
    <p class="mx-rtot"><span>Paid today</span>${num(rows.reduce((t, r) => t + r.amount, 0))}</p></div></div>`;
  // 9.12 Y2: a morning with nothing paid yet shows yesterday, closed, with its total and its payments on a tap; it goes at the first
  // payment of the day
  const now = at(today);
  const yRows = rows.length ? [] : todayRows(transactions, isoLocal(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)));
  const yday = yRows.length ? dropLine('mx-yday', `Yesterday · ${yRows.length}`, num(yRows.reduce((t, r) => t + r.amount, 0)), `<ul class="mx-yl">${yRows.map((r) => `<li>${payRow(r, known)}</li>`).join('')}</ul>`) : '';
  return `<section class="mx-sum" aria-label="This month" data-share="${Math.round(k.share)}">${hero}${kolam}${bills}${kept}${slip}${yday}</section>`;
}

/* Taps and the arrival. The arrival plays once a session for a month and budget (as Haven's figure rolls once), so a redraw after
 * "I paid it" does not replay the whole month. Nothing starts hidden: if an animation never runs, the screen is complete. */
export function wireMixSummary(root, f, { past = false, onPay = () => {} } = {}) {
  const sum = root.querySelector('.mx-sum');
  if (!sum) return;
  sum.addEventListener('click', (e) => {
    const row = e.target.closest('.mx-pay');
    if (row) onPay(row.dataset.pay);
  });
  // 9.9 A: Haven's month chart (slide along it to read a day) opens inside the month's line, under its top row. It is Haven's own
  // chart moved, not drawn again, so its figures and its slide (js/haven-ui.js, wired on the whole screen) stay Haven's.
  const chart = !past && root.querySelector('.hv-rise .lg-chartbox');
  const mtop = sum.querySelector('.mx-mon .mx-mtop');
  if (chart && mtop) mtop.after(chart);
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
  // "Paid": the line greys at once; the commitment-mark-paid handler on Summary saves it and draws the screen again.
  sum.querySelectorAll('.mx-paid').forEach((b) => b.addEventListener('click', () => b.closest('li').classList.add('done')));
  // 9.12 M1: today's slip opens and closes in place
  const more = sum.querySelector('.mx-rc .mx-more');
  if (more) more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    sum.querySelectorAll('.mx-rc li.mx-x').forEach((li) => { li.hidden = !open; });
    more.setAttribute('aria-expanded', String(open));
    more.textContent = open ? 'Show fewer' : `and ${more.dataset.n} more`;
  });
  // 9.12 T2: To do sits right under Today (js/views/summary-looks.js syncTodo draws it as a short list in Mix)
  // (its whole block moves, so no empty block is left behind; Haven's hero is hidden by its own class in css/mix.css, not by place)
  const act = !past && root.querySelector('.lg-act');
  if (act) sum.after(act.closest('.hv-rise') || act);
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
// Shared with js/mix-money.js (Add's keypad and slip, the bank line, kept money, money coming back): one way of drawing them.
export { todayRows, dayName, num, rupees, still, EASE, MONTHS, at };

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
  sum.querySelectorAll('.mx-week i').forEach((dot, i) => {
    const delay = 300 + i * STEP;
    dot.animate([{ transform: 'scale(.35)', offset: 0 }, { transform: 'scale(.35)', offset: delay / (delay + 380) }, { transform: 'scale(1.3)', offset: (delay + 230) / (delay + 380) }, { transform: 'scale(1)' }], { duration: delay + 380 });
  });
  sum.querySelector('.mx-rc')?.animate([{ transform: 'translateY(-60%)' }, { transform: 'none' }], { duration: 1000, easing: EASE });
}

/* ---------------------------------------------------------------- Accounts (mockup B) */
// The top of Accounts in Mix (9.4, the owner's C2): the bank in one line, what all cards owe now with the next bill, then the cards
// as a small dark wallet: deep colours, only each card's top edge showing (name, ending, bill date, owed now). A tap spreads them.
// 9.5's B and D (owner, 6 Dec 2026): a tap on a card rings it and ONE panel under the wallet shows its bill (Haven's own block for
// that card, moved in: bill, facts, buttons); the same card again, or Close, takes the ring off and folds the panel; another card
// swaps what the panel shows. The phone's back closes the card, then stacks the wallet, then leaves. A new visit starts stacked
// with nothing picked, the page moves only as far as the panel needs, and the Cards group of the list below is not drawn (the
// wallet is where cards are). 8.11 rang a card for good, opened it far below and jumped there. Every figure is the one Haven's
// rows show (js/card-standing.js through accounts.js), never worked out again here.
const CARD_INKS = ['#2b3a67', '#24584a', '#5a2d45', '#5b4321', '#3b3f72', '#2d5560'];
const shortDay = (iso) => at(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
// a card's top edge every 38 px closed (56 when an edge has a second line: days, a bill, a used line), the whole card (70) and a gap open
const WAL_SHUT = 38;
const WAL_TALL = 56;
const WAL_OPEN = 76;
// "bill in 18 days" read as a bill still to be made (30 Dec 2026); it is how long is left to pay the one there is
const billWords = (d) => (d < 0 ? 'overdue' : d === 0 ? 'due today' : d === 1 ? 'due tomorrow' : `due in ${d} days`);
let walletOpen = false;
let shownCard = null;
// the screen the wallet was last drawn in: app.js builds a new one for each visit, a redraw (a bill marked paid, an edit) reuses it
let walletRoot = null;
const walletTap = (open) => (open ? `<span>${shownCard ? 'Tap the card again to fold it' : 'Tap a card for its bill'}</span> · <button type="button" class="mx-wstk">Stack</button>` : 'Tap to spread');

/* cards: [{ account, standing, bill, day }] in the order Haven lists them (day: the statement day, account-metrics statementDay);
 * root: the screen it goes in.
 * 9.7 C3 + D3 (owner's picks, 6 Dec 2026): each edge says how many days a spend made today gets before it is paid (the next
 * statement's due day, card-smarts daysToPay) and the wallet goes most days first; the card with the most days that is not over 30%
 * used says "use today" (9.8 U1; 70% before); the bill's date becomes how many days are left to pay it, on the same line under
 * the name; a hairline shows how much of the limit is used (the edge's own figure against the typed limit) in the colour of its
 * band (9.8 U1: green to 10%, plain to 30%, yellow to 50%, red above), and above 30% the edge says "41% used"; from 5 days
 * before its statement such a card also says what to pay by the day before (9.8 P1, payToReport). A card with no statement
 * read yet, or no limit typed, shows only what is known, and keeps its place after the cards that have days. */
export function mixAccounts(f, cards, today = isoLocal(new Date()), root = null) {
  if (root !== walletRoot) { walletRoot = root; walletOpen = false; shownCard = null; }
  const bank = f && f.bank != null ? f.bank : null;
  const after = f && f.bankAfterBills != null ? f.bankAfterBills : null;
  const bankLine = bank == null ? '' : `<div class="mx-bank"><span><b>In the bank</b>${after == null ? '' : after < 0 ? `<small class="hot">short by ${num(-after)} for bills still due</small>` : `<small>after bills still due: ${num(after)}</small>`}</span>${num(bank)}</div>`;
  // the tiles' places (9.6 A3): filled by wireMixAccounts from Haven's own rows, so every figure is the one the list shows
  const tiles = ['money', 'loan'].map((g) => `<div class="mx-tg" data-g="${g}" hidden><h4 class="mx-sh">${g === 'money' ? 'Money' : 'Loans'}</h4><div class="mx-tiles"></div>${panelHtml(g)}</div>`).join('');
  if (!cards.length) return `<section class="mx-acc" aria-label="Your money">${bankLine}${tiles}</section>`;
  // owed now, as Haven's row says it: bills not paid plus this cycle
  const rows = cards.map((c, i) => {
    const owed = c.standing ? c.standing.owed + (c.standing.unpaid || 0) : 0;
    const use = limitUse(c.account.creditLimit, owed);
    const due = c.bill && !c.bill.paid && c.bill.amount > 0 && c.bill.dueDate ? c.bill : null;
    const pct = use ? usePct(c.account.creditLimit, owed) : null;
    return { ...c, ink: CARD_INKS[i % CARD_INKS.length], owed, due, billIn: due ? daysFrom(today, due.dueDate) : null,
      pct, band: useBand(pct), pay: payToReport(c.account.creditLimit, owed, c.day, today),
      free: daysToPay(c.day, c.account.statementPeriodEnd, c.account.statementDueDate, today) };
  });
  rows.sort((a, b) => (b.free ?? -1) - (a.free ?? -1)); // most days first; cards with none keep Haven's order, last
  const known = rows.filter((r) => r.free != null);
  // 9.8 U1: "use today" only goes to a card at or under 30% used (it was 70%), so the day's spending never pushes one past it
  const best = known.length > 1 ? known.find((r) => r.pct == null || r.pct <= SAFE_USE) : null;
  const tall = rows.some((r) => r.free != null || r.due || r.pct != null);
  const total = rows.reduce((t, r) => t + r.owed, 0);
  const faces = rows.map((r, i) => {
    const { account, owed, due, billIn, pct, band, pay, free } = r;
    const name = account.label || 'Card';
    // 9.6 F1: a name that already ends in the card's number ("UPI 1234") does not repeat it as "•• 1234"
    const end = account.last4 && !new RegExp(`${String(account.last4).replace(/\D/g, '')}\\s*$`).test(name) ? account.last4 : '';
    // 9.8 U1 + P1: above 30% the edge says the share in its band's colour, and from 5 days before the statement what to pay. One
    // edge cannot hold them all at 320 (days, bill, share and pay tag), so the pay tag stands in for the share (both say the card
    // is above 30%, the line keeps its colour, a screen reader hears both), and with a bill due as well the days give way.
    const pills = (free != null && !(pay && due) ? `<span class="mx-wp${r === best ? ' use' : ''}">${free} ${free === 1 ? 'day' : 'days'}${r === best ? ' · use today' : ''}</span>` : '')
      + (due ? `<span class="mx-wp${billIn <= 5 ? ' hot' : ''}">${billWords(billIn)}</span>` : '')
      + (pct > SAFE_USE && !pay ? `<span class="mx-wp b${band}">${pct}% used</span>` : '')
      + (pay ? `<span class="mx-wp pay">pay ${rupees(pay.amount)} by ${shortDay(pay.by)}</span>` : '');
    const said = `${name}, ${rupees(owed)} owed now${free != null ? `, a spend today is paid in ${free} days${r === best ? ', the one to use today' : ''}` : ''}`
      + `${due ? `, bill ${billWords(billIn)} (${shortDay(due.dueDate)})` : ''}${pct != null ? `, ${pct}% of its limit used${pct > SAFE_USE ? ', lenders like under 30%' : ''}` : ''}`
      + `${pay ? `. Pay ${rupees(pay.amount)} by ${shortDay(pay.by)} and its statement on ${shortDay(pay.statement)} shows ${pay.after}% used` : ''}. Tap for its bill and details`;
    return `<button type="button" class="mx-wc" data-g="card" style="--c:${r.ink};top:${i * (walletOpen ? WAL_OPEN : tall ? WAL_TALL : WAL_SHUT)}px" data-id="${escapeAttr(account.id)}" aria-label="${escapeAttr(said)}"${walletOpen ? '' : ' inert'}><span class="mx-wnm">${escapeHtml(name)}</span>${num(owed)}`
      + `${end || pills ? `<span class="mx-wtg">${end ? `<span class="mx-we">•• ${escapeHtml(end)}</span>` : ''}${pills}</span>` : ''}`
      + `${pct != null ? `<span class="mx-wub b${band}" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></span>` : ''}</button>`;
  });
  // the bill the line names: the soonest one still to pay
  const next = cards.map((c) => c.bill).filter((b) => b && !b.paid && b.amount > 0 && b.dueDate).sort((a, b) => (a.dueDate < b.dueDate ? -1 : 1))[0];
  const n = cards.length;
  return `<section class="mx-acc" aria-label="Your money">${bankLine}
    <div class="mx-ctot"><span><small>${n} card${n === 1 ? ' owes' : 's owe'} now</small>${num(total)}</span>${next ? `<span class="mx-cchip hot">Due ${shortDay(next.dueDate)} · ${rupees(next.amount)}</span>` : ''}</div>
    <div class="mx-wal${walletOpen ? ' open' : ''}${tall ? ' tall' : ''}" style="--n:${n}">${faces.join('')}<button type="button" class="mx-wopen" aria-label="Your ${n} card${n === 1 ? '' : 's'}. Tap to spread them"${walletOpen ? ' hidden' : ''}></button></div>
    ${panelHtml('card')}
    <p class="mx-wtap">${walletTap(walletOpen)}</p>${tiles}</section>`;
}
// One panel under each kind (cards, money, loans): the tapped account's own Haven block is moved into it.
const panelHtml = (g) => `<div class="mx-pf" data-g="${g}" inert><div><div class="mx-panel"><div class="mx-ph"><span class="mx-phn"></span><button type="button" class="mx-pcl">Close</button></div><div class="lg-acclist mx-pbody"></div></div></div></div>`;
const TILE_INKS = { bank: '#2d5560', savings: '#3b3f72', cash: '#6a4a1c', pf: '#44474f' };
const LOAN_INKS = ['#5e2b2b', '#3c4a2a', '#4a3560'];

/* 9.6 A3: bank, savings, cash and PF as small cards two to a row, loans as wide ones with how much is paid back, built from the
 * rows Haven drew (name, figure, the paid-back edge), so the tile and the list can never say two things. Their groups in the list
 * are then not drawn (as the Cards group), except while one of them is being edited or the list rearranged. */
function buildTiles(acc, root) {
  const list = root.querySelector('.lg-acclist:not(.mx-pbody)');
  if (!list || list.querySelector('.account-row--move')) return;
  const by = { money: [], loan: [] };
  for (const sec of list.querySelectorAll('.account-group-sec:not(.people-sec):not(.mx-cgrp)')) {
    const title = sec.querySelector('.account-group-label > span:first-child')?.textContent.trim();
    if (title === 'Cards') continue;
    const g = title === 'Loans' ? 'loan' : 'money';
    for (const el of sec.querySelectorAll('.account-block, form.account-form[data-id]')) {
      const row = el.querySelector('.account-row[data-id]');
      const id = row?.dataset.id || el.dataset.id;
      if (!id) continue;
      const type = row ? ([...row.classList].find((c) => /^account-row--(bank|savings|cash|pf|loan)$/.test(c)) || 'account-row--bank').slice(13) : g === 'loan' ? 'loan' : 'bank';
      const name = row?.querySelector('.k-row__title')?.textContent.trim() || el.querySelector('input[type="text"]')?.value || 'Account';
      const fig = row?.querySelector('.account-balance')?.textContent.trim() || '';
      const paid = row?.querySelector('.lg-edge i')?.style.width || '';
      by[g].push({ id, type, name, fig, paid });
    }
    sec.classList.add('mx-cgrp');
  }
  // whatever kind of account is still to be shown in the list (the filter is not drawn in Mix): every group, as "All" shows them
  list.querySelectorAll('.account-group-sec[hidden]').forEach((s) => { s.hidden = false; });
  root.querySelectorAll('.people-sec[hidden]').forEach((s) => { s.hidden = false; });
  for (const g of ['money', 'loan']) {
    const box = acc.querySelector(`.mx-tg[data-g="${g}"]`);
    if (!box || !by[g].length) continue;
    box.querySelector('.mx-tiles').innerHTML = by[g].map((t, i) => {
      const ink = g === 'loan' ? LOAN_INKS[i % LOAN_INKS.length] : TILE_INKS[t.type] || TILE_INKS.bank;
      // cash's figure is what went out this month (Haven's row says so), not what is in the pocket
      const note = t.type === 'cash' ? '<small>spent this month</small>' : '';
      return `<button type="button" class="mx-tile${g === 'loan' ? ' wide' : ''}" data-g="${g}" data-id="${escapeAttr(t.id)}" style="--c:${ink}" aria-expanded="false" aria-label="${escapeAttr(`${t.name}${t.fig ? `, ${t.fig}` : ''}${t.type === 'cash' ? ' spent this month' : ''}. Tap for its details`)}"><span class="mx-tnm">${escapeHtml(t.name)}</span>${note}<span class="mx-num">${escapeHtml(t.fig || '·')}</span>${g === 'loan' && t.paid ? `<span class="mx-tbar" aria-hidden="true"><i style="width:${escapeAttr(t.paid)}"></i></span>` : ''}</button>`;
    }).join('');
    box.hidden = false;
  }
}

export function wireMixAccounts(root, f = null) {
  const acc = root.querySelector('.mx-acc');
  if (!acc) return;
  // 9.10 G: what you hold and what you owe in one line at the top (Haven's own two figures, its #hv-hold, in lakhs as Haven says them)
  const holdBox = root.querySelector('#hv-hold');
  if (holdBox && !acc.querySelector('.mx-hold')) {
    acc.insertAdjacentHTML('afterbegin', `<div class="mx-hold"><span>You hold <b class="mx-num">${shortRupees(Number(holdBox.dataset.hold) || 0)}</b></span><span>You owe <b class="mx-num owe">${shortRupees(Number(holdBox.dataset.owe) || 0)}</b></span></div>`);
  }
  // 9.12 W2: work costs still owed to you, one line under what you hold and owe, only while something is owed; it opens Work costs.
  const owed = (f && f.reimbursable && f.reimbursable.items) || [];
  const hold = acc.querySelector('.mx-hold');
  if (owed.length && hold && !acc.querySelector('.mx-wowed')) {
    hold.insertAdjacentHTML('afterend', `<button type="button" class="mx-wowed"><span>Work costs owed to you · ${owed.length}</span><span><b class="mx-num">${formatRupees(owed.reduce((t, u) => t + u.amount, 0))}</b><i class="mx-wchev" aria-hidden="true"></i></span></button>`);
    acc.querySelector('.mx-wowed').addEventListener('click', (e) => e.currentTarget.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'workreport' } })));
  }
  // 9.6 F4: Add account, Import and the order in one quiet row under the accounts (Haven draws two big buttons and a row of its own);
  // the order, its arrow and Reorder move as one piece, so the arrow never wraps away from its order
  const btns = root.querySelector('.lg-accbtns');
  const quiet = root.querySelector('.lg-accquiet');
  if (btns && quiet && !btns.classList.contains('mx-accrow')) { btns.classList.add('mx-accrow'); btns.append(quiet); }
  buildTiles(acc, root);
  const wal = acc.querySelector('.mx-wal');
  const faces = [...acc.querySelectorAll('.mx-wc, .mx-tile')];
  if (!faces.length) return;
  const opener = wal?.querySelector('.mx-wopen');
  const tap = acc.querySelector('.mx-wtap');
  const panels = [...acc.querySelectorAll('.mx-pf')];
  // an account's block in the list, or its form while Edit is open (the form takes the block's place), so Edit opens in the panel too
  const blockOf = (id) => root.querySelector(`.lg-acclist .account-row[data-id="${CSS.escape(id)}"]`)?.closest('.account-block')
    || root.querySelector(`.lg-acclist form.account-form[data-id="${CSS.escape(id)}"]`);
  // the list's Cards group is not drawn in Mix (css/mix.css), except while a card in it is being edited or rearranged
  faces.forEach((c) => { if (c.dataset.g === 'card') blockOf(c.dataset.id)?.closest('.account-group-sec')?.classList.add('mx-cgrp'); });
  // an account's block goes back to its place in the list, shut, once the panel no longer shows it
  const putBack = (b) => {
    b.classList.remove('is-open');
    b.querySelector('.account-row')?.setAttribute('aria-expanded', 'false');
    if (b._mxHome?.parentNode) b._mxHome.replaceWith(b);
  };
  const settle = new Map();
  const faceOf = (id) => faces.find((c) => c.dataset.id === id);
  const paint = () => {
    let block = shownCard && blockOf(shownCard);
    if (shownCard && (!block || !faceOf(shownCard))) { shownCard = null; block = null; } // gone (deleted, or in another lane)
    const g = shownCard && faceOf(shownCard).dataset.g;
    if (wal) {
      wal.classList.toggle('open', walletOpen);
      faces.filter((c) => c.dataset.g === 'card').forEach((c, i) => {
        c.style.top = `${i * (walletOpen ? WAL_OPEN : wal.classList.contains('tall') ? WAL_TALL : WAL_SHUT)}px`;
        c.inert = !walletOpen;
      });
      opener.hidden = walletOpen;
      tap.innerHTML = walletTap(walletOpen);
    }
    faces.forEach((c) => {
      const on = c.dataset.id === shownCard;
      c.classList.toggle('on', on);
      c.setAttribute('aria-expanded', String(on));
    });
    for (const pf of panels) {
      const pin = pf.querySelector('.mx-pbody');
      const here = !!block && pf.dataset.g === g;
      clearTimeout(settle.get(pf));
      if (here) {
        [...pin.children].forEach((b) => { if (b !== block) putBack(b); });
        if (block.parentNode !== pin) {
          const mark = document.createComment('mix wallet');
          block.before(mark);
          block._mxHome = mark;
          pin.append(block);
        }
        block.classList.add('is-open');
        block.querySelector('.account-row')?.setAttribute('aria-expanded', 'true');
        const face = faceOf(shownCard);
        // the ending stays in one piece ("•• 5678" never splits at 320)
        const end = face?.querySelector('.mx-we')?.textContent;
        pf.querySelector('.mx-phn').innerHTML = `${escapeHtml(face?.querySelector('.mx-wnm, .mx-tnm')?.textContent || '')}${end ? ` <span class="mx-phe">${escapeHtml(end)}</span>` : ''}`;
      } else if (pin.children.length) {
        // folding: what it showed stays in the panel while it shrinks, then goes back
        settle.set(pf, setTimeout(() => { if (!pf.classList.contains('show')) [...pin.children].forEach(putBack); }, still() ? 0 : 460));
      }
      pf.classList.toggle('show', here);
      pf.inert = !here;
    }
  };
  // only as far as the panel needs: its foot above the tab bar, never its top under the header
  const bring = () => {
    const pf = panels.find((x) => x.classList.contains('show'));
    if (!pf) return;
    const top = pf.getBoundingClientRect().top + 10;
    const foot = top + pf.querySelector('.mx-panel').offsetHeight;
    const head = document.querySelector('.app-header')?.getBoundingClientRect().bottom || 0;
    const floor = document.getElementById('tabs')?.getBoundingClientRect().top || window.innerHeight;
    const dy = Math.min(foot - (floor - 12), top - head - 12);
    if (dy > 0) window.scrollBy({ top: dy, behavior: still() ? 'auto' : 'smooth' });
  };
  const show = (id) => { shownCard = id; paint(); if (shownCard) bring(); };
  opener?.addEventListener('click', () => { walletOpen = true; paint(); });
  tap?.addEventListener('click', (e) => {
    if (!e.target.closest('.mx-wstk')) return;
    walletOpen = false;
    if (faceOf(shownCard)?.dataset.g === 'card') shownCard = null;
    paint();
    opener.focus();
  });
  faces.forEach((c) => c.addEventListener('click', () => show(shownCard === c.dataset.id ? null : c.dataset.id)));
  acc.querySelectorAll('.mx-pcl').forEach((b) => b.addEventListener('click', () => {
    const face = faceOf(shownCard);
    show(null);
    face?.focus();
  }));
  // the phone's back (accounts.js onBack): the open account first, then the spread wallet
  acc._mxBack = () => {
    if (shownCard) { show(null); return true; }
    if (walletOpen) { walletOpen = false; paint(); return true; }
    return false;
  };
  // a redraw (a bill marked paid, an edit) keeps the card that was shown, without moving the page
  paint();
}

export function mixAccountsBack() {
  const acc = walletRoot?.isConnected && walletRoot.querySelector('.mx-acc');
  return !!(acc && acc._mxBack && acc._mxBack());
}

/* ---------------------------------------------------------------- Plan (mockup C, then 9.4's P2 and P3) */
// The top of Plan in Mix: what comes in, the fixed costs grouped into at most six kinds, and what is left to spend, drawn two
// ways with a switch the phone keeps (owner, 5 Dec 2026: "both, with a switch"): one bar for the income cut into the kinds with
// the striped end to spend (P2), or the flower with a petal per kind, named, the centre saying what is left (P3). Tap a piece, a
// name or a petal to list its costs. 8.10 drew a petal per cost, 23 slivers with no names ("the flower is confusing"), and let a
// tap try the month without a cost; that is gone (Plan's own list below is where costs change). Every figure is
// free-to-spend's own (f.tracker, f.monthlyIncome, f.businessExtra, f.keep, f.limit): the kinds and what is left add up to the
// income, and what is left is f.limit, Haven's budget (mixscreens.mjs checks both).

// Which drawing each screen shows, kept on this phone: { plan: 'bar' | 'flower', history: 'where' | 'days' | 'cal', historyShut: true
// when History's picture is folded away }.
const VIEWS = 'kawach-mix-views';
function viewOf(screen, first) {
  try { return JSON.parse(localStorage.getItem(VIEWS) || '{}')[screen] || first; } catch { return first; }
}
function keepView(screen, v) {
  try { const o = JSON.parse(localStorage.getItem(VIEWS) || '{}'); o[screen] = v; localStorage.setItem(VIEWS, JSON.stringify(o)); } catch { /* private mode: the choice lasts this page */ }
}
const switchHtml = (views, on) => `<span class="mx-vsw" role="group" aria-label="Show as">${views.map(([k, w]) => `<button type="button" data-v="${k}" aria-pressed="${k === on}">${w}</button>`).join('')}</span>`;
function wireSwitch(sec, screen) {
  sec.querySelectorAll('.mx-vsw button').forEach((b) => b.addEventListener('click', () => {
    keepView(screen, b.dataset.v);
    sec.querySelectorAll('.mx-vsw button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    sec.querySelectorAll('[data-view]').forEach((p) => { p.hidden = p.dataset.view !== b.dataset.v; });
  }));
}

// The kinds: a set-aside is "Set aside", a loan's EMI "Loans", what is saved each month "Saving", any other cost its category's
// name (kindOf: commitment id -> category name, from Plan). More than six: the five biggest and "Other". Colours by name where the
// mockup gave one, the rest in turn.
const KIND_INK = { Loans: 2, 'Set aside': 5, Saving: 4, Home: 1, Insurance: 3, Apps: 6 };
// A cost with no category and no policy: its kind from the words of its name, the ones Indian homes use for these (js/calendar.js
// COMMON_COSTS among them). Only where it is drawn depends on this; a tap lists the costs by name, so a wrong guess shows itself.
const KIND_WORDS = [
  ['Saving', /\b(sip|savings?|mutual fund|recurring deposit|rd|ppf|nps|chit)\b/i],
  ['Insurance', /\b(insurance|lic|premium|policy|cover)\b/i],
  ['Home', /\b(rent|maintenance|society|electricity|power|water|gas|cylinder|lpg|internet|broadband|wi-?fi|fibre|phone|mobile|recharge|dth|cable|maid|cook|help|milk|newspaper|property tax)\b/i],
  ['Apps', /\b(netflix|prime|hotstar|spotify|youtube|apple|icloud|google one|subscriptions?|app|ott|cloud)\b/i],
  ['Education', /\b(school|tuition|fees|college|coaching|classes)\b/i],
];
const kindFromName = (label) => (KIND_WORDS.find(([, rx]) => rx.test(label || '')) || ['Other'])[0];
export function planGroups(f, kindOf = new Map()) {
  const by = new Map();
  // `shown` is the line's figure as every other screen names it: a renewal's month is its whole-rupee slice (renewal-moves.js
  // shownSlices, owner's pick 4 Dec 2026), so five premiums read Rs 250, not Rs 251, and add up to the total above them. The sums stay real.
  const add = (k, label, amount, aside, shown = amount) => {
    if (!by.has(k)) by.set(k, { k, costs: [], sum: 0 });
    const g = by.get(k);
    g.costs.push({ label, amount: shown, aside });
    g.sum += amount;
  };
  // a cost skipped this month is listed by free-to-spend so it can be brought back, but it is not in the budget, so not here
  for (const r of f.tracker || []) {
    if (!(r.amount > 0) || r.skipped || r.status === 'skipped') continue;
    add(r.setAside ? 'Set aside' : r.kind === 'loan' ? 'Loans' : kindOf.get(r.id) || kindFromName(r.label), r.label, r.amount, r.setAside, asShown(r, f.slices).amount);
  }
  if (f.keep > 0) add('Saving', 'Saved each month', f.keep, false);
  const named = [...by.values()].filter((g) => g.k !== 'Other').sort((a, b) => b.sum - a.sum);
  let other = by.get('Other') || null;
  let gs = named;
  if (named.length + (other ? 1 : 0) > 6) {
    gs = named.slice(0, 5);
    const rest = named.slice(5);
    other = { k: 'Other', costs: [...(other ? other.costs : []), ...rest.flatMap((g) => g.costs)], sum: (other ? other.sum : 0) + rest.reduce((s, g) => s + g.sum, 0) };
  }
  if (other) gs = [...gs, other];
  const used = new Set(gs.map((g) => KIND_INK[g.k]).filter(Boolean));
  const pool = [1, 3, 6, 2, 4, 5].filter((n) => !used.has(n));
  for (const g of gs) { g.costs.sort((a, b) => b.amount - a.amount); g.ink = `var(--mx-g${KIND_INK[g.k] || pool.shift() || 6})`; }
  return gs;
}

export function mixPlan(f, monthName, kindOf) {
  if (!f || f.limit == null || !f.monthlyIncome) return '';
  const income = f.monthlyIncome + (f.businessExtra || 0);
  const gs = planGroups(f, kindOf);
  if (!gs.length) return '';
  const left = income - gs.reduce((s, g) => s + g.sum, 0);
  const nCost = gs.reduce((s, g) => s + g.costs.length, 0);
  const perDay = kolamParts(f).share;
  const view = viewOf('plan', 'bar');
  const costList = (g, i, head) => `<ul data-g="${i}" hidden>${head ? `<li><b>${escapeHtml(g.k)}</b>${num(g.sum)}</li>` : ''}${g.costs.map((c) => `<li><span>${escapeHtml(c.label)}${c.aside ? '<small>set aside</small>' : ''}</span>${num(c.amount)}</li>`).join('')}</ul>`;
  const tot = `<div class="mx-ptot"><span><small>To spend in ${escapeHtml(monthName)}</small>${perDay > 0 ? `<small>${rupees(perDay)} a day</small>` : ''}</span>${num(left)}</div>`;
  // P2: one bar
  const bar = `<div class="mx-sbar" role="group" aria-label="The income cut into kinds">${gs.map((g, i) => `<button type="button" data-i="${i}" aria-pressed="false" aria-label="${escapeAttr(`${g.k}, ${rupees(g.sum)}`)}" style="flex:${g.sum} 0 0;background:${g.ink}"></button>`).join('')}${left > 0 ? `<button type="button" class="mx-left" data-i="L" aria-pressed="false" aria-label="${escapeAttr(`To spend, ${rupees(left)}`)}" style="flex:${left} 0 0"></button>` : ''}</div>
    <div class="mx-ends"><span>₹0</span><span>${rupees(income)}</span></div>
    <div class="mx-chips">${gs.map((g, i) => `<button type="button" data-i="${i}" aria-pressed="false"><i class="mx-sw" style="background:${g.ink}"></i><span>${escapeHtml(g.k)}${num(g.sum)}</span></button>`).join('')}</div>
    <div class="mx-gsel">${gs.map((g, i) => costList(g, i, false)).join('')}</div>${tot}`;
  // P3: six named petals
  const W = 330, cx = W / 2, cy = 175, R0 = 46, n = gs.length, max = Math.max(...gs.map((g) => g.sum));
  const pets = gs.map((g, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n, len = 36 + 50 * Math.sqrt(g.sum / max), w = n > 1 ? Math.min(0.42, Math.PI / n - 0.08) : 0.42;
    const p = (r, t) => [cx + r * Math.cos(t), cy + r * Math.sin(t)].map((v) => v.toFixed(1)).join(' ');
    const d = `M${p(R0 - 4, a - w)} Q${p(R0 + len * 0.9, a - w * 1.15)} ${p(R0 + len, a)} Q${p(R0 + len * 0.9, a + w * 1.15)} ${p(R0 - 4, a + w)}Z`;
    const lr = R0 + len + 14, lx = cx + lr * Math.cos(a), ly = cy + lr * Math.sin(a);
    const anc = Math.abs(Math.cos(a)) < 0.2 ? 'middle' : Math.cos(a) > 0 ? 'start' : 'end';
    const dy = Math.sin(a) < -0.5 ? -12 : Math.sin(a) > 0.5 ? 6 : -4;
    return `<g class="mx-fp" data-i="${i}" role="button" tabindex="0" aria-pressed="false" aria-label="${escapeAttr(`${g.k}, ${rupees(g.sum)}. Tap to list its costs`)}"><path d="${d}" fill="${g.ink}" style="transform-origin:${cx}px ${cy}px"/><text x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" text-anchor="${anc}">${escapeHtml(g.k)}</text><text class="mx-lv" x="${lx.toFixed(1)}" y="${(ly + dy + 14).toFixed(1)}" text-anchor="${anc}">${rupees(g.sum)}</text></g>`;
  }).join('');
  const flower = `<svg class="mx-flw2" viewBox="-30 0 ${W + 60} 330" role="group" aria-label="Fixed costs by kind">${pets}<circle class="mx-cen" cx="${cx}" cy="${cy}" r="${R0 - 2}"/><text class="mx-cf" x="${cx}" y="${cy + 4}" text-anchor="middle">${rupees(left)}</text><text class="mx-cs" x="${cx}" y="${cy + 20}" text-anchor="middle">${left < 0 ? 'short' : 'to spend'}</text></svg>
    <div class="mx-gsel">${gs.map((g, i) => costList(g, i, true)).join('')}</div>`;
  return `<section class="mx-plan" aria-label="${escapeAttr(monthName)}'s plan" data-left="${left}" data-limit="${f.limit}" data-income="${income}">
    <div class="mx-ptl"><span>${escapeHtml(monthName)} · ${nCost} fixed cost${nCost === 1 ? '' : 's'}${n > 1 ? ` in ${n} kinds` : ''}</span>${switchHtml([['bar', 'Bar'], ['flower', 'Flower']], view)}</div>
    <div class="mx-pin"><span>Comes in</span>${num(income)}</div>
    <div data-view="bar"${view === 'bar' ? '' : ' hidden'}>${bar}</div>
    <div data-view="flower"${view === 'flower' ? '' : ' hidden'}>${flower}</div></section>`;
}

export function wireMixPlan(root) {
  const plan = root.querySelector('.mx-plan');
  if (!plan) return;
  wireSwitch(plan, 'plan');
  // A tap on a kind lists its costs under the drawing; the same kind again, or the bar's end to spend, folds it away.
  const pick = (view, i) => {
    const one = view.querySelector(`.mx-chips [data-i="${i}"], .mx-fp[data-i="${i}"]`);
    const on = i !== 'L' && !!one && one.getAttribute('aria-pressed') !== 'true';
    view.querySelectorAll('[data-i]').forEach((b) => b.setAttribute('aria-pressed', String(on && b.dataset.i === String(i))));
    const box = view.querySelector('.mx-gsel');
    if (on) box.querySelectorAll('ul').forEach((u) => { u.hidden = u.dataset.g !== String(i); });
    box.classList.toggle('open', on);
  };
  plan.addEventListener('click', (e) => {
    const t = e.target.closest('[data-i]');
    if (t) pick(t.closest('[data-view]'), t.dataset.i);
  });
  plan.addEventListener('keydown', (e) => {
    const t = e.target.closest('.mx-fp');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(t.closest('[data-view]'), t.dataset.i); }
  });
  // 9.10 F: the month's three figures (Paid, To pay, Kept aside) as one strip that filters the list below (tap one again for all).
  // The figures come from js/views/plan-looks.js havenCommitments, which leaves them on [data-hv-box].
  const sums = root.querySelector('[data-hv-box]')?.dataset;
  if (!sums || plan.querySelector('.mx-pkeys')) return;
  const KEYS = [['paid', 'Paid', 'var(--lg-ok)'], ['topay', 'To pay', 'var(--lg-amber)'], ['aside', 'Kept aside', 'var(--lg-ink)']];
  const strip = `<div class="mx-pkeys" role="group" aria-label="This month: tap a figure to list only those costs">${KEYS.map(([f, label, dot]) => `<button type="button" data-pf="${f}" aria-pressed="false"><span><i style="background:${dot}"></i>${label}</span><span class="mx-num">${escapeHtml(sums[f] || '')}</span></button>`).join('')}</div>`;
  // the bar shows it over "To spend", as 9.10 drew it; the flower, which says what is left in its centre, under the drawing
  plan.querySelector('[data-view="bar"] .mx-ptot')?.insertAdjacentHTML('beforebegin', strip);
  plan.querySelector('[data-view="flower"]')?.insertAdjacentHTML('beforeend', strip);
  plan.addEventListener('click', (e) => {
    const b = e.target.closest('.mx-pkeys button');
    if (!b) return;
    const f = plan.dataset.filter === b.dataset.pf ? '' : b.dataset.pf;
    plan.dataset.filter = f;
    root.querySelectorAll('.hv-clist [data-kind]').forEach((row) => { row.hidden = Boolean(f) && row.dataset.kind !== f; });
    root.querySelectorAll('.hv-clist [data-g]').forEach((label) => { label.hidden = Boolean(f) && label.dataset.g !== f; });
    plan.querySelectorAll('.mx-pkeys button').forEach((x) => x.setAttribute('aria-pressed', String(Boolean(f) && x.dataset.pf === f)));
  });
}

/* ---------------------------------------------------------------- History (page 9.24) */
// The top of History: what the month came to in one line, then one picture at a time (owner, 26 Dec 2026: "I honestly liked all 3,
// how can we merge them all"): Where the money went, the Days it went on, or a Calendar, and an arrow that folds the picture away. The
// phone keeps the last choice. A tap on a category or a day is a `pick`: the list under it follows (js/views/transactions.js). Until
// 9.6 the top said the same thing five ways, and its categories left out everything bought on a card. Every figure comes from
// monthParts() (js/month-parts.js), which adds up to Summary's Spent.

// That month's figures: a past month as it stood on its last day (as Summary's Earlier draws it), this month as it stands today.
export async function mixHistoryFigures(key) {
  const thisMonth = isoLocal(new Date()).slice(0, 7);
  if (key > thisMonth) return null;
  if (key === thisMonth) return computeFreeToSpend();
  const [y, m] = key.split('-').map(Number);
  return computeFreeToSpend(new Date(y, m, 0, 12));
}

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const dayShort = (iso) => at(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

// What is tapped at the top: { cat: a category's name, or REST for "Bills, moved"; day: an ISO date; all: every category shown }.
export const REST = '*';
const FEW = 5; // the categories shown before "3 more"
export const historyView = () => { const v = viewOf('history', 'where'); return { view: v === 'bars' ? 'days' : v, shut: viewOf('historyShut', false) }; };

function splitStrip(cats, picked) {
  const some = cats.filter((c) => c.amount > 0);
  return some.length ? `<div class="mxh-split" aria-hidden="true">${some.map((c, i) => `<i style="flex:${c.amount} 0 0;opacity:${c.name === picked ? 1 : [1, 0.86, 0.74, 0.64, 0.56, 0.5][i] || 0.46}"${c.name === picked ? ' class="on"' : ''}></i>`).join('')}</div>` : '';
}

function whereHtml(p, pick) {
  if (!p.cats.length) return '<p class="mxh-none">Nothing spent</p>';
  const many = p.cats.length > FEW + 1;
  const shown = many && !pick.all ? p.cats.slice(0, FEW) : p.cats;
  const cells = shown.map((c, i) => `<button type="button" class="mxh-k" data-cat="${escapeAttr(c.name)}" data-k="c${escapeAttr(c.name)}" aria-pressed="${c.name === pick.cat}"><span>${escapeHtml(c.name)}</span><b><i style="opacity:${[1, 0.86, 0.74, 0.64, 0.56, 0.5][i] || 0.46}"></i>${formatRupees(c.amount)}</b></button>`).join('');
  const hidden = p.cats.slice(FEW);
  const more = many ? `<button type="button" class="mxh-k mxh-more" data-more data-k="more" aria-expanded="${Boolean(pick.all)}"><span>${pick.all ? 'Show' : `${hidden.length} more`}</span><b>${pick.all ? 'Fewer' : formatRupees(hidden.reduce((s, c) => s + c.amount, 0))}</b></button>` : '';
  return `${splitStrip(p.cats, pick.cat)}<div class="mxh-kinds">${cells}${more}</div>`;
}

// A bar a day. One big day used to flatten all the others: a bar stops at three usual days and carries a cut mark, and its figure is
// written over it. Drawn at the width it will have, so its words keep their size on a narrow phone.
function daysHtml(p, pick, W, open) {
  const N = p.days.length;
  const w = W / N;
  const BASE = 100;
  const cap = p.usual * 3;
  const on = pick.day || (open ? p.today : '');
  let big = -1;
  p.days.forEach((d, i) => { if (d.amount > 0 && (big < 0 || d.amount > p.days[big].amount)) big = i; });
  const bars = p.days.map((d, i) => {
    const x = i * w + 2;
    const h = d.future || !cap ? 2 : Math.max(2, Math.min(1, d.amount / cap) * 80);
    const bar = `<rect class="${d.date === on ? 'on' : d.future ? 'fu' : 'b'}" x="${x.toFixed(1)}" y="${(BASE - h).toFixed(1)}" width="${(w - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2"/>`;
    return !d.future && cap && d.amount > cap ? `${bar}<path class="cut" d="M${(x - 2).toFixed(1)} ${BASE - h + 11}l${w.toFixed(1)} -5v4l-${w.toFixed(1)} 5z"/>` : bar;
  }).join('');
  let words = '';
  if (big >= 0) {
    const wide = (s) => s.length * 7;
    const sum = formatRupees(p.days[big].amount);
    const half = wide(sum) / 2;
    const x = Math.min(W - half, Math.max(half, big * w + w / 2));
    // "A usual day" stands on the emptier side, and gives way when the two would touch.
    const left = big > 15;
    const usual = formatRupees(p.usual);
    const room = left ? x - half : W - x - half;
    const say = [`A usual day `, `Usual `].find((s) => wide(s + usual) + 8 < room);
    words = `<text class="hi" x="${x.toFixed(1)}" y="13" text-anchor="middle">${sum}</text>${say ? `<text x="${left ? 0 : W}" y="13"${left ? '' : ' text-anchor="end"'}>${say}<tspan class="hi">${usual}</tspan></text>` : ''}`;
  }
  const ticks = [1, 8, 15, 22, 29].filter((d) => d <= N).map((d) => `<text x="${((d - 0.5) * w).toFixed(1)}" y="115" text-anchor="middle">${d}</text>`).join('');
  const now = pick.day ? Number(pick.day.slice(8)) : 0;
  const last = Number(p.today.slice(8));
  const said = now ? `${dayShort(pick.day)}, ${formatRupees(p.days[now - 1].amount)}` : `A usual day ${formatRupees(p.usual)}. Arrow keys pick a day.`;
  return `<svg class="mxh-days no-swipe" data-k="days" viewBox="0 0 ${W} 118" tabindex="0" role="slider" aria-label="Spending by day" aria-valuemin="1" aria-valuemax="${last}" aria-valuenow="${now || last}" aria-valuetext="${escapeAttr(said)}">${words}${bars}${ticks}</svg>`;
}

function calHtml(p, pick, open) {
  const tint = (v) => (v <= 0 || !p.usual ? 0 : v < p.usual * 0.6 ? 1 : v < p.usual * 1.3 ? 2 : v < p.usual * 2.5 ? 3 : 4);
  const lead = (at(p.days[0].date).getDay() + 6) % 7;
  const cells = p.days.map((d, i) => `<button type="button" class="t${d.future ? 0 : tint(d.amount)}${open && d.date === p.today ? ' td' : ''}" data-day="${d.date}" data-k="${d.date}"${d.future ? ' disabled' : ` aria-pressed="${d.date === pick.day}"`} aria-label="${escapeAttr(`${dayShort(d.date)}, ${d.future ? 'still to come' : formatRupees(d.amount)}`)}">${i + 1}</button>`).join('');
  return `<div class="mx-cal">${WEEK.map((x) => `<span class="wd" aria-hidden="true">${x}</span>`).join('')}${'<span></span>'.repeat(lead)}${cells}</div>`;
}

export function mixHistory(p, pick, W = 358) {
  const { view, shut } = historyView();
  const open = p.month === isoLocal(new Date()).slice(0, 7);
  const picture = shut ? splitStrip(p.cats, pick.cat) : view === 'days' ? daysHtml(p, pick, W, open) : view === 'cal' ? calHtml(p, pick, open) : whereHtml(p, pick);
  return `<p class="mxh-1"><span class="big">${formatRupees(p.spent)} <small>spent</small></span>${p.left === null ? '' : `<span class="left${p.left < 0 ? ' over' : ''}"><b>${rupees(p.left)}</b> ${p.left < 0 ? 'over' : 'left'}</span>`}</p>
    <div class="mxh-2"><span class="mxh-sw" role="group" aria-label="Show as">${[['where', 'Where'], ['days', 'Days'], ['cal', 'Calendar']].map(([k, w]) => `<button type="button" data-hv="${k}" data-k="${k}" aria-pressed="${!shut && k === view}"><span>${w}</span></button>`).join('')}</span><button type="button" class="mxh-fold" data-fold data-k="fold" aria-expanded="${!shut}" aria-label="${shut ? 'Show' : 'Hide'} the picture">${icon('chevdown')}</button></div>
    ${picture}`;
}

// Draws the top into its section, leaving the keyboard on the control it was on.
export function drawMixHistory(sec, p, pick) {
  const had = sec.contains(document.activeElement) ? document.activeElement.closest('[data-k]')?.dataset.k : '';
  sec.removeAttribute('aria-busy');
  sec.innerHTML = mixHistory(p, pick, Math.round(sec.clientWidth) || 358);
  if (had) [...sec.querySelectorAll('[data-k]')].find((x) => x.dataset.k === had)?.focus({ preventScroll: true });
}

// One listener on the section, which stays in the page while its inside is redrawn. `parts()` is the month on screen, `changed()`
// redraws the top, the line under it and the list.
export function wireMixHistory(sec, { pick, parts, changed }) {
  const day = (iso) => { pick.day = iso; pick.cat = ''; changed(); };
  sec.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const p = parts();
    if (!p) return;
    if (b?.dataset.hv) {
      keepView('history', b.dataset.hv);
      keepView('historyShut', false);
      pick.cat = pick.day = '';
      changed();
    } else if (b && 'fold' in b.dataset) {
      keepView('historyShut', !historyView().shut);
      pick.day = '';
      changed();
    } else if (b?.dataset.cat) {
      pick.cat = pick.cat === b.dataset.cat ? '' : b.dataset.cat;
      pick.day = '';
      changed();
    } else if (b && 'more' in b.dataset) {
      pick.all = !pick.all;
      if (!pick.all && p.cats.findIndex((c) => c.name === pick.cat) >= FEW) pick.cat = '';
      changed();
    } else if (b?.dataset.day) {
      day(pick.day === b.dataset.day ? '' : b.dataset.day);
    } else {
      // A day's bar is about 11 px wide, too thin for a thumb: a tap anywhere on the chart takes the day under it, and a day still
      // to come takes the last day gone by.
      const svg = e.target.closest('.mxh-days');
      const r = svg?.getBoundingClientRect();
      if (!r?.width) return;
      const i = Math.min(Number(p.today.slice(8)) - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * p.days.length)));
      day(pick.day === p.days[i].date ? '' : p.days[i].date);
    }
  });
  sec.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    const p = parts();
    if (!step || !p || !e.target.closest('.mxh-days')) return;
    e.preventDefault();
    const last = Number(p.today.slice(8));
    const from = pick.day ? Number(pick.day.slice(8)) : last + (step < 0 ? 1 : 0);
    day(p.days[Math.min(last, Math.max(1, from + step)) - 1].date);
  });
}

// The words under the picture: what is tapped, and for a category how it compares with the month before (`before`, that month's
// parts, or null while they are being read).
export function mixHistorySay(p, pick, before) {
  const line = (name, small) => `<span class="mxh-pick" aria-live="polite"><strong>${escapeHtml(name)}</strong>${small ? ` <small>${escapeHtml(small)}</small>` : ''}</span>`;
  if (pick.day) return line(dayShort(pick.day), formatRupees(p.days[Number(pick.day.slice(8)) - 1]?.amount || 0));
  if (pick.cat === REST) return line('Bills, moved', formatRupees(p.rest.amount));
  const c = pick.cat && p.cats.find((x) => x.name === pick.cat);
  if (c) {
    const than = before ? againstLast(c.amount, before.cats.find((x) => x.name === c.name)?.amount || 0, MONTHS[Number(before.month.slice(5)) - 1].slice(0, 3)) : null;
    return line(c.name, than ? `${than.diff ? `${formatRupees(than.diff)} ` : ''}${than.words}` : '');
  }
  return p.rest.amount > 0 ? `<button type="button" class="mxh-rest" id="hist-rest">Bills, moved ${formatRupees(p.rest.amount)}</button>` : '';
}
