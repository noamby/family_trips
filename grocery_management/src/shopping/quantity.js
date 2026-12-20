/**
 * Quantity stepper (+1 / -1) preserving any unit suffix (e.g. "2 ק"ג" -> "3 ק"ג")
 * and stopping cleanly at 1 when pressing minus.
 */
export function stepQuantityValue(currentRaw, delta) {
  const trimmed = String(currentRaw || "").trim();
  if (!trimmed) {
    return "1";
  }

  const leadingMatch = trimmed.match(/^(\d+(?:\.\d+)?)(\s*.*)$/);
  if (leadingMatch) {
    const currentNum = parseFloat(leadingMatch[1]);
    const unitSuffix = leadingMatch[2] || "";
    let nextNum = Math.round((currentNum + delta) * 100) / 100;
    if (nextNum < 1) {
      nextNum = 1;
    }
    return `${nextNum}${unitSuffix}`;
  }

  if (delta > 0) {
    return `2 ${trimmed}`;
  }
  return `1 ${trimmed}`;
}
