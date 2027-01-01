// "Moved to" and "What for" (9.3, the owner's picks T1 and L1): the two questions about money moved between accounts, asked the same way in
// Add, on Bank alerts and on a payment opened in History, with one line saying what the answer does. js/move-money.js writes the answer.
import { computeFreeToSpend } from '../free-to-spend.js';
import { hasPurpose, putAway } from '../put-away.js';
import { MOVE_TYPES } from '../move-money.js';
import { spendsFrom } from '../transfers.js';
import { isBusinessAccount } from '../business.js';
import { getKeep, activeKeep } from '../renewal-moves.js';
import { renews } from '../calendar.js';
import { getGoals } from '../goals.js';
import { isLoanAccount, loanCommitment } from '../loans.js';
import { isLiveCommitment } from '../commitments.js';
import { getAll } from '../db.js';
import { isoLocal } from '../frequency.js';
import { formatRupees } from '../format.js';
import { az } from '../list-order.js';
import { escapeHtml as esc, invalidField } from '../ui.js';
import { openCostSheet, choiceWord, choiceFields } from './cost-sheet.js';

export const NOWHERE = '__none'; // somewhere Kawach does not track

/* Everything the two questions need, read once for a screen. `figures` is worked out only when it is first asked for. */
export async function moveContext() {
  const [accounts, recurring, transactions, goals, keep] = await Promise.all([getAll('accounts'), getAll('recurring'), getAll('transactions'), getGoals(), getKeep()]);
  let figures = null;
  return {
    accounts,
    transactions,
    goals,
    keep: activeKeep(keep, accounts),
    commitments: [...recurring.filter((r) => isLiveCommitment(r)), ...accounts.filter(isLoanAccount).map(loanCommitment).filter(Boolean)],
    figures: () => (figures ||= computeFreeToSpend().catch(() => null)),
  };
}

/* Whether a payment can be money put by for every policy at once: it left an account you spend from. */
export const canPutBy = (account, direction) => direction === 'debit' && spendsFrom(account) && !isBusinessAccount(account);

/* Where the policies' money goes, as the other end of a move: an account's id, null when you keep it yourself, undefined when nobody has
 * said yet (or it is the account the payment left, which cannot be where it went). */
export const keptEnd = (keep, accountId) => (!keep ? undefined : keep.self ? null : keep.accountId === accountId ? undefined : keep.accountId);

const monthWord = (iso) => new Date(`${iso.slice(0, 7)}-15T12:00:00`).toLocaleDateString('en-IN', { month: 'long' });

/* What the answer does, in one line, or ''. `row` is the payment as it would be saved; `held` what Plan keeps back for each pot. */
export function moveLine({ row, from, to, otherId, choice, ctx, held }) {
  if (!row.amount || !otherId) return '';
  if (isBusinessAccount(from || {}) || isBusinessAccount(to || {})) return '';
  if (to && to.type === 'card') return `Pays ${to.label}'s bill. What you bought is already counted.`;
  if (to && to.type === 'cash') return 'Cash in hand. It counts when you spend it.';
  if (spendsFrom(from) && spendsFrom(to)) return 'You spend from both, so Left to spend stays the same.';
  if (!choice) return '';
  if (choice.startsWith('cost:')) return `Counts as ${choiceWord(choice, ctx)}, paid once.`;
  const policies = choice.startsWith('policies');
  const today = isoLocal(new Date());
  // a payment from an earlier month is judged by its own month, to its last day
  const until = row.date.slice(0, 7) < today.slice(0, 7) ? `${row.date.slice(0, 7)}-31` : today;
  const others = ctx.transactions.filter((t) => t.id !== row.id && t.settledWith !== row.id && t.id !== row.settledWith);
  // seen from the side that paid, whichever of the two is on screen
  const mine = { ...row, id: row.id || '~', accountId: from.id, direction: 'debit', isTransfer: true, ...choiceFields(choice) };
  const pot = (transactions) => putAway({ transactions, accounts: ctx.accounts, held, today: until })[policies ? 'policies' : 'saved'];
  const was = pot(others);
  const now = pot([...others, mine]);
  const m = monthWord(row.date);
  const share = `${m}'s ${formatRupees(now.held)}`;
  if (!spendsFrom(from)) return `Taken back out: ${formatRupees(now.put)} of ${share} is saved.`;
  if (!(now.held > 0)) return `Plan keeps nothing back for this yet, so ${formatRupees(row.amount)} comes off Left to spend.`;
  const extra = now.extra - was.extra;
  if (now.left > 0) return `${formatRupees(now.put)} of ${share} saved, ${formatRupees(now.left)} to go.`;
  const late = now.put - now.held - now.extra; // made up for months that moved less
  return [was.left > 0 || !was.held ? `Covers ${share}.` : `${m} is already covered.`, late > 0 && !(extra > 0) ? 'The rest makes up earlier months.' : '', extra > 0 ? `${formatRupees(extra)} extra.` : ''].filter(Boolean).join(' ');
}

/* Draws the two questions into `host` and keeps them in step.
 *   ctx       from moveContext()
 *   read()    the payment as it stands: { id, accountId, direction, amount, date, settledWith }
 *   start     { otherId, choice } already saved, or null to have them filled in for you
 *   toClass   a class for the account box, for a screen that reads it itself
 *   onPick    called after the person changes either answer
 * Returns { value(quiet), refresh(), setPolicies(), words() }. */
export function mountMove(host, { ctx, read, start = null, guess = '', toClass = '', onPick = () => {} }) {
  let otherId = start ? start.otherId || '' : guess;
  let choice = start ? start.choice || '' : '';
  // Filled in for you until you choose; what was saved without a reason is shown as that, never given one.
  let choiceByHand = Boolean(start);
  let held = { policies: 0, saved: 0 };
  delete host.dataset.picked;
  host.classList.add('mv');
  host.innerHTML = `<label class="mv-f"><span class="mv-l"></span><span class="k-picker k-picker--select"><select class="k-select mv-to${toClass ? ` ${toClass}` : ''}"></select></span></label>
    <div class="mv-f mv-what" hidden><span class="mv-l">What for</span><button type="button" class="k-picker mv-for" aria-haspopup="dialog"><span class="k-picker__name"></span></button></div>
    <p class="mv-say" aria-live="polite" hidden></p>`;
  const select = host.querySelector('.mv-to');
  const what = host.querySelector('.mv-what');
  const forBtn = host.querySelector('.mv-for');
  const say = host.querySelector('.mv-say');
  const by = (id) => ctx.accounts.find((a) => a.id === id) || null;
  const ends = () => {
    const row = read();
    const me = by(row.accountId);
    const other = by(otherId);
    return row.direction === 'credit' ? { row, me, from: other, to: me } : { row, me, from: me, to: other };
  };
  // Somewhere untracked still has a purpose when it left what you spend from.
  const asks = ({ row, from, to }) => hasPurpose(from, to) || (otherId === NOWHERE && row.direction === 'debit' && spendsFrom(from));
  const usual = ({ from, to }) => {
    if (!ctx.commitments.some(renews)) return 'savings';
    const kept = ctx.keep;
    if (!kept) return 'policies';
    if (kept.self) return otherId === NOWHERE ? 'policies' : 'savings';
    return [from, to].some((a) => a && a.id === kept.accountId) ? 'policies' : 'savings';
  };
  function refresh() {
    const { row, me } = ends();
    const credit = row.direction === 'credit';
    if (otherId === row.accountId) otherId = '';
    // Money in never came from a card. A loan or provident fund is not somewhere money is moved by hand here.
    const list = az(ctx.accounts.filter((a) => MOVE_TYPES.includes(a.type) && a.id !== row.accountId && !(credit && a.type === 'card')));
    // Nothing chosen and only one place it can be kept: the account chosen for the policies' money.
    if (!start && !otherId && !host.dataset.picked && ctx.keep && !ctx.keep.self && spendsFrom(me) && !credit && list.some((a) => a.id === ctx.keep.accountId)) otherId = ctx.keep.accountId;
    host.querySelector('.mv-l').textContent = credit ? (me && me.type === 'card' ? 'Paid from' : 'Came from') : 'Moved to';
    select.innerHTML = `<option value="">Choose the account</option>${list.map((a) => `<option value="${esc(a.id)}">${esc(a.label)}</option>`).join('')}<option value="${NOWHERE}">Somewhere I don't track here</option>`;
    select.value = otherId;
    paint();
  }
  function paint() {
    const now = ends();
    const ask = asks(now);
    what.hidden = !ask;
    if (!ask) choice = choiceByHand ? choice : '';
    else if (!choiceByHand) choice = usual(now);
    const name = choiceWord(choice, ctx);
    const label = forBtn.querySelector('.k-picker__name');
    label.textContent = name || 'Choose';
    label.classList.toggle('is-empty', !name);
    const line = ask || (now.from && now.to) ? moveLine({ row: now.row, from: now.from, to: now.to, otherId, choice: ask ? choice : '', ctx, held }) : '';
    say.textContent = line;
    say.hidden = !line;
  }
  select.addEventListener('change', () => {
    otherId = select.value;
    host.dataset.picked = '1';
    paint();
    onPick();
  });
  forBtn.addEventListener('click', async () => {
    const picked = await openCostSheet({ commitments: ctx.commitments, goals: ctx.goals, figures: ctx.figures(), value: choice });
    if (picked === null || !host.isConnected) return;
    choice = picked;
    choiceByHand = true;
    paint();
    onPick();
  });
  refresh();
  // The line needs what Plan keeps back; the boxes never wait for it.
  ctx.figures().then((f) => {
    if (!f || !f.putAway || !host.isConnected) return;
    held = { policies: f.putAway.policies.held, saved: f.putAway.saved.held };
    paint();
  });
  return {
    refresh,
    /* "All policies" picked in the cost list: what for is answered, and where too when it is known where that money is kept. */
    setPolicies() {
      const end = keptEnd(ctx.keep, read().accountId);
      if (end !== undefined) otherId = end === null ? NOWHERE : end;
      choice = 'policies';
      choiceByHand = true;
      refresh();
    },
    /* The answer for js/move-money.js, or null with the box saying why. */
    value(quiet = false) {
      otherId = select.value; // the box is the truth, however it was filled in
      const now = ends();
      if (!otherId) {
        if (!quiet) invalidField(select, now.row.direction === 'credit' ? 'Say which account it came from' : 'Say which account it went to');
        return null;
      }
      return { otherId: otherId === NOWHERE ? null : otherId, ...(asks(now) ? choiceFields(choice) : {}) };
    },
    words: () => ({ to: otherId === NOWHERE ? 'somewhere else' : by(otherId)?.label || '', what: asks(ends()) ? choiceWord(choice, ctx) : '' }),
  };
}
