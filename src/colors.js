// Chosen to stay easy to tell apart as a light tint, on dark and light themes.
export const PALETTE = [
  ['red', '#ff0000'],
  ['orange', '#ff7a00'],
  ['yellow', '#fbe600'],
  ['green', '#00d000'],
  ['cyan', '#00ffff'],
  ['blue', '#0020ff'],
  ['purple', '#9b00e6'],
  ['pink', '#ff00c7'],
  ['brown', '#502a0c'],
  ['white', '#ffffff'],
];

/** How much of the color goes into the task's background, in percent. */
export const STRENGTH = { min: 10, max: 100, step: 5, initial: 40 };

export function cleanStrength(value) {
  if (!Number.isFinite(value)) return STRENGTH.initial;
  return Math.min(STRENGTH.max, Math.max(STRENGTH.min, Math.round(value)));
}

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
    return JSON.parse(raw)?.hand === true;
  } catch {
    return false;
  }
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

export function colorCss(colors, escapeSelector, strength) {
  // Tint only the title/control row, never the box behind nested subtasks.
  // Keep the tint visible in every interaction state, without inheriting it.
  const percent = cleanStrength(strength);
  const rules = [...colors]
    .filter(([, c]) => normalizeColor(c))
    .map(([id, color]) => {
      const row = `task[data-task-id="${escapeSelector(id)}"]`;
      return `${row} > swipe-block > .inner-wrapper > .inner-wrapper > .first-line { background: color-mix(in srgb, ${normalizeColor(color)} ${percent}%, var(--task-c-bg)) !important; }`;
    })
    .join('\n');
  return rules ? `@media (forced-colors: none) {\n${rules}\n}` : '';
}
