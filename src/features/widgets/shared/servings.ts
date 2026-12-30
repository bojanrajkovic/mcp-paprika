/**
 * Adds a unit to a recipe's servings, so "4" becomes "4 servings". If the
 * servings text already includes a unit, as in "Makes 12 rolls", the function returns it unchanged.
 */
export function servingsText(servings: string | null): string | null {
  const text = servings?.trim();
  if (!text) return null;
  // Ignore "to" and "or", because "4 to 6" and "4 or 5" still need a unit.
  if (/\p{L}/u.test(text.replace(/\b(to|or)\b/gi, ""))) return text;
  return `${text} ${text === "1" ? "serving" : "servings"}`;
}
