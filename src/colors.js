// Chosen to stay easy to tell apart after the 30% tint, on dark and light themes.
export const PALETTE = [
  ['red', '#ff0000'],
  ['orange', '#ff7a00'],
  ['yellow', '#fbe600'],
  ['green', '#00d000'],
  ['cyan', '#00ffff'],
  ['blue', '#0020ff'],
  ['purple', '#9b00e6'],
  ['pink', '#ff00c7'],
  ['brown', '#964b00'],
  ['white', '#ffffff'],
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

/** True for a color, or "no color", that the user picked for this task. */
export function isHandSet(raw) {
  try {
    const value = JSON.parse(raw);
    // Records from before 0.7.0 have no `hand`: any color not set by a rule was.
    return value?.hand ?? (value?.auto !== true && readColor(raw) !== null);
  } catch {
    return false;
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
