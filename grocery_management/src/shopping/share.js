/** Builds one plain-text line for each item that still needs to be purchased. */
export function buildShoppingListShareText(items) {
  const cleanField = (value) => String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  return Array.from(items)
    .filter((item) => !item.checked)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
    .map((item) => {
      const quantity = cleanField(item.quantity);
      const name = cleanField(item.name);
      const note = cleanField(item.note);
      return [quantity, name, note ? `(${note})` : ""].filter(Boolean).join(" ");
    })
    .join("\n");
}
