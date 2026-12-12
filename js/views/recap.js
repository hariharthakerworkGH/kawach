import { getAll, getSetting } from '../db.js';
import { formatRupees } from '../format.js';
import { categoryStyle } from '../category-style.js';
import { extractMerchantKey } from '../merchant-rules.js';
import { categorySlices } from '../splits.js';
import { categoryBars } from '../charts.js';
import { spendingMonthOf, accountMap, monthKeyOf } from '../spending-month.js';
import { cycleAwareEnabled, isNotSpending, cancelledByRefund, isCardRefund } from '../budgets.js';
import { isPutAway } from '../account-metrics.js';
import { isCardBill } from '../transfers.js';
import { redraw } from '../redraw.js';
import { flexReport } from '../flex-report.js';
import { computeFreeToSpend } from '../free-to-spend.js';
import { escapeHtml, emptyState } from '../ui.js';
import { displayName } from './transactions.js';
import { openShareSheet } from '../share-month.js';
import { mixOn } from '../mix.js';

// A month's spending told as a handful of single-idea cards you step through,
// instead of a wall of figures. Everything is computed on the device from
// transactions already stored - nothing is sent anywhere.

let monthOffset = 0; // 0 = latest month with activity, 1 = the month before it
let cardIndex = 0;

export async function render(container, params = {}) {
  if (params.reset !== false) {
    monthOffset = 0;
    cardIndex = 0;
  }
  const [transactions, categories, accounts, cycleAware, cashFrom] = await Promise.all([
    getAll('transactions'),
    getAll('categories'),
    getAll('accounts'),
    cycleAwareEnabled(),
    getSetting('cashRuleFrom', null),
  ]);
  // Tag each transaction with the month it actually belongs to, so a card
  // purchase after the statement day is recapped in the month it gets billed.
  const byId = accountMap(accounts);
  const cancelled = cancelledByRefund(transactions, accounts);
  const spendable = transactions
    // Nothing leaving an account you do not spend from is spending (budgets.js).
    // ...nor a card bill, which is the card's purchases again.
    .filter((t) => !t.isTransfer && !(t.direction === 'debit' && isPutAway(byId.get(t.accountId) || {})) && !isCardBill(t, byId.get(t.accountId)) && !isNotSpending(t, byId.get(t.accountId), cashFrom, cancelled))
    // A card refund that cancels no purchase is not spending but lowers Spent on Summary: it is tagged so the month's first
    // card can say so, and the two screens read the same.
    .map((t) => ({ ...t, month: spendingMonthOf(t, byId.get(t.accountId), cycleAware), cardRefund: isCardRefund(t, byId.get(t.accountId), cancelled) }));

  const months = [...new Set(spendable.map((t) => t.month))].sort().reverse();
  if (months.length === 0) {
    container.innerHTML = emptyState({
      what: 'Nothing to look back on yet.',
      why: 'A month of spending is enough for Kawach to show where the money went and how the month compared.',
      action: { label: 'Import a statement', go: 'import' },
    });
    container.querySelectorAll('[data-go]').forEach((btn) =>
      btn.addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: btn.dataset.go } })))
    );
    return;
  }

  const month = months[Math.min(monthOffset, months.length - 1)];
  const prevMonth = months[Math.min(monthOffset + 1, months.length - 1)];
  const cards = buildCards(spendable, categories, month, prevMonth === month ? null : prevMonth);
  const facts = cards.facts;
  const flex = await flexFor(month);
  if (flex) cards.splice(1, 0, flexCard(flex, month));
  cardIndex = Math.min(cardIndex, cards.length - 1);

  // 9.0 Mix (the owner's 9.15 R1): the month with two arrows, the card as the dark top with its list under it, Back · dots · Next
  if (mixOn())
    container.innerHTML = `<div class="mxq recap-mx">
      <div class="mxq-mline" id="recap-months"><b>${monthLabel(month)}</b><span><button type="button" class="mx-step" id="recap-older" aria-label="Earlier month" ${monthOffset >= months.length - 1 ? 'disabled' : ''}>‹</button><button type="button" class="mx-step" id="recap-newer" aria-label="Later month" ${monthOffset === 0 ? 'disabled' : ''}>›</button></span></div>
      <div class="recap-deck" id="recap-deck">${cards[cardIndex]}</div>
      <div class="mxq-pg recap-nav"><button type="button" class="mx-step" id="recap-prev" ${cardIndex === 0 ? 'disabled' : ''}>Back</button><span class="mxq-dots" role="img" aria-label="${cardIndex + 1} of ${cards.length}">${cards.map((_, i) => `<i${i === cardIndex ? ' class="on"' : ''}></i>`).join('')}</span><button type="button" class="mx-step mxq-fill" id="recap-next" ${cardIndex === cards.length - 1 ? 'disabled' : ''}>Next</button></div>
      ${cardIndex === cards.length - 1 ? '<button type="button" class="mx-step mxq-wide" id="recap-share">Share this month</button>' : ''}
    </div>`;
  else container.innerHTML = `
    <div class="segmented" id="recap-months">
      <button type="button" class="seg-btn" id="recap-older" ${monthOffset >= months.length - 1 ? 'disabled' : ''}>‹ Older</button>
      <button type="button" class="seg-btn active">${monthLabel(month)}</button>
      <button type="button" class="seg-btn" id="recap-newer" ${monthOffset === 0 ? 'disabled' : ''}>Newer ›</button>
    </div>
    <div class="recap-deck" id="recap-deck">${cards[cardIndex]}</div>
    <div class="recap-nav">
      <button type="button" class="btn-tiny" id="recap-prev" ${cardIndex === 0 ? 'disabled' : ''}>Back</button>
      <div class="recap-dots" role="group" aria-label="${cards.length} things noticed">
        ${cards.map((_, i) => `<button type="button" class="recap-dot ${i === cardIndex ? 'active' : ''}" data-i="${i}" aria-label="Insight ${i + 1} of ${cards.length}"></button>`).join('')}
        <span class="recap-count">${cardIndex + 1}/${cards.length}</span>
      </div>
      <button type="button" class="btn-tiny primary" id="recap-next" ${cardIndex === cards.length - 1 ? 'disabled' : ''}>Next</button>
    </div>
    ${cardIndex === cards.length - 1 ? '<button type="button" class="recap-share" id="recap-share">Share this month</button>' : ''}
  `;
  container.querySelector('#recap-share')?.addEventListener('click', () => openShareSheet(facts));
  const go = (i) => {
    cardIndex = Math.max(0, Math.min(cards.length - 1, i));
    redraw(container, () => render(container, { reset: false }));
  };
  container.querySelector('#recap-prev').addEventListener('click', () => go(cardIndex - 1));
  container.querySelector('#recap-next').addEventListener('click', () => go(cardIndex + 1));
  container.querySelectorAll('.recap-dot').forEach((d) => d.addEventListener('click', () => go(Number(d.dataset.i))));

  const older = container.querySelector('#recap-older');
  const newer = container.querySelector('#recap-newer');
  older.addEventListener('click', () => {
    monthOffset++;
    cardIndex = 0;
    redraw(container, () => render(container, { reset: false }));
  });
  newer.addEventListener('click', () => {
    monthOffset = Math.max(0, monthOffset - 1);
    cardIndex = 0;
    redraw(container, () => render(container, { reset: false }));
  });

  // Swiping between cards is how anyone expects a deck like this to work.
  const deck = container.querySelector('#recap-deck');
  let startX = null;
  deck.addEventListener('touchstart', (e) => {
    startX = e.changedTouches[0].clientX;
  }, { passive: true });
  deck.addEventListener('touchend', (e) => {
    if (startX == null) return;
    const dx = e.changedTouches[0].clientX - startX;
    if (Math.abs(dx) > 45) go(cardIndex + (dx < 0 ? 1 : -1));
    startX = null;
  }, { passive: true });
}

function buildCards(transactions, categories, month, prevMonth) {
  const inMonth = transactions.filter((t) => t.month === month);
  const debits = inMonth.filter((t) => t.direction === 'debit');
  const credits = inMonth.filter((t) => t.direction === 'credit');
  const spent = debits.reduce((s, t) => s + t.amount, 0);
  const received = credits.reduce((s, t) => s + t.amount, 0);

  const cards = [];

  // 1. The headline
  const today = new Date();
  const isCurrentMonth = month === monthKeyOf(today);

  let comparison = '';
  if (prevMonth) {
    const prevAll = transactions.filter((t) => t.month === prevMonth && t.direction === 'debit');
    // A month still in progress must be compared against the same stretch of
    // the previous one - thirteen days against a full month always looks like
    // a triumph. And a month you only hold the tail of (an old statement's
    // last few days) can't be compared at all: it produces "3657% up".
    const cutoff = isCurrentMonth ? `${prevMonth}-${String(today.getDate()).padStart(2, '0')}` : `${prevMonth}-31`;
    const prevDebits = prevAll.filter((t) => t.date <= cutoff);
    const prevSpent = prevDebits.reduce((s, t) => s + t.amount, 0);

    if (prevSpent > 0 && coveredDays(prevAll) >= 20) {
      const diff = spent - prevSpent;
      const against = isCurrentMonth ? `the same days of ${monthLabel(prevMonth)}` : monthLabel(prevMonth);
      comparison =
        diff === 0
          ? `Exactly the same as ${against}.`
          : `That's ${formatRupees(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than ${against}.`;
    }
  }
  // Summary takes a card refund off Spent; this card counts purchases only, so the refund is named instead of left as a gap.
  const refundsBack = inMonth.filter((t) => t.cardRefund).reduce((s, t) => s + t.amount, 0);
  const damage = {
    kicker: 'The damage',
    value: formatRupees(spent),
    line: `${debits.length} transactions${isCurrentMonth ? ` so far in ${monthLabel(month)}` : ` across ${monthLabel(month)}`}. ${comparison}${refundsBack > 0 ? ` ${formatRupees(refundsBack)} came back as card refunds, which Summary takes off.` : ''}`,
  };
  cards.push('');

  // 2. Where it went
  let ranking = '';
  const byCategory = new Map();
  for (const t of debits) {
    for (const slice of categorySlices(t)) {
      const key = slice.categoryId || 'uncategorized';
      byCategory.set(key, (byCategory.get(key) || 0) + slice.amount);
    }
  }
  const topCat = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];
  if (topCat) {
    const name = topCat[0] === 'uncategorized' ? 'Uncategorized' : categories.find((c) => c.id === topCat[0])?.name || 'Uncategorized';
    const share = spent > 0 ? Math.round((topCat[1] / spent) * 100) : 0;
    // The figure first, then where the rest of the month went: top five,
    // longest first (design.md section 9). Never a pie.
    const ranked = [...byCategory.entries()].map(([id, amount]) => {
      const catName = id === 'uncategorized' ? 'Uncategorized' : categories.find((c) => c.id === id)?.name || 'Uncategorized';
      return { name: catName, amount, colour: categoryStyle(catName).color };
    });
    ranking = categoryBars({ items: ranked });
    cards.push(
      card(
        'Biggest category',
        `${categoryStyle(name).icon} ${escapeHtml(name)}`,
        `${formatRupees(topCat[1])} - that's ${share}% of everything you spent this month.`,
        true
      )
    );
  }

  // 3. Most visited merchant
  const byMerchant = new Map();
  for (const t of debits) {
    const key = extractMerchantKey(t.rawDescription);
    if (!key) continue;
    if (!byMerchant.has(key)) byMerchant.set(key, { count: 0, total: 0, label: t.rawDescription, name: displayName(t.rawDescription) });
    const m = byMerchant.get(key);
    m.count++;
    m.total += t.amount;
  }
  const topMerchant = [...byMerchant.values()].sort((a, b) => b.count - a.count || b.total - a.total)[0];
  if (topMerchant && topMerchant.count > 1) {
    cards.push(
      card(
        'Your regular',
        escapeHtml(shorten(topMerchant.label)),
        `${topMerchant.count} times this month, ${formatRupees(topMerchant.total)} in total. That's ${formatRupees(Math.round(topMerchant.total / topMerchant.count))} a visit.`,
        true
      )
    );
  }

  // 4. The single biggest hit
  const biggest = [...debits].sort((a, b) => b.amount - a.amount)[0];
  if (biggest) {
    cards.push(
      card(
        'Biggest single spend',
        formatRupees(biggest.amount),
        `${escapeHtml(shorten(biggest.rawDescription))} on ${new Date(biggest.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long' })}.`
      )
    );
  }

  // 5. Days you spent nothing
  const daysInMonth = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  const daysElapsed = isCurrentMonth ? today.getDate() : daysInMonth;
  const spendDays = new Set(debits.map((t) => t.date)).size;
  const quietDays = Math.max(0, daysElapsed - spendDays);
  cards.push(
    card(
      'Quiet days',
      `${quietDays}`,
      quietDays === 0
        ? `You spent something every single day${isCurrentMonth ? ' so far' : ''}. Impressive, in a way.`
        : `${quietDays} day${quietDays === 1 ? '' : 's'} out of ${daysElapsed} where nothing left your accounts.`
    )
  );

  // What the share picture says (js/share-month.js): the same figures as the cards, so the picture never disagrees with the review.
  cards.facts = {
    month: `${monthLabel(month)}${isCurrentMonth ? ' so far' : ''}`,
    ahead: received >= spent,
    net: Math.abs(received - spent),
    quiet: `${quietDays} of ${daysElapsed}`,
    category: topCat ? { name: topCat[0] === 'uncategorized' ? 'Uncategorized' : categories.find((c) => c.id === topCat[0])?.name || 'Uncategorized', amount: topCat[1] } : null,
    regular: topMerchant && topMerchant.count > 1 ? { name: topMerchant.name, count: topMerchant.count } : null,
  };

  // 6. Net position
  cards.push(
    card(
      'In versus out',
      `${received >= spent ? '+' : '-'}${formatRupees(Math.abs(received - spent))}`,
      `${formatRupees(received)} came in, ${formatRupees(spent)} went out. ${
        received >= spent ? 'You ended the month ahead.' : 'You spent more than you brought in.'
      }`
    )
  );

  // The first card, now that the ranking beneath it is known.
  if (mixOn()) {
    // Mix (9.15 R1): "Spent so far · 23 payments", the figure, one line against last month, and the categories as rows with a bar
    const top = [...byCategory.entries()]
      .map(([id, amount]) => ({ name: id === 'uncategorized' ? 'Uncategorized' : categories.find((c) => c.id === id)?.name || 'Uncategorized', amount }))
      .sort((a, b) => b.amount - a.amount);
    const shown = top.slice(0, 6);
    const max = Math.max(1, ...shown.map((r) => r.amount));
    const rest = top.slice(6).reduce((s, r) => s + r.amount, 0);
    const rows = shown.map((r) => `<li><span class="mx-lnm">${escapeHtml(r.name)}</span><span class="mxq-r"><span class="mx-num">${formatRupees(r.amount)}</span></span><span class="mxq-bar"><i style="width:${Math.max(3, Math.round((100 * r.amount) / max))}%"></i></span></li>`).join('');
    const against = comparison.replace(/^That's /, '').replace(/ the same days of /, ' this time in ').replace(/\.$/, '');
    const lines = [against, refundsBack > 0 ? `${formatRupees(refundsBack)} came back as card refunds, which Summary takes off.` : ''].filter(Boolean).join(' ');
    cards[0] = card(`Spent ${isCurrentMonth ? 'so far' : `in ${monthLabel(month)}`} · ${debits.length} payment${debits.length === 1 ? '' : 's'}`, damage.value, lines, false, shown.length ? `<ul class="mxq-list">${rows}${rest > 0 ? `<li><span class="mx-lnm">Everything else</span><span class="mxq-r"><span class="mx-num">${formatRupees(rest)}</span></span></li>` : ''}</ul>` : '');
    return cards;
  }
  cards[0] = card(damage.kicker, damage.value, damage.line, false, ranking);
  return cards;
}

// How many days lie between the first and last transaction of a set - a rough
// but reliable read on whether a month's data is complete or just a fragment.
function coveredDays(rows) {
  if (rows.length === 0) return 0;
  const dates = rows.map((t) => t.date).sort();
  const first = new Date(dates[0]);
  const last = new Date(dates[dates.length - 1]);
  return Math.round((last - first) / 86400000) + 1;
}

// A month's flexible costs, worked out once and kept while the review is open: stepping through
// the cards redraws the screen, and the calculation is the heaviest thing here. A month that has
// ended is worked out as of its last day, the way Summary shows a past month.
const flexCache = new Map();
async function flexFor(month) {
  if (flexCache.has(month)) return flexCache.get(month);
  const [y, m] = month.split('-').map(Number);
  const end = new Date(y, m, 0, 12);
  let report = null;
  try {
    report = flexReport((await computeFreeToSpend(end > new Date() ? new Date() : end)).tracker);
  } catch {
    report = null;
  }
  flexCache.set(month, report);
  return report;
}

/* NEW (5.32): what was left of each flexible cost, and the month's total. */
export function flexCard(report, month, now = new Date()) {
  const current = month === monthKeyOf(now);
  if (mixOn()) {
    const rows = report.rows
      .map((r) => `<li><span class="mx-lnm">${escapeHtml(r.label)}<small>${formatRupees(r.aside)} set aside · ${formatRupees(r.spent)} spent</small></span><span class="mxq-r"><span class="mx-num${r.left < 0 ? ' mxq-out' : ''}">${r.left < 0 ? `${formatRupees(-r.left)} over` : `${formatRupees(r.left)} left`}</span></span></li>`)
      .join('');
    return card(`Not spent of ${formatRupees(report.aside)} set aside${current ? ', so far' : ''}`, formatRupees(report.saved), report.over ? `${formatRupees(report.over)} went over on some.` : '', false, `<ul class="mxq-list">${rows}</ul>`);
  }
  const list = report.rows
    .map(
      (r) => `<li><span class="recap-flex__name">${escapeHtml(r.label)}</span><small>${formatRupees(r.aside)} set aside · ${formatRupees(r.spent)} spent</small><b class="${r.left < 0 ? 'out' : ''}">${r.left < 0 ? `${formatRupees(-r.left)} over` : `${formatRupees(r.left)} left`}</b></li>`
    )
    .join('');
  return card(
    'What you did not spend',
    formatRupees(report.saved),
    `of ${formatRupees(report.aside)} set aside for flexible costs${current ? ', so far' : ''}.${report.over ? ` ${formatRupees(report.over)} went over on some.` : ''}`,
    false,
    `<ul class="recap-flex">${list}</ul>`
  );
}

function card(kicker, value, line, small = false, extra = '') {
  if (mixOn()) return `<div class="recap-card mx-hero"><small>${kicker}</small><span class="mx-hf mx-num${small ? ' mxq-mid' : ''}">${value}</span>${line ? `<p>${line}</p>` : ''}</div>${extra}`;
  return `
    <div class="recap-card">
      <p class="recap-kicker">${kicker}</p>
      <p class="recap-stat-value ${small ? 'small' : ''}">${value}</p>
      <p class="recap-line">${line}</p>
      ${extra}
    </div>
  `;
}

function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function shorten(desc) {
  const clean = desc.replace(/\s+/g, ' ').trim();
  return clean.length > 42 ? `${clean.slice(0, 42)}…` : clean;
}

