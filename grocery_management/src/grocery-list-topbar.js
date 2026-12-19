import { cleanDisplayText, normalizeProductName } from './grocery-text.js';

const ADD = 'הוספת פריט חדש';
const ROLE_LABELS = { admin: 'אדמין', write: 'צפייה ועריכה', view: 'צפייה בלבד' };

export function paintListRole(indicator, role, label = ROLE_LABELS[role]) {
  indicator.hidden = !label;
  indicator.dataset.role = label ? role : '';
  if (label) {
    indicator.setAttribute('aria-label', label);
    indicator.title = label;
  } else {
    indicator.removeAttribute('aria-label');
    indicator.removeAttribute('title');
  }
}

export function setCleanupConfirmation(dom, count) {
  dom.confirmDeleteModal.dataset.purchasedCleanup = 'true';
  dom.confirmDeleteYesBtn.textContent = 'ניקוי';
  dom.confirmDeleteDesc.textContent = count === 1
    ? 'לנקות מהרשימה פריט אחד שסומן כנקנה? אי אפשר לבטל את הפעולה.'
    : `לנקות מהרשימה ${count} פריטים שסומנו כנקנו? אי אפשר לבטל את הפעולה.`;
}

export function installAddItemSearch({ doc, scope, products, open, onFocus = () => {} }) {
  const area = doc.getElementById('shoppingAddSearch');
  const input = doc.getElementById('shoppingAddQuery');
  const options = doc.getElementById('shoppingAddResults');
  const add = doc.getElementById('openAddShoppingItemBtn');
  let activeScope = null;
  let active = -1;
  let names = [];
  let signature = '';
  const setActive = index => {
    active = index;
    [...options.children].forEach((child, i) => child.setAttribute('aria-selected', String(i === active)));
    const option = options.children[active];
    if (option) {
      input.setAttribute('aria-activedescendant', option.id);
      const top = option.offsetTop;
      if (top < options.scrollTop) options.scrollTop = top;
      if (top + option.offsetHeight > options.scrollTop + options.clientHeight)
        options.scrollTop = top + option.offsetHeight - options.clientHeight;
    } else input.removeAttribute('aria-activedescendant');
  };
  function dismiss() {
    options.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    setActive(-1);
  }
  function reset() {
    dismiss();
    signature = '';
    names = [];
    input.value = '';
    options.replaceChildren();
  }
  function select(name) {
    if (!activeScope || scope() !== activeScope) { reset(); return; }
    reset();
    open(name);
  }
  function render() {
    const text = cleanDisplayText(input.value).slice(0, 120);
    const q = normalizeProductName(text);
    if (!q || !activeScope || doc.activeElement !== input) { dismiss(); return; }
    const matches = [...products()].filter(p => p.normalizedName.includes(q))
      .sort((a,b) => Number(b.normalizedName.startsWith(q)) - Number(a.normalizedName.startsWith(q)) || a.name.localeCompare(b.name, 'he'))
      .slice(0, 8);
    const nextNames = [...matches.map(p => p.name), text];
    const nextSignature = JSON.stringify(nextNames);
    if (signature !== nextSignature) {
      names = nextNames;
      signature = nextSignature;
      options.replaceChildren(...names.map((name, i) => {
        const item = doc.createElement('button');
        item.type = 'button';
        item.tabIndex = -1;
        item.id = `shopping-add-option-${i}`;
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', 'false');
        item.className = 'suggestion-item-btn';
        if (i === names.length - 1) item.classList.add('shopping-add-custom');
        item.textContent = i === names.length - 1 ? ADD : name;
        item.addEventListener('mousedown', event => event.preventDefault());
        item.addEventListener('click', () => select(name));
        return item;
      }));
      setActive(-1);
      options.scrollTop = 0;
    }
    options.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }
  function refresh() {
    const next = scope();
    if (activeScope !== next) {
      activeScope = next;
      reset();
    }
    area.hidden = !activeScope;
    if (activeScope && !options.hidden) render();
  }
  input.addEventListener('focus', () => { refresh(); onFocus(); render(); });
  input.addEventListener('input', () => { refresh(); render(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      if (options.hidden) return;
      event.preventDefault(); dismiss();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const text = cleanDisplayText(input.value).slice(0, 120);
      if (active >= 0 && !options.hidden) select(names[active]);
      else if (normalizeProductName(text)) select(text);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.hidden) render();
      if (options.hidden || !names.length) return;
      event.preventDefault();
      setActive(event.key === 'ArrowDown' ? (active + 1) % names.length : (active <= 0 ? names.length - 1 : active - 1));
    }
  });
  area.addEventListener('focusout', event => {
    if (!area.contains(event.relatedTarget)) dismiss();
  });
  doc.addEventListener('pointerdown', event => { if (!area.contains(event.target)) dismiss(); });
  add.addEventListener('click', () => select(cleanDisplayText(input.value).slice(0, 120)));
  return { refresh };
}
