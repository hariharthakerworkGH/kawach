// The sky (mockups/8.0-full): a band behind the header of every screen, with stars and a low hill.
// js/sun-moon.js works out the sun for the date, the time and the person's place; this draws the band.
//   - "Follow the sun" alone shows an orb: a flat crescent after dark, a disc by day, as the 8.0 mockup draws them. Light and Dark show none.
//   - the two skies of the mockup and nothing in between: ink blue with 46 fixed stars after dark, cream by day, and one low hill
//   - one hard step a day, at sunrise and at sunset, when the page's colours swap (js/looks.js, "Follow the sun")
//   - scroll the page and the band folds up to a slim bar, so lists get the room
// The band lives inside the header, behind its buttons and title, and covers no text. Nothing here loops: it is set again once a minute.
//   alive and calm: drawn   still: no sky at all (the colours still follow the sun).
import { isDay } from './sun-moon.js';
import { appearance } from './appearance.js';

const root = document.documentElement;
const rgb = (c) => c.map(Math.round).join(',');
// The two skies of mockups/8.0-full (index.html tokens --sky1, --sky2, --hill): top colour, horizon colour, hill colour.
const SKY = { night: { top: [6, 9, 20], hz: [18, 26, 47], hill: [22, 31, 56] }, day: { top: [239, 230, 210], hz: [245, 243, 236], hill: [223, 230, 217] } };
let layer = null;

function build() {
  const el = document.createElement('div');
  el.className = 'hv-sky';
  el.setAttribute('aria-hidden', 'true');
  // The mockup's own star field: seed 7, 46 stars, four draws each (x, y, size, brightness). Fixed, never twinkling.
  let seed = 7, dots = '';
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) dots += `<circle cx="${(rnd() * 390).toFixed(0)}" cy="${(rnd() * 70).toFixed(0)}" r="${(rnd() * 0.8 + 0.3).toFixed(2)}" opacity="${(rnd() * 0.5 + 0.25).toFixed(2)}"/>`;
  el.innerHTML = `<div class="hv-sky__art"><svg class="hv-sky__stars" viewBox="0 0 390 112" preserveAspectRatio="none">${dots}</svg>
    <svg class="hv-orb hv-flat" viewBox="0 0 40 40" width="40" height="40"><mask id="hv-crescent"><rect width="40" height="40" fill="#fff"/><circle cx="25" cy="15" r="11" fill="#000"/></mask>
      <g class="hv-crescent"><circle cx="18" cy="20" r="12" mask="url(#hv-crescent)"/></g>
      <g class="hv-disc"><circle cx="20" cy="20" r="11"/><circle cx="20" cy="20" r="16" fill="none" stroke-opacity=".28" stroke-width="1"/></g></svg></div>
    <svg class="hv-sky__ridge" viewBox="0 72 390 40" preserveAspectRatio="none"><path class="hv-sky__far" d="M0 112V92C50 80 110 88 175 80S310 72 390 84V112Z"/></svg>`;
  return el;
}

export function paintSkyLayer() {
  const header = document.querySelector('.app-header');
  const want = root.dataset.motion !== 'still' && !!header;
  if (!want) {
    layer?.remove();
    layer = null;
    root.removeAttribute('data-sky-real');
    return;
  }
  if (!layer || !layer.isConnected) { layer = build(); header.prepend(layer); }
  root.setAttribute('data-sky-real', '');
  // The sky agrees with the page: ink blue behind a dark page, cream behind a light one, in all three colour modes (the mockup has no other skies).
  const dark = root.dataset.theme === 'dark';
  const sky = dark ? SKY.night : SKY.day;
  const set = (k, v) => layer.style.setProperty(k, v);
  set('--sky-top', `rgb(${rgb(sky.top)})`);
  set('--sky-hz', `rgb(${rgb(sky.hz)})`);
  set('--hill', `rgb(${rgb(sky.hill)})`);
  set('--stars', dark ? '1' : '0');
  // The phone's own bar above the app takes the sky's top colour, so the sky runs up under it without a black strip.
  // After thirty quiet seconds the app dims by 14% at night and 4% on the light page (.hv-doze in css/haven-motion.css); the phone's bar does not, so it is dimmed with the page or a seam shows.
  const doze = root.hasAttribute('data-dozing') && root.dataset.motion === 'alive' ? (dark ? 0.14 : 0.04) : 0;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute('content', `rgb(${rgb(sky.top.map((v) => v * (1 - doze)))})`);
  // A title longer than the lane allows pushes the lane right, so a moon disc never sits on its letters; the usual titles never do.
  const title = header.querySelector('#view-title');
  const width = header.clientWidth || window.innerWidth;
  // the box of the title's own letters (the element can also hold a status mark or a button that is not part of the words)
  const words = document.createRange();
  const walker = title ? document.createTreeWalker(title, NodeFilter.SHOW_TEXT) : null;
  let first = null;
  let last = null;
  while (walker && walker.nextNode()) {
    if (!walker.currentNode.nodeValue.trim()) continue;
    first = first || walker.currentNode;
    last = walker.currentNode;
  }
  if (first) {
    words.setStart(first, 0);
    words.setEnd(last, last.nodeValue.length);
  }
  const titleEnd = title && title.textContent.trim() ? words.getBoundingClientRect().right - header.getBoundingClientRect().left : 0;
  // The sun and the moon belong to "Follow the sun" alone (28 Nov 2026): Light and Dark are plain colours with no orb. Drawn as in the 8.0 mockup:
  // a flat crescent after dark, a disc with a ring by day, in one spot on every screen (x 262 of 390, y 14). A long title ("Backup & Settings")
  // that reaches it hides it rather than sit on the letters.
  const follow = appearance('colour') === 'sun';
  const orb = layer.querySelector('.hv-flat');
  orb.style.opacity = follow && !(titleEnd + 8 > 0.6718 * width - 20) ? '1' : '0';
  orb.dataset.look = dark ? 'night' : 'day';
  set('--glow', 'transparent');
}

let lastDay = null;
// Follow the sun: when the sun crosses the horizon the page swaps its colours, with the same sweep as the day/night button.
async function tick() {
  paintSkyLayer();
  if (appearance('colour') !== 'sun') { lastDay = null; return; }
  const day = isDay(Date.now());
  if (lastDay !== null && day !== lastDay) {
    try {
      const [{ applyTheme }, { sweepTheme }] = await Promise.all([import('./appearance.js'), import('./haven-motion.js')]);
      sweepTheme(() => { applyTheme(); paintSkyLayer(); });
    } catch { /* the colours swap at the next open */ }
  }
  lastDay = day;
}

// The band folds once the page has been scrolled a little, and opens again at the very top (two thresholds, so it never flutters at the edge).
let folded = false;
function fold() {
  const header = document.querySelector('.app-header');
  if (!header) return;
  const y = window.scrollY;
  if (!folded && y > 8) folded = true;
  else if (folded && y <= 2) folded = false;
  else return;
  header.classList.toggle('lg-fold', folded);
}

export function startSky() {
  // Whatever happens, the page never sits scrolled sideways: put it back the moment it is.
  addEventListener('scroll', () => { if (window.scrollX !== 0) window.scrollTo(0, window.scrollY); fold(); }, { passive: true });
  tick();
  setInterval(tick, 60 * 1000);
  document.addEventListener('visibilitychange', tick);
  addEventListener('hv-motion', paintSkyLayer);
  // a new place: the sun moves, and the colours may swap
  addEventListener('hv-where', async () => {
    paintSkyLayer();
    if (appearance('colour') === 'sun') {
      const { applyTheme } = await import('./appearance.js');
      applyTheme();
      lastDay = isDay(Date.now());
      paintSkyLayer();
    }
  });
  new MutationObserver(paintSkyLayer).observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-motion', 'data-dozing'] });
}
