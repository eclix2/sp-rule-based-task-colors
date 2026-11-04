import { escapeHtml } from './colors.js';

export async function showCustomColorDialog(api, current, apply, doc) {
  const t = (key) => escapeHtml(api.translate(key));
  const uid = `sp-task-color-${crypto.randomUUID()}`;
  await api.openDialog({
    title: api.translate('customMenu'),
    htmlContent: `<div id="${uid}"><p>${t('hint')}</p><p><label>${t('custom')} <input type="color" value="${current}" aria-label="${t('custom')}"></label></p></div>`,
    buttons: [
      { label: api.translate('cancel') },
      {
        label: api.translate('applyCustom'),
        raised: true,
        color: 'primary',
        onClick: () =>
          apply(doc.getElementById(uid)?.querySelector('input[type="color"]')?.value),
      },
    ],
  });
}
