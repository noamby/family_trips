function toSafeViewTransitionName(rawId) {
  return "item-" + String(rawId || "").replace(/[^a-zA-Z0-9_-]/g, "_");
}

function createReadOnlyRow(item) {
  const rootEl = document.createElement("div");
  rootEl.dataset.id = item.id;
  rootEl.className = "shopping-row shopping-row-read-only";
  rootEl.style.viewTransitionName = toSafeViewTransitionName(item.id);
  const surface = document.createElement("div");
  surface.className = "row-surface";
  const qtyValueEl = document.createElement("span");
  qtyValueEl.className = "row-qty-val tabular-nums";
  const textWrapEl = document.createElement("div");
  textWrapEl.className = "row-text-wrap";
  const nameEl = document.createElement("span");
  nameEl.className = "row-item-name";
  const noteEl = document.createElement("span");
  noteEl.className = "row-item-note hidden";
  textWrapEl.append(nameEl, noteEl);
  surface.append(textWrapEl, qtyValueEl);
  rootEl.append(surface);
  return { rootEl, qtyValueEl, nameEl, noteEl };
}

export function createShoppingRow(item, { writable = true, onCheck, onStep, onEdit, onDelete }) {
  if (!writable) return createReadOnlyRow(item);
  const rootEl = document.createElement("div");
  rootEl.dataset.id = item.id;
  rootEl.className = "shopping-row";
  rootEl.style.viewTransitionName = toSafeViewTransitionName(item.id);

  // 1. Checkbox (Rightmost in RTL)
  const checkboxWrap = document.createElement("label");
  checkboxWrap.className = "checkbox-touch-box";
  const checkboxEl = document.createElement("input");
  checkboxEl.type = "checkbox";
  checkboxEl.className = "row-checkbox";
  checkboxEl.setAttribute("aria-label", "סמן פריט כנקנה");
  checkboxEl.addEventListener("change", () => {
    onCheck(item.id, checkboxEl.checked);
  });
  checkboxWrap.appendChild(checkboxEl);

  // 2. Quantity Stepper (+ on right, value in center, - on left)
  const qtyGroupEl = document.createElement("div");
  qtyGroupEl.className = "row-qty-stepper";

  const plusBtn = document.createElement("button");
  plusBtn.type = "button";
  const plusFace = document.createElement("span");
  plusFace.textContent = "+";
  plusBtn.append(plusFace);
  plusBtn.setAttribute("aria-label", "הגדל כמות");
  plusBtn.className = "row-qty-btn row-qty-plus";
  plusBtn.addEventListener("click", () => onStep(item.id, 1));

  const qtyValueEl = document.createElement("span");
  qtyValueEl.className = "row-qty-val tabular-nums";

  const minusBtn = document.createElement("button");
  minusBtn.type = "button";
  const minusFace = document.createElement("span");
  minusFace.textContent = "−";
  minusBtn.append(minusFace);
  minusBtn.setAttribute("aria-label", "הקטן כמות");
  minusBtn.className = "row-qty-btn row-qty-minus";
  minusBtn.addEventListener("click", () => onStep(item.id, -1));

  qtyGroupEl.append(plusBtn, qtyValueEl, minusBtn);

  // The row's text is a real Edit button for keyboard and screen reader users.
  const textWrapEl = document.createElement("button");
  textWrapEl.type = "button";
  textWrapEl.className = "row-text-wrap";

  const nameEl = document.createElement("span");
  nameEl.className = "row-item-name";

  const noteEl = document.createElement("span");
  noteEl.className = "row-item-note hidden";

  textWrapEl.append(nameEl, noteEl);

  const surface = document.createElement("div");
  surface.className = "row-surface";
  surface.append(checkboxWrap, qtyGroupEl, textWrapEl);
  rootEl.append(surface);
  const deleteBtn = attachRowEditDelete({
    rootEl, surface, editButton: textWrapEl,
    skipEdit: target => target.closest("label, input, .row-qty-btn"),
    onEdit: () => onEdit(item.id), onDelete: () => onDelete(item.id),
  });
  return { rootEl, checkboxEl, qtyValueEl, nameEl, noteEl, textWrapEl, deleteBtn };
}

// Both tabs use the same RTL swipe, keyboard navigation and delete control.
// Swipe only reveals Delete. The caller still owns the confirmation dialog.
export function attachRowEditDelete({ rootEl, surface, editButton, skipEdit, onEdit, onDelete }) {
  rootEl.classList.add("row-edit-swipe");
  surface.classList.add("row-edit-swipe-surface");
  const resetSwipe = () => rootEl.scrollTo({ left: 0, behavior: "instant" });
  surface.addEventListener("click", (event) => {
    if (skipEdit?.(event.target)) return;
    if (Math.abs(rootEl.scrollLeft) > 1) {
      resetSwipe();
      return;
    }
    onEdit();
  });

  const deleteButton = document.createElement("button");
  deleteButton.type = "button";
  deleteButton.className = "row-delete-action";
  deleteButton.textContent = "מחיקה";
  deleteButton.addEventListener("focus", () => {
    deleteButton.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  deleteButton.addEventListener("click", () => {
    onDelete();
    resetSwipe();
  });
  rootEl.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || Math.abs(rootEl.scrollLeft) <= 1) return;
    event.preventDefault();
    resetSwipe();
    editButton.focus({ preventScroll: true });
  });

  rootEl.append(deleteButton);
  return deleteButton;
}

export function applyRowVisualState(entry, item) {
  const isChecked = Boolean(item.checked);
  if (entry.checkboxEl) entry.checkboxEl.checked = isChecked;
  else entry.rootEl.setAttribute("aria-label", isChecked ? `${item.name}, נקנה` : `${item.name}, לקנייה`);
  entry.rootEl.dataset.checked = isChecked ? "true" : "false";
  entry.nameEl.textContent = item.name;
  entry.textWrapEl?.setAttribute("aria-label", `ערוך שורה: ${item.name}`);
  entry.deleteBtn?.setAttribute("aria-label", `מחק שורה: ${item.name}`);

  if (item.quantity && item.quantity.trim() !== "") {
    entry.qtyValueEl.textContent = item.quantity;
    entry.qtyValueEl.classList.remove("is-empty");
  } else {
    entry.qtyValueEl.textContent = "—";
    entry.qtyValueEl.classList.add("is-empty");
  }

  if (item.note && item.note.trim() !== "") {
    entry.noteEl.textContent = item.note;
    entry.noteEl.classList.remove("hidden");
  } else {
    entry.noteEl.textContent = "";
    entry.noteEl.classList.add("hidden");
  }
}
