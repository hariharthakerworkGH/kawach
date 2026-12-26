// Amounts printed in letters.
//
// Some statements print their amounts in a font whose letters are drawn as digits: the file holds "MNK.KK" and the page shows 230.00.
// Under it sits a hidden plain figure that is wrong on purpose (js/pdf-text.js keeps it out of every reader's sight). Which letter
// stands for which digit is nowhere in the text, so it is worked out from the statement's own sums, the way a number puzzle is
// solved: a reading counts only when the payments add up to the printed totals. When more than one does (a bill paid exactly in full
// makes two of the sums say nothing), the hidden figures choose: each is wrong by the same share, so the true reading is the one that
// stands in one proportion to all of them. If that does not leave exactly one, nothing is read: a wrong amount is worse than none.
import { SECRET, STAND_IN_RE, readHidden } from '../pdf-text.js';

const TOKEN = new RegExp(`${SECRET}?(?<![A-Za-z0-9])((?:[A-Z]{1,2},)?(?:[A-Z]{2},)*[A-Z]{1,3}\\.[A-Z]{2})(?![A-Za-z0-9])`, 'g');

export const hidesAmounts = (text) => text.includes(SECRET);

function lettersOf(text) {
  const marked = new Set();
  for (const m of text.matchAll(new RegExp(`${SECRET}([A-Z.,]+)`, 'g'))) for (const ch of m[1].replace(/[.,]/g, '')) marked.add(ch);
  return marked;
}

const writeAs = (text, letters, digitOf) =>
  text.replace(TOKEN, (whole, token) => ([...token].every((c) => c === '.' || c === ',' || letters.has(c)) ? token.replace(/[A-Z]/g, (c) => digitOf(c)) : whole));

const MANY = 50000; // readings the sums may leave; past this they say too little to go on

// Does every amount, read this way, stand in one proportion to its hidden figure (to the paisa or two that rounding costs)?
function oneShare(pairs, digit) {
  const read = pairs.map(([token, hidden]) => [Number(token.replace(/[A-Z]/g, (c) => digit.get(c))), hidden]);
  const share = read.reduce((s, [a]) => s + a, 0) / read.reduce((s, [, h]) => s + h, 0);
  return read.every(([a, h]) => Math.abs(a - h * share) <= 0.02);
}

/* The text with every lettered amount in digits, or null when the sums do not settle it.
 *
 * `sums(text)` reads a text with digits and returns numbers that must all be 0 when the reading is right (payments minus the printed
 * total, and so on). Every amount is its letters times their place, so each sum is found letter by letter, with that letter as 1 and the
 * others as 0, and trying a reading is then a few multiplications instead of a whole parse. */
export function readSecretDigits(printed, sums) {
  const pairs = [...printed.matchAll(new RegExp(`${SECRET}([A-Z.,]+)(${STAND_IN_RE.source})`, 'g'))].map((m) => [m[1].replace(/,/g, ''), readHidden(m[2])]);
  const text = printed.replace(STAND_IN_RE, '');
  const letters = lettersOf(text);
  // The totals can use a letter no payment does.
  for (const m of text.matchAll(/`\s?([A-Z][A-Z,]*\.[A-Z]{2})(?![A-Za-z0-9])/g)) for (const ch of m[1].replace(/[.,]/g, '')) letters.add(ch);
  const list = [...letters];
  if (!list.length || list.length > 10) return null;
  const weights = list.map((one) => sums(writeAs(text, letters, (c) => (c === one ? '1' : '0'))));
  if (weights.some((w) => !w || w.some((n) => !Number.isFinite(n))) || !weights[0].length) return null;
  // No printed figure of two digits or more before the point starts with 0.
  const first = new Set();
  for (const m of text.matchAll(TOKEN)) if (/^[A-Z],?[A-Z]/.test(m[1]) && [...m[1]].every((c) => /[.,]/.test(c) || letters.has(c))) first.add(m[1][0]);

  const n = weights[0].length;
  const taken = new Array(10).fill(false);
  const pick = new Array(list.length);
  const found = [];
  // At most 10 x 9 x 8 ... = 3.6 million readings, each three small sums: well under a second.
  const go = (i, totals) => {
    if (found.length > MANY) return;
    if (i === list.length) {
      if (totals.every((t) => t === 0)) found.push([...pick]);
      return;
    }
    for (let d = first.has(list[i]) ? 1 : 0; d < 10; d++) {
      if (taken[d]) continue;
      taken[d] = true;
      pick[i] = d;
      const next = new Array(n);
      for (let k = 0; k < n; k++) next[k] = totals[k] + weights[i][k] * d;
      go(i + 1, next);
      taken[d] = false;
    }
  };
  go(0, new Array(n).fill(0));
  if (found.length > MANY) return null;
  const fits = found.length === 1 ? found : pairs.length < 3 ? [] : found.filter((reading) => oneShare(pairs, new Map(list.map((c, i) => [c, reading[i]]))));
  if (fits.length !== 1) return null;
  const digit = new Map(list.map((c, i) => [c, String(fits[0][i])]));
  return writeAs(text, letters, (c) => digit.get(c)).replaceAll(SECRET, '');
}
