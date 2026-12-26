/* A short sheet from the bottom of the screen (9.0, the owner's 9.14 S1 and G1): a title with Done or Cancel on the right,
 * then rows. Settings opens its choices in one instead of a block of pills, and a category's Edit is one.
 *
 * It is the app's own dialog underneath (.dialog-backdrop, role=dialog), so the phone's back closes it the way it closes
 * every other box (app.js OVERLAYS sends it Escape), focus stays inside it, and the page behind cannot be reached. */

import { holdFocus } from './overlay.js';
import { escapeHtml as esc } from './ui.js';

/* body: the sheet's markup under its head. onOpen(box, close) wires it; close(value) ends it.
 * Resolves with the value given to close, or null when it is closed without one (Done, back, a tap beside it). */
export function openSheet({ title, sub = '', body, onOpen = () => {}, headLabel = 'Done', label = title }) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'dialog-backdrop mxq-back';
    back.innerHTML = `<div class="dialog mxq-sheet" role="dialog" aria-modal="true" aria-label="${esc(label)}">
      <div class="mxq-grab" aria-hidden="true"></div>
      <div class="mxq-shead"><b>${esc(title)}${sub ? `<small>${esc(sub)}</small>` : ''}</b><button type="button" class="mxq-lnk mxq-shut">${esc(headLabel)}</button></div>
      ${body}</div>`;
    document.body.appendChild(back);
    const release = holdFocus(back, { initial: '.mxq-shut' });
    let done = false;
    const close = (value = null) => {
      if (done) return;
      done = true;
      release();
      back.remove();
      resolve(value);
    };
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close(null);
    });
    back.addEventListener('click', (e) => {
      if (e.target === back || e.target.closest('.mxq-shut')) close(null);
    });
    onOpen(back.querySelector('.mxq-sheet'), close);
  });
}

/* One choice out of a few: rows [{ value, label, sub, on }], an optional line under them. A tap on a row picks it. */
export function pickOne({ title, rows, note = '' }) {
  const body = `<ul class="mxq-list mxq-radio" role="radiogroup" aria-label="${esc(title)}">${rows
    .map(
      (r, i) => `<li role="radio" tabindex="0" aria-checked="${Boolean(r.on)}" data-i="${i}"><span class="mx-lnm">${esc(r.label)}${r.sub ? `<small>${esc(r.sub)}</small>` : ''}</span><span class="mxq-dot${r.on ? ' on' : ''}" aria-hidden="true"></span></li>`
    )
    .join('')}</ul>${note ? `<p class="mxq-sm">${esc(note)}</p>` : ''}`;
  return openSheet({
    title,
    body,
    onOpen: (box, close) => {
      const pick = (li) => close(rows[Number(li.dataset.i)].value);
      box.addEventListener('click', (e) => {
        const li = e.target.closest('li[data-i]');
        if (li) pick(li);
      });
      box.addEventListener('keydown', (e) => {
        const li = e.target.closest('li[data-i]');
        if (li && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          pick(li);
        }
      });
    },
  });
}
