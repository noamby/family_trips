import { UNCATEGORIZED_LABEL } from "../catalog/records.js";
import { cleanDisplayText, normalizeProductName } from "../grocery-text.js";

const order = new Intl.Collator("he", { numeric: true, sensitivity: "base" });

// Shopping rows store a name, not a catalog ID. Match exact normalized names
// within the active catalog; conflicting matches do not imply a category.
export function groupShoppingItems(items, catalog) {
  const activeNames = new Set(items.filter(item => !item.checked).map(item => normalizeProductName(item.name)));
  const categories = new Map();
  for (const product of catalog) {
    const name = normalizeProductName(product.name);
    if (!activeNames.has(name)) continue;
    const label = cleanDisplayText(product.category);
    const category = label === UNCATEGORIZED_LABEL ? "" : label;
    if (!categories.has(name)) categories.set(name, category);
    else if (categories.get(name) !== category) categories.set(name, "");
  }
  const grouped = new Map();
  const purchased = [];
  for (const item of [...items].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))) {
    if (item.checked) {
      purchased.push(item);
      continue;
    }
    const category = categories.get(normalizeProductName(item.name)) || "";
    if (!grouped.has(category)) grouped.set(category, []);
    grouped.get(category).push(item);
  }
  const groups = [...grouped].sort(([a], [b]) => !a ? 1 : !b ? -1 : order.compare(a, b));
  return { groups, purchased, uncheckedCount: items.length - purchased.length };
}

// Keep the same row and gesture handlers across reordering, and keep DOM order
// aligned with visual order for keyboard and assistive-technology navigation.
export function createShoppingGroups(container, purchasedDivider, rowFor) {
  const headings = new Map();
  return (items, catalog) => {
    const { groups, purchased, uncheckedCount } = groupShoppingItems(items, catalog);
    const retained = new Set(groups.map(([category]) => category));
    for (const [category, heading] of headings) {
      if (!retained.has(category)) { heading.remove(); headings.delete(category); }
    }
    const desired = [];
    const appendRow = item => {
      const row = rowFor(item.id);
      if (row) desired.push(row);
    };
    for (const [category, rows] of groups) {
      let heading = headings.get(category);
      if (!heading) {
        heading = container.ownerDocument.createElement("h3");
        heading.className = "shopping-category-heading";
        heading.textContent = category || UNCATEGORIZED_LABEL;
        heading.dir = "auto";
        headings.set(category, heading);
      }
      desired.push(heading);
      rows.forEach(appendRow);
    }
    purchasedDivider.classList.toggle("hidden", !purchased.length);
    desired.push(purchasedDivider);
    purchased.forEach(appendRow);
    const focused = container.ownerDocument.activeElement;
    for (let i = desired.length - 1, next = null; i >= 0; next = desired[i--]) {
      const node = desired[i];
      if (node.parentNode === container && node.nextSibling === next) continue;
      if (node.parentNode === container && typeof container.moveBefore === "function") container.moveBefore(node, next);
      else container.insertBefore(node, next);
    }
    if (container.contains(focused) && container.ownerDocument.activeElement !== focused) focused.focus({ preventScroll: true });
    return { uncheckedCount, checkedCount: purchased.length, total: items.length };
  };
}
