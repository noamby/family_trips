import { UNCATEGORIZED_LABEL } from './catalog-records.js';
import { normalizeProductName } from './grocery-text.js';
import { attachRowEditDelete } from './shopping-row.js';
import { createCatalogListPicker } from './catalog-list-picker.js';

export const ALL_CATEGORIES_VALUE = '__ALL__';

// Run non-blocking catalog work only after the rendered shopping list has a frame.
export function afterShoppingPaint(task) {
  requestAnimationFrame(() => setTimeout(task, 0));
}

function getSortedUniqueCategories(catalogProducts) {
  const set = new Set();
  catalogProducts.forEach((p) => {
    if (p.category) set.add(p.category);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, "he"));
}

export function createCatalogView({ dom, readModel, resetCategory, catalogDestinations, onAddToList, onEdit, onDelete }) {
  // A previous HTML document can outlive the deploy in a browser or edge cache.
  const scopedCart=typeof catalogDestinations==='function';
  const picker=scopedCart?createCatalogListPicker(dom.catalogCategoriesContainer.ownerDocument,{getChoices:catalogDestinations,onChoose:onAddToList}):null;
  /**
   * Populates the top Category Picklist (`<select>`) with "כל הקטגוריות", all active categories,
   * and "ללא קטגוריה" (when uncategorized items exist), preserving user selection safely.
   */
  function syncCatalogCategoryPicklist(catalogProducts, selectedCategory) {
    const countsByCat = new Map();
    let uncategorizedCount = 0;

    for (const prod of catalogProducts.values()) {
      if (prod.category) {
        countsByCat.set(prod.category, (countsByCat.get(prod.category) || 0) + 1);
      } else {
        uncategorizedCount++;
      }
    }

    const sortedCats = Array.from(countsByCat.keys()).sort((a, b) => a.localeCompare(b, "he"));
    const validValues = new Set([ALL_CATEGORIES_VALUE, ...sortedCats]);
    if (uncategorizedCount > 0) validValues.add(UNCATEGORIZED_LABEL);

    if (!validValues.has(selectedCategory)) {
      selectedCategory = ALL_CATEGORIES_VALUE;
    }

    dom.catalogCategorySelect.innerHTML = "";

    const allOpt = document.createElement("option");
    allOpt.value = ALL_CATEGORIES_VALUE;
    allOpt.textContent =
      catalogProducts.size > 0
        ? `כל הקטגוריות (${catalogProducts.size})`
        : "כל הקטגוריות";
    dom.catalogCategorySelect.appendChild(allOpt);

    for (const cat of sortedCats) {
      const opt = document.createElement("option");
      opt.value = cat;
      opt.textContent = `${cat} (${countsByCat.get(cat)})`;
      dom.catalogCategorySelect.appendChild(opt);
    }

    if (uncategorizedCount > 0) {
      const uncatOpt = document.createElement("option");
      uncatOpt.value = UNCATEGORIZED_LABEL;
      uncatOpt.textContent = `${UNCATEGORIZED_LABEL} (${uncategorizedCount})`;
      dom.catalogCategorySelect.appendChild(uncatOpt);
    }

    dom.catalogCategorySelect.value = selectedCategory;
    dom.catalogCategorySelect.parentElement.toggleAttribute('data-filtered',selectedCategory!==ALL_CATEGORIES_VALUE);
    return selectedCategory;
  }

  function renderCatalogView() {
    picker?.close();
    const { catalogProducts, shoppingItems, selectedCategory, query, collapsedCategories, catalogWritable, activeList } = readModel();
    const hasDestination=scopedCart?catalogDestinations().length>0:Boolean(activeList?.writable);
    const totalProducts = catalogProducts.size;
    dom.catalogCountBadge.textContent = `${totalProducts} מוצרים`;

    const selectedCat = syncCatalogCategoryPicklist(catalogProducts, selectedCategory);
    if (selectedCat !== selectedCategory) resetCategory(selectedCat);

    // Build set of normalized names currently on the active (unpurchased) shopping list
    const activeUnpurchasedNames = new Set();
    for (const item of shoppingItems.values()) {
      if (!item.checked) {
        activeUnpurchasedNames.add(normalizeProductName(item.name));
      }
    }

    const filterNorm = normalizeProductName(query);

    const filteredProducts = Array.from(catalogProducts.values()).filter((p) => {
      const catLabel = p.category || UNCATEGORIZED_LABEL;
      if (selectedCat !== ALL_CATEGORIES_VALUE && catLabel !== selectedCat) {
        return false;
      }
      if (!filterNorm) return true;
      return (
        p.normalizedName.includes(filterNorm) ||
        normalizeProductName(catLabel).includes(filterNorm)
      );
    });

    dom.catalogEmptyState.classList.toggle("hidden", totalProducts > 0);
    dom.catalogCategoriesContainer.innerHTML = "";

    if (totalProducts > 0 && filteredProducts.length === 0) {
      const noMatchDiv = document.createElement("div");
      noMatchDiv.className = "empty-card";
      noMatchDiv.style.padding = "1.5rem";
      noMatchDiv.innerHTML = `<p class="empty-desc">לא נמצאו מוצרים בקטלוג התואמים לסינון שנבחר.</p>`;
      dom.catalogCategoriesContainer.appendChild(noMatchDiv);
      return;
    }

    const groups = new Map();
    for (const prod of filteredProducts) {
      const groupKey = prod.category || UNCATEGORIZED_LABEL;
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey).push(prod);
    }

    const sortedGroupNames = Array.from(groups.keys()).sort((a, b) => {
      if (a === UNCATEGORIZED_LABEL) return 1;
      if (b === UNCATEGORIZED_LABEL) return -1;
      return a.localeCompare(b, "he");
    });

    const forceExpand = Boolean(filterNorm) || selectedCat !== ALL_CATEGORIES_VALUE;

    for (const categoryName of sortedGroupNames) {
      const productsInGroup = groups
        .get(categoryName)
        .sort((a, b) => a.name.localeCompare(b.name, "he"));

      const isUncategorized = categoryName === UNCATEGORIZED_LABEL;

      const detailsCard = document.createElement("details");
      detailsCard.className = "category-card";
      if (!collapsedCategories.has(categoryName) || forceExpand) {
        detailsCard.open = true;
      }
      detailsCard.addEventListener("toggle", () => {
        if (forceExpand) return;
        if (detailsCard.open) {
          collapsedCategories.delete(categoryName);
        } else {
          collapsedCategories.add(categoryName);
        }
      });

      const summaryHeader = document.createElement("summary");
      summaryHeader.className = "category-card-header" + (isUncategorized ? " is-uncategorized" : "");

      const summaryStart = document.createElement("div");
      summaryStart.className = "category-summary-start";

      const chevronSpan = document.createElement("span");
      chevronSpan.className = "category-chevron";
      chevronSpan.setAttribute("aria-hidden", "true");
      chevronSpan.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 9 6 6 6-6"/>
        </svg>`;

      const titleEl = document.createElement("h3");
      titleEl.className = "category-card-title" + (isUncategorized ? " is-uncategorized" : "");
      titleEl.textContent = categoryName;

      summaryStart.append(chevronSpan, titleEl);

      const countSpan = document.createElement("span");
      countSpan.className = "category-count-pill tabular-nums" + (isUncategorized ? " is-uncategorized" : "");
      countSpan.textContent = String(productsInGroup.length);

      summaryHeader.append(summaryStart, countSpan);

      const listEl = document.createElement("div");
      for (const prod of productsInGroup) {
        const row = document.createElement("div");
        row.className = "catalog-product-row";

        const surface = document.createElement("div");
        surface.className = "catalog-product-surface";

        // Pressing the cart only opens the destination chooser.
        const addCartBtn = document.createElement("button");
        addCartBtn.type = "button";
        addCartBtn.className = "btn-add-to-cart";
        addCartBtn.title=scopedCart?`לאיזו רשימה להוסיף ${prod.name}`:`הוסף את "${prod.name}" ל${activeList?.name || 'רשימה'} (כמות 1)`;
        addCartBtn.setAttribute('aria-label',!scopedCart&&activeList?.isDefault?`הוסף את ${prod.name} לעגלה בכמות 1`:addCartBtn.title);
        if(scopedCart){addCartBtn.setAttribute('aria-controls','catalogListPicker');addCartBtn.setAttribute('aria-expanded','false');}
        else addCartBtn.disabled=!activeList?.ready;
        addCartBtn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>
            <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>
          </svg>`;
        addCartBtn.addEventListener("click", () => scopedCart?picker.open(prod,addCartBtn):onAddToList(prod,addCartBtn));

        const infoWrap = document.createElement(catalogWritable ? "button" : "div");
        infoWrap.className = "catalog-product-info";
        if (catalogWritable) {
          infoWrap.type = "button";
          infoWrap.setAttribute("aria-label", `ערוך את ${prod.name}`);
        }

        const prodNameSpan = document.createElement("span");
        prodNameSpan.className = "catalog-product-name";
        prodNameSpan.textContent = prod.name;
        infoWrap.appendChild(prodNameSpan);

        if (activeUnpurchasedNames.has(prod.normalizedName)) {
          const inCartBadge = document.createElement("span");
          inCartBadge.className = "in-cart-badge";
          inCartBadge.textContent = "ברשימה";
          infoWrap.appendChild(inCartBadge);
        }

        if(hasDestination)surface.append(addCartBtn);
        surface.append(infoWrap);
        row.append(surface);
        if (catalogWritable) {
          const deleteButton = attachRowEditDelete({
            rootEl: row, surface, editButton: infoWrap,
            skipEdit: target => target.closest(".btn-add-to-cart"),
            onEdit: () => onEdit(prod.id), onDelete: () => onDelete(prod.id),
          });
          deleteButton.setAttribute("aria-label", `הסר את ${prod.name} מהקטלוג`);
        }
        listEl.appendChild(row);
      }

      detailsCard.append(summaryHeader, listEl);
      dom.catalogCategoriesContainer.appendChild(detailsCard);
    }
  }

  function renderCategoryDatalistAndChips() {
    const categories = getSortedUniqueCategories(readModel().catalogProducts);
    dom.existingCategoriesDatalist.innerHTML = "";
    dom.existingCategoryChips.innerHTML = "";

    const clearChip = document.createElement("button");
    clearChip.type = "button";
    clearChip.textContent = UNCATEGORIZED_LABEL;
    clearChip.className = "cat-chip cat-chip-clear";
    clearChip.addEventListener("mousedown", (e) => e.preventDefault());
    clearChip.addEventListener("click", () => {
      dom.catalogCategoryInput.value = "";
    });
    dom.existingCategoryChips.appendChild(clearChip);

    categories.forEach((cat) => {
      const option = document.createElement("option");
      option.value = cat;
      dom.existingCategoriesDatalist.appendChild(option);

      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = cat;
      chip.className = "cat-chip cat-chip-indigo";
      chip.addEventListener("mousedown", (e) => e.preventDefault());
      chip.addEventListener("click", () => {
        dom.catalogCategoryInput.value = cat;
      });
      dom.existingCategoryChips.appendChild(chip);
    });
  }

  return { renderCatalogView, renderCategoryDatalistAndChips, dismissCatalogPicker:()=>picker?.close() };
}
