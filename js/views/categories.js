import { sortCategories, az } from '../list-order.js';
import { monthKeyOf } from '../spending-month.js';
import { getAll, put, remove, newId, getSetting } from '../db.js';
import { isNotSpending, cancelledByRefund } from '../budgets.js';
import { categoryStyle, setCustomStyles, categoryIconKey, COLOR_CHOICES } from '../category-style.js';
import { categoryIcon, PICKABLE_ICONS } from '../category-icons.js';
import { icon } from '../icons.js';
import { askConfirm } from '../dialog.js';
import { redraw } from '../redraw.js';
import { searchWords, findCandidates } from '../category-match.js';
import { learnFromAssignment } from '../merchant-rules.js';
import { formatRupees, formatDateNice } from '../format.js';
import { showToast } from '../toast.js';
import { displayName } from './transactions.js';
import { isBusinessCategory, isBusinessAccount, moneyProfile } from '../business.js';
import { categorySlices } from '../splits.js';
import { isPutAway } from '../account-metrics.js';
import { isCardBill } from '../transfers.js';
import { escapeHtml, escapeAttr, invalidField } from '../ui.js';
import { mixOn } from '../mix.js';
import { openSheet, pickOne } from '../mix-sheet.js';

// Your categories: rename them, pick their icon, and say which sits under
// which. Everything happens on this screen rather than in browser prompt
// boxes, which can't show an icon and read as if another site is asking.

// null = nothing open, 'new' = adding, otherwise the id being edited
let editing = null;
// After adding a category: the payments that look like they belong in it,
// waiting for you to check. Nothing is changed until you save.
let review = null;
// The last batch you saved from a review, until you undo it or add another
// it: which payments, and the learned rules as they were before.
let undo = null;
let shownIn = null;
// Which categories are shown: the house's, or the business's. A business
// makes its own as its work needs; they sit apart from the home ones.
let scope = 'home';

// The phone's back button closes a review or an open form first.
export function onBack() {
  if (!shownIn || !shownIn.isConnected || (!review && editing === null)) return false;
  review = null;
  editing = null;
  redraw(shownIn, () => render(shownIn));
  return true;
}

export async function render(container) {
  shownIn = container;
  const [categories, accounts, profile, transactions, cashFrom] = await Promise.all([getAll('categories'), getAll('accounts'), moneyProfile(), getAll('transactions'), getSetting('cashRuleFrom', null)]);
  monthSpend = spendThisMonth(transactions, accounts, scope, cashFrom);
  biggestSpend = Math.max(0, ...monthSpend.values());
  setCustomStyles(categories);
  // The Business tab is there for those with a business, and only them.
  const hasBusiness = profile.business;
  if (!hasBusiness) scope = 'home';
  const shown = categories.filter((c) => isBusinessCategory(c) === (scope === 'business'));
  // A to Z at both levels, whichever way the person reads other lists (turned round by the same "Z to A" choice).
  const topLevel = sortCategories(shown.filter((c) => !c.parentId), 'name');
  const childrenOf = (id) => sortCategories(shown.filter((c) => c.parentId === id), 'name');
  const editingCat = editing && editing !== 'new' ? categories.find((c) => c.id === editing) : null;

  // A category saved from the form or the Mix sheet: everything it had, with what was set in it.
  const saveCategory = async (existing, v) => {
    const saved = {
      ...(existing || {}),
      id: existing ? existing.id : newId(),
      name: v.name,
      icon: v.icon || null,
      image: v.image || null,
      color: v.color || null,
      parentId: v.parentId || null,
      ...(existing ? {} : scope === 'business' ? { scope: 'business' } : {}),
    };
    await put('categories', saved);
    setCustomStyles([...categories.filter((c) => c.id !== saved.id), saved]);
    editing = null;
    // A new category: look for the payments it is for, to check before anything is put in it.
    if (!existing) await startReview(saved, '');
    redraw(container, () => render(container));
  };
  const deleteCategory = async (id) => {
    const [transactions, rules] = await Promise.all([getAll('transactions'), getAll('merchantRules')]);
    const affected = transactions.filter((t) => t.categoryId === id);
    const children = categories.filter((c) => c.parentId === id);
    const message = [
      affected.length ? `${affected.length} transaction${affected.length === 1 ? '' : 's'} go back to uncategorized.` : '',
      children.length ? `${children.length} sub-categor${children.length === 1 ? 'y' : 'ies'} move up to the top level.` : '',
    ]
      .filter(Boolean)
      .join(' ');
    if (!(await askConfirm({ title: 'Delete this category?', message, confirmLabel: 'Delete', danger: true }))) return;

    // Clear the dangling reference everywhere, otherwise those transactions
    // read as "Uncategorized" in summaries but never show up in the
    // needs-review list, so they become invisible and unfixable.
    for (const t of affected) {
      t.categoryId = null;
      await put('transactions', t);
    }
    for (const c of children) {
      c.parentId = null;
      await put('categories', c);
    }
    for (const rule of rules.filter((r) => r.categoryId === id)) {
      await remove('merchantRules', rule.id);
    }
    await remove('categories', id);
    editing = null;
    redraw(container, () => render(container));
  };

  if (mixOn()) {
    editing = null;
    container.innerHTML = `
      ${review ? reviewPanel(review, accounts) : ''}
      ${undo && !review ? `<div class="totals-card cat-undo"><span>${undo.ids.length} payment${undo.ids.length === 1 ? '' : 's'} now in ${escapeHtml(undo.name)}</span><button type="button" class="link-btn cr-undo">Undo</button></div>` : ''}
      ${hasBusiness ? `<div class="segmented"><button type="button" class="seg-btn cat-scope ${scope === 'home' ? 'active' : ''}" data-scope="home">Home</button><button type="button" class="seg-btn cat-scope ${scope === 'business' ? 'active' : ''}" data-scope="business" id="cat-scope-business">Business</button></div>` : ''}
      ${mixList(topLevel, childrenOf)}`;
    container.querySelectorAll('.cat-scope').forEach((btn) =>
      btn.addEventListener('click', () => {
        scope = btn.dataset.scope;
        redraw(container, () => render(container));
      })
    );
    const openEdit = async (cat) => {
      const v = await mixEdit(cat, topLevel);
      if (!v) return;
      if (v.remove) await deleteCategory(cat.id);
      else await saveCategory(cat, v);
    };
    const list = container.querySelector('.cat-mx');
    list.addEventListener('click', (e) => {
      const li = e.target.closest('[data-cat]');
      if (li) openEdit(categories.find((c) => c.id === li.dataset.cat));
    });
    list.addEventListener('keydown', (e) => {
      const li = e.target.closest('[data-cat]');
      if (li && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openEdit(categories.find((c) => c.id === li.dataset.cat));
      }
    });
    container.querySelector('#add-cat-btn').addEventListener('click', () => openEdit(null));
    wireReview(container);
    return;
  }

  container.innerHTML = `
    ${review ? reviewPanel(review, accounts) : ''}
    ${undo && !review ? `<div class="totals-card cat-undo"><span>${undo.ids.length} payment${undo.ids.length === 1 ? '' : 's'} now in ${escapeHtml(undo.name)}</span><button type="button" class="link-btn cr-undo">Undo</button></div>` : ''}
    ${
      hasBusiness
        ? `<div class="segmented">
            <button type="button" class="seg-btn cat-scope ${scope === 'home' ? 'active' : ''}" data-scope="home">Home</button>
            <button type="button" class="seg-btn cat-scope ${scope === 'business' ? 'active' : ''}" data-scope="business" id="cat-scope-business">Business</button>
          </div>`
        : ''
    }
    <ul class="cat-list">
      ${topLevel.map((c) => (editingCat && editingCat.id === c.id ? categoryForm(c, topLevel) : renderCatRow(c, childrenOf(c.id), editingCat, topLevel))).join('')}
    </ul>
    ${editing === 'new' ? categoryForm(null, topLevel) : `<button type="button" id="add-cat-btn" class="btn-secondary btn-block">+ Add ${scope === 'business' ? 'business ' : ''}category</button>`}
  `;

  container.querySelectorAll('.cat-scope').forEach((btn) => {
    btn.addEventListener('click', () => {
      scope = btn.dataset.scope;
      editing = null;
      redraw(container, () => render(container));
    });
  });

  const addBtn = container.querySelector('#add-cat-btn');
  if (addBtn) {
    addBtn.addEventListener('click', () => {
      editing = 'new';
      redraw(container, () => render(container));
    });
  }

  container.querySelectorAll('.cat-edit').forEach((btn) => {
    btn.addEventListener('click', () => {
      editing = editing === btn.dataset.id ? null : btn.dataset.id;
      redraw(container, () => render(container));
    });
  });

  // Picking an icon or a colour shows at once in the preview at the top of
  // the form, before anything is saved.
  container.querySelectorAll('.cat-form').forEach((form) => wirePicker(form));

  container.querySelectorAll('.cat-form').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = form.querySelector('.cf-name').value.trim();
      if (!name) return;
      const id = form.dataset.id;
      const existing = id ? categories.find((c) => c.id === id) : null;
      await saveCategory(existing, {
        name,
        icon: form.querySelector('.cf-icon').value,
        image: form.querySelector('.cf-image').value,
        color: form.querySelector('.cf-color').value,
        parentId: form.querySelector('.cf-parent').value,
      });
    });
    const cancel = form.querySelector('.cf-cancel');
    if (cancel) {
      cancel.addEventListener('click', () => {
        editing = null;
        redraw(container, () => render(container));
      });
    }
  });
  wireReview(container);

  container.querySelectorAll('.cat-delete').forEach((btn) => btn.addEventListener('click', () => deleteCategory(btn.dataset.id)));
}

// 9.0 Mix (the owner's 9.13 tighter list, 9.14 G1, 9.15 G1): one row per category with what it took this month; a tap opens a short
// sheet - name, the icon as one row that opens the chooser, colour, where it sits, your own picture - with Save, and Delete at its
// foot, away from Save.
function mixList(topLevel, childrenOf) {
  const row = (c, sub) => {
    const { icon: mark, color } = categoryStyle(c.name);
    const spent = monthSpend.get(c.id) || 0;
    return `<li role="button" tabindex="0" class="cat-mx-row${sub ? ' is-sub' : ''}" data-cat="${c.id}"><span class="cat-mx-n"><span class="cat-chip" style="--chip-color:${color}">${mark}</span><span class="mx-lnm">${escapeHtml(c.name)}</span></span><span class="mxq-r">${spent > 0 ? `<span class="mx-num">${formatRupees(spent)}</span>` : ''}<i class="mxq-chev" aria-hidden="true"></i></span></li>`;
  };
  return `<h4 class="mx-sh">${scope === 'business' ? 'Business categories' : 'Your categories'}<small>spent this month</small></h4>
    <ul class="mxq-list cat-mx">${topLevel.map((c) => row(c) + childrenOf(c.id).map((ch) => row(ch, true)).join('')).join('')}</ul>
    <button type="button" id="add-cat-btn" class="mx-step mxq-wide">Add ${scope === 'business' ? 'business ' : ''}category</button>`;
}

// Every icon in plain groups, each with a name a person would look for (9.15 G1). A test keeps it whole: every pickable icon is in
// exactly one group.
export const ICON_GROUPS = [
  ['Food', [['food', 'Meals'], ['coffee', 'Tea, coffee'], ['groceries', 'Groceries'], ['leaf', 'Vegetables'], ['milk', 'Milk'], ['tiffin', 'Tiffin'], ['drink', 'Drinks']]],
  ['Getting about', [['car', 'Car'], ['taxi', 'Taxi'], ['auto', 'Auto-rickshaw'], ['bike', 'Bike'], ['fuel', 'Petrol'], ['parking', 'Parking, toll'], ['train', 'Train'], ['metro', 'Metro'], ['plane', 'Flight'], ['globe', 'Abroad']]],
  ['Home and bills', [['home', 'Home'], ['rent', 'Rent'], ['bolt', 'Electricity'], ['water', 'Water'], ['gas', 'Gas cylinder'], ['phone', 'Mobile'], ['wifi', 'Internet'], ['paper', 'Newspaper'], ['bill', 'Bills'], ['wrench', 'Repairs'], ['broom', 'House help'], ['laundry', 'Laundry']]],
  ['Shopping', [['bag', 'Shopping'], ['shirt', 'Clothes'], ['scissors', 'Salon'], ['gift', 'Gifts']]],
  ['Fun', [['film', 'Films'], ['tv', 'TV'], ['music', 'Music'], ['game', 'Games'], ['ticket', 'Tickets'], ['cloud', 'Apps']]],
  ['Health, family, giving', [['pill', 'Medicine'], ['cross', 'Doctor'], ['dumbbell', 'Gym'], ['heart', 'Care'], ['family', 'Family'], ['baby', 'Baby'], ['paw', 'Pets'], ['book', 'Books'], ['cap', 'Education'], ['shield', 'Insurance'], ['diya', 'Pooja'], ['giving', 'Giving']]],
  ['Money', [['income', 'Income'], ['coins', 'Coins'], ['gold', 'Gold'], ['atm', 'ATM'], ['cash', 'Cash'], ['wallet', 'Wallet'], ['card', 'Card'], ['bank', 'Bank'], ['transfer', 'Transfer'], ['piggy', 'Savings'], ['chart', 'Investing'], ['fee', 'Fees'], ['rupee', 'Rupee'], ['loan', 'Loan']]],
  ['Other', [['tag', 'Tag'], ['star', 'Star'], ['dots', 'Other']]],
];
const ICON_NAME = Object.fromEntries(ICON_GROUPS.flatMap(([, list]) => list));

// The chooser: a find box, then each group. Resolves with the icon picked, or null.
function chooseIcon(current) {
  const body = `<input class="mxq-in mxr-find" type="search" aria-label="Find an icon" placeholder="Find: milk, taxi, rent" autocomplete="off">
    <div class="mxr-groups">${ICON_GROUPS.map(([g, list]) => `<section><h5>${g}</h5><div class="mxr-grid">${list.map(([k, n]) => `<button type="button" data-icon="${k}" data-words="${escapeAttr(`${n} ${k}`.toLowerCase())}" aria-pressed="${k === current}">${categoryIcon(k)}<span>${escapeHtml(n)}</span></button>`).join('')}</div></section>`).join('')}
    <p class="mxq-sm mxr-none" hidden>No icon by that name. Try another word, or pick from the groups.</p></div>`;
  return openSheet({
    title: 'Choose an icon',
    body,
    onOpen: (box, close) => {
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-icon]');
        if (b) close(b.dataset.icon);
      });
      const find = box.querySelector('.mxr-find');
      find.addEventListener('input', () => {
        const q = find.value.trim().toLowerCase();
        let any = false;
        box.querySelectorAll('.mxr-groups section').forEach((sec) => {
          let shown = 0;
          sec.querySelectorAll('[data-icon]').forEach((b) => {
            const hit = !q || b.dataset.words.includes(q);
            b.hidden = !hit;
            if (hit) shown += 1;
          });
          sec.hidden = shown === 0;
          any = any || shown > 0;
        });
        box.querySelector('.mxr-none').hidden = any;
      });
    },
  });
}

// The Edit sheet. Resolves with what to save ({ name, icon, image, color, parentId }), { remove: true } for Delete, or null.
function mixEdit(cat, topLevel) {
  const style = categoryStyle(cat ? cat.name : '');
  let key = cat ? (cat.icon && cat.icon.startsWith('i:') ? cat.icon.slice(2) : cat.image ? null : categoryIconKey(cat.name)) : 'tag';
  let iconValue = cat && cat.icon ? cat.icon : '';
  let image = cat && cat.image ? cat.image : '';
  let colorValue = cat && cat.color ? cat.color : '';
  let parentId = cat ? cat.parentId || '' : '';
  const color = colorValue || (cat ? style.color : COLOR_CHOICES[0]);
  const parents = az(topLevel, 'name').filter((c) => !cat || c.id !== cat.id);
  const parentName = () => (parents.find((c) => c.id === parentId) || {}).name || 'Nothing, a main category';
  const preview = () => (image ? `<img class="cat-img" src="${image}" alt="">` : cat && !iconValue ? style.icon : categoryIcon(key || 'tag'));
  const iconShow = () => (image ? 'Your picture' : `${categoryIcon(key || 'tag')}${escapeHtml(ICON_NAME[key] || 'Tag')}`);
  const chev = '<i class="mxq-chev" aria-hidden="true"></i>';
  const body = `<div class="mxq-namerow"><span class="cat-chip cat-chip-lg cf-preview" style="--chip-color:${color}">${preview()}</span><input type="text" class="mxq-in cf-name" aria-label="Name" value="${escapeAttr(cat ? cat.name : '')}" placeholder="e.g. Tiffin" autocomplete="off"></div>
    <ul class="mxq-list mxr-icorow">
      <li role="button" tabindex="0" class="cf-icon-row"><span class="mx-lnm">Icon</span><span class="mxq-r"><span class="cf-icon-show">${iconShow()}</span>${chev}</span></li>
    </ul>
    <div><span class="mxq-lab">Colour</span><div class="mxq-cols" role="group" aria-label="Colour">${[...new Set([...COLOR_CHOICES.slice(0, 14), ...(COLOR_CHOICES.includes(color) ? [color] : [])])].map((c) => `<button type="button" data-color="${c}" aria-label="Colour" aria-pressed="${c === color}" style="--c:${c}"></button>`).join('')}</div></div>
    <ul class="mxq-list">
      <li role="button" tabindex="0" class="cf-parent-row"><span class="mx-lnm">Sits under</span><span class="mxq-r"><span class="cf-parent-name">${escapeHtml(parentName())}</span>${chev}</span></li>
      <li class="cf-pic-row"><label class="cf-pic"><span class="mx-lnm">${image ? 'Change your picture' : 'Use your own picture'}<small>A photo or logo, kept small and round</small></span>${chev}<input type="file" class="cf-file" accept="image/*" hidden></label></li>
    </ul>
    <p class="mxq-sm mxq-warn cf-file-error" hidden></p>
    <button type="button" class="mx-step mxq-fill mxq-wide cf-save">${cat ? 'Save' : 'Add category'}</button>
    ${cat ? '<button type="button" class="mxq-lnk mxq-del mxq-wide cf-del">Delete this category</button>' : ''}`;
  return openSheet({
    title: cat ? 'Edit category' : 'New category',
    headLabel: 'Cancel',
    body,
    onOpen: (box, close) => {
      const chip = box.querySelector('.cf-preview');
      const paint = () => {
        chip.innerHTML = preview();
        box.querySelector('.cf-icon-show').innerHTML = iconShow();
      };
      box.querySelectorAll('[data-color]').forEach((b) =>
        b.addEventListener('click', () => {
          colorValue = b.dataset.color;
          box.querySelectorAll('[data-color]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          chip.style.setProperty('--chip-color', colorValue);
        })
      );
      const onRow = (sel, fn) => {
        const li = box.querySelector(sel);
        li.addEventListener('click', fn);
        li.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fn();
          }
        });
      };
      onRow('.cf-icon-row', async () => {
        const k = await chooseIcon(image ? null : key);
        if (!k) return;
        key = k;
        iconValue = `i:${k}`;
        image = '';
        paint();
      });
      onRow('.cf-parent-row', async () => {
        const v = await pickOne({ title: 'Sits under', rows: [{ value: '', label: 'Nothing, a main category', on: !parentId }, ...parents.map((c) => ({ value: c.id, label: c.name, on: c.id === parentId }))] });
        if (v === null) return;
        parentId = v;
        box.querySelector('.cf-parent-name').textContent = parentName();
      });
      const error = box.querySelector('.cf-file-error');
      box.querySelector('.cf-file').addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        error.hidden = true;
        if (!file) return;
        try {
          image = await shrinkPicture(file);
          iconValue = '';
          paint();
        } catch {
          error.textContent = "That picture couldn't be read. Try a JPG or PNG.";
          error.hidden = false;
        }
        e.target.value = '';
      });
      box.querySelector('.cf-save').addEventListener('click', () => {
        const input = box.querySelector('.cf-name');
        const name = input.value.trim();
        if (!name) {
          invalidField(input, 'Give it a name');
          return;
        }
        close({ name, icon: iconValue, image, color: colorValue, parentId });
      });
      box.querySelector('.cf-del')?.addEventListener('click', () => close({ remove: true }));
    },
  });
}

// The form's icon choices: every drawn icon, the colours, and your own
// picture. What is picked sits in three hidden fields until Save.
function categoryForm(cat, topLevel) {
  const style = categoryStyle(cat ? cat.name : '');
  const currentKey = cat ? (cat.icon && cat.icon.startsWith('i:') ? cat.icon.slice(2) : cat.image ? null : categoryIconKey(cat.name)) : 'tag';
  const color = (cat && cat.color) || (cat ? style.color : COLOR_CHOICES[0]);
  const preview = cat ? style.icon : categoryIcon('tag');
  return `
    <form class="totals-card cat-form" ${cat ? `data-id="${cat.id}"` : ''}>
      <div class="cat-preview">
        <span class="cat-chip cat-chip-lg cf-preview" style="--chip-color:${color}">${preview}</span>
        <span class="muted-note">How it looks everywhere</span>
      </div>
      <label class="field">
        <span>Name</span>
        <input type="text" class="cf-name" value="${escapeAttr(cat ? cat.name : '')}" placeholder="e.g. Tiffin" required>
      </label>
      <div class="field">
        <span>Icon</span>
        <div class="icon-grid">
          ${PICKABLE_ICONS.map(
            (k) => `<button type="button" class="icon-choice ${k === currentKey && !(cat && cat.image) ? 'active' : ''}" data-icon="${k}" aria-label="${k}" aria-pressed="${k === currentKey}">${categoryIcon(k)}</button>`
          ).join('')}
        </div>
      </div>
      <div class="field">
        <span>Colour</span>
        <div class="color-row">
          ${COLOR_CHOICES.map(
            (c) => `<button type="button" class="color-choice ${c === color ? 'active' : ''}" data-color="${c}" style="--chip-color:${c}" aria-label="Colour" aria-pressed="${c === color}"></button>`
          ).join('')}
        </div>
      </div>
      <div class="own-picture">
        <label class="own-picture-pick">
          <span class="cat-chip">${icon('image')}</span>
          <span><span class="own-picture-title">${cat && cat.image ? 'Change your picture' : 'Use your own picture'}</span><br><span class="muted-note">A photo or logo from your phone, kept small and round.</span></span>
          <input type="file" class="cf-file" accept="image/*" hidden>
        </label>
        ${cat && cat.image ? '<button type="button" class="link-btn cf-no-image">Use an icon instead</button>' : ''}
        <p class="muted-note cf-file-error out" hidden></p>
      </div>
      <input type="hidden" class="cf-icon" value="${cat && cat.icon ? escapeAttr(cat.icon) : ''}">
      <input type="hidden" class="cf-image" value="${cat && cat.image ? escapeAttr(cat.image) : ''}">
      <input type="hidden" class="cf-color" value="${cat && cat.color ? escapeAttr(cat.color) : ''}">
      <label class="field">
        <span>Sits under <span class="muted">(optional)</span></span>
        <select class="cf-parent">
          <option value="">Nothing, it is a main category</option>
          ${az(topLevel, 'name')
            .filter((c) => !cat || c.id !== cat.id)
            .map((c) => `<option value="${c.id}" ${cat && cat.parentId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`)
            .join('')}
        </select>
      </label>
      <button type="submit" class="btn-primary">${cat ? 'Save' : 'Add category'}</button>
      <button type="button" class="btn-tiny btn-block cf-cancel" style="margin-top:var(--space-xs)">Cancel</button>
    </form>
  `;
}

function wirePicker(form) {
  const preview = form.querySelector('.cf-preview');
  const iconField = form.querySelector('.cf-icon');
  const imageField = form.querySelector('.cf-image');
  const colorField = form.querySelector('.cf-color');
  const error = form.querySelector('.cf-file-error');
  const mark = (selector, chosen) =>
    form.querySelectorAll(selector).forEach((b) => {
      b.classList.toggle('active', b === chosen);
      b.setAttribute('aria-pressed', String(b === chosen));
    });

  form.querySelectorAll('.icon-choice').forEach((btn) =>
    btn.addEventListener('click', () => {
      mark('.icon-choice', btn);
      iconField.value = `i:${btn.dataset.icon}`;
      // An icon picked replaces a picture.
      imageField.value = '';
      preview.innerHTML = categoryIcon(btn.dataset.icon);
    })
  );
  form.querySelectorAll('.color-choice').forEach((btn) =>
    btn.addEventListener('click', () => {
      mark('.color-choice', btn);
      colorField.value = btn.dataset.color;
      preview.style.setProperty('--chip-color', btn.dataset.color);
    })
  );
  const noImage = form.querySelector('.cf-no-image');
  if (noImage) {
    noImage.addEventListener('click', () => {
      imageField.value = '';
      const first = form.querySelector('.icon-choice.active') || form.querySelector('.icon-choice');
      first.click();
      noImage.remove();
    });
  }
  form.querySelector('.cf-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    error.hidden = true;
    if (!file) return;
    try {
      const url = await shrinkPicture(file);
      imageField.value = url;
      iconField.value = '';
      mark('.icon-choice', null);
      preview.innerHTML = `<img class="cat-img" src="${url}" alt="">`;
    } catch {
      error.textContent = "That picture couldn't be read. Try a JPG or PNG.";
      error.hidden = false;
    }
    e.target.value = '';
  });
}

// Your picture, cut to a square from its middle and made small (96 pixels
// across), so it costs almost nothing to store, back up or sync. It is kept
// on this phone with the rest of your data and never sent anywhere else.
async function shrinkPicture(file) {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 96, 96);
  bitmap.close?.();
  let url = canvas.toDataURL('image/webp', 0.85);
  // Older Safari can't write WebP and silently writes PNG instead.
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85);
  return url;
}
function renderCatRow(cat, children, editingCat, topLevel) {
  const { icon: mark, color } = categoryStyle(cat.name);
  // What this category took this month, as a quiet bar behind the figure:
  // the list stays the point, the bar only ranks it (design.md section 9).
  const spent = monthSpend.get(cat.id) || 0;
  return `
    <li class="cat-row">
      <div class="cat-row-main">
        <span class="cat-name"><span class="cat-chip" style="--chip-color:${color}">${mark}</span>${escapeHtml(cat.name)}</span>
        <span class="cat-actions">
          <button type="button" class="icon-btn cat-edit" data-id="${cat.id}">Edit</button>
          <button type="button" class="icon-btn cat-delete" data-id="${cat.id}">Delete</button>
        </span>
      </div>
      ${
        spent > 0
          ? `<div class="cat-share"><span class="cat-share-track"><i style="width:${Math.max(3, Math.round((spent / (biggestSpend || 1)) * 100))}%;background:${color}"></i></span><span class="cat-share-value">${formatRupees(spent)}</span></div>`
          : ''
      }
      ${
        children.length
          ? `<ul class="cat-children">${children
              .map((ch) => (editingCat && editingCat.id === ch.id ? categoryForm(ch, topLevel) : renderCatRow(ch, [], editingCat, topLevel)))
              .join('')}</ul>`
          : ''
      }
    </li>
  `;
}

async function startReview(category, extra) {
  const words = searchWords(category.name, extra);
  // A business category looks only at the business's payments, and a home
  // one only at the house's.
  const [transactions, accounts] = await Promise.all([getAll('transactions'), getAll('accounts')]);
  const business = new Set(accounts.filter(isBusinessAccount).map((a) => a.id));
  const found = findCandidates(
    transactions.filter((t) => business.has(t.accountId) === isBusinessCategory(category)),
    words
  );
  review = { categoryId: category.id, name: category.name, extra, words, found, ticked: new Set(found.map((t) => t.id)) };
  undo = null;
}

// Most months have a few hundred payments; a list longer than this is a sign
// the words are too loose, and is cut short with a note.
const REVIEW_LIMIT = 300;

function reviewPanel(r, accounts) {
  const label = (id) => accounts.find((a) => a.id === id)?.label || '';
  const shown = r.found.slice(0, REVIEW_LIMIT);
  const ticked = r.found.filter((t) => r.ticked.has(t.id)).length;
  return `
    <div class="totals-card cat-review">
      <p class="cat-review-title">${
        r.found.length
          ? `Found ${r.found.length} payment${r.found.length === 1 ? ' that looks' : 's that look'} like <strong>${escapeHtml(r.name)}</strong>`
          : `No payments mention <strong>${escapeHtml(r.name)}</strong> yet`
      }</p>
      <p class="muted-note">Only payments with no category. Untick any that don't belong.</p>
      <div class="cat-review-find">
        <input type="text" class="cr-words" value="${escapeAttr(r.extra)}" placeholder="Also look for: a name, a shop" aria-label="Also look for">
        <button type="button" class="btn-secondary cr-find">Find</button>
      </div>
      ${
        shown.length
          ? `<div class="cat-review-list">${shown
              .map(
                (t) => `<label class="cat-review-row">
                  <input type="checkbox" class="txn-check cr-tick" data-id="${t.id}" ${r.ticked.has(t.id) ? 'checked' : ''}>
                  <span class="cat-review-text"><span class="hist-name">${escapeHtml(displayName(t.rawDescription))}</span><span class="hist-sub">${formatDateNice(t.date)} · ${escapeHtml(label(t.accountId))}</span></span>
                  <span class="${t.direction === 'credit' ? 'in' : 'out'}">${t.direction === 'credit' ? '+' : '−'}${formatRupees(t.amount)}</span>
                </label>`
              )
              .join('')}</div>`
          : ''
      }
      ${r.found.length > REVIEW_LIMIT ? `<p class="muted-note">Showing the latest ${REVIEW_LIMIT}. Add a more exact word to narrow it down.</p>` : ''}
      ${r.found.length ? `<button type="button" class="btn-primary cr-save" ${ticked ? '' : 'disabled'}>Put ${ticked} in ${escapeHtml(r.name)}</button>` : ''}
      <button type="button" class="btn-tiny btn-block cr-skip">${r.found.length ? 'Not now' : 'Done'}</button>
    </div>`;
}

function wireReview(container) {
  const again = () => redraw(container, () => render(container));
  container.querySelectorAll('.cr-tick').forEach((box) =>
    box.addEventListener('change', () => {
      if (box.checked) review.ticked.add(box.dataset.id);
      else review.ticked.delete(box.dataset.id);
      const n = review.found.filter((t) => review.ticked.has(t.id)).length;
      const save = container.querySelector('.cr-save');
      save.textContent = `Put ${n} in ${review.name}`;
      save.disabled = n === 0;
    })
  );
  const find = container.querySelector('.cr-find');
  if (find) {
    const words = container.querySelector('.cr-words');
    const run = async () => {
      const categories = await getAll('categories');
      const cat = categories.find((c) => c.id === review.categoryId);
      if (cat) await startReview(cat, words.value.trim());
      again();
    };
    find.addEventListener('click', run);
    words.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        run();
      }
    });
  }
  const skip = container.querySelector('.cr-skip');
  if (skip) {
    skip.addEventListener('click', () => {
      review = null;
      again();
    });
  }
  const save = container.querySelector('.cr-save');
  if (save) {
    save.addEventListener('click', async () => {
      const r = review;
      const rulesBefore = await getAll('merchantRules');
      const all = await getAll('transactions');
      const ids = [];
      for (const t of all) {
        // Checked again at the moment of saving: a sync may have given one a
        // category since the list was made, and that one is left alone.
        if (!r.ticked.has(t.id) || t.categoryId || t.isTransfer) continue;
        await put('transactions', { ...t, categoryId: r.categoryId });
        await learnFromAssignment(t.rawDescription, r.categoryId, t.direction);
        ids.push(t.id);
      }
      undo = { ids, categoryId: r.categoryId, name: r.name, rulesBefore };
      review = null;
      showToast(`${ids.length} put in ${r.name}`);
      again();
    });
  }
  const undoBtn = container.querySelector('.cr-undo');
  if (undoBtn) {
    undoBtn.addEventListener('click', async () => {
      const u = undo;
      const all = await getAll('transactions');
      let n = 0;
      for (const t of all) {
        // Only what that save did: a payment you have since moved elsewhere
        // keeps its new category.
        if (!u.ids.includes(t.id) || t.categoryId !== u.categoryId) continue;
        await put('transactions', { ...t, categoryId: null });
        n++;
      }
      // What the app learned from the save goes too, so future imports aren't
      // sorted by a batch you took back.
      const before = new Map(u.rulesBefore.map((rule) => [rule.id, rule]));
      for (const rule of await getAll('merchantRules')) {
        const old = before.get(rule.id);
        if (!old) await remove('merchantRules', rule.id);
        else if (old.categoryId !== rule.categoryId || old.hitCount !== rule.hitCount) await put('merchantRules', old);
      }
      undo = null;
      showToast(`${n} taken back out of ${u.name}`);
      again();
    });
  }
}

// This month's spending per category, for the bars on the list. A business
// category is only ever fed by business accounts, and a home one by the
// house's, so the two lanes never mix.
let monthSpend = new Map();
let biggestSpend = 0;

function spendThisMonth(transactions, accounts, lane, cashFrom) {
  const business = new Set(accounts.filter(isBusinessAccount).map((a) => a.id));
  // Nothing leaving an account you do not spend from is spending (budgets.js).
  const putAway = new Set(accounts.filter(isPutAway).map((a) => a.id));
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const key = monthKeyOf(new Date());
  const totals = new Map();
  const cancelled = cancelledByRefund(transactions, accounts);
  for (const t of transactions) {
    if (t.direction !== 'debit' || t.isTransfer || t.date.slice(0, 7) !== key || putAway.has(t.accountId) || isCardBill(t, byId.get(t.accountId)) || isNotSpending(t, byId.get(t.accountId), cashFrom, cancelled)) continue;
    if (business.has(t.accountId) !== (lane === 'business')) continue;
    for (const slice of categorySlices(t)) {
      if (!slice.categoryId) continue;
      totals.set(slice.categoryId, (totals.get(slice.categoryId) || 0) + slice.amount);
    }
  }
  return totals;
}
