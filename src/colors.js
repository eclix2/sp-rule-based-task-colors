export const PALETTE = [
  ['blue', '#4285f4'],
  ['green', '#34a853'],
  ['yellow', '#fbbc04'],
  ['orange', '#fa7b17'],
  ['red', '#ea4335'],
  ['purple', '#a142f4'],
  ['pink', '#f439a0'],
  ['teal', '#24c1e0'],
];

export function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  const hex = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    return '#' + [...hex.slice(1)].map((c) => c + c).join('');
  }
  return null;
}

export function readColor(raw) {
  if (raw === null) return null;
  try {
    const value = JSON.parse(raw);
    return value?.v === 1 ? normalizeColor(value.color) : null;
  } catch {
    return null;
  }
}

export function encodeColor(color) {
  return JSON.stringify({ v: 1, color });
}

export function escapeHtml(value) {
  return String(value).replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[c],
  );
}

export function colorCss(colors, escapeSelector) {
  // Tint only the title/control row, never the box behind nested subtasks.
  // Keep the tint visible in every interaction state, without inheriting it.
  const rules = [...colors]
    .filter(([, c]) => normalizeColor(c))
    .map(([id, color]) => {
      const row = `task[data-task-id="${escapeSelector(id)}"]`;
      return `${row} > swipe-block > .inner-wrapper > .inner-wrapper > .first-line { background: color-mix(in srgb, ${normalizeColor(color)} 30%, var(--task-c-bg)) !important; }`;
    })
    .join('\n');
  return rules ? `@media (forced-colors: none) {\n${rules}\n}` : '';
}
