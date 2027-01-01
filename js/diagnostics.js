import { redactPolicy } from './policies.js';
import { getAll } from './db.js';
import { APP_VERSION, BUILD, updateLog } from './version.js';
import { computeFreeToSpend, spareInBank } from './free-to-spend.js';
import { isFixed } from './commitments.js';
import { isoLocal } from './frequency.js';
import { loadMarkerKey, markCode, showMark, CONSONANTS, DIGITS } from './marker.js';
import { countsFor } from './spending-month.js';

// A diagnostic report: everything needed to reproduce a wrong number on
// another computer, with what identifies you taken out.
//
// Kept: amounts, dates, directions, categories, account types and statement
// days, commitments and their settings, how the app worked the figures out.
// Replaced: every word that isn't banking vocabulary becomes W1, W2... and
// every number inside a description becomes a different number of the same
// length. The same word or number always gets the same stand-in within one
// report, so matching still behaves exactly the same - "Home Loan EMI" is
// "W7 LOAN EMI" in both the payment and the commitment - but merchant
// names, people's names, UPI ids and reference numbers can't be read.
// Removed: card and account digits, notes, merchant rules, the alert inbox,
// sync settings and every password or token.
//
// Markers (js/marker.js): a record's id and each stand-in word are a keyed code made on this device, so the same
// payment, account or word has the same code in every report from it, and the code shown on screen (History,
// Accounts) is the end of the id in the report. Without the key (it could not be saved) the old numbering by order
// is used, and the report says so (`stableMarkers: false`).

// Words that describe how money moved, not who it went to.
const BANKING_WORDS = new Set(
  (
    'UPI IMPS NEFT RTGS ATW NWD ATM EMI BBPS BPPY CC CRED CLUB PAYMENT PAYMENTS RECEIVED REFUND CASHBACK REVERSAL INTEREST PRINCIPAL ' +
    'AMOUNT AMORTIZATION AUTOPAY NACH ACH SI SALARY TRANSFER CHARGES GST SGST CGST IGST FEE FEES DCC FUEL SURCHARGE LOAN RENT ' +
    'WALLET THANK YOU DR CR POS ECOM NETBANKING BILL CARD CREDIT DEBIT CASH WITHDRAWAL WDL VALUE DT REF TO FROM BY FOR THE OF'
  ).split(' ')
);

// `describe` (optional) adds what an import screen was about to save, written with this report's own redaction: (redact, numberFor) => object.
// `full` (26 Nov 2026, the owner's own choice, off by default) keeps the real descriptions, account names, notes, ids and bank references so
// a figure can be traced row by row (last four digits too); loan and PF account numbers, passphrases and tokens stay out of it.
export async function buildDiagnosticReport(now = new Date(), describe = null, full = false) {
  const [accounts, transactions, categories, recurring, importBatches, settings] = await Promise.all([
    getAll('accounts'),
    getAll('transactions'),
    getAll('categories'),
    getAll('recurring'),
    getAll('importBatches'),
    getAll('settings'),
  ]);

  const stable = Boolean(await loadMarkerKey());
  // `taken` guards the rare two-things-one-code case: the later one gets another try, so two different words,
  // numbers or records are never given the same stand-in.
  const taken = new Set();
  const stand = (id, make) => {
    for (let salt = 0; ; salt++) {
      const code = make(salt ? `${id}#${salt}` : id, salt);
      if (!taken.has(code)) {
        taken.add(code);
        return code;
      }
    }
  };
  const wordMap = new Map();
  const numberMap = new Map();
  const maskNumber = (digits) => {
    if (!numberMap.has(digits)) {
      if (stable) {
        // The same digits give the same stand-in in every report; never starting with 0.
        numberMap.set(digits, stand(digits, (id) => { const c = markCode('n', id, digits.length, DIGITS); return `${c[0] === '0' ? '9' : c[0]}${c.slice(1)}`; }));
      } else {
        // A fresh number of the same length, never starting with 0.
        const n = String(numberMap.size + 1);
        numberMap.set(digits, (('9' + '0'.repeat(digits.length)).slice(0, digits.length - n.length) + n).slice(-digits.length));
      }
    }
    return numberMap.get(digits);
  };
  const maskText = (text) =>
    text == null
      ? text
      : String(text).replace(/[A-Za-z]+|\d+/g, (token) => {
          if (/^\d+$/.test(token)) return token.length <= 2 ? token : maskNumber(token);
          const upper = token.toUpperCase();
          if (BANKING_WORDS.has(upper)) return token;
          if (!wordMap.has(upper)) wordMap.set(upper, stable ? stand(upper, (id) => `W${markCode('w', id, 7, CONSONANTS)}`) : `W${wordMap.size + 1}`);
          return wordMap.get(upper);
        });
  const numberFor = full ? (digits) => digits : maskNumber;
  const redact = full ? (text) => text : maskText;

  const accountNames = new Map();
  const counters = {};
  for (const a of accounts) {
    counters[a.type] = (counters[a.type] || 0) + 1;
    // Every type gets its own plain name, so a loan or the provident fund
    // doesn't come out labelled "Cash 3" in a report.
    const kind = { card: 'Card', bank: 'Bank', cash: 'Cash', savings: 'Savings', loan: 'Loan', pf: 'PF' }[a.type] || 'Account';
    accountNames.set(a.id, (full && a.label) || `${kind} ${counters[a.type]}`);
  }

  // Record ids can carry private words: an EMI's id is built from its card
  // and merchant ("emi-…-www_shopname_in-12"), a detected bill's from the
  // merchant name. Every id is swapped for a neutral one, consistently, so
  // links between records still hold. 'cash' (paid in cash) stays as it is.
  const idMaps = { a: new Map(), t: new Map(), r: new Map(), i: new Map(), c: new Map(), p: new Map() };
  const idFor = (kind, id) => {
    if (id == null || id === 'cash') return id ?? null;
    if (full) return id;
    const map = idMaps[kind];
    if (!map.has(id)) map.set(id, stable ? stand(`${kind}:${id}`, (x) => `${kind}-${showMark(markCode(kind, x.slice(kind.length + 1)))}`) : `${kind}${map.size + 1}`);
    return map.get(id);
  };

  const settingKeys = new Set(['monthlyIncome', 'salaryDay', 'keepInBank', 'cycleAwareMonths', 'budgets', 'incomeType', 'salaryNextMonth', 'cashRuleFrom', 'renewalKept']);
  const figures = await computeFreeToSpend(now); // the figure on screen

  const importReading = describe ? describe(redact, numberFor) : undefined;

  return {
    kind: 'expense-tracker-diagnostic-report',
    // 2: stable markers, `flagged`, `screen` and each payment's `filedFor`. Reports without a format are the older kind.
    format: 2,
    stableMarkers: stable,
    // false: real names, notes and ids are in this file; send it only to the person helping with the figures.
    masked: !full,
    appVersion: APP_VERSION,
    build: BUILD,
    generatedAt: new Date().toISOString(),
    today: figures.today,
    // The payments the owner flagged as the problem (History, "Flag for the report"): where to start looking.
    flagged: transactions.filter((t) => t.reportFlag === true).map((t) => idFor('t', t.id)),
    // What the Summary hero said when this was saved, so a report can be set beside a screenshot of it.
    screen: {
      month: figures.monthKey,
      until: figures.cycleKey,
      level: figures.level,
      left: figures.free,
      budget: figures.limit,
      spent: figures.spentThisCycle,
      spareInBank: spareInBank(figures),
    },
    importReading,
    // Why a phone is still on an old version: what the self-update did and waited for, and which offline copies the device holds.
    update: {
      log: updateLog(),
      controlled: Boolean(globalThis.navigator?.serviceWorker?.controller),
      copies: await (globalThis.caches ? caches.keys().catch(() => []) : []),
    },
    // Your commitments, and apart from them the repeating payments the app
    // spotted on its own (suggestions, including ones you dismissed).
    counts: {
      accounts: accounts.length,
      transactions: transactions.length,
      commitments: recurring.filter(isFixed).length,
      suggestions: recurring.filter((r) => !isFixed(r)).length,
      imports: importBatches.length,
    },
    settings: settings
      .filter((s) => settingKeys.has(s.id))
      .map((s) => ({
        id: s.id,
        // Budgets are keyed by category id.
        value: s.id === 'budgets' && s.value ? Object.fromEntries(Object.entries(s.value).map(([k, v]) => [idFor('c', k), v]))
          // Where the policy money is kept, by the account's stand-in.
          : s.id === 'renewalKept' && s.value && s.value.accountId ? { ...s.value, accountId: idFor('a', s.value.accountId) } : s.value,
      })),
    categories: categories.map((c) => ({ id: idFor('c', c.id), name: c.name, parentId: idFor('c', c.parentId) })),
    accounts: accounts.map((a) => ({
      id: idFor('a', a.id),
      label: accountNames.get(a.id),
      type: a.type,
      issuer: a.issuer || null,
      last4: a.last4 ? numberFor(a.last4) : null,
      linkedLast4s: (a.linkedLast4s || []).map(numberFor),
      billingCycleDay: a.billingCycleDay || null,
      knownBalance: a.knownBalance ?? null,
      knownBalanceDate: a.knownBalanceDate || null,
      statementDue: a.statementDue ?? null,
      statementMinDue: a.statementMinDue ?? null,
      statementDueDate: a.statementDueDate || null,
      statementPeriodEnd: a.statementPeriodEnd || null,
      statementDuePaid: a.statementDuePaid === true,
      spending: a.spending === false ? false : undefined,
      depositOf: a.depositOf ? idFor('a', a.depositOf) : undefined,
      deposit: a.deposit ? { ...a.deposit } : undefined,
      // A loan and a provident fund keep their figures on the account, so
      // without these two a report can't reproduce what those cards showed.
      // The account number is the only identifying thing in them.
      loan: a.loan ? { ...a.loan, accountNo: undefined, product: redact(a.loan.product), paidFromId: idFor('a', a.loan.paidFromId) } : undefined,
      pf: a.pf ? { ...a.pf, uan: undefined, memberId: undefined, establishment: undefined } : undefined,
    })),
    importBatches: importBatches.map((b) => ({
      id: idFor('i', b.id),
      accountId: idFor('a', b.accountId),
      periodStart: b.periodStart || null,
      periodEnd: b.periodEnd || null,
      importedAt: b.importedAt || null,
      takenOn: b.takenOn || null,
      txCount: b.txCount || 0,
      provisional: b.provisional === true,
      // What each statement said was due: without it a report could not replay an older bill (26 Dec 2026).
      statementDue: b.statementDue ?? undefined,
      statementDueDate: b.statementDueDate || undefined,
    })),
    recurring: recurring.map((r) => ({
      ...r,
      id: idFor('r', r.id),
      accountId: idFor('a', r.accountId),
      categoryId: idFor('c', r.categoryId),
      fromRecurringId: r.fromRecurringId ? idFor('r', r.fromRecurringId) : undefined,
      label: redact(r.label),
      matchText: redact(r.matchText),
      notes: full ? r.notes || undefined : undefined,
      emi: r.emi ? { ...r.emi } : undefined,
      policy: redactPolicy(r.policy),
    })),
    transactions: transactions.map((t) => ({
      id: idFor('t', t.id),
      accountId: idFor('a', t.accountId),
      date: t.date,
      amount: t.amount,
      direction: t.direction,
      rawDescription: redact(t.rawDescription),
      bankRef: t.bankRef ? (full ? t.bankRef : numberFor(String(t.bankRef).replace(/\D/g, '') || '0')) : null,
      notes: full ? t.notes || undefined : undefined,
      categoryId: idFor('c', t.categoryId),
      splits: Array.isArray(t.splits) ? t.splits.map((s) => ({ categoryId: idFor('c', s.categoryId), amount: s.amount })) : undefined,
      source: t.source,
      importBatchId: idFor('i', t.importBatchId),
      isTransfer: t.isTransfer === true,
      transferManual: t.transferManual === true,
      commitmentId: t.commitmentId ? idFor('r', t.commitmentId) : undefined,
      paysCardId: t.paysCardId ? idFor('a', t.paysCardId) : undefined,
      // Money moved (9.3): where it went, what for, and its other half. A goal is only "goal": its name is the person's own.
      movedTo: t.movedTo ? idFor('a', t.movedTo) : undefined,
      movedFrom: t.movedFrom ? idFor('a', t.movedFrom) : undefined,
      settledWith: t.settledWith ? idFor('t', t.settledWith) : undefined,
      otherHalf: t.otherHalf === true ? true : undefined,
      putFor: t.putFor ? String(t.putFor).split(':')[0] : undefined,
      putItem: t.putItem ? idFor('r', t.putItem) : undefined,
      notCommitmentIds: Array.isArray(t.notCommitmentIds) ? t.notCommitmentIds.map((id) => idFor('r', id)) : undefined,
      // Yes/no flags and times only - what a report needs to check the work
      // costs (4.16), a bill paid for next month, a card bill paid from
      // Accounts, and the order of a day's payments, none of which could be
      // seen in a report before. "paysStatement" is a card id and a date.
      isReimbursable: t.isReimbursable === true ? true : undefined,
      isSettlement: t.isSettlement === true ? true : undefined,
      // Which work costs a payback was for (9.0): the costs' own report ids, so the owed list replays the same.
      // [] is "none of these" (9.8). `folded`: how many "Got" rows went into this deposit.
      settles: Array.isArray(t.settles) ? t.settles.map((id) => idFor('t', id)) : undefined,
      folded: t.folded ? { at: t.folded.at, rows: t.folded.rows.length } : undefined,
      claimSubmitted: t.claimSubmitted === true ? true : undefined,
      forNextMonth: t.forNextMonth === true ? true : undefined,
      // The month a payment counts in when it is not its own (salary at a
      // month's end, 5.21.1), and whose money it was (lent and borrowed, 5.20).
      countsFor: t.countsFor || undefined,
      personId: t.personId ? idFor('p', t.personId) : undefined,
      // Who a payment was split with (7.25), by the same stand-in ids as above, so a report can show a split without a name.
      friendShares: Array.isArray(t.friendShares) && t.friendShares.length ? t.friendShares.map((s) => ({ personId: idFor('p', s.personId), amount: s.amount })) : undefined,
      paysStatement: t.paysStatement ? `${idFor('a', String(t.paysStatement).split('|')[0])}|${String(t.paysStatement).split('|')[1] || ''}` : undefined,
      // The month History files it under, only when that is not the month of its date (the "For Nov" tag).
      filedFor: countsFor(t) !== t.date.slice(0, 7) ? countsFor(t) : undefined,
      flagged: t.reportFlag === true ? true : undefined,
      notSame: t.notSame === true ? true : undefined,
      joined: t.joined ? { at: t.joined.at, entryDate: t.joined.entry.date } : undefined,
      time: t.time || undefined,
      createdAt: t.createdAt || undefined,
      updatedAt: t.updatedAt || null,
    })),
    // What the app showed, so a report can be checked against the screenshot.
    figures: {
      cycleStart: figures.cycleStart,
      cycleClose: figures.cycleClose,
      budget: figures.limit,
      spent: figures.spentThisCycle,
      left: figures.free,
      bank: figures.bank,
      bankBeforeSalary: figures.bankBeforeCards,
      bankAfterBills: figures.bankAfterBills,
      level: figures.level,
      bankLevel: figures.bankLevel,
      duplicates: (figures.duplicates || []).length,
      tracker: (figures.tracker || []).map((t) => ({
        label: redact(t.label),
        status: t.status,
        amount: t.amount,
        used: t.used,
        matches: t.matches.length,
        notThis: (t.notThis || []).length,
        // How a flexible commitment stands, and what is held back from it
        // once the month is over budget (the "Stop" amounts on Summary).
        setAside: t.setAside === true,
        period: t.period,
        // Extra carried in from the period before, let go, and handed on to the next (9.4).
        carried: t.carried || undefined,
        letGo: t.letGo || undefined,
        extra: t.extra || undefined,
        left: t.left,
        stop: t.stop ? { safe: t.stop.safe, holdBack: t.stop.holdBack } : undefined,
      })),
      // The working behind the numbers, so the bank check can be followed
      // line by line (it was once wrong by a rent counted twice, and the
      // report did not carry enough to see why without loading all of it).
      spentOnCards: figures.cardSpent,
      spentFromBank: figures.bankSpent,
      workCostsThisMonth: figures.workCostsThisMonth,
      refundInBankCheck: figures.refundInBankCheck,
      refundOverdue: figures.refundOverdue,
      owedBackByEmployer: figures.reimbursable ? figures.reimbursable.owed : 0,
      perDay: figures.perDay,
      owedOnCards: figures.totals ? figures.totals.owedCards : null,
      billedUnpaid: figures.totals ? figures.totals.unpaidBills : null,
      cardCommitmentsToCome: figures.totals ? figures.totals.upcoming : null,
      salaryDates: figures.salary ? figures.salary.dates : [],
      // The detail is only amounts and dates ("due 1 Oct", "through the
      // month"), so it is kept as it is: redacting it would rename the numbers.
      bankDueBeforeSalary: (figures.bankBeforeSalary || []).map((x) => ({ label: redact(x.label), amount: x.amount, detail: x.detail })),
      cardBillsBeforeSalary: (figures.billsBeforeSalary || []).map((x) => ({ amount: x.amount, detail: x.detail })),
      cardBillsToPay: (figures.cardBills || []).map((x) => ({ amount: x.amount, detail: x.detail })),
      cardCommitmentsStillToCharge: (figures.cardUpcoming || []).map((x) => ({ label: redact(x.label), amount: x.amount })),
      nextSalaryFunds: (figures.fundedMonths || []).map((m) => ({ payday: m.payday, salary: m.amount, commitments: m.total })),
    },
  };
}

// Builds the report and saves it as a file the person can send. Nothing leaves the device by itself.
export async function downloadDiagnosticReport(describe = null, full = false) {
  const report = await buildDiagnosticReport(new Date(), describe, full);
  const url = URL.createObjectURL(new Blob([JSON.stringify(report, null, 1)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `kawach-diagnostic-v${report.appVersion}-${isoLocal(new Date())}${full ? '-full' : ''}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return report;
}
