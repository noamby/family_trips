import { UNCATEGORIZED_LABEL } from './catalog-records.js';
import { normalizeProductName } from './grocery-text.js';

export const ALL_CATEGORIES_VALUE = '__ALL__';

function getSortedUniqueCategories(catalogProducts) {
  const set = new Set();
  catalogProducts.forEach((p) => {
    if (p.category) set.add(p.category);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, "he"));
}

export function createCatalogView({ dom, readModel, resetCategory, onAddToList, onEdit, onDelete }) {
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
    return selectedCategory;
  }

  function renderCatalogView() {
    const { catalogProducts, shoppingItems, selectedCategory, query, collapsedCategories, activeList, catalogWritable } = readModel();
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

        const startWrap = document.createElement("div");
        startWrap.className = "catalog-product-start";

        // Cart+ Icon Button: Adds item directly to shopping list with quantity 1
        const addCartBtn = document.createElement("button");
        addCartBtn.type = "button";
        addCartBtn.className = "btn-add-to-cart";
        addCartBtn.disabled = !activeList.ready;
        addCartBtn.title = `הוסף את "${prod.name}" ל${activeList.name} (כמות 1)`;
        addCartBtn.setAttribute("aria-label", activeList.isDefault ? `הוסף את ${prod.name} לעגלה בכמות 1` : addCartBtn.title);
        addCartBtn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/>
            <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>
            <path d="M12 6v6"/><path d="M9 9h6"/>
          </svg>`;
        addCartBtn.addEventListener("click", () => onAddToList(prod, addCartBtn));

        const infoWrap = document.createElement("div");
        infoWrap.className = "catalog-product-info";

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

        if (activeList.writable) startWrap.append(addCartBtn);
        startWrap.append(infoWrap);

        const btnGroup = document.createElement("div");
        btnGroup.className = "row-actions";

        const editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.setAttribute("aria-label", `ערוך את ${prod.name}`);
        editBtn.className = "icon-action-btn icon-action-edit-indigo";
        editBtn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>
          </svg>`;
        editBtn.addEventListener("click", () => onEdit(prod.id));

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.setAttribute("aria-label", `הסר את ${prod.name} מהקטלוג`);
        delBtn.className = "icon-action-btn icon-action-delete";
        delBtn.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
          </svg>`;
        delBtn.addEventListener("click", () => onDelete(prod.id));

        btnGroup.append(editBtn, delBtn);
        row.append(startWrap);
        if (catalogWritable) row.append(btnGroup);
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

  return { renderCatalogView, renderCategoryDatalistAndChips };
}
