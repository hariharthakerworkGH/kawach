import { getAll, remove, setSetting, getSetting, damagedRecords, removeDamaged } from '../db.js';
import { icon } from '../icons.js';
import { isDemo } from '../demo-flag.js';
import { exportEncrypted, decryptBackup, restoreBackup, undoInfo, undoRestore } from '../backup.js';
import { formatDateNice } from '../format.js';
import { remindersEnabled, reminderDaysBefore, permissionState, enableReminders, disableReminders, refreshSchedule } from '../reminders.js';
import { downloadDiagnosticReport } from '../diagnostics.js';
import { recentImports, undoImport } from '../import-safety.js';
import { isoLocal } from '../frequency.js';
import { caPeriods, caReport, toXlsx, toPdf, saveFile } from '../ca-export.js';
import { showToast } from '../toast.js';
import { askConfirm } from '../dialog.js';
import { getSyncConfig, saveSyncConfig, clearSyncConfig, syncNow, testToken, getSyncPassphrase, setSyncPassphrase, turnOnGoogleSync } from '../sync.js';
import { cycleAwareEnabled } from '../budgets.js';
import { CYCLE_SETTING_KEY } from '../spending-month.js';
import { redraw } from '../redraw.js';
import { playTour, shareKawach } from '../tour.js';
import { APP_VERSION, versionStatus, checkForUpdate, startFresh } from '../version.js';
import { mixOn } from '../mix.js';
import { wireRecordRow, startRecording } from '../haven-record.js';
import { pickOne } from '../mix-sheet.js';
import { CHOICES, appearance } from '../appearance.js';
import { enhancePasswords, checkPair, MIN_PASSPHRASE } from '../password-field.js';
import { moneyProfile, addBusiness, renameBusiness, removeBusiness, setBusinessGst, setCurrentSpace } from '../business.js';
import { notesFor, openNotes } from '../whats-new.js';
import { backupStatus, backupPassphrase, setBackupPassphrase, markFileBackup, signIn, hasGooglePass, backUpToDrive, listBackups, openDriveBackup } from '../drive.js';
import { escapeHtml } from '../ui.js';
import { getRecord, bioAvailable, enableLock, disableLock, setFingerprint, setAway, confirmPin, newRecoveryKey, AWAY } from '../lock.js';
import { showSecret } from '../secret-sheet.js';
import { setAutoBackup, runAutoBackup } from '../auto-backup.js';
import { listLocalCopies, readLocalCopy } from '../local-copies.js';

// Loaded each time the screen is drawn: the copy kept before the last restore, if any (js/backup.js).
let undoCopy = null;
// The statements saved in the last week that can still be taken back (js/import-safety.js).
let undoableImports = [];

// Kept while this screen is open, so a redraw doesn't lose them: the Drive
// backups found for a restore, whether Restore is open, and whether the
// passphrase is being changed.
let driveList = null;
// The daily copies kept on this phone, listed when Restore opens (js/local-copies.js).
let localList = null;
let restoreOpen = false;
let changingPass = false;

export async function render(container, params = {}) {
  if (isDemo()) return (await import('../demo.js')).renderDemoSettings(container);
  const sync = await getSyncConfig();
  const syncPass = await getSyncPassphrase();
  const lockRecord = getRecord();
  const canBio = lockRecord ? await bioAvailable() : false;
  const cycleAware = await cycleAwareEnabled();
  const enabled = await remindersEnabled();
  const permission = permissionState();
  const daysBefore = await reminderDaysBefore();
  const lastBackupAt = await getSetting('lastBackupAt', null);
  const safety = dataSafety(sync, syncPass, lastBackupAt);
  const backup = await backupStatus();
  const profile = await moneyProfile();
  undoCopy = await undoInfo();
  undoableImports = await recentImports();
  // Records that cannot be read are left out of every screen; looking at all four lists makes sure this
  // count is up to date, and says where they are.
  await Promise.all(['transactions', 'accounts', 'recurring', 'categories'].map((store) => getAll(store)));
  const damaged = damagedRecords();

  const amber = !safety.ok || (safety.daysUnprotected != null && safety.daysUnprotected >= 7);
  const SHIELD = 'M12 2l8 3v7c0 5-3.4 8.2-8 10-4.6-1.8-8-5-8-10V5z';
  // Your data's safety as a small shield with a lock: calm green while backed up lately, amber (never red) once it has been a week.
  const safeCard = `<div class="hv-safe${amber ? ' is-amber' : ''}" role="status">
        <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path d="${SHIELD}" class="hv-safe__s"/><rect x="8.5" y="10.5" width="7" height="5.5" rx="1.4" class="hv-safe__l"/><path d="M9.8 10.5V9a2.2 2.2 0 0 1 4.4 0v1.5" fill="none" class="hv-safe__h"/></svg>
        <div><b>${safety.ok ? 'Your data is safe' : 'Your data is only on this phone'}</b><span>Sync ${String(safety.syncText).toLowerCase()} · backup ${String(safety.backupText).toLowerCase()}</span></div>
        <button type="button" class="hv-pillbtn" id="safe-backup">Back up</button>
      </div>`;

  const backupValue = backup.driveLastAt ? `Drive ${timeAgo(backup.driveLastAt)}` : backup.fileLastAt ? `File ${timeAgo(backup.fileLastAt)}` : backup.passphraseSet ? 'Not yet' : 'Set a passphrase';
  const syncValue = sync.provider === 'google' ? (sync.lastSync ? `Synced ${timeAgo(sync.lastSync)}` : 'Not synced yet') : sync.provider === 'github' ? 'GitHub' : 'Off';
  const backupOpen = !backup.passphraseSet || changingPass || restoreOpen || Boolean(params.drive);
  const syncOpen = params.drive === 'sync-on' || Boolean(clockNote(sync));
  if (mixOn()) {
    const categories = await getAll('categories');
    container.innerHTML = mixPage({ safety, amber, damaged, profile, backup, sync, syncPass, backupValue, syncValue, backupOpen, syncOpen, cycleAware, enabled, permission, daysBefore, lockRecord, canBio, categoryCount: categories.length });
  } else container.innerHTML = `
    <div class="version-line" id="version-line">
      <span><span id="version-text">Version ${APP_VERSION}</span> <span id="version-note" class="version-note"></span></span>
      <button type="button" class="icon-btn" id="version-check">Check for updates</button>
    </div>
    ${safeCard}
    ${moneyCard(profile)}
    ${
      damaged.length
        ? `<div class="totals-card warn-card" id="damaged-card">
      <div class="totals-row"><span><strong>${icon('alert')} ${damaged.length} ${damaged.length === 1 ? 'record' : 'records'} could not be read</strong></span></div>
      <p class="muted-note">${damaged.length === 1 ? 'It is' : 'They are'} left out of every screen so nothing else breaks. A backup still has ${damaged.length === 1 ? 'it' : 'them'}. Removing ${damaged.length === 1 ? 'it' : 'them'} cannot be undone.</p>
      <button type="button" class="btn-secondary btn-block" id="damaged-remove">Remove ${damaged.length === 1 ? 'it' : 'them'}</button>
    </div>`
        : ''
    }
    <!-- Everything else, one line each. Switches act at once; a row with an
         arrow opens a screen; the rest folds away until you want it (7.19: Backup and Sync too, inside the same
         wrapper so every folded section is drawn alike). -->
    <div class="k settings-k">
      ${foldOf('fold-backup', 'Backup and restore', backupValue, backupSection(backup),
        // Open by itself while there is something to do here: no passphrase yet, a passphrase being changed, Restore open, or back from Google's sign-in.
        backupOpen)}
      ${foldOf('fold-sync', 'Sync between devices', syncValue, syncSection(sync, syncPass, backup), syncOpen)}
      <h3>Settings</h3>
      <div class="totals-card settings-card">
        <div class="k-switch-row settings-switch">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('card')}</span>
          <span class="k-switch-row__text" id="cycle-label">Count cards by billing cycle
            <span class="k-switch-row__sub">${cycleAware ? 'Spends after the statement day count next month' : 'Counted by date'}</span></span>
          <button type="button" class="k-toggle" id="cycle-toggle" role="switch" aria-checked="${cycleAware}" aria-labelledby="cycle-label"></button>
        </div>
        <div class="k-switch-row settings-switch">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('bill')}</span>
          <span class="k-switch-row__text" id="reminder-label">Bill reminders
            <span class="k-switch-row__sub" id="reminder-state">${
              permission === 'unsupported' ? 'Not possible in this browser' : permission === 'denied' ? 'Blocked: allow notifications in the browser first' : enabled ? `${daysBefore} day${daysBefore === 1 ? '' : 's'} before` : 'Off'
            }</span></span>
          ${
            enabled && permission !== 'unsupported' && permission !== 'denied'
              ? `<select id="reminder-days" class="settings-days" aria-label="How many days before">${[1, 2, 3, 5, 7]
                  .map((d) => `<option value="${d}" ${d === daysBefore ? 'selected' : ''}>${d}d</option>`)
                  .join('')}</select>`
              : ''
          }
          <button type="button" class="k-toggle" id="reminder-toggle" role="switch" aria-checked="${enabled}" aria-labelledby="reminder-label" ${
            permission === 'unsupported' || permission === 'denied' ? 'disabled' : ''
          }></button>
        </div>
        <div class="k-switch-row settings-switch">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('lock')}</span>
          <span class="k-switch-row__text" id="lock-label">App lock
            <span class="k-switch-row__sub">${lockRecord ? 'Asks for your PIN when Kawach opens' : 'Ask for a PIN when Kawach opens'}</span></span>
          <button type="button" class="k-toggle" id="lock-toggle" role="switch" aria-checked="${Boolean(lockRecord)}" aria-labelledby="lock-label"></button>
        </div>
        ${
          lockRecord
            ? `<div class="k-switch-row settings-switch">
          <span class="k-switch-row__text" id="lock-away-label">Ask again
            <span class="k-switch-row__sub">when you come back</span></span>
          <select id="lock-away" class="settings-days" aria-labelledby="lock-away-label">${Object.entries(AWAY).map(([s, w]) => `<option value="${s}" ${Number(s) === lockRecord.away ? 'selected' : ''}>${w}</option>`).join('')}</select>
        </div>${
          canBio
            ? `<div class="k-switch-row settings-switch">
          <span class="k-switch-row__text" id="lock-bio-label">Fingerprint
            <span class="k-switch-row__sub">Opens Kawach without typing the PIN</span></span>
          <button type="button" class="k-toggle" id="lock-bio" role="switch" aria-checked="${Boolean(lockRecord.bio)}" aria-labelledby="lock-bio-label"></button>
        </div>`
            : ''
        }
        <div class="k-switch-row settings-switch">
          <span class="k-switch-row__text" id="lock-key-label">Recovery key
            <span class="k-switch-row__sub">${lockRecord.rk ? `Made ${formatDateNice(isoLocal(new Date(lockRecord.rkAt || Date.now())))}. Opens Kawach if you forget the PIN` : 'None yet. Without one, a forgotten PIN means erasing this phone'}</span></span>
          <button type="button" class="btn-tiny${lockRecord.rk ? '' : ' primary'}" id="lock-newkey" aria-labelledby="lock-key-label">${lockRecord.rk ? 'New key' : 'Make one'}</button>
        </div>
        <p class="muted-note settings-lock-note">Keeps out anyone who picks up your phone. It stays on this phone: it is not in backups or sync. Keep the recovery key away from the phone: it is the only way back in.</p>`
            : ''
        }
        <button type="button" class="k-row settings-row" id="start-demo">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('play')}</span>
          <span class="k-row__body"><span class="k-row__title">Show Kawach to someone</span><span class="k-row__sub">Made-up data. Nothing of yours.</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <button type="button" class="k-row settings-row" id="go-appearance">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('eye')}</span>
          <span class="k-row__body"><span class="k-row__title">How it looks</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <button type="button" class="k-row settings-row" id="go-categories">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('tag')}</span>
          <span class="k-row__body"><span class="k-row__title">Manage categories</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
      </div>

      <!-- 7.19: work costs (7.12) and the month or financial year for a chartered accountant (5.21), folded away until wanted. -->
      ${foldOf('fold-acct', 'For your accountant', 'work costs, CA export', `
      <div class="totals-card settings-card">
        <button type="button" class="k-row settings-row" id="open-workreport">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('bill')}</span>
          <span class="k-row__body"><span class="k-row__title">Work costs by kind</span><span class="k-row__meta">Food, travel, hotel: what you spent between two dates, and which bills you handed in</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
      </div>
      <div class="totals-card settings-card ca-card">
        <label class="k-field field">
          <span class="k-label">Period</span>
          <!-- April to July, when returns are filed, it starts on last year. -->
          <select id="ca-period" class="k-select">${caPeriods(isoLocal(new Date()))
            .map((p, i) => `<option value="${p.id}" ${i === 1 && [3, 4, 5, 6].includes(new Date().getMonth()) ? 'selected' : ''}>${p.label}</option>`)
            .join('')}</select>
        </label>
        <div class="ca-actions">
          <button type="button" class="k-btn k-btn--secondary" id="ca-xlsx">${icon('file')} Excel</button>
          <button type="button" class="k-btn k-btn--secondary" id="ca-pdf">${icon('file')} PDF</button>
        </div>
        <p class="muted-note">Income by kind, deductions, tax paid and every payment, sorted the way a return is. Not locked with your passphrase: share it only with your CA.</p>
      </div>`)}

      ${foldOf('fold-help', 'Help', 'tour, setup, report a problem', `
      <div class="totals-card settings-card">
        <button type="button" class="k-row settings-row" id="watch-tour">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('play')}</span>
          <span class="k-row__body"><span class="k-row__title">Watch the tour</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <button type="button" class="k-row settings-row" id="run-setup">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('restore')}</span>
          <span class="k-row__body"><span class="k-row__title">Run setup again</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <button type="button" class="k-row settings-row" id="diagnostic-btn">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('file')}</span>
          <span class="k-row__body"><span class="k-row__title">Report a problem</span><span class="k-row__meta">Saves a report with names and numbers hidden</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <button type="button" class="k-row settings-row" id="diagnostic-full-btn">
          <span class="k-icon" style="--k-tint:var(--k-accent)">${icon('file')}</span>
          <span class="k-row__body"><span class="k-row__title">Report a problem, with real names</span><span class="k-row__meta">Nothing hidden: send it only to whoever is helping you</span></span>
          <span class="settings-chev">${icon('forward')}</span>
        </button>
        <p id="diagnostic-status" class="status" hidden></p>
      </div>`)}

      <details class="section-fold settings-fold">
        <summary>Privacy <span class="summary-sub">stays on this phone</span></summary>
        <ul class="setup-points">
          <li>${icon('lock')} Your data stays on this phone.</li>
          <li>${icon('file')} Statements are read, never saved.</li>
          <li>${icon('key')} Backups are locked with your passphrase.</li>
          <li>${icon('ban')} No ads, no tracking, no bank logins.</li>
        </ul>
        <p class="muted-note">Not financial advice. <a href="./privacy.html">Privacy policy</a></p>
      </details>

      <details class="section-fold settings-fold" id="import-fold">
        <summary>Import history <span class="summary-sub" id="import-count"></span></summary>
        <div id="import-history"></div>
      </details>

      <!-- Three small things, one line. -->
      <div class="settings-foot">
        <button type="button" class="link-btn" id="whats-new-btn">What's new</button>
        <span class="foot-dot" aria-hidden="true"></span>
        <button type="button" class="link-btn" id="share-app-btn">Share with a friend</button>
        <span class="foot-dot" aria-hidden="true"></span>
        <a href="./terms.html" class="link-btn">Terms of use</a>
      </div>
    </div>
  `;

  enhancePasswords(container);
  wireBackup(container, params);
  wireSync(container, params);

  container.querySelector('#open-workreport').addEventListener('click', () => container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'workreport' } })));

  container.querySelector('#cycle-toggle').addEventListener('click', async () => {
    await setSetting(CYCLE_SETTING_KEY, !cycleAware);
    showToast(cycleAware ? 'Counting by calendar date' : 'Counting by billing cycle');
    redraw(container, () => render(container));
  });

  container.querySelector('#lock-toggle').addEventListener('click', async () => {
    const done = getRecord() ? await disableLock() : await enableLock();
    if (done) showToast(getRecord() ? 'App lock on' : 'App lock off');
    await redraw(container, () => render(container));
    if (done && getRecord()) await nudgeBackup(container);
  });
  container.querySelector('#lock-newkey')?.addEventListener('click', async () => {
    if (await newRecoveryKey()) showToast('New recovery key kept');
    redraw(container, () => render(container));
  });
  container.querySelector('#lock-away')?.addEventListener('change', (e) => {
    setAway(e.target.value);
    showToast('Saved');
  });
  container.querySelector('#lock-bio')?.addEventListener('click', async () => {
    const turningOn = !getRecord().bio;
    if (await setFingerprint(turningOn)) showToast(turningOn ? 'Fingerprint on' : 'Fingerprint off');
    else showToast("Couldn't use the fingerprint");
    redraw(container, () => render(container));
  });

  const reminderToggle = container.querySelector('#reminder-toggle');
  if (reminderToggle) {
    reminderToggle.addEventListener('click', async () => {
      if (await remindersEnabled()) {
        await disableReminders();
        showToast('Bill reminders off');
      } else {
        const result = await enableReminders(daysBefore);
        if (!result.ok) {
          showToast(result.reason === 'denied' ? 'Your browser blocked notifications' : "Couldn't turn on reminders");
        } else {
          showToast(result.background ? 'Reminders on, in the background' : 'Reminders on');
        }
      }
      redraw(container, () => render(container));
    });

    container.querySelector('#reminder-days')?.addEventListener('change', async (e) => {
      await setSetting('reminderDaysBefore', Number(e.target.value));
      await refreshSchedule();
      redraw(container, () => render(container));
    });
  }

  // For your CA: an Excel workbook and a PDF, both real files made here and saved
  // to the downloads, named for the period (js/ca-export.js).
  const caPeriod = () => caPeriods(isoLocal(new Date())).find((p) => p.id === container.querySelector('#ca-period').value);
  const caFile = (button, make, extension, type) =>
    container.querySelector(button).addEventListener('click', async () => {
      const period = caPeriod();
      const report = await caReport(period);
      if (!report.rows.length) return showToast('No payments in that period');
      try {
        saveFile(make(report), `kawach-${period.id}.${extension}`, type);
        showToast(`Saved kawach-${period.id}.${extension}`);
      } catch {
        showToast('Could not make the file');
      }
    });
  caFile('#ca-xlsx', toXlsx, 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  caFile('#ca-pdf', toPdf, 'pdf', 'application/pdf');

  const diagnosticStatus = container.querySelector('#diagnostic-status');
  const saveReport = (full) => async () => {
    try {
      showStatus(diagnosticStatus, 'Preparing…', false);
      const report = await downloadDiagnosticReport(null, full);
      showStatus(diagnosticStatus, `Saved: ${report.counts.transactions} payments, ${report.counts.commitments} commitments (plus ${report.counts.suggestions} the app spotted), ${full ? 'with real names and notes: share it only with the person helping you' : 'no names or reference numbers'}.`, false);
    } catch (err) {
      showStatus(diagnosticStatus, `Couldn't make the report: ${err.message}`, true);
    }
  };
  container.querySelector('#diagnostic-btn').addEventListener('click', saveReport(false));
  container.querySelector('#diagnostic-full-btn').addEventListener('click', saveReport(true));

  container.querySelector('#share-app-btn').addEventListener('click', shareKawach);
  container.querySelector('#whats-new-btn').addEventListener('click', async () => {
    openNotes(notesFor(await moneyProfile()), { title: "What's new" });
  });
  wireMoneyCard(container, profile);
  // Mix's rows: a row that opens something answers Enter and Space as a button does; the income choice opens a short sheet.
  container.querySelectorAll('.settings-mx li[role="button"]').forEach((li) =>
    li.addEventListener('keydown', (e) => {
      if (e.target !== li || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      li.click();
    })
  );
  container.querySelector('#mx-kind')?.addEventListener('click', async () => {
    const kind = await pickOne({
      title: 'Money comes in as',
      rows: KINDS.map(([value, label]) => ({ value, label, sub: KIND_SUB[value], on: value === profile.main })),
      note: 'Changes how Left to spend is worked out. Your past payments stay as they are.',
    });
    if (!kind || kind === profile.main) return;
    await setSetting('incomeType', kind);
    // Home paid for by a business needs a business to be paid by.
    if (kind === 'business' && !profile.businesses.length) await addBusiness('My business');
    showToast(`Money comes in as ${KINDS.find(([id]) => id === kind)[1].toLowerCase()}`);
    redraw(container, () => render(container));
  });
  container.querySelector('#mx-record')?.addEventListener('click', () => {
    startRecording();
    document.dispatchEvent(new CustomEvent('navigate', { detail: { view: 'summary' } }));
  });
  container.querySelector('#watch-tour').addEventListener('click', playTour);
  container.querySelector('#start-demo').addEventListener('click', async () => (await import('../demo.js')).startDemoFlow());
  renderVersionLine(container);
  if (!mixOn()) wireRecordRow(container); // Mix draws its own row (#mx-record)
  container.querySelector('#safe-backup')?.addEventListener('click', () => {
    container.querySelector('#fold-backup').open = true;
    const go = container.querySelector('#drive-backup-btn') || container.querySelector('#file-backup-btn');
    if (go) go.click();
    else container.querySelector('#backup-card')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });

  container.querySelector('#run-setup').addEventListener('click', () => {
    container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'setup', restart: true } }));
  });

  container.querySelector('#go-appearance').addEventListener('click', () => {
    container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'appearance' } }));
  });

  container.querySelector('#go-categories').addEventListener('click', () => {
    container.dispatchEvent(new CustomEvent('navigate', { bubbles: true, detail: { view: 'categories' } }));
  });

  await renderImportHistory(container);
}

function wireSync(container, params) {
  const again = () => redraw(container, () => render(container));
  const statusEl = container.querySelector('#sync-status');

  // Google sync: on, now, or after coming back from Google's sign-in page.
  const googleOn = async () => {
    const passphrase = await backupPassphrase();
    if (!passphrase) return showStatus(statusEl, 'Set a backup passphrase first.', true);
    if (!hasGooglePass()) return signIn('sync-on');
    await turnOnGoogleSync();
    try {
      showStatus(statusEl, 'Syncing…', false);
      const result = await syncNow(passphrase, { onProgress: (m) => showStatus(statusEl, m, false) });
      showToast(`Synced ${result.counts.transactions} transactions`);
      again();
    } catch (err) {
      if (err.needsSignIn) return signIn('sync-on');
      showStatus(statusEl, err.message, true);
    }
  };
  const onBtn = container.querySelector('#sync-google-on');
  if (onBtn) onBtn.addEventListener('click', googleOn);
  if (params.drive === 'sync-on' && !params.syncDone) {
    params.syncDone = true;
    googleOn();
  }
  const offBtn = container.querySelector('#sync-off');
  if (offBtn) {
    offBtn.addEventListener('click', async () => {
      const stop = await askConfirm({
        title: 'Turn off sync on this device?',
        message: 'Your data stays here, and the synced copy stays in your Google Drive for your other devices.',
        confirmLabel: 'Turn off',
      });
      if (!stop) return;
      await clearSyncConfig();
      again();
    });
  }

  const connectBtn = container.querySelector('#sync-connect');
  if (connectBtn) {
    connectBtn.addEventListener('click', async () => {
      const token = container.querySelector('#sync-token').value.trim();
      const passphrase = container.querySelector('#sync-pass').value;
      const statusEl = container.querySelector('#sync-connect-status');
      if (!token) return showStatus(statusEl, 'Paste your GitHub token first.', true);
      if (passphrase.length < 8) return showStatus(statusEl, 'Use a passphrase of at least 8 characters.', true);

      showStatus(statusEl, 'Checking the token…', false);
      const check = await testToken(token);
      if (!check.ok) return showStatus(statusEl, check.reason, true);

      await saveSyncConfig({ token });
      await setSyncPassphrase(passphrase);
      try {
        showStatus(statusEl, `Connected as ${check.login}. Syncing…`, false);
        const result = await syncNow(passphrase, { onProgress: (m) => showStatus(statusEl, m, false) });
        showToast(`Synced ${result.counts.transactions} transactions`);
        redraw(container, () => render(container));
      } catch (err) {
        showStatus(statusEl, err.message, true);
      }
    });
  }

  const nowBtn = container.querySelector('#sync-now');
  if (nowBtn) {
    nowBtn.addEventListener('click', async () => {
      const passphrase = await getSyncPassphrase();
      if (!passphrase) return showStatus(statusEl, 'Enter your passphrase below first.', true);
      nowBtn.disabled = true;
      try {
        const result = await syncNow(passphrase, { onProgress: (m) => showStatus(statusEl, m, false) });
        const { added, updated, deleted } = result.pulled;
        showStatus(
          statusEl,
          added || updated || deleted
            ? `Brought in ${added} new, ${updated} updated, ${deleted} removed.`
            : 'Already up to date.',
          false
        );
        redraw(container, () => render(container));
      } catch (err) {
        if (err.needsSignIn) return signIn('sync-on');
        showStatus(statusEl, err.message, true);
      } finally {
        nowBtn.disabled = false;
      }
    });
  }

  const passSave = container.querySelector('#sync-pass-save');
  if (passSave) {
    passSave.addEventListener('click', async () => {
      const value = container.querySelector('#sync-pass-again').value;
      if (value.length < 8) return;
      await setSyncPassphrase(value);
      redraw(container, () => render(container));
    });
  }

  container.querySelector('#sync-pass-show')?.addEventListener('click', async () =>
    revealPassphrase('Your GitHub sync passphrase', 'Every device that syncs through GitHub needs this same passphrase.', await getSyncPassphrase(), 'kawach-sync-passphrase.txt')
  );
  const disconnectBtn = container.querySelector('#sync-disconnect');
  if (disconnectBtn) {
    disconnectBtn.addEventListener('click', async () => {
      const stop = await askConfirm({
        title: 'Stop syncing on this device?',
        message: 'Your data stays here and the gist stays on GitHub. This only forgets the token and passphrase.',
        confirmLabel: 'Disconnect',
        danger: true,
      });
      if (!stop) return;
      await clearSyncConfig();
      await setSyncPassphrase(null);
      redraw(container, () => render(container));
    });
  }
}

// Whether the data would survive losing this phone: synced in the last week,
// or a backup file from the last month.
export function dataSafety(sync, syncPass, lastBackupAt, now = Date.now()) {
  const DAY = 86400000;
  const synced = sync.configured && syncPass && sync.lastSync && now - sync.lastSync < 7 * DAY;
  const backedUp = lastBackupAt && now - lastBackupAt < 30 * DAY;
  return {
    ok: Boolean(synced || backedUp),
    syncText: !sync.configured ? 'Off' : !syncPass ? 'Needs passphrase' : sync.lastSync ? timeAgo(sync.lastSync) : 'Not yet',
    backupText: lastBackupAt ? timeAgo(lastBackupAt) : 'Never',
    daysUnprotected: lastBackupAt || sync.lastSync ? Math.floor((now - Math.max(lastBackupAt || 0, sync.lastSync || 0)) / DAY) : null,
  };
}

// --- Your money ---------------------------------------------------------------
// What pays for Home, and the businesses, each a space of its own
// (js/business.js). The toggle at the top of Summary moves between them.

const KINDS = [
  ['salary', 'Salary'],
  ['household', 'Household money'],
  ['business', 'My business'],
  ['contract', 'Paid on invoices'],
  ['pension', 'Pension'],
];

function moneyCard(profile) {
  return `
    <div class="totals-card" id="money-card">
      <p class="money-label">Home is paid for by</p>
      <div class="money-kinds" role="radiogroup" aria-label="Home is paid for by">
        ${KINDS.map(
          ([id, label]) =>
            `<button type="button" class="money-kind ${profile.main === id ? 'on' : ''}" role="radio" aria-checked="${profile.main === id}" data-kind="${id}">${label}</button>`
        ).join('')}
      </div>
      <p class="money-label money-label-gap">Businesses</p>
      ${profile.businesses
        .map(
          (b) => `<div class="biz-row">
            ${icon('store')}
            <input type="text" class="biz-name" data-id="${escapeHtml(b.id)}" value="${escapeHtml(b.name)}" aria-label="Business name">
            <label class="biz-gst"><input type="checkbox" class="biz-gst-box" data-id="${escapeHtml(b.id)}" ${b.gst ? 'checked' : ''}> GST</label>
            <button type="button" class="icon-btn biz-remove" data-id="${escapeHtml(b.id)}" aria-label="Remove ${escapeHtml(b.name)}">${icon('close')}</button>
          </div>`
        )
        .join('')}
      <div class="biz-add" id="add-business-row">
        <input type="text" id="biz-new-name" placeholder="${profile.businesses.length ? 'Another business' : 'Shop, tiffin, tuition'}" aria-label="New business name">
        <button type="button" class="btn-tiny primary" id="add-business-btn">Add</button>
      </div>
    </div>`;
}

// 9.0 (the owner's 9.14 S1): Settings as rows. Every setting is one row with what it is set to; a choice opens a short sheet
// (#mx-kind, js/mix-sheet.js); the long sections open in place as rows that unfold. Every control keeps the id the rest of this
// file wires, so a row does what its old card did.
const KIND_SUB = { salary: 'A fixed amount on a set day', household: 'Given to you for the house', business: 'What you take home varies', contract: 'Contract work: amount and day change', pension: 'A fixed amount each month' };
const mxChev = '<i class="mxq-chev" aria-hidden="true"></i>';
const mxGo = (id, name, value = '', small = '') => `<li role="button" tabindex="0" id="${id}"><span class="mx-lnm">${name}${small ? `<small>${small}</small>` : ''}</span><span class="mxq-r">${value}${mxChev}</span></li>`;
const mxFold = (id, name, value, body, open = false) => `<li class="mxq-fli"><details id="${id}"${open ? ' open' : ''}><summary class="mxq-frow"><span class="mx-lnm">${name}</span><span class="mxq-r">${value}${mxChev}</span></summary><div class="mxq-fbody">${body}</div></details></li>`;
const mxSwitch = (id, name, small, on, disabled = false) => `<li><span class="mx-lnm" id="${id}-label">${name}${small ? `<small id="${id}-sub">${small}</small>` : ''}</span><button type="button" class="mxq-tog" id="${id}" role="switch" aria-checked="${Boolean(on)}" aria-labelledby="${id}-label"${disabled ? ' disabled' : ''}></button></li>`;

function mixPage(o) {
  const { safety, amber, damaged, profile, backup, sync, syncPass, lockRecord } = o;
  const kindLabel = (KINDS.find(([id]) => id === profile.main) || KINDS[0])[1];
  const bizValue = profile.businesses.length ? escapeHtml(profile.businesses.map((b) => b.name).join(', ')) : 'None';
  const textLabel = (CHOICES.text.options.find((x) => x.value === appearance('text')) || CHOICES.text.options[0]).label;
  const reminderSub = o.permission === 'unsupported' ? 'Not possible in this browser' : o.permission === 'denied' ? 'Blocked: allow notifications in the browser first' : o.enabled ? `${o.daysBefore} day${o.daysBefore === 1 ? '' : 's'} before` : '';
  const bizBody = `${profile.businesses
    .map(
      (b) => `<div class="biz-row"><input type="text" class="biz-name" data-id="${escapeHtml(b.id)}" value="${escapeHtml(b.name)}" aria-label="Business name">
        <label class="biz-gst"><input type="checkbox" class="biz-gst-box" data-id="${escapeHtml(b.id)}" ${b.gst ? 'checked' : ''}> GST</label>
        <button type="button" class="icon-btn biz-remove" data-id="${escapeHtml(b.id)}" aria-label="Remove ${escapeHtml(b.name)}">${icon('close')}</button></div>`
    )
    .join('')}
    <div class="biz-add" id="add-business-row"><input type="text" id="biz-new-name" placeholder="${profile.businesses.length ? 'Another business' : 'Shop, tiffin, tuition'}" aria-label="New business name">
      <button type="button" class="mx-step mxq-mini" id="add-business-btn">Add</button></div>`;
  const lockRows = lockRecord
    ? `<li><span class="mx-lnm" id="lock-away-label">Ask again<small>when you come back</small></span><select id="lock-away" class="mxq-sel" aria-labelledby="lock-away-label">${Object.entries(AWAY).map(([s, w]) => `<option value="${s}" ${Number(s) === lockRecord.away ? 'selected' : ''}>${w}</option>`).join('')}</select></li>
      ${o.canBio ? mxSwitch('lock-bio', 'Fingerprint', 'Opens Kawach without typing the PIN', lockRecord.bio) : ''}
      <li><span class="mx-lnm" id="lock-key-label">Recovery key<small>${lockRecord.rk ? `Made ${formatDateNice(isoLocal(new Date(lockRecord.rkAt || Date.now())))}. Opens Kawach if you forget the PIN` : 'None yet. Without one, a forgotten PIN means erasing this phone'}</small></span><button type="button" class="mx-step mxq-mini${lockRecord.rk ? '' : ' mxq-fill'}" id="lock-newkey" aria-labelledby="lock-key-label">${lockRecord.rk ? 'New key' : 'Make one'}</button></li>`
    : '';
  const acctBody = `<ul class="mxq-list">${mxGo('open-workreport', 'Work costs', '', 'What you paid for work, what came back, what is owed')}
      <li class="mxq-stack"><span class="mx-lnm" id="ca-label">A file for your CA<small>Income, deductions, tax paid, every payment</small></span><select id="ca-period" class="mxq-sel" aria-labelledby="ca-label">${caPeriods(isoLocal(new Date()))
        .map((p, i) => `<option value="${p.id}" ${i === 1 && [3, 4, 5, 6].includes(new Date().getMonth()) ? 'selected' : ''}>${p.label}</option>`)
        .join('')}</select></li></ul>
    <div class="mxq-row2"><button type="button" class="mx-step" id="ca-xlsx">Excel</button><button type="button" class="mx-step" id="ca-pdf">PDF</button></div>
    <p class="mxq-sm">Not locked with your passphrase: share it only with your CA.</p>`;
  const helpBody = `<ul class="mxq-list">${mxGo('watch-tour', 'Watch the tour')}${mxGo('run-setup', 'Run setup again')}${mxGo('diagnostic-btn', 'Report a problem', '', 'Names and numbers hidden')}${mxGo('diagnostic-full-btn', 'Report a problem, with real names', '', 'Send it only to whoever is helping you')}</ul><p id="diagnostic-status" class="status" hidden></p>`;
  const privacyBody = `<ul class="mxq-list"><li><span class="mx-lnm">Your data stays on this phone</span><span></span></li><li><span class="mx-lnm">Statements are read, never saved</span><span></span></li><li><span class="mx-lnm">Backups are locked with your passphrase</span><span></span></li><li><span class="mx-lnm">No ads, no tracking, no bank logins</span><span></span></li></ul><p class="mxq-sm">Not financial advice.</p><div class="mxq-foot"><a href="./privacy.html">Privacy policy</a></div>`;
  return `<div class="mxq settings-mx">
    <div class="mx-hero${amber ? ' is-amber' : ''}" role="status"><small>Your data</small><span class="mx-hf mxq-mid">${safety.ok ? 'Safe' : 'On this phone only'}</span><p>Backup ${escapeHtml(String(safety.backupText).toLowerCase())} · sync ${escapeHtml(String(safety.syncText).toLowerCase())}</p><button type="button" class="mxq-onink" id="safe-backup">Back up now</button></div>
    ${damaged.length ? `<div id="damaged-card"><p class="mxq-sm"><span class="mxq-warn">${damaged.length} ${damaged.length === 1 ? 'record' : 'records'} could not be read.</span> Left out of every screen so nothing else breaks; a backup still has ${damaged.length === 1 ? 'it' : 'them'}. Removing cannot be undone.</p><button type="button" class="mx-step mxq-wide" id="damaged-remove">Remove ${damaged.length === 1 ? 'it' : 'them'}</button></div>` : ''}
    <h4 class="mx-sh">Your money</h4>
    <ul class="mxq-list" id="money-card">${mxGo('mx-kind', 'Money comes in as', escapeHtml(kindLabel))}${mxFold('fold-biz', 'Businesses', bizValue, bizBody)}</ul>
    <h4 class="mx-sh">Keep it safe</h4>
    <ul class="mxq-list">
      ${mxFold('fold-backup', 'Backup and restore', backup.passphraseSet ? escapeHtml(o.backupValue) : `<span class="mxq-warn">No passphrase yet</span>`, backupSection(backup), o.backupOpen)}
      ${mxFold('fold-sync', 'Sync between devices', escapeHtml(o.syncValue), syncSection(sync, syncPass, backup), o.syncOpen)}
      ${mxSwitch('lock-toggle', 'App lock', lockRecord ? 'Asks for your PIN when Kawach opens' : 'Ask for a PIN when Kawach opens', lockRecord)}
      ${lockRows}
    </ul>
    ${lockRecord ? '<p class="mxq-sm settings-lock-note">It stays on this phone, not in backups or sync. Keep the recovery key away from the phone: it is the only way back in.</p>' : ''}
    <h4 class="mx-sh">How it counts</h4>
    <ul class="mxq-list">
      ${mxSwitch('cycle-toggle', 'Count cards by billing cycle', o.cycleAware ? 'Spends after the statement day count next month' : 'Counted by date', o.cycleAware)}
      ${o.enabled && o.permission !== 'unsupported' && o.permission !== 'denied'
        ? `<li><span class="mx-lnm" id="reminder-toggle-label">Bill reminders<small id="reminder-state">${reminderSub}</small></span><span class="mxq-r"><select id="reminder-days" class="mxq-sel" aria-label="How many days before">${[1, 2, 3, 5, 7].map((d) => `<option value="${d}" ${d === o.daysBefore ? 'selected' : ''}>${d}d</option>`).join('')}</select><button type="button" class="mxq-tog" id="reminder-toggle" role="switch" aria-checked="true" aria-labelledby="reminder-toggle-label"></button></span></li>`
        : mxSwitch('reminder-toggle', 'Bill reminders', reminderSub, o.enabled, o.permission === 'unsupported' || o.permission === 'denied')}
    </ul>
    <h4 class="mx-sh">More</h4>
    <ul class="mxq-list">
      ${mxGo('go-appearance', 'How it looks', `${escapeHtml(textLabel)} text`)}
      ${mxGo('go-categories', 'Categories', String(o.categoryCount))}
      ${mxFold('fold-acct', 'For your accountant', '', acctBody)}
      ${mxFold('import-fold', 'Import history', '<span id="import-count"></span>', '<div id="import-history"></div>')}
      ${mxFold('fold-help', 'Help and the tour', '', helpBody)}
      ${mxFold('fold-privacy', 'Privacy', '', privacyBody)}
      ${mxGo('start-demo', 'Show Kawach to someone', '', 'Made-up data. Nothing of yours.')}
    </ul>
    <ul class="mxq-list">
      <li id="version-line"><span class="mx-lnm"><span id="version-text">Version ${APP_VERSION}</span><small id="version-note" class="version-note"></small></span><button type="button" class="mx-step mxq-mini" id="version-check" data-label="Check">Check</button></li>
      <li><span class="mx-lnm">Record a run<small>for fixing: taps only, no money</small></span><button type="button" class="mx-step mxq-mini" id="mx-record">Start</button></li>
    </ul>
    <p class="mxq-foot"><button type="button" id="whats-new-btn">What's new</button><button type="button" id="share-app-btn">Share with a friend</button><a href="./terms.html">Terms of use</a></p>
  </div>`;
}

function wireMoneyCard(container, profile) {
  const again = () => redraw(container, () => render(container));

  container.querySelectorAll('.money-kind').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const kind = btn.dataset.kind;
      if (kind === profile.main) return;
      await setSetting('incomeType', kind);
      // Home paid for by a business needs a business to be paid by.
      if (kind === 'business' && !profile.businesses.length) await addBusiness('My business');
      showToast(`Home is paid for by ${btn.textContent.toLowerCase()}`);
      again();
    });
  });

  const nameEl = container.querySelector('#biz-new-name');
  const add = async () => {
    const name = nameEl.value.trim();
    if (!name) return nameEl.focus();
    const id = await addBusiness(name);
    setCurrentSpace(id);
    showToast(`${name} added. Its switch is at the top of Summary.`);
    again();
  };
  container.querySelector('#add-business-btn').addEventListener('click', add);
  nameEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') add();
  });

  // GST registered: its return dates then show in that business's Summary.
  container.querySelectorAll('.biz-gst-box').forEach((box) => {
    box.addEventListener('change', async () => {
      await setBusinessGst(box.dataset.id, box.checked);
    });
  });

  container.querySelectorAll('.biz-name').forEach((input) => {
    input.addEventListener('change', async () => {
      await renameBusiness(input.dataset.id, input.value);
      showToast('Renamed');
    });
  });

  container.querySelectorAll('.biz-remove').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const b = profile.businesses.find((x) => x.id === btn.dataset.id);
      if (profile.main === 'business' && profile.businesses.length === 1) {
        return showToast('Home is paid for by this business. Change that above first.');
      }
      const ok = await askConfirm({
        title: `Remove ${b.name}?`,
        message: 'Its accounts and fixed costs move to Home, where they count.',
        confirmLabel: 'Remove',
        danger: true,
      });
      if (!ok) return;
      await removeBusiness(b.id);
      again();
    });
  });
}

// A lock with no backup behind it is a risk: forget both the PIN and the recovery key and everything is gone.
async function nudgeBackup(container) {
  const b = await backupStatus();
  if (b.passphraseSet && (b.driveLastAt || b.fileLastAt)) return;
  const yes = await askConfirm({
    title: 'Back up before you rely on the lock',
    message: 'If you ever lose both your PIN and your recovery key, an encrypted backup is the only way back. Make one now?',
    confirmLabel: 'Back up now',
    cancelLabel: 'Later',
  });
  if (yes) container.querySelector('#fold-backup').open = true;
  if (yes) container.querySelector('#backup-card')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

// A passphrase shown again, behind the PIN when there is a lock, with ways to keep it.
async function revealPassphrase(title, intro, value, fileName) {
  if (!value) return showToast('No passphrase is saved on this phone');
  if (!(await confirmPin('Show your passphrase'))) return;
  await showSecret({
    title,
    intro,
    secret: value,
    fileName,
    fileBody: `Kawach passphrase\n\n${value}\n\nWith this and your backup file, Kawach can be restored on any phone: install Kawach, open Settings, Backup, Restore.\nKeep this away from your phone. Anyone who has it and your backup can read your data.\n`,
  });
}

// --- Backup -----------------------------------------------------------------
// One passphrase, set once, locks every backup. Then two places to keep one -
// Google Drive and this phone - side by side, and one way back from either.

// A closed section with its state on the right (7.19); the id is what redraw.js keeps it open by.
function foldOf(id, title, status, body, open = false) {
  return `<details class="section-fold settings-fold" id="${id}"${open ? ' open' : ''}><summary>${title} <span class="summary-sub">${status}</span></summary>${body}</details>`;
}

function backupSection(backup) {
  const setUp = backup.passphraseSet && !changingPass;
  return `
    ${setUp ? '' : '<p class="group-subtitle">One passphrase for all your backups.</p>'}
    <div class="totals-card" id="backup-card">
      ${
        setUp
          ? `<div class="backup-row">
               ${icon('cloud')}
               <span>Google Drive<br><span class="muted-note">${backup.driveLastAt ? timeAgo(backup.driveLastAt) : 'Not yet'}</span></span>
               <button type="button" class="btn-tiny primary" id="drive-backup-btn">Back up</button>
             </div>
             <div class="backup-row">
               ${icon('phone')}
               <span>This phone<br><span class="muted-note">${backup.fileLastAt ? timeAgo(backup.fileLastAt) : 'Not yet'}</span></span>
               <button type="button" class="btn-tiny" id="file-backup-btn">Save file</button>
             </div>
             <div class="backup-row">
               ${icon('restore')}
               <span id="auto-label">Back up every day<br><span class="muted-note">${
                 backup.autoOn ? `${backup.email ? 'Drive and this phone' : 'This phone'}, when you first open Kawach each day${backup.localLastAt ? `. Last: ${timeAgo(backup.localLastAt)}` : ''}` : 'Off'
               }</span></span>
               <button type="button" class="k-toggle" id="auto-backup-toggle" role="switch" aria-checked="${backup.autoOn}" aria-labelledby="auto-label"></button>
             </div>
             <button type="button" class="btn-secondary btn-block" id="backup-share-btn" hidden>Choose where to save it</button>`
          : `<label class="field">
               <span>${changingPass ? 'New passphrase' : 'Backup passphrase'}</span>
               <input type="password" id="backup-pass" placeholder="At least 8 characters" autocomplete="new-password">
             </label>
             <label class="field">
               <span>Type it again</span>
               <input type="password" id="backup-pass-again" autocomplete="new-password">
             </label>
             <p class="muted-note">Write it down. It can't be recovered.${changingPass ? ' Older backups still open with the old one.' : ''}</p>
             <button type="button" class="btn-primary" id="backup-pass-save">Save passphrase</button>
             ${changingPass ? '<button type="button" class="link-btn" id="backup-pass-cancel">Cancel</button>' : ''}`
      }
      <button type="button" class="backup-row backup-row-btn" id="restore-toggle" aria-expanded="${restoreOpen}">
        ${icon('restore')}
        <span>Restore<br><span class="muted-note">From Drive or a file</span></span>
        ${icon(restoreOpen ? 'up' : 'forward')}
      </button>
      ${restoreOpen ? restorePanel() : ''}
      ${
        undoCopy
          ? `<button type="button" class="backup-row backup-row-btn" id="undo-restore">
        ${icon('restore')}
        <span>Undo the last restore<br><span class="muted-note">Back to how it was on ${formatDateNice(isoLocal(new Date(undoCopy.at)))}, ${undoCopy.counts.transactions} payments</span></span>
        ${icon('forward')}
      </button>`
          : ''
      }
      ${undoableImports
        .map(
          (i) => `<button type="button" class="backup-row backup-row-btn undo-import" data-id="${i.id}">
        ${icon('restore')}
        <span>Undo the import on ${formatDateNice(isoLocal(new Date(i.importedAt)))}<br><span class="muted-note">${escapeHtml(i.label)}, ${i.count} row${i.count === 1 ? '' : 's'}</span></span>
        ${icon('forward')}
      </button>`
        )
        .join('')}
      <p id="backup-status" class="status" hidden></p>
    </div>
    ${setUp ? '<p class="muted-note backup-foot">Passphrase set · <button type="button" class="link-btn" id="backup-pass-show">Show</button> · <button type="button" class="link-btn" id="backup-pass-change">Change</button></p>' : ''}
  `;
}

// Both ways back. The passphrase box can be left empty to use the one set on
// this phone; a backup made with another passphrase needs that one typed.
function restorePanel() {
  return `
    <div class="restore-panel">
      ${localList && localList.length ? localChoices(localList, !driveList) : ''}
      <button type="button" id="drive-restore-btn" class="btn-secondary btn-block">From Google Drive</button>
      ${driveList ? driveChoices(driveList) : ''}
      <label class="field">
        <span>Or from a file</span>
        <input type="file" id="restore-file" accept=".json,.txt,application/json,text/plain">
      </label>
      <label class="field">
        <span>Passphrase</span>
        <input type="password" id="restore-pass" placeholder="Leave empty for this phone's" autocomplete="current-password">
      </label>
      <button type="button" id="restore-btn" class="btn-secondary btn-block">Restore</button>
    </div>`;
}

// The daily copies kept on this phone, newest first. Their value starts with "local:" so Restore knows where to read it.
function localChoices(list, pickFirst) {
  return `
    <div class="drive-restore">
      <p class="muted-note">Kept on this phone</p>
      ${list
        .map(
          (c, i) => `<label class="drive-file">
            <input type="radio" name="drive-file" value="local:${escapeHtml(c.day)}" ${pickFirst && i === 0 ? 'checked' : ''}>
            <span>${formatDateNice(c.day)}, ${c.transactions} payments${i === 0 ? ' <span class="muted">(latest)</span>' : ''}</span>
          </label>`
        )
        .join('')}
    </div>`;
}

// The Drive backups to pick from, newest first.
function driveChoices(list) {
  if (!list.length) return '<p class="muted-note">No Kawach backups in this Google Drive yet.</p>';
  return `
    <div class="drive-restore">
      ${list
        .map(
          (f, i) => `<label class="drive-file">
            <input type="radio" name="drive-file" value="${escapeHtml(f.id)}" ${i === 0 ? 'checked' : ''}>
            <span>${formatDateNice(f.modifiedTime.slice(0, 10))}, ${new Date(f.modifiedTime).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}${i === 0 ? ' <span class="muted">(latest)</span>' : ''}</span>
          </label>`
        )
        .join('')}
    </div>`;
}

function wireBackup(container, params) {
  const statusEl = container.querySelector('#backup-status');
  const again = () => redraw(container, () => render(container));
  // Anything that needs Google first goes to its sign-in page and comes back
  // here with `purpose` to carry on (see oauth.html).
  const orSignIn = (err, purpose) => {
    if (err && err.needsSignIn) return signIn(purpose);
    showStatus(statusEl, err && err.message ? err.message : 'Something went wrong.', true);
  };

  // Setting (or changing) the passphrase.
  const passEl = container.querySelector('#backup-pass');
  if (passEl) {
    const againEl = container.querySelector('#backup-pass-again');
    checkPair(passEl, againEl, () => {
      statusEl.hidden = true;
    });
    container.querySelector('#backup-pass-save').addEventListener('click', async () => {
      const pass = passEl.value;
      if (pass.length < MIN_PASSPHRASE) return showStatus(statusEl, `Use at least ${MIN_PASSPHRASE} characters.`, true);
      if (pass !== againEl.value) return showStatus(statusEl, "The two passphrases don't match.", true);
      const previous = await backupPassphrase();
      await setBackupPassphrase(pass);
      changingPass = false;
      // Google sync is locked with this passphrase too: the synced copy is
      // opened with the old one and written back with the new.
      const sync = await getSyncConfig();
      if (previous && sync.provider === 'google') {
        try {
          await syncNow(pass, { previous });
        } catch {
          // The next sync says what's wrong, in the place it's about.
        }
      }
      showToast('Passphrase saved');
      await showSecret({
        title: 'Keep this passphrase safe',
        intro: 'It cannot be recovered by anyone else. Copy it or save it somewhere that is not this phone. You can also show it again later from Settings.',
        secret: pass,
        fileName: 'kawach-backup-passphrase.txt',
        fileBody: `Kawach passphrase\n\n${pass}\n\nWith this and your backup file, Kawach can be restored on any phone: install Kawach, open Settings, Backup, Restore.\nKeep this away from your phone. Anyone who has it and your backup can read your data.\n`,
        doneLabel: 'I have kept it safe',
      });
      again();
    });
    const cancel = container.querySelector('#backup-pass-cancel');
    if (cancel) {
      cancel.addEventListener('click', () => {
        changingPass = false;
        again();
      });
    }
  }
  container.querySelector('#backup-pass-show')?.addEventListener('click', async () =>
    revealPassphrase('Your backup passphrase', 'It opens every backup and your Google sync. Without it they cannot be read.', await backupPassphrase(), 'kawach-backup-passphrase.txt')
  );
  const change = container.querySelector('#backup-pass-change');
  if (change) {
    change.addEventListener('click', () => {
      changingPass = true;
      again();
    });
  }

  // Google Drive.
  const backUp = async () => {
    try {
      showStatus(statusEl, 'Backing up to Google Drive…', false);
      const counts = await backUpToDrive();
      await setSetting('lastBackupAt', Date.now());
      showToast(`Backed up ${counts.transactions} payments to Drive`);
      again();
    } catch (err) {
      orSignIn(err, 'backup');
    }
  };
  const driveBtn = container.querySelector('#drive-backup-btn');
  if (driveBtn) driveBtn.addEventListener('click', backUp);

  // This phone: a locked file, saved where you choose.
  const fileBtn = container.querySelector('#file-backup-btn');
  const shareBtn = container.querySelector('#backup-share-btn');
  let ready = null;
  const save = async () => {
    try {
      if (!ready) {
        showStatus(statusEl, 'Locking the file…', false);
        const { envelope, counts } = await exportEncrypted(await backupPassphrase());
        ready = { text: JSON.stringify(envelope), counts, date: isoLocal(new Date()) };
      }
      const where = await saveWhereYouChoose(ready);
      await markFileBackup();
      await setSetting('lastBackupAt', Date.now());
      showToast(`Backed up ${ready.counts.transactions} payments${where}`);
      again();
    } catch (err) {
      // Closing the share sheet or the Save box is a choice, not a failure.
      if (err && err.name === 'AbortError') return showStatus(statusEl, 'Not saved.', false);
      // Locking the file took long enough that the phone no longer counts
      // the tap as yours, and won't open the share sheet: one more tap will.
      if (err && err.name === 'NotAllowedError' && ready) {
        shareBtn.hidden = false;
        return showStatus(statusEl, 'Ready. Tap "Choose where to save it".', false);
      }
      showStatus(statusEl, err && err.message ? err.message : 'Backup failed.', true);
    }
  };
  if (fileBtn) fileBtn.addEventListener('click', save);
  if (shareBtn) shareBtn.addEventListener('click', save);

  // Restore.
  container.querySelector('#restore-toggle').addEventListener('click', async () => {
    restoreOpen = !restoreOpen;
    if (restoreOpen) localList = await listLocalCopies();
    again();
  });
  // The daily backup on or off, for this phone.
  container.querySelector('#auto-backup-toggle')?.addEventListener('click', async (e) => {
    const turnOn = e.currentTarget.getAttribute('aria-checked') !== 'true';
    await setAutoBackup(turnOn);
    showToast(turnOn ? 'Daily backup on' : 'Daily backup off');
    if (turnOn) void runAutoBackup();
    again();
  });
  const loadList = async () => {
    try {
      showStatus(statusEl, 'Looking in your Google Drive…', false);
      driveList = await listBackups();
      localList = await listLocalCopies();
      restoreOpen = true;
      again();
    } catch (err) {
      orSignIn(err, 'restore');
    }
  };
  const undoBtn = container.querySelector('#undo-restore');
  if (undoBtn) {
    undoBtn.addEventListener('click', async () => {
      const ok = await askConfirm({
        title: 'Undo the last restore?',
        message: `Everything goes back to how it was on ${formatDateNice(isoLocal(new Date(undoCopy.at)))}. What the restore brought in is replaced.`,
        confirmLabel: 'Undo it',
      });
      if (!ok) return;
      try {
        await undoRestore();
        showToast('Back to how it was');
        setTimeout(() => location.replace(location.pathname), 800);
      } catch (err) {
        showStatus(statusEl, `Couldn't undo: ${err.message}`, true);
      }
    });
  }
  container.querySelectorAll('.undo-import').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const ok = await askConfirm({
        title: 'Undo this import?',
        message: 'Its rows are removed, and what it replaced comes back. Anything you changed on those rows goes with them.',
        confirmLabel: 'Undo it',
        danger: true,
      });
      if (!ok) return;
      try {
        await undoImport(btn.dataset.id);
        showToast('Import taken back');
        again();
      } catch (err) {
        showStatus(statusEl, `Couldn't undo: ${err.message}`, true);
      }
    });
  });
  const removeBtn = container.querySelector('#damaged-remove');
  if (removeBtn) {
    removeBtn.addEventListener('click', async () => {
      const n = damagedRecords().length;
      const ok = await askConfirm({ title: `Remove ${n} unreadable ${n === 1 ? 'record' : 'records'}?`, message: 'They are not shown anywhere now. This cannot be undone.', confirmLabel: 'Remove', danger: true });
      if (!ok) return;
      await removeDamaged();
      showToast('Removed');
      again();
    });
  }
  if (restoreOpen) {
    container.querySelector('#drive-restore-btn').addEventListener('click', loadList);
    container.querySelector('#restore-btn').addEventListener('click', async () => {
      const passphrase = container.querySelector('#restore-pass').value || (await backupPassphrase());
      if (!passphrase) return showStatus(statusEl, 'Enter the passphrase for that backup.', true);
      const chosen = container.querySelector('input[name="drive-file"]:checked');
      const file = container.querySelector('#restore-file').files[0];
      if (!file && !chosen) return showStatus(statusEl, 'Choose a backup file, or one from this phone or Google Drive.', true);
      try {
        showStatus(statusEl, 'Opening the backup…', false);
        const onPhone = !file && chosen.value.startsWith('local:');
        const { data, createdAt, counts } = file
          ? await decryptBackup(await file.text(), passphrase)
          : onPhone
            ? await decryptBackup(await readLocalCopy(chosen.value.slice(6)), passphrase)
            : await openDriveBackup(chosen.value, passphrase);
        const ok = await askConfirm({
          title: 'Replace everything with this backup?',
          message: `From ${formatDateNice(createdAt)}, ${counts.transactions} payments. Everything in the app now is replaced. This cannot be undone.`,
          confirmLabel: 'Restore',
          danger: true,
        });
        if (!ok) return showStatus(statusEl, 'Restore cancelled.', false);
        const { skipped } = await restoreBackup(data);
        // The passphrase that opened it is the one for future backups too.
        await setBackupPassphrase(passphrase);
        driveList = null;
        restoreOpen = false;
        showToast(skipped.length ? `Restored ${counts.transactions - skipped.filter((x) => x.store === 'transactions').length} payments. ${skipped.length} damaged ${skipped.length === 1 ? 'record was' : 'records were'} left out.` : `Restored ${counts.transactions} payments. You can undo this for two weeks.`, { ms: 6000 });
        setTimeout(() => location.replace(location.pathname), 800);
      } catch (err) {
        orSignIn(err, 'restore');
      }
    });
  }

  // Back from Google's sign-in page: carry on with what was asked, once.
  if (params.drive === 'backup' && !params.driveDone) {
    params.driveDone = true;
    backUp();
  } else if (params.drive === 'restore' && !params.driveDone) {
    params.driveDone = true;
    loadList();
  }
}

// You choose where it goes. On a phone that is the share sheet - Drive,
// Files, email to yourself; on a computer, a "Save as" box. Chrome only
// shares a few kinds of file and a .json isn't one, so a shared backup is a
// .txt: the same file, and Restore takes either. Says where it went.
async function saveWhereYouChoose(made) {
  if (window.showSaveFilePicker) {
    const handle = await window.showSaveFilePicker({
      suggestedName: `kawach-backup-${made.date}.json`,
      types: [{ description: 'Kawach backup', accept: { 'application/json': ['.json'] } }],
    });
    const writable = await handle.createWritable();
    await writable.write(made.text);
    await writable.close();
    return '';
  }
  const file = new File([made.text], `kawach-backup-${made.date}.txt`, { type: 'text/plain' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: 'Kawach backup' });
    return '';
  }
  const url = URL.createObjectURL(new Blob([made.text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `kawach-backup-${made.date}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return ' to Downloads';
}

// --- Sync ----------------------------------------------------------------------
// The usual way is Google: same account and passphrase on each device.
// GitHub stays for those already syncing through it, folded away.

// Sync keeps whichever copy is newer by the phone's clock, so a clock that is minutes out can keep the wrong one.
function clockNote(sync) {
  const off = Number(sync.clockSkewMs);
  if (!Number.isFinite(off) || Math.abs(off) < 120000) return '';
  const minutes = Math.round(Math.abs(off) / 60000);
  return `<p class="muted-note warn-note">This phone's clock is about ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ${off < 0 ? 'fast' : 'slow'}. Sync keeps the newer copy by the clock, so set the date and time to automatic in your phone's settings.</p>`;
}

function syncSection(sync, syncPass, backup) {
  if (sync.provider === 'google') {
    return `
      <div class="totals-card">
        <div class="backup-row solo">
          ${icon('sync')}
          <span>${sync.lastSync ? 'Synced' : 'Not synced yet'}<br><span class="muted-note">${[sync.lastSync ? timeAgo(sync.lastSync) : '', backup.email ? escapeHtml(backup.email) : ''].filter(Boolean).join(' · ') || 'Google Drive'}</span></span>
          <button type="button" class="btn-tiny primary" id="sync-now">Sync now</button>
        </div>
        ${clockNote(sync)}
        <p id="sync-status" class="status" hidden></p>
      </div>
      <p class="muted-note backup-foot"><button type="button" class="link-btn" id="sync-off">Turn off sync</button></p>`;
  }
  if (sync.provider === 'github') {
    return `
      <div class="totals-card">
        <div class="backup-row solo">
          ${icon('sync')}
          <span>GitHub<br><span class="muted-note">${sync.lastSync ? `Synced ${timeAgo(sync.lastSync)}` : 'Not synced yet'}</span></span>
          <button type="button" class="btn-tiny primary" id="sync-now">Sync now</button>
        </div>
        <p id="sync-status" class="status" hidden></p>
        ${
          syncPass
            ? ''
            : `<label class="field">
                <span>Passphrase needed on this device</span>
                <input type="password" id="sync-pass-again" placeholder="The one you set up sync with" autocomplete="off">
              </label>
              <button type="button" class="btn-secondary btn-block" id="sync-pass-save">Save and sync</button>`
        }
      </div>
      <p class="muted-note backup-foot">${syncPass ? '<button type="button" class="link-btn" id="sync-pass-show">Show passphrase</button> · ' : ''}<button type="button" class="link-btn" id="sync-disconnect">Disconnect GitHub sync</button></p>`;
  }
  return `
    <p class="group-subtitle">Phone and laptop, same Google account.</p>
    <div class="totals-card">
      <button type="button" class="btn-secondary btn-block" id="sync-google-on">Turn on sync</button>
      <p id="sync-status" class="status" hidden></p>
      ${backup.passphraseSet ? '' : '<p class="muted-note">Set a backup passphrase first. Sync uses it too.</p>'}
      <details class="setup-help">
        <summary>Advanced: sync through GitHub</summary>
        <ol class="setup-steps">
          <li>On <strong>github.com</strong>: Settings, Developer settings, Personal access tokens, Fine-grained tokens.</li>
          <li><strong>Generate new token</strong>, with <strong>Gists</strong> set to <strong>Read and write</strong>.</li>
          <li>Paste it below.</li>
        </ol>
        <label class="field">
          <span>GitHub token</span>
          <input type="password" id="sync-token" placeholder="github_pat_…" autocomplete="off">
        </label>
        <label class="field">
          <span>Passphrase to lock it with</span>
          <input type="password" id="sync-pass" placeholder="The same on every device" autocomplete="new-password">
        </label>
        <button type="button" class="btn-secondary btn-block" id="sync-connect">Connect GitHub</button>
        <p id="sync-connect-status" class="status" hidden></p>
      </details>
    </div>`;
}

function timeAgo(ts) {
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return `${Math.round(hours / 24)} day${Math.round(hours / 24) === 1 ? '' : 's'} ago`;
}

// Also drawn on Import in Mix (9.15 I1), as one row that opens.
export async function renderImportHistory(container) {
  const el = container.querySelector('#import-history');
  const [batches, accounts, transactions] = await Promise.all([getAll('importBatches'), getAll('accounts'), getAll('transactions')]);

  const count = container.querySelector('#import-count');
  if (count) count.textContent = batches.length ? `${batches.length}` : 'none yet';
  if (batches.length === 0) {
    el.innerHTML = '<p class="empty">No statements imported yet.</p>';
    return;
  }

  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label || 'Unknown account';
  const sorted = [...batches].sort((a, b) => (a.importedAt < b.importedAt ? 1 : -1));

  el.innerHTML = `
    <p class="group-subtitle">Undo a wrong import.</p>
    <div class="totals-card">
      ${sorted
        .map((b) => {
          const stillThere = transactions.filter((t) => t.importBatchId === b.id).length;
          // A statement with no readable dates says so by leaving them out, not by printing "to".
          const span = [b.periodStart, b.periodEnd].map((d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? formatDateNice(d) : '')).filter(Boolean).join(' to ');
          return `
          <div class="upcoming-row">
            <div class="attention-row">
              <span>${escapeHtml(accountLabel(b.accountId))}<br><span class="muted-note">${span ? `${span} · ` : ''}${stillThere} of ${b.txCount} still here</span></span>
              <button type="button" class="btn-tiny undo-import" data-id="${b.id}">${stillThere === 0 ? 'Clear' : 'Undo'}</button>
            </div>
          </div>`;
        })
        .join('')}
    </div>
  `;

  el.querySelectorAll('.undo-import').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const batchId = btn.dataset.id;
      const affected = transactions.filter((t) => t.importBatchId === batchId);
      // Nothing of it is left (every payment was removed one by one): only the line in this list goes.
      if (affected.length === 0) {
        await remove('importBatches', batchId);
        await renderImportHistory(container);
        return;
      }
      const ok = await askConfirm({
        title: `Undo this import?`,
        message: `${affected.length} payments from it are removed. Anything you logged by hand that it replaced does not come back, and categories set on these are lost.`,
        confirmLabel: 'Undo import',
        danger: true,
      });
      if (!ok) return;

      for (const t of affected) await remove('transactions', t.id);
      await remove('importBatches', batchId);
      await renderImportHistory(container);
    });
  });
}

function showStatus(el, message, isError) {
  el.hidden = false;
  el.textContent = message;
  el.classList.toggle('out', !!isError);
  el.classList.toggle('in', !isError);
}



// The version, and whether a newer one is ready, in as few words as will do.
async function renderVersionLine(container) {
  const note = container.querySelector('#version-note');
  const btn = container.querySelector('#version-check');
  if (!note || !btn) return;
  const paint = (status) => {
    note.textContent = status.stale ? 'New version ready' : status.cached != null ? 'Up to date' : '';
    note.classList.toggle('stale', status.stale);
    btn.textContent = status.stale ? 'Reload' : btn.dataset.label || 'Check for updates';
    // behind: the browser has not fetched the new copy, so a plain reload would show the old one again.
    btn.onclick = status.stale ? (status.behind ? () => startFresh() : () => window.location.reload()) : null;
  };
  paint(await versionStatus());
  btn.addEventListener('click', async () => {
    if (btn.onclick) return;
    btn.disabled = true;
    btn.textContent = 'Checking…';
    paint(await checkForUpdate());
    btn.disabled = false;
  });
}
