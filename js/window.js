/* A screen in a floating window (9.6, the owner's picks W1 and P on mockups/9.22-windows): a card 10 px off the edges near the bottom,
 * its title and Close on top, the page you were on dimmed behind it. js/app.js decides what goes in it and what Close means; this is
 * the box: its markup, its focus, the page held still behind it and its place above the phone's keyboard. */
import { holdFocus } from './overlay.js';

// The screens that open as a window. Everything else is a page, and so is an import once its table is up for checking.
export const WINDOWS = new Set(['inbox', 'several', 'import', 'bills', 'recap', 'coach', 'appearance', 'categories', 'policies', 'workreport']);

/* shut: a tap on Close, or beside the window. The caller appends the screen itself to `host`. */
export function makeWindow({ shut, beside }) {
  const dim = document.createElement('div');
  dim.className = 'win-dim';
  dim.dataset.keepLive = ''; // or a tap on it falls through (js/overlay.js)
  const box = document.createElement('section');
  box.className = 'win';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = '<div class="win-hd"><b></b><button type="button" class="mxq-lnk win-shut">Close</button></div><div class="win-in"></div>';
  dim.addEventListener('click', beside);
  box.querySelector('.win-shut').addEventListener('click', shut);
  let release = () => {};
  return {
    box,
    host: box.querySelector('.win-in'),
    title(text) {
      box.setAttribute('aria-label', text);
      box.querySelector('.win-hd b').textContent = text;
    },
    open() {
      document.body.append(dim, box);
      document.documentElement.classList.add('win-open');
      release = holdFocus(box, { initial: '.win-shut' });
    },
    remove() {
      release();
      document.documentElement.classList.remove('win-open');
      dim.remove();
      box.remove();
    },
  };
}

/* The phone's keyboard covers the bottom of the screen without making the page shorter: its height is kept in --kb, which every
 * window's bottom edge and height allow for (css/mix.css), and the box being typed in is kept in sight. */
export function wireKeyboard() {
  const view = window.visualViewport;
  if (!view) return;
  let was = 0;
  const fit = () => {
    const gap = Math.round(window.innerHeight - view.height - view.offsetTop);
    const kb = gap > 80 ? gap : 0; // less than that is the browser's own bar coming and going
    if (kb === was) return;
    was = kb;
    document.documentElement.style.setProperty('--kb', `${kb}px`);
    const on = document.activeElement;
    if (kb && on?.closest('.win, .mxq-sheet, .hv-sheet')) requestAnimationFrame(() => on.scrollIntoView({ block: 'nearest' }));
  };
  view.addEventListener('resize', fit);
  view.addEventListener('scroll', fit);
}
