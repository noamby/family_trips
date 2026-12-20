import { parseSimpleYaml } from './yaml.js';
import { normalizeProductName } from '../grocery-text.js';

export function parseCatalogImport(text, fileName) {
  const trimmed = text.trim();
  const isJson = fileName.toLowerCase().endsWith('.json');
  if (isJson || trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed);
    } catch (_) {
      if (isJson) throw new Error('קובץ ה-JSON אינו תקין.');
    }
  }
  return parseSimpleYaml(trimmed);
}

// Let the caller yield to the UI without changing the normalization or write order.
export function* prepareCatalogImportRecords(rawRecords) {
  const deduplicatedByNorm = new Map();
  for (let i = 0; i < rawRecords.length; i++) {
    if (i > 0 && i % 250 === 0) yield;
    const { name, category } = rawRecords[i];
    const normalizedName = normalizeProductName(name);
    if (normalizedName) deduplicatedByNorm.set(normalizedName, { name, category, normalizedName });
  }
  return Array.from(deduplicatedByNorm.values());
}

export function planCatalogImportWrites(records, currentProducts) {
  const existingByNorm = new Map();
  for (const product of currentProducts) existingByNorm.set(product.normalizedName, product.id);

  let overwrittenCount = 0;
  const planned = records.map(({ name, category, normalizedName }) => {
    const existingId = existingByNorm.get(normalizedName) || null;
    if (existingId) overwrittenCount++;
    return { existingId, data: { name, category, normalizedName } };
  });
  return { planned, overwrittenCount, addedCount: planned.length - overwrittenCount };
}
