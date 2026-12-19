// The admin roster has one compact, labelled action per removable person.
export function createGroceryAdminRemoveButton(doc, email, onRemove, disabled = false) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'grocery-admin-remove';
  button.disabled = disabled;
  button.title = `הסרת הרשאת מנהל עבור ${email}`;
  button.setAttribute('aria-label', button.title);
  const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4 7h16m-10 4v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3');
  svg.append(path);
  button.append(svg);
  button.addEventListener('click', onRemove);
  return button;
}
