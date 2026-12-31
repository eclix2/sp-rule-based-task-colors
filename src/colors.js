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

/** The sliders for all shown colors, in percent. Saved colors never change. */
export const SLIDERS = {
  // How much of the color goes into the task's background.
  strength: { min: 10, max: 100, initial: 20 },
  // 0 is grey, 100 is the color as chosen.
  saturation: { min: 0, max: 100, initial: 100 },
};

/** Reads the slider values from saved data; anything unreadable gives the default. */
export function cleanLook(value) {
  return Object.fromEntries(Object.entries(SLIDERS).map(([name, { min, max, initial }]) => {
    const number = value?.[name];
    return [name, Number.isFinite(number) ? Math.min(max, Math.max(min, Math.round(number))) : initial];
  }));
}

/** Mixes the color with the grey that looks equally bright. */
function saturate(hex, percent) {
  const rgb = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const grey = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  return '#' + rgb.map((c) => Math.round(grey + ((c - grey) * percent) / 100).toString(16).padStart(2, '0')).join('');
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

export function colorCss(colors, escapeSelector, look) {
  // Tint only the title/control row, never the box behind nested subtasks.
  // Keep the tint visible in every interaction state, without inheriting it.
  const { strength, saturation } = cleanLook(look);
  const rules = [...colors]
    .filter(([, c]) => normalizeColor(c))
    .map(([id, color]) => {
      const row = `task[data-task-id="${escapeSelector(id)}"]`;
      return `${row} > swipe-block > .inner-wrapper > .inner-wrapper > .first-line { background: color-mix(in srgb, ${saturate(normalizeColor(color), saturation)} ${strength}%, var(--task-c-bg)) !important; }`;
    })
    .join('\n');
  return rules ? `@media (forced-colors: none) {\n${rules}\n}` : '';
}
