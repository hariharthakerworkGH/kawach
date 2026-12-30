// Bump this on every deploy that changes any cached file, otherwise
// installed phones keep serving the old version from cache.
//
// Keep the number identical to BUILD in js/version.js (the hidden release
// counter, not the version people see). The app compares
// the two at runtime to tell the user when they are looking at a stale copy,
// so they must move together.
const CACHE_NAME = 'expense-tracker-v385';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/tokens.css',
  './css/style.css',
  './css/dna.css',
  './css/looks.css',
  './css/style-tactile.css',
  './css/haven-proto.css',
  './css/style-haven.css',
  './css/haven-motion.css',
  './css/fit.css',
  './css/compact.css',
  './css/ledger.css',
  './css/v8.css',
  './css/mix.css',
  './fonts/Geist-Variable.woff2',
  './fonts/BricolageGrotesque-Latin.woff2',
  './fonts/BricolageGrotesque-LatinExt.woff2',
  './js/app.js',
  './js/explain.js',
  './js/appearance.js',
  './js/looks.js',
  './js/views/appearance.js',
  './js/db.js',
  './js/records.js',
  './js/overlay.js',
  './js/statement-text.js',
  './js/config.js',
  './js/format.js',
  './js/billing-cycle.js',
  './js/account-metrics.js',
  './js/backup.js',
  './js/reconciliation.js',
  './js/recurring.js',
  './js/anomalies.js',
  './js/pdf-text.js',
  './js/merchant-rules.js',
  './js/merchant-seed.js',
  './js/mix.js',
  './js/mix-money.js',
  './js/mix-sheet.js',
  './js/window.js',
  './js/bill-pay.js',
  './js/reimbursable.js',
  './js/people.js',
  './js/ca-export.js',
  './js/tax-pack.js',
  './js/xlsx.js',
  './js/pdf-write.js',
  './js/transfers.js',
  './js/upi-people.js',
  './js/ui.js',
  './js/splits.js',
  './js/budgets.js',
  './js/category-style.js',
  './js/reminders.js',
  './js/toast.js',
  './js/dialog.js',
  './js/icons.js',
  './js/category-icons.js',
  './js/category-match.js',
  './js/install.js',
  './js/drive.js',
  './js/auto-backup.js',
  './js/local-copies.js',
  './js/work-report.js',
  './js/views/workreport.js',
  './js/views/several.js',
  './js/redraw.js',
  './js/frequency.js',
  './js/planner.js',
  './js/sync.js',
  './js/spending-month.js',
  './js/version.js',
  './js/update.js',
  './js/alerts.js',
  './js/alert-inbox.js',
  './js/free-to-spend.js',
  './js/free-to-spend-parts.js',
  './js/cash.js',
  './js/list-order.js',
  './js/haven-ui.js',
  './js/haven-motion.js',
  './js/haven-life.js',
  './js/haven-sky.js',
  './js/haven-record.js',
  './js/month-parts.js',
  './js/net.js',
  './js/haven-sheet.js',
  './js/commitments.js',
  './js/duplicates.js',
  './js/loans.js',
  './js/pf.js',
  './js/diagnostics.js',
  './js/card-switch.js',
  './js/marker.js',
  './js/parsers/hdfc-card-current-text.js',
  './js/parsers/icici-credit-card-current.js',
  './js/views/inbox.js',
  './js/views/setup.js',
  './js/views/coach.js',
  './js/views/add.js',
  './js/views/categories.js',
  './js/views/summary.js',
  './js/views/summary-looks.js',
  './js/todo-seen.js',
  './js/tips.js',
  './js/views/plan-add.js',
  './js/views/plan-looks.js',
  './js/views/transactions.js',
  './js/views/accounts.js',
  './js/views/import.js',
  './js/views/settings.js',
  './js/views/plan.js',
  './js/views/recap.js',
  './js/share-month.js',
  './js/split-sheet.js',
  './js/views/policies.js',
  './js/policies.js',
  './js/views/bills.js',
  './js/bills.js',
  './js/parsers/registry.js',
  './js/parsers/csv.js',
  './js/parsers/any-bank.js',
  './js/tour.js',
  './js/business.js',
  './js/brand.js',
  './js/calendar.js',
  './js/charts.js',
  './js/goals.js',
  './js/subscriptions.js',
  './js/lock.js',
  './js/card-smarts.js',
  './js/rewards.js',
  './js/renewal-plan.js',
  './js/renewal-moves.js',
  './js/views/renewal-move.js',
  './js/put-away.js',
  './js/move-money.js',
  './js/views/cost-sheet.js',
  './js/views/payback-sheet.js',
  './js/views/pay-window.js',
  './js/views/move-fields.js',
  './js/card-standing.js',
  './js/card-refunds.js',
  './js/alert-learning.js',
  './js/sheet-drag.js',
  './js/secret-sheet.js',
  './js/demo-flag.js',
  './js/demo.js',
  './js/demo-data.js',
  './js/demo-script.js',
  './js/demo-guide.js',
  './js/reorder-drag.js',
  './js/pull-refresh.js',
  './js/forecast.js',
  './js/flex-report.js',
  './js/whats-new.js',
  './js/guide.js',
  './js/password-field.js',
  './js/parsers/sbi-loan.js',
  './js/parsers/sbi-savings.js',
  './js/parsers/sbi-statement.js',
  './js/sun-moon.js',
  './js/import-safety.js',
  './js/parsers/payslip.js',
  './js/parsers/epfo-passbook.js',
  './js/parsers/hdfc-bank-savings.js',
  './js/parsers/hdfc-bank-savings-netbanking.js',
  './js/parsers/hdfc-credit-card.js',
  './js/parsers/icici-amazon-pay-credit-card.js',
  './js/parsers/secret-digits.js',
  './js/vendor/pdf.min.js',
  './js/vendor/pdf.worker.min.js',
  './icons/kawach-192.png',
  './icons/kawach-512.png',
  './icons/kawach-maskable-512.png',
  './icons/kawach-touch-icon.png',
  './icons/badge-96.png',
  './icons/kawach.svg',
  './icons/art/empty-wallet.svg',
  './icons/art/all-clear.svg',
  './icons/art/something-broke.svg',
];

/* The paths this version actually ships, resolved once.
 *
 * Everything else on the site - the design lab, the welcome page people are
 * invited with, the privacy policy - is fetched fresh every time. They used to
 * be cached on first visit by the rule below and then served from that copy
 * for ever, because the cache is read before the network and never rechecked.
 * A correction to the invite page or the privacy policy therefore never
 * reached anyone who had already opened it, and could not be published
 * without a new app version. None of those pages needs to work offline.
 */
const SHELL_PATHS = new Set(APP_SHELL.map((p) => new URL(p, self.location).pathname));

async function fetchWhole(url) {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (response.ok) return response;
      last = new Error(`${url} ${response.status}`);
    } catch (err) {
      last = err;
    }
    await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
  }
  throw last;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache: 'reload' goes to the server for every file. Without it the
      // browser's own HTTP cache can answer - GitHub Pages lets it keep files
      // for 10 minutes - and a new version would be installed holding copies
      // of the previous version's files: "Version 22" running version-21 code.
      // Each file is tried up to three times before the install gives up: one dropped connection or one 503 from the host
      // (it happens) used to fail the whole update, and the phone then stayed on the old version without a word.
      .then((cache) => Promise.all(APP_SHELL.map(async (url) => cache.put(url, await fetchWhole(url))))
        // caches.open() above named this cache before a single file arrived,
        // and the name is what the app reads to say a new version is ready.
        // A download that fails half way through therefore left an empty
        // cache claiming to be a version nothing could load. Clearing it
        // means a failed install leaves no trace and the next attempt, on a
        // better connection, starts clean.
        .catch(async (err) => {
          await caches.delete(CACHE_NAME);
          throw err;
        }))
      .then(() => self.skipWaiting())
  );
});

// Bank alerts shared into the app wait here until the page picks them up.
// Must match SHARE_CACHE in js/alert-inbox.js, and must survive the old-cache
// cleanup below or a share arriving during an update would be thrown away.
const SHARE_CACHE = 'share-inbox';

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== SHARE_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Something shared to the app from Android's share sheet. This has to be
  // handled here and never reach the network: GitHub Pages can't accept a
  // POST, and letting it through would send the bank alert's text - amount,
  // card digits, merchant - to GitHub's servers.
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith(receiveShare(event.request));
    return;
  }

  if (event.request.method !== 'GET') return;

  // Only the app's own files are served from the cache. Requests to anywhere
  // else - above all the GitHub API that sync talks to - must go straight to
  // the network untouched. Caching them meant sync kept reading the first copy
  // of your gist it ever fetched, so changes from your other device never
  // arrived and each device overwrote the gist with a merge against old data.
  if (url.origin !== self.location.origin) return;

  // The tour video streams straight from the network in pieces, and is never
  // kept: megabytes on every phone for a single watch.
  if (url.pathname.includes('/media/')) return;

  // Anything that is not part of the app itself goes to the network and is
  // never kept, so a page outside the app is never frozen at the copy someone
  // happened to see first.
  if (!SHELL_PATHS.has(url.pathname)) return;

  // The manifest is how the phone learns the app's name and icons, and it is
  // read by the operating system rather than by the app. Answered from the
  // cache it can say the icons are the old ones long after they changed,
  // which leaves a home screen showing a mark the app no longer uses. So it
  // is fetched fresh whenever there is a network, and only falls back to the
  // cached copy when there is not.
  if (url.pathname.endsWith('/manifest.webmanifest')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Page loads can carry a query string (the app is reopened at ./?shared=1
  // after a share). Match those to the cached page regardless, so it opens
  // offline and the request never goes to the network.
  const matchOptions = event.request.mode === 'navigate' ? { ignoreSearch: true } : undefined;

  event.respondWith(
    caches.match(event.request, matchOptions).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          // Never keep an error page: a 404 cached once would be served forever.
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
          }
          return response;
        })
        // A page that is not cached falls back to the app's own page; anything else (a script, a style) that cannot
        // be had is an honest failure, not the home page handed over as if it were that file.
        .catch(() => (event.request.mode === 'navigate' ? caches.match('./index.html') : Response.error()));
    })
  );
});

// Parks the shared text in the share cache, then reopens the app, which moves
// it into the alert inbox. Nothing is parsed here - the page owns that logic,
// so there is one parser, not two that can disagree.
async function receiveShare(request) {
  try {
    const form = await request.formData();
    const title = String(form.get('title') || '').trim();
    const text = String(form.get('text') || '').trim();
    const link = String(form.get('url') || '').trim();
    // Some apps repeat the start of the message as the title; don't double it.
    const parts = [title && !text.includes(title) ? title : '', text, link].filter(Boolean);
    if (parts.length) {
      const cache = await caches.open(SHARE_CACHE);
      const key = new URL(`./__shared__/${Date.now()}-${Math.random().toString(36).slice(2)}`, self.registration.scope).href;
      await cache.put(
        new Request(key),
        new Response(JSON.stringify({ text: parts.join('\n'), receivedAt: Date.now() }), {
          headers: { 'Content-Type': 'application/json' },
        })
      );
    }
  } catch (e) {
    // A malformed share still opens the app; there's just nothing to pick up.
  }
  // 303 turns the POST into a plain page load of the app.
  return Response.redirect(new URL('./?shared=1', self.registration.scope).href, 303);
}

/* ---------------------------------------------------------------------------
   Bill reminders.

   The app works out what you should be reminded about and writes it to the
   `settings` store (see js/reminders.js). All the worker does is check dates
   and show the notification, so there is no second copy of the billing logic
   here to drift out of step.
   --------------------------------------------------------------------------- */

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('expense-tracker');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readSetting(db, key, fallback) {
  return new Promise((resolve) => {
    if (!db.objectStoreNames.contains('settings')) return resolve(fallback);
    const req = db.transaction('settings').objectStore('settings').get(key);
    req.onsuccess = () => resolve(req.result ? req.result.value : fallback);
    req.onerror = () => resolve(fallback);
  });
}

async function writeSetting(db, key, value) {
  return new Promise((resolve) => {
    const tx = db.transaction('settings', 'readwrite');
    tx.objectStore('settings').put({ id: key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function showDueReminders() {
  const db = await openDB().catch(() => null);
  if (!db) return;
  if (!(await readSetting(db, 'remindersEnabled', false))) return;

  const schedule = await readSetting(db, 'reminderSchedule', []);
  const sent = new Set(await readSetting(db, 'remindersSent', []));
  const today = todayISO();
  let changed = false;

  for (const item of schedule) {
    if (sent.has(item.id) || item.notifyOn > today || item.dueDate < today) continue;
    await self.registration.showNotification(item.title, {
      body: item.body,
      tag: item.id,
      icon: './icons/kawach-192.png',
      badge: './icons/badge-96.png',
      data: { view: 'accounts' },
    });
    sent.add(item.id);
    changed = true;
  }

  if (changed) await writeSetting(db, 'remindersSent', [...sent]);
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'bill-reminders') event.waitUntil(showDueReminders());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const view = event.notification.data && event.notification.data.view;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.postMessage({ type: 'navigate', view: view || 'summary' });
          return client.focus();
        }
      }
      return self.clients.openWindow(`./#${view || 'summary'}`);
    })
  );
});

