// How a new version takes over a running app. Moved out of js/app.js in 9.0.1 (13 Dec 2026) so that a change to screens or routing no
// longer needs the four slow update checks (updateflow, coldopen, versionswap, bootstuck): they now follow this file, js/version.js and
// sw.js (tools/release/shortmap.py). Nothing here was changed in the move.
//
// What it needs from the app, given once by wireUpdates(): the screen on show, whether something is open or typed on it, when the screen
// was last touched, and the banner that asks for a reload.
import { versionStatus, BUILD, pokeUpdate, newestBuild, startFresh, noteUpdate } from './version.js';

let app = { screen: () => '', busy: () => false, touchedAt: () => 0, notice: () => {} };

// Tells you, rather than leaving you to wonder, when the copy you are looking
// at has been superseded by one already downloaded in the background.
/* Has this tab already reloaded itself to reach this build?
 *
 * Reloading to pick up a new version is only safe once, per version. The
 * files are cached by the new worker before it takes control, so between
 * those two moments a reload serves the OLD files again, finds the same
 * newer cache sitting there, and reloads again: the app appeared to flicker
 * through several loads before settling. This remembers the build it
 * reloaded for, so it can never happen twice for the same one.
 */
function reloadedAlreadyFor(build) {
  const KEY = 'kawach-reloaded-for';
  try {
    if (sessionStorage.getItem(KEY) === String(build)) return true;
    sessionStorage.setItem(KEY, String(build));
  } catch {
    // No session storage (a private window): fall back to not reloading on
    // its own, which is the safe direction - the banner still offers it.
    return true;
  }
  return false;
}

/* A new version replaces the old one by itself (17 Nov 2026: on History, Plan and Settings it only downloaded, and a person had to find
 * "Check for update" in Settings to get it). Reloading is right as soon as the new worker is in charge, unless it would throw something away,
 * and it should not happen under a finger:
 *   - out of sight (the app in the background), any time: nobody sees it;
 *   - in sight, once the screen has been left alone for four seconds;
 *   - never with something typed, an import being checked, or a box open (app.busy, js/app.js workInProgress);
 * and it comes back to the screen the person was on. */

// A reload lands on the new files only once the new worker has taken over, and it deletes the older copies when it does: no copy older
// than the newest one means it has.
async function newCopyIsInCharge(newest) {
  try {
    const builds = (await caches.keys()).map((k) => Number((k.match(/v(\d+)$/) || [])[1])).filter(Number.isFinite);
    return builds.every((b) => b >= newest);
  } catch {
    return false;
  }
}

const AFTER_UPDATE = 'kawach-after-update';
const COMES_BACK_TO = new Set(['summary', 'accounts', 'plan', 'transactions', 'coach', 'settings', 'categories', 'recap']);

// The screen the person was on when the new copy swapped in, once: read and cleared on the next start. `exists` says whether the app
// still has that screen.
export function takeAfterUpdate(exists) {
  try {
    const x = JSON.parse(sessionStorage.getItem(AFTER_UPDATE));
    sessionStorage.removeItem(AFTER_UPDATE);
    return x && Date.now() - x.at < 60000 && COMES_BACK_TO.has(x.view) && exists(x.view) ? x.view : null;
  } catch {
    return null;
  }
}

let movingToNewCopy = false;
async function moveToNewCopy() {
  if (movingToNewCopy) return true;
  const status = await versionStatus();
  if (!status.stale) return false;
  if (!(await newCopyIsInCharge(status.cached))) { noteUpdate(`waits: build ${status.cached} downloaded, the old copy still in charge`); return false; }
  if (app.busy()) { noteUpdate(`waits: ${app.screen()} has something open or typed`); return false; }
  if (document.visibilityState === 'visible' && Date.now() - app.touchedAt() < 4000) { noteUpdate('waits: screen in use'); return false; }
  // Last, because asking uses it up: one reload per version, so a copy that somehow did not take can never make the page flicker through loads.
  if (reloadedAlreadyFor(status.cached)) { noteUpdate(`waits: already reloaded once for ${status.cached}`); return false; }
  noteUpdate(`reloads for ${status.cached}`);
  movingToNewCopy = true;
  try { sessionStorage.setItem(AFTER_UPDATE, JSON.stringify({ view: app.screen(), at: Date.now() })); } catch { /* no storage: it opens on the usual screen */ }
  location.reload();
  return true;
}

/* The safety net under all of the above (18 Nov 2026: a phone still needed Settings -> Check for updates -> Reload). Everything above
 * waits for the browser to notice a new worker, and a phone can go a long time without doing so. So the app asks the server itself:
 * latest.json (written by every release, never cached) names the newest build. Behind it, it prods the browser, gives the normal
 * hand-over 20 seconds, and if the new copy still has not taken over, starts fresh: forgets the worker and offline copy and loads from
 * the server. The person's data lives in the database and is not touched. Same moments as the hand-over (hidden, or left alone for four
 * seconds, nothing open), once per build per tab so it can never loop. */
let newestKnown = 0;
let netWaiting = false;
const FRESH_KEY = 'kawach-fresh-for';
async function keepCurrent() {
  const newest = await newestBuild();
  if (newest == null || newest <= BUILD) return;
  newestKnown = newest;
  if (netWaiting) return;
  netWaiting = true;
  noteUpdate(`server has ${newest}`);
  pokeUpdate();
  setTimeout(async () => {
    netWaiting = false;
    if (await moveToNewCopy()) return;
    if (movingToNewCopy) return;
    if (app.busy()) { noteUpdate('fresh start waits: something open or typed'); return; }
    if (document.visibilityState === 'visible' && Date.now() - app.touchedAt() < 4000) return;
    // Starting fresh with no network would leave nothing to load: only when the server answers right now. Asked BEFORE the once-only
    // promise is used, or a dropped connection here used it up and the phone never tried again.
    if ((await newestBuild()) == null) { noteUpdate('fresh start waits: server not answering'); return; }
    // Once per build per ten minutes, not once per tab for good: a start that did not take is tried again later, and a loop is still
    // impossible (a phone that is still behind is reloaded at most six times an hour).
    try {
      const [was, at] = String(sessionStorage.getItem(FRESH_KEY) || '').split('@');
      if (was === String(newest) && Date.now() - Number(at) < 600000) return;
      sessionStorage.setItem(FRESH_KEY, `${newest}@${Date.now()}`);
    } catch { return; /* no storage, so no way to promise it happens once */ }
    noteUpdate(`starts fresh for ${newest}`);
    movingToNewCopy = true;
    try { sessionStorage.setItem(AFTER_UPDATE, JSON.stringify({ view: app.screen(), at: Date.now() })); } catch { /* opens on the usual screen */ }
    await startFresh();
  }, 20000);
}

// The banner's Reload: a plain reload shows the old copy again when the browser never fetched the new one; then start fresh.
export async function reloadToNewest() {
  if (newestKnown > BUILD && !(await newCopyIsInCharge(newestKnown))) startFresh();
  else window.location.reload();
}

/* 7.21 (21 Nov 2026: a phone sat on 7.16 with 7.20 out; the splash said "updating" and the old version opened anyway). Everything above
 * waits for a quiet moment on a screen that is already showing, and a phone is rarely left alone for four seconds, so the old copy could
 * stay for days. The one moment nobody is using the app is the opening itself, with the splash up and nothing drawn: if the server already
 * holds a newer build, switch to it there, before the first screen, instead of drawing the old one. It loads straight from the server
 * (the worker and its offline copy are forgotten, the person's data is not touched) and the new worker installs afterwards in the
 * background. Once per build per ten minutes (kept on the device, not in the tab), so a copy that does not take can never loop; no answer
 * from the server in 1.5 s means open as usual (offline, or a bad line); never over a share or a Google sign-in coming back. */
const SPLASH_FRESH = 'kawach-splash-fresh';
export async function freshAtSplash() {
  const q = new URLSearchParams(location.search);
  if (q.has('shared') || q.has('drive')) return false;
  const newest = await Promise.race([newestBuild(), new Promise((r) => setTimeout(() => r(null), 1500))]);
  if (newest == null || newest <= BUILD) return false;
  try {
    const [was, at] = String(localStorage.getItem(SPLASH_FRESH) || '').split('@');
    if (was === String(newest) && Date.now() - Number(at) < 600000) { noteUpdate(`opening: server has ${newest}, already tried a minute ago`); return false; }
    localStorage.setItem(SPLASH_FRESH, `${newest}@${Date.now()}`);
  } catch { return false; /* no storage, so no way to promise it happens once */ }
  noteUpdate(`opening: server has ${newest}, starting fresh before the first screen`);
  await startFresh();
  return true;
}

// hooks: { screen(), busy(), touchedAt(), notice(message, buttonLabel) }
export function wireUpdates(hooks) {
  app = hooks;
  setTimeout(keepCurrent, 3000);
  setInterval(keepCurrent, 120000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepCurrent(); });
  let waitingSince = 0;
  let timer = null;
  // Looks now; if the moment is not right, looks again in a few seconds. The strip with a button is only for a copy that has waited a
  // while because the person has been busy the whole time.
  const check = async () => {
    if (await moveToNewCopy()) return;
    if (!(await versionStatus()).stale) {
      clearInterval(timer);
      timer = null;
      waitingSince = 0;
      return;
    }
    waitingSince ||= Date.now();
    if (Date.now() - waitingSince > 20000) app.notice('A new version is ready', 'Reload');
    timer ||= setInterval(check, 4000);
  };
  check();

  if ('serviceWorker' in navigator) {
    // Only meaningful if something was already controlling the page: on a first-ever install there is no older version to be stale against.
    const hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (hadController) check();
    });
    // Where a download of the new copy gets to (installing, installed, activated, or redundant = it failed), kept in the update log:
    // a phone that never updates can then say whether the download starts, finishes or dies (7.21).
    const track = (w) => {
      if (!w || !hadController) return;
      noteUpdate(`new copy ${w.state}`);
      w.addEventListener('statechange', () => noteUpdate(`new copy ${w.state}`));
    };
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;
      track(reg.installing || reg.waiting);
      reg.addEventListener('updatefound', () => track(reg.installing));
    }).catch(() => {});
  }

  // Leaving the app is the best moment (nobody sees the reload); coming back is a natural moment to ask for a newer copy.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') pokeUpdate();
    check();
  });
}
