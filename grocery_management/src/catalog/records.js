import { cleanDisplayText } from "../grocery-text.js";

export const UNCATEGORIZED_LABEL = "ללא קטגוריה";

export function extractCatalogRecords(parsedData) {
  if (!parsedData) return [];
  const extracted = [];

  const pushEntry = (rawName, rawCategory) => {
    const name = cleanDisplayText(rawName);
    if (!name) return;
    let category = cleanDisplayText(rawCategory || "");
    if (category === UNCATEGORIZED_LABEL) category = "";
    extracted.push({ name, category });
  };

  let listCandidate = null;
  if (Array.isArray(parsedData)) {
    listCandidate = parsedData;
  } else if (typeof parsedData === "object") {
    if (Array.isArray(parsedData.products)) listCandidate = parsedData.products;
    else if (Array.isArray(parsedData.items)) listCandidate = parsedData.items;
    else if (Array.isArray(parsedData.catalog)) listCandidate = parsedData.catalog;
    else if (Array.isArray(parsedData.מוצרים)) listCandidate = parsedData.מוצרים;
  }

  if (listCandidate) {
    for (const entry of listCandidate) {
      if (typeof entry === "string") {
        pushEntry(entry, "");
      } else if (entry && typeof entry === "object") {
        const name = entry.name ?? entry.שם ?? entry.product ?? entry.title ?? entry.מוצר;
        const category = entry.category ?? entry.קטגוריה ?? entry.group ?? "";
        pushEntry(name, category);
      }
    }
    return extracted;
  }

  if (typeof parsedData === "object") {
    for (const [catKey, val] of Object.entries(parsedData)) {
      if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === "string") {
            pushEntry(item, catKey);
          } else if (item && typeof item === "object") {
            const name = item.name ?? item.שם ?? item.product ?? item.מוצר;
            const category = item.category ?? item.קטגוריה ?? catKey;
            pushEntry(name, category);
          }
        }
      } else if (typeof val === "string") {
        pushEntry(catKey, val);
      }
    }
  }

  return extracted;
}
