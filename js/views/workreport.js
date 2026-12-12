import { getAll, put } from '../db.js';
import { formatRupees, formatDateNice } from '../format.js';
import { isoLocal } from '../frequency.js';
import { showToast } from '../toast.js';
import { escapeHtml, escapeAttr, sectionHead } from '../ui.js';
import { saveFile } from '../ca-export.js';
import { workReport, oldestWaiting, reportCsv, byMonth } from '../work-report.js';
import { mixOn } from '../mix.js';

// Work costs for a stretch of dates, newest first with a block per month (9.12 R1), each with a tick for "handed in to
// the company" (js/work-report.js). The dates are kept while the app is open so going into a payment and back does not
// lose them. In Mix (9.14 W1) the total waiting is the top, and the dates sit behind one "Showing" row.
//
// A tick or a new range draws this screen's own body again in place, never the whole screen: a whole redraw cross-fades
// the old page over the new one, which is what made the title flicker on every tap (11 Dec 2026).

let range = null;

const addDays = (iso, n) => {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
};

const RANGES = [
  ['waiting', 'Not handed in'],
  ['30', 'Last 30 days'],
  ['month', 'This month'],
  ['all', 'All'],
];
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// A month line in full, "December 2026", as both drawings wrote it.
const monthName = (key) => new Date(`${key}-01T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
// Mix writes a bank's capitals as a name ("HOTEL BUSINESS TRIP" -> "Hotel Business Trip"), as its drawing did.
const titleCase = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

function havenHtml(report, today) {
  const chip = (id, label) => `<button type="button" class="btn-tiny wr-chip" data-range="${id}">${label}</button>`;
  const months = byMonth(report);
  return `<div class="wr-dates">
      <label class="field"><span>From</span><input type="date" id="wr-from" value="${range.from}" max="${today}"></label>
      <label class="field"><span>To</span><input type="date" id="wr-to" value="${range.to}"></label>
    </div>
    <div class="wr-chips">${RANGES.map(([id, label]) => chip(id, label)).join('')}</div>
    ${
      report.count
        ? `<div class="lg-card wr-total">
        <div class="lg-row"><span class="n">${plural(report.count, 'work cost')}<i>${formatDateNice(range.from)} to ${formatDateNice(range.to)}</i></span><span class="amt">${formatRupees(report.total)}</span></div>
        <div class="lg-row"><span class="n">Handed in<i>${report.handedInCount} of ${report.count}</i></span><span class="amt">${formatRupees(report.handedIn)}</span></div>
        <div class="lg-row"><span class="n">Not handed in yet<i>${plural(report.waitingCount, 'bill')} to check</i></span><span class="amt">${formatRupees(report.waiting)}</span></div>
      </div>
      ${months
        .map(
          (m) => `<div class="lg-card lg-clist wr-group">
        <div class="hv-clabel"><span>${monthName(m.key)}</span><b>${formatRupees(m.total)}</b></div>
        ${m.rows
          .map(
            (r) => `<label class="lg-row wr-row">
            <input type="checkbox" class="wr-tick" data-id="${escapeAttr(r.id)}" ${r.submitted ? 'checked' : ''} aria-label="Handed in: ${escapeAttr(r.label)}">
            <span class="n">${escapeHtml(r.label)}<i>${formatDateNice(r.date)} · ${escapeHtml(r.kind)}</i></span>
            <span class="amt">${formatRupees(r.amount)}</span>
          </label>`
          )
          .join('')}
      </div>`
        )
        .join('')}
      <div class="wr-actions">
        ${report.waitingCount ? '<button type="button" class="btn-secondary" id="wr-all">Mark all handed in</button>' : ''}
        <button type="button" class="btn-secondary" id="wr-csv">Save as a sheet</button>
      </div>`
        : `<p class="muted-note">No work costs between these dates. Switch on "Work cost" when you add a payment your employer will pay back, and it shows up here.</p>`
    }`;
}

function mixHtml(report, today, showOpen) {
  const name = (RANGES.find(([id]) => id === range.kind) || [null, 'Chosen dates'])[1];
  const shown = `${name} · ${formatDateNice(range.from)} to ${range.to === today ? 'today' : formatDateNice(range.to)}`;
  const top = report.waitingCount
    ? `<div class="mx-hero"><small>Not handed in yet · ${plural(report.waitingCount, 'bill')}</small><span class="mx-hf mx-num">${formatRupees(report.waiting)}</span></div>`
    : report.count
      ? `<div class="mx-hero"><small>All handed in · ${plural(report.count, 'bill')}</small><span class="mx-hf mx-num">${formatRupees(report.total)}</span></div>`
      : '';
  const show = `<details class="wr-show"${showOpen ? ' open' : ''}><summary><span>Showing</span><span class="wr-showv">${escapeHtml(shown)}<i class="wr-chev" aria-hidden="true"></i></span></summary>
      <div class="wr-filters">
        <div class="wr-chips">${RANGES.map(([id, label]) => `<button type="button" class="mx-step wr-chip${range.kind === id ? ' is-on' : ''}" data-range="${id}" aria-pressed="${range.kind === id}">${label}</button>`).join('')}</div>
        <div class="wr-dates">
          <label class="field"><span>From</span><input type="date" id="wr-from" value="${range.from}" max="${today}"></label>
          <label class="field"><span>To</span><input type="date" id="wr-to" value="${range.to}"></label>
        </div>
      </div></details>`;
  if (!report.count) return `${show}<p class="muted-note">No work costs between these dates. Switch on "Work cost" when you add a payment your employer will pay back, and it shows up here.</p>`;
  const months = byMonth(report)
    .map(
      (m) => `<h4 class="mx-sh">${monthName(m.key)}<small class="mx-num">${formatRupees(m.total)}</small></h4><ul class="wr-list">${m.rows
        .map(
          (r) => `<li><label class="wr-mrow"><input type="checkbox" class="wr-tick" data-id="${escapeAttr(r.id)}" ${r.submitted ? 'checked' : ''} aria-label="Handed in: ${escapeAttr(titleCase(r.label))}"><span class="mx-lnm">${escapeHtml(titleCase(r.label))}<small>${formatDateNice(r.date)} · ${escapeHtml(r.kind)}</small></span><span class="mx-num">${formatRupees(r.amount)}</span></label></li>`
        )
        .join('')}</ul>`
    )
    .join('');
  return `${top}${show}${months}<div class="wr-actions">${report.waitingCount ? '<button type="button" class="mx-step wr-fill" id="wr-all">Mark all handed in</button>' : ''}<button type="button" class="mx-step" id="wr-csv">Save as a sheet</button></div>`;
}

export async function render(container) {
  const [transactions, categories, accounts] = await Promise.all([getAll('transactions'), getAll('categories'), getAll('accounts')]);
  const today = isoLocal(new Date());
  // Opens on what still needs checking: from the oldest cost not handed in, to today.
  if (!range) range = { kind: 'waiting', from: oldestWaiting(transactions) || addDays(today, -30), to: today };
  if (range.from > range.to) range = { ...range, from: range.to, to: range.from };
  const mix = mixOn();
  container.innerHTML = `<div class="wr${mix ? ' wr-mx' : ''}">${mix ? '' : sectionHead('Work costs')}<div class="wr-body"></div></div>`;
  const root = container.querySelector('.wr');
  const body = root.querySelector('.wr-body');
  let report = null;

  const draw = (focusId) => {
    report = workReport(transactions, categories, accounts, range);
    const showOpen = Boolean(body.querySelector('.wr-show[open]'));
    body.innerHTML = mix ? mixHtml(report, today, showOpen) : havenHtml(report, today);
    if (focusId) body.querySelector(`.wr-tick[data-id="${CSS.escape(focusId)}"]`)?.focus({ preventScroll: true });
  };
  const setRange = (next) => {
    range = next.from > next.to ? { ...next, from: next.to, to: next.from } : next;
    draw();
  };

  // One payment ticked or unticked. The payment is saved as it is, with one more fact, and kept in this screen's list.
  const mark = async (ids, on) => {
    for (const id of ids) {
      const i = transactions.findIndex((t) => t.id === id);
      if (i < 0) continue;
      const next = { ...transactions[i], updatedAt: Date.now() };
      if (on) next.claimSubmitted = true;
      else delete next.claimSubmitted;
      await put('transactions', next);
      transactions[i] = next;
    }
  };

  root.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.id === 'wr-from' && el.value) setRange({ ...range, kind: 'dates', from: el.value });
    else if (el.id === 'wr-to' && el.value) setRange({ ...range, kind: 'dates', to: el.value });
    else if (el.classList.contains('wr-tick')) {
      await mark([el.dataset.id], el.checked);
      draw(el.dataset.id);
    }
  });
  root.addEventListener('click', async (e) => {
    const chip = e.target.closest('.wr-chip');
    if (chip) {
      const id = chip.dataset.range;
      if (id === 'waiting') setRange({ kind: id, from: oldestWaiting(transactions) || addDays(today, -30), to: today });
      else if (id === '30') setRange({ kind: id, from: addDays(today, -30), to: today });
      else if (id === 'month') setRange({ kind: id, from: `${today.slice(0, 7)}-01`, to: today });
      else setRange({ kind: id, from: transactions.filter((t) => t.isReimbursable && t.date).reduce((m, t) => (t.date < m ? t.date : m), today), to: today });
      return;
    }
    if (e.target.closest('#wr-all')) {
      const ids = report.groups.flatMap((g) => g.rows.filter((r) => !r.submitted).map((r) => r.id));
      await mark(ids, true);
      showToast(`${ids.length} marked as handed in`);
      draw();
    } else if (e.target.closest('#wr-csv')) {
      saveFile(new TextEncoder().encode(`﻿${reportCsv(report)}`), `work-costs-${range.from}-to-${range.to}.csv`, 'text/csv');
      showToast('Saved');
    }
  });
  draw();
}

// A fresh visit starts on what is still waiting again; the dates are only kept while this screen is open.
export function onBack() {
  range = null;
  return false;
}
