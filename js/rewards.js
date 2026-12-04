// Card rewards, only as the person types them (8.4).
//
// A card can carry a few "earns most on" lines: a category and a percent, e.g.
// Food & Dining 5. Kawach never looks up card offers and ships no reward table,
// because those change and a wrong one would be worse than none. When Add shows
// a category and another card has a better typed rate than the account chosen,
// one quiet line says so. Nothing is ever switched for the person.
//
// The record is `account.perks = [{ categoryId, pct }]`, cards only.

// A reward rate above this is a slip (a 500 for a 5), said and not saved.
export const MAX_PCT = 50;

// What the form typed, made safe: one line per category (the last typed wins),
// a finite percent above zero and at most MAX_PCT, two decimals. Returns
// { perks } or { error } naming the line that cannot be kept.
export function readPerks(rows) {
  const byCat = new Map();
  for (const r of rows || []) {
    const categoryId = r && r.categoryId ? String(r.categoryId) : '';
    const typed = r && r.pct != null ? String(r.pct).trim() : '';
    if (!categoryId && !typed) continue; // an empty row is just an empty row
    if (!categoryId) return { error: 'Pick the category for each reward rate, or clear the rate.' };
    if (!typed) return { error: 'Type the percent for each category you picked, or clear it.' };
    const pct = Number(typed);
    if (!Number.isFinite(pct) || pct <= 0 || pct > MAX_PCT) {
      return { error: `A reward rate is more than 0 and at most ${MAX_PCT} percent.` };
    }
    byCat.set(categoryId, { categoryId, pct: Math.round(pct * 100) / 100 });
  }
  return { perks: [...byCat.values()] };
}

// The typed rate of one card for one category; 0 when it has none.
export function perkFor(account, categoryId) {
  if (!account || account.type !== 'card' || !categoryId || !Array.isArray(account.perks)) return 0;
  const p = account.perks.find((x) => x && x.categoryId === categoryId);
  const pct = p ? Number(p.pct) : 0;
  return Number.isFinite(pct) && pct > 0 ? pct : 0;
}

// The card worth using for this category, or null. Only when its rate is
// higher than the chosen account's own (a bank, cash or a card with no rate
// for it counts as 0), so a tie or the best card already chosen says nothing.
// Equal best cards: the first by name, so the line never flickers between them.
export function bestCardFor(categoryId, accounts, chosenId) {
  if (!categoryId) return null;
  const chosen = (accounts || []).find((a) => a.id === chosenId);
  const own = perkFor(chosen, categoryId);
  let best = null;
  for (const a of accounts || []) {
    const pct = perkFor(a, categoryId);
    if (!pct) continue;
    if (!best || pct > best.pct || (pct === best.pct && String(a.label).localeCompare(String(best.card.label)) < 0)) {
      best = { card: a, pct };
    }
  }
  return best && best.pct > own ? best : null;
}
