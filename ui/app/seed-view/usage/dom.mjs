export function node(tag, className = '', text = null, attributes = {}) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== null && text !== undefined) result.textContent = String(text);
  for (const [name, value] of Object.entries(attributes)) {
    if (value !== null && value !== undefined) result.setAttribute(name, String(value));
  }
  return result;
}

export function button(label, className, attributes = {}) {
  return node('button', className, label, { type: 'button', ...attributes });
}

export function append(parent, ...children) {
  for (const child of children) if (child) parent.append(child);
  return parent;
}

export function field(label, value, detail = null, className = '') {
  const item = node('div', `usage-field ${className}`.trim());
  append(item, node('dt', '', label), node('dd', '', value));
  if (detail) item.append(node('small', '', detail));
  return item;
}

export function sectionHeading(eyebrow, title, description = null) {
  const heading = node('div', 'usage-section-heading');
  append(heading, node('p', 'usage-eyebrow', eyebrow), node('h2', '', title));
  if (description) heading.append(node('p', 'usage-section-description', description));
  return heading;
}
