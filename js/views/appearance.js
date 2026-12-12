/* How it looks: the few things a person may choose that help them read, save battery or say where they are. Choosing one saves and repaints
 * the whole app at once, which is a better look at it than a preview panel (the layout previews went with the layouts in 5.90, their code
 * in 5.92). Five things in one card, 5.93: where you are, text size, motion, the screen Kawach opens on, and the order of lists folded away.
 * The colours are chosen with the half-moon button at the top of Summary (Follow the sun, Light, Dark), so they are not here.
 */
import { CHOICES, appearance, setAppearance } from '../appearance.js';
import { showToast } from '../toast.js';
import { orderDir, setOrderDir, azWords } from '../list-order.js';
import { CITIES, getPlace, setCity, useMyLocation, sunTimes, moonAt } from '../sun-moon.js';
import { mixOn } from '../mix.js';
import { openSheet, pickOne } from '../mix-sheet.js';

// One short line under Motion for the choice made; the long notes in js/appearance.js are not shown here.
const MOTION_NOTE = { alive: 'The water breathes and the sky follows the hour.', calm: 'Only what answers a touch moves.', still: 'Nothing moves.' };
// The three orders are pick-lists: their option names ("The order you arranged") are too long for a row of three buttons.
const ORDERS = [['plan', 'Fixed costs on Plan'], ['accountOrder', 'Accounts'], ['categoryOrder', 'Categories']];

export async function render(container) {
  if (mixOn()) {
    drawMix(container);
    return;
  }
  container.innerHTML = '<div id="look-cards"></div>';
  draw(container);
  wire(container);
}

/* 9.0 Mix (the owner's 9.15 H1): three rows of buttons, where you are as one row, and the order of lists as rows that each open (what
 * it is ordered by, which way round). Everything saves the moment it is chosen, as before. */
const placeName = () => (getPlace().device ? 'My location' : getPlace().name);
const orderValue = (name) => `${(CHOICES[name].options.find((o) => o.value === appearance(name)) || {}).label || ''}${orderDir(name) === -1 ? ', other way round' : ''}`;
const chev = '<i class="mxq-chev" aria-hidden="true"></i>';
function vsw(name) {
  const spec = CHOICES[name], current = appearance(name);
  return `<div class="mx-vsw" role="group" aria-label="${spec.label}">${spec.options.map((o) => `<button type="button" data-look="${name}" data-v="${o.value}" aria-pressed="${o.value === current}">${o.label}</button>`).join('')}</div>`;
}
function drawMix(container) {
  container.innerHTML = `<div class="mxq look-mx">
    <h4 class="mx-sh">Text size</h4>${vsw('text')}
    <h4 class="mx-sh">Motion<small id="motion-note">${MOTION_NOTE[appearance('motion')] || ''}</small></h4>${vsw('motion')}
    <h4 class="mx-sh">When Kawach opens</h4>${vsw('opening')}
    <ul class="mxq-list"><li role="button" tabindex="0" id="mx-where"><span class="mx-lnm">Where you are<small id="where-line" role="status">${whereLine()}</small></span><span class="mxq-r"><span id="where-name">${placeName()}</span>${chev}</span></li></ul>
    <h4 class="mx-sh">Order of lists</h4>
    <ul class="mxq-list">${ORDERS.map(([name, label]) => `<li role="button" tabindex="0" data-order="${name}"><span class="mx-lnm">${label}</span><span class="mxq-r"><span class="look-ov">${orderValue(name)}</span>${chev}</span></li>`).join('')}</ul>
    <p class="mxq-sm">Each opens: what it is ordered by, and which way round.</p>
  </div>`;
  const root = container.querySelector('.look-mx');
  root.querySelectorAll('[data-look]').forEach((b) =>
    b.addEventListener('click', () => {
      const name = b.dataset.look;
      if (!setAppearance(name, b.dataset.v)) {
        showToast('Could not save that on this device');
        return;
      }
      root.querySelectorAll(`[data-look="${name}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (name === 'motion') root.querySelector('#motion-note').textContent = MOTION_NOTE[b.dataset.v] || '';
    })
  );
  const where = async () => {
    const p = getPlace();
    const v = await pickOne({
      title: 'Where you are',
      rows: [{ value: '', label: 'Use my location', sub: 'Asked once, kept on this phone', on: Boolean(p.device) }, ...['Middle of India', ...azWords(Object.keys(CITIES).filter((c) => c !== 'Middle of India'))].map((c) => ({ value: c, label: c, on: !p.device && c === p.name }))],
      note: 'Only so the sun and moon sit where they really are. Nothing is sent.',
    });
    if (v === null) return;
    const line = root.querySelector('#where-line');
    if (v === '') {
      line.textContent = 'Asking your phone…';
      try {
        await useMyLocation();
      } catch (err) {
        line.textContent = err.message;
        return;
      }
    } else setCity(v);
    line.textContent = whereLine();
    root.querySelector('#where-name').textContent = placeName();
  };
  const order = (name, label, li) =>
    openSheet({
      title: label,
      body: `<span class="mxq-lab">Ordered by</span><ul class="mxq-list mxq-radio" role="radiogroup" aria-label="Ordered by">${CHOICES[name].options.map((o) => `<li role="radio" tabindex="0" data-by="${o.value}" aria-checked="${o.value === appearance(name)}"><span class="mx-lnm">${o.label}<small>${o.note || ''}</small></span><span class="mxq-dot${o.value === appearance(name) ? ' on' : ''}" aria-hidden="true"></span></li>`).join('')}</ul>
        <span class="mxq-lab">Which way round</span><ul class="mxq-list mxq-radio" role="radiogroup" aria-label="Which way round">${[['normal', 'As described'], ['reverse', 'The other way round']].map(([v, l]) => `<li role="radio" tabindex="0" data-dir="${v}" aria-checked="${(orderDir(name) === -1) === (v === 'reverse')}"><span class="mx-lnm">${l}</span><span class="mxq-dot${(orderDir(name) === -1) === (v === 'reverse') ? ' on' : ''}" aria-hidden="true"></span></li>`).join('')}</ul>`,
      onOpen: (box) => {
        const pick = (row) => {
          if (row.dataset.by) {
            if (!setAppearance(name, row.dataset.by)) return showToast('Could not save that on this device');
          } else setOrderDir(name, row.dataset.dir);
          const group = row.parentElement;
          group.querySelectorAll('li').forEach((x) => {
            x.setAttribute('aria-checked', String(x === row));
            x.querySelector('.mxq-dot').classList.toggle('on', x === row);
          });
          li.querySelector('.look-ov').textContent = orderValue(name);
        };
        box.addEventListener('click', (e) => {
          const row = e.target.closest('li[role="radio"]');
          if (row) pick(row);
        });
        box.addEventListener('keydown', (e) => {
          const row = e.target.closest('li[role="radio"]');
          if (row && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            pick(row);
          }
        });
      },
    });
  const onRow = (li, fn) => {
    li.addEventListener('click', fn);
    li.addEventListener('keydown', (e) => {
      if (e.target === li && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        fn();
      }
    });
  };
  onRow(root.querySelector('#mx-where'), where);
  root.querySelectorAll('[data-order]').forEach((li) => onRow(li, () => order(li.dataset.order, li.querySelector('.mx-lnm').textContent, li)));
}

/* Where you are: only so the sun and moon can be put where they really are. A city from the list, or one tap on the phone's own location;
 * either is kept on this device and nothing is sent. */
const clock = (ms) => (ms == null ? 'not today' : new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
function whereLine() {
  const now = Date.now(), p = getPlace(), s = sunTimes(now - 3 * 3600e3, p), m = moonAt(now, p.lat, p.lon);
  return `Sunrise ${clock(s.rise)} · sunset ${clock(s.set)} · moon ${Math.round(m.fraction * 100)}% lit`;
}
function whereGroup() {
  const p = getPlace();
  return `
    <div class="hl-group" id="where-card">
      <div class="hl-label">Where you are</div>
      <div class="hl-where">
        <select id="where-city" class="k-select" aria-label="City">
          ${p.device ? '<option value="" selected>My location</option>' : ''}
          ${['Middle of India', ...azWords(Object.keys(CITIES).filter((c) => c !== 'Middle of India'))].map((c) => `<option value="${c}"${!p.device && c === p.name ? ' selected' : ''}>${c}</option>`).join('')}
        </select>
        <button type="button" class="hl-btn" id="where-device">Use my location</button>
      </div>
      <p class="hl-note" id="where-line" role="status">${whereLine()}</p>
    </div>`;
}

// A row of buttons, one lit: a radio group underneath, so the keyboard and the screen reader get the real thing.
function segGroup(name) {
  const spec = CHOICES[name], current = appearance(name);
  return `
    <div class="hl-group" role="radiogroup" aria-label="${spec.label}">
      <div class="hl-label">${spec.label}</div>
      <div class="hl-seg">${spec.options.map((o) => `<label class="hl-opt"><input type="radio" name="look-${name}" value="${o.value}"${o.value === current ? ' checked' : ''}><span>${o.label}</span></label>`).join('')}</div>
      ${name === 'motion' ? `<p class="hl-note" id="motion-note">${MOTION_NOTE[current] || ''}</p>` : ''}
    </div>`;
}

function orderGroup([name, label]) {
  const current = appearance(name);
  return `
    <label class="hl-group hl-order">
      <span class="hl-label">${label}</span>
      <select class="k-select hl-pick" data-look="${name}">${CHOICES[name].options.map((o) => `<option value="${o.value}"${o.value === current ? ' selected' : ''}>${o.label}</option>`).join('')}</select>
      <select class="k-select hl-pick" data-dir="${name}" aria-label="${label}: which way round">
        <option value="normal"${orderDir(name) === 1 ? ' selected' : ''}>As described</option>
        <option value="reverse"${orderDir(name) === -1 ? ' selected' : ''}>The other way round</option>
      </select>
    </label>`;
}

function draw(container) {
  container.querySelector('#look-cards').innerHTML = `
    <div class="hl-card">${whereGroup()}${segGroup('text')}${segGroup('motion')}${segGroup('opening')}</div>
    <details class="hl-fold"><summary>Order of lists</summary><div class="hl-card hl-card--in">${ORDERS.map(orderGroup).join('')}</div></details>`;
}

function wire(container) {
  const line = () => container.querySelector('#where-line');
  container.addEventListener('click', async (e) => {
    if (!e.target.closest('#where-device')) return;
    const l = line();
    l.textContent = 'Asking your phone…';
    try {
      await useMyLocation();
      const sel = container.querySelector('#where-city');
      if (sel && !sel.querySelector('option[value=""]')) sel.insertAdjacentHTML('afterbegin', '<option value="">My location</option>');
      if (sel) sel.value = '';
      l.textContent = whereLine();
    } catch (err) {
      l.textContent = err.message;
    }
  });
  container.addEventListener('change', (e) => {
    const t = e.target;
    if (t.id === 'where-city') {
      if (!t.value) return;
      setCity(t.value);
      line().textContent = whereLine();
      return;
    }
    // A radio of the rows of buttons, or one of the three order lists: saved at once, and the screen is not redrawn (that would scroll the
    // person away from the choice they just made).
    if (t.dataset.dir) { setOrderDir(t.dataset.dir, t.value); return; }
    const name = t.matches('input[type="radio"]') ? t.name.replace(/^look-/, '') : t.dataset.look;
    if (!name) return;
    if (!setAppearance(name, t.value)) {
      showToast('Could not save that on this device');
      return;
    }
    if (name === 'motion') container.querySelector('#motion-note').textContent = MOTION_NOTE[t.value] || '';
  });
}
