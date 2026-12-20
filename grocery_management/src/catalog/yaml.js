function stripQuotes(val) {
  const s = String(val || "").trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return s;
}

export function parseSimpleYaml(yamlText) {
  const lines = String(yamlText || "").replace(/\r\n/g, "\n").split("\n");
  const listItems = [];
  const categoryMap = {};
  let currentObj = null;
  let currentTopKey = null;

  const parseKeyVal = (str) => {
    const colonIdx = str.indexOf(":");
    if (colonIdx === -1) return null;
    const rawKey = stripQuotes(str.slice(0, colonIdx).trim());
    const rawVal = str.slice(colonIdx + 1).trim();
    return { key: rawKey, val: stripQuotes(rawVal) };
  };

  const flushCurrentObj = () => {
    if (currentObj && Object.keys(currentObj).length > 0) {
      listItems.push(currentObj);
    }
    currentObj = null;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed === "---") continue;

    const indent = rawLine.search(/\S/);

    if (trimmed.startsWith("- ") || trimmed === "-") {
      flushCurrentObj();
      const afterDash = trimmed.slice(1).trim();
      if (!afterDash) {
        currentObj = {};
        continue;
      }

      if (afterDash.startsWith("{") && afterDash.endsWith("}")) {
        const inner = afterDash.slice(1, -1).trim();
        const obj = {};
        inner.split(",").forEach((pair) => {
          const kv = parseKeyVal(pair);
          if (kv && kv.key) obj[kv.key] = kv.val;
        });
        listItems.push(obj);
        continue;
      }

      const kv = parseKeyVal(afterDash);
      if (kv && kv.key) {
        currentObj = { [kv.key]: kv.val };
        if (
          currentTopKey &&
          !["products", "items", "catalog", "מוצרים"].includes(currentTopKey.toLowerCase()) &&
          !currentObj.category &&
          !currentObj.קטגוריה
        ) {
          currentObj.category = currentTopKey;
        }
      } else {
        const scalarVal = stripQuotes(afterDash);
        if (
          currentTopKey &&
          !["products", "items", "catalog", "מוצרים"].includes(currentTopKey.toLowerCase())
        ) {
          if (!categoryMap[currentTopKey]) categoryMap[currentTopKey] = [];
          categoryMap[currentTopKey].push(scalarVal);
        } else {
          listItems.push(scalarVal);
        }
      }
      continue;
    }

    const kv = parseKeyVal(trimmed);
    if (kv && kv.key) {
      if (currentObj && indent > 0) {
        currentObj[kv.key] = kv.val;
      } else if (kv.val === "") {
        flushCurrentObj();
        currentTopKey = kv.key;
      } else if (indent === 0) {
        flushCurrentObj();
        listItems.push({ name: kv.key, category: kv.val });
      }
    }
  }

  flushCurrentObj();

  if (listItems.length > 0 && Object.keys(categoryMap).length === 0) {
    return listItems;
  }
  if (Object.keys(categoryMap).length > 0 && listItems.length === 0) {
    return categoryMap;
  }
  for (const [cat, arr] of Object.entries(categoryMap)) {
    arr.forEach((name) => listItems.push({ name, category: cat }));
  }
  return listItems;
}
