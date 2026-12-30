import { PALETTE, escapeHtml } from './colors.js';
import { swatchRow } from './swatches.js';

/** Lets the user pick a color for one task. `apply` gets a hex color or null. */
export async function showColorDialog(api, current, apply, doc) {
  const uid = `sp-task-color-${crypto.randomUUID()}`;
  let closed = false;
  const pick = (root) => async (color) => {
    if (closed) return;
    await apply(color);
    // Plugins cannot close a dialog themselves, so press its own button. If the
    // host's markup changes, the color is still set and the user closes it.
    root.closest('plugin-dialog')?.querySelector('mat-dialog-actions button')?.click();
  };
  // The host renders the dialog after openDialog is called, so wait for it.
  const mount = (attempt = 0) => {
    if (closed) return;
    const root = doc.getElementById(uid);
    if (!root) {
      if (attempt < 100) setTimeout(() => mount(attempt + 1), 20);
      return;
    }
    root.append(swatchRow(doc, { current: current || null, allowNone: true, t: api.translate, onPick: pick(root) }));
    const label = doc.createElement('label');
    const custom = Object.assign(doc.createElement('input'), { type: 'color', value: current || PALETTE[0][1] });
    custom.style.cssText = 'width:3rem;height:2.25rem;padding:2px;margin:8px 4px;vertical-align:middle';
    custom.addEventListener('change', () => pick(root)(custom.value));
    label.append(`${api.translate('custom')} `, custom);
    root.append(label);
  };
  const dialog = api.openDialog({
    title: api.translate('colorMenu'),
    htmlContent: `<div id="${uid}"></div><p>${escapeHtml(api.translate('hint'))}</p>`,
    buttons: [{ label: api.translate('close') }],
  });
  mount();
  try { await dialog; } finally { closed = true; }
}
