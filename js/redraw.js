import { rollFigures, levelWatch } from './ui.js';

// What scrolls: the page, or for a screen in a window (js/window.js) the window's own box, with the page held still behind it.
const boxOf = (el) => el?.closest?.('.win-in') || null;
export const scrollOf = (el) => boxOf(el)?.scrollTop ?? window.scrollY;
export const scrollToIn = (el, y) => (boxOf(el) || window).scrollTo(0, y);
const scrollByIn = (el, dy) => (boxOf(el) || window).scrollBy(0, dy);
// The line a screen's content starts under: the header, or the window's title.
const topLine = (el) => boxOf(el)?.getBoundingClientRect().top ?? (document.querySelector('header')?.getBoundingClientRect().bottom || 0);

// Redrawing a screen in place: after a tap on "This month", "Mark paid",
// "Edit" and the like, or when a sync brings in the other device's changes.
//
// A screen redraws by emptying itself and filling in again once its figures
// are worked out. Done in plain sight that is a flicker - the screen goes
// blank, then arrives in pieces - and while it is short the browser pulls the
// scroll position up, landing you at the top, far from the button you
// pressed. So while it redraws, a still copy of the screen as it was stays in
// its place; the real one is rebuilt out of sight and swapped in whole, with
// your scroll position and any section you had opened put back.
export async function redraw(container, draw) {
  const y = scrollOf(container);
  const open = openSections(container);
  const still = container.cloneNode(true);
  // A copy for looking at only: no ids to clash with the real screen's, and
  // nothing in it can be tapped.
  // It has no id (that would clash with the real screen's), so the rules written for the screen's id also name this class.
  still.removeAttribute('id');
  still.classList.add('view-still');
  // An id inside a drawing (a clip, a gradient) is renamed, not dropped: the copy's shapes still point at it, and with it
  // gone they pointed at the real screen's, which is hidden and draws nothing, so the shield's water showed as a block.
  const drawn = new Map();
  still.querySelectorAll('svg [id]').forEach((el) => {
    drawn.set(el.id, `${el.id}-still`);
    el.id = `${el.id}-still`;
  });
  for (const el of still.querySelectorAll('svg *')) {
    for (const a of ['clip-path', 'mask', 'fill', 'stroke', 'filter']) {
      const v = el.getAttribute(a);
      if (v && v.includes('url(#')) el.setAttribute(a, v.replace(/url\(#([^)]+)\)/g, (m, id) => (drawn.has(id) ? `url(#${drawn.get(id)})` : m)));
    }
  }
  still.querySelectorAll('[id]').forEach((el) => {
    if (!el.closest('svg')) el.removeAttribute('id');
  });
  for (const el of [still, ...still.querySelectorAll('*')]) el.style.viewTransitionName = '';
  still.setAttribute('aria-hidden', 'true');
  still.inert = true;
  // Two redraws can overlap; the second copy is made while the screen is
  // hidden by the first, and must still show.
  still.hidden = false;
  container.before(still);
  container.hidden = true;
  try {
    await draw();
  // What the app adds on top of a screen it did not draw itself (Mix's Home | business switch, js/app.js) goes back on at once.
  document.dispatchEvent(new CustomEvent('screen-redrawn', { detail: container }));
  } finally {
    reopen(container, open);
    container.querySelectorAll('.hv-screen.enter').forEach((s) => { s.classList.remove('enter'); s.classList.add('still'); });
    container.hidden = false;
    still.remove();
    scrollToIn(container, y);
    rollFigures(container);
    levelWatch(container);
  }
}

// Where something sits on screen, noted before a form opens in or near it. redraw() keeps the scroll NUMBER, and once a tall form has
// gone that number is a different place on the page: saving a cost on Plan landed on Renewals (4 Dec 2026).
export function spotOf(container, selector) {
  const el = [...container.querySelectorAll(selector)].find((e) => e.offsetParent);
  return el ? { selector, top: el.getBoundingClientRect().top, y: scrollOf(container) } : null;
}

// Put it back where it was on screen. If it has gone (removed), the screen returns to the scroll it had then.
export function backTo(container, spot) {
  if (!spot) return;
  const el = [...container.querySelectorAll(spot.selector)].find((e) => e.offsetParent);
  if (el) scrollByIn(container, el.getBoundingClientRect().top - spot.top);
  else scrollToIn(container, spot.y);
}

// A form just opened: its top goes just under the header, never behind it and never half way down the form.
export function showStart(el) {
  if (!el) return;
  const under = () => scrollByIn(el, el.getBoundingClientRect().top - topLine(el) - 8);
  under();
  // The header grows smaller as the page scrolls, so it is measured once more after the first move.
  requestAnimationFrame(under);
}

// A folded section is known by its kind and its heading, less any figures in
// it: "7 paid · 2 skipped" is still the same section once it reads "8 paid".
// Two sections with the same heading are told apart by their order.
function sectionKeys(container) {
  const seen = new Map();
  return [...container.querySelectorAll('details')].map((d) => {
    const heading = (d.querySelector(':scope > summary')?.textContent || '').replace(/[\d,.₹−-]+/g, '').replace(/\s+/g, ' ').trim();
    // A section with an id is known by it: its status ("Drive 2 min ago") changes with what you just did.
    // A section with an id is known by it: its status ("Drive 2 min ago") changes with what you just did.
    const base = d.id ? `#${d.id}` : `${d.className}|${heading}`;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    return { d, key: `${base}|${n}` };
  });
}

export function openSections(container) {
  return new Set(sectionKeys(container).filter((s) => s.d.open).map((s) => s.key));
}

export function reopen(container, open) {
  if (!open.size) return;
  for (const { d, key } of sectionKeys(container)) if (open.has(key)) d.open = true;
}
