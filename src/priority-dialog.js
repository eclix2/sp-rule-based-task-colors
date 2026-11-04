import { escapeHtml } from './colors.js';

export function registerPrioritySettings(api, priority, doc, isAlive) {
  let opened = false;
  const t = key => escapeHtml(api.translate(key));
  const report = result => api.showSnack({
    msg: `${api.translate('priorityResult')}: ${result.applied}; ${api.translate('prioritySkipped')}: ${result.skipped}; ${api.translate('priorityErrors')}: ${result.errors}${result.cancelled ? `; ${api.translate('priorityCancelled')}` : ''}`,
    type: result.errors ? 'WARNING' : 'SUCCESS',
  });
  async function preview(includeDone) {
    const plan = await priority.plan(includeDone);
    if (!isAlive()) return;
    let confirmed = false;
    await api.openDialog({
      title: api.translate('priorityBulk'),
      htmlContent: `<p>${t('priorityScope')}</p><p>${t('priorityIncludeDone')}: ${includeDone ? t('priorityYes') : t('priorityNo')}</p><p>${t('priorityChanges')}: ${plan.changes.length}; ${t('priorityManual')}: ${plan.changes.filter(c => c.manual).length}</p><p>${t('priorityBackupWarning')}</p>`,
      buttons: [{ label: api.translate('cancel') }, { label: api.translate('priorityApply'), raised: true, onClick: () => { confirmed = true; } }],
    });
    if (!confirmed || !isAlive()) return;
    api.showSnack({ msg: api.translate('priorityWorking'), type: 'INFO', action: { label: api.translate('cancel'), onClick: () => priority.cancel() } });
    report(await priority.bulk(plan));
  }
  async function open() {
    if (!isAlive()) return;
    if (priority.busy) { priority.cancel(); return; }
    if (opened) return;
    opened = true;
    try {
      const cfg = await priority.loadSettings();
      const uid = `priority-${crypto.randomUUID()}`;
      let next;
      const root = () => doc.getElementById(uid);
      const checked = id => root()?.querySelector(`#${id}`)?.checked === true;
      await api.openDialog({
        title: api.translate('prioritySettings'),
        htmlContent: `<div id="${uid}"><p><label><input id="priority-enabled" type="checkbox" ${cfg.enabled ? 'checked' : ''}> ${t('priorityEnabled')}</label></p>${[3, 2, 1].map(p => `<p><label>${t(`priority${p}`)} <input id="priority-color-${p}" type="color" style="width:4rem;height:2.25rem;padding:2px;border:1px solid currentColor;vertical-align:middle" value="${cfg.palette[p]}" aria-label="${t(`priority${p}`)}"></label></p>`).join('')}<p>${t('priorityExplanation')}</p><p><label><input id="priority-done" type="checkbox"> ${t('priorityIncludeDone')}</label></p><p>${t('prioritySaveFirst')}</p></div>`,
        buttons: [
          { label: api.translate('cancel') },
          { label: api.translate('priorityUndo'), onClick: () => { next = 'undo'; } },
          { label: api.translate('priorityBulk'), onClick: () => { next = checked('priority-done'); } },
          { label: api.translate('prioritySave'), raised: true, onClick: async () => {
            await priority.saveSettings({ enabled: checked('priority-enabled'), palette: Object.fromEntries([1, 2, 3].map(p => [p, root()?.querySelector(`#priority-color-${p}`)?.value])) });
          } },
        ],
      });
      if (!isAlive()) return;
      if (typeof next === 'boolean') await preview(next);
      if (next === 'undo') {
        let confirmed = false;
        await api.openDialog({ title: api.translate('priorityUndo'), htmlContent: `<p>${t('priorityUndoWarning')}</p>`, buttons: [{ label: api.translate('cancel') }, { label: api.translate('priorityApply'), onClick: () => { confirmed = true; } }] });
        if (confirmed && isAlive()) report(await priority.undo());
      }
    } catch {
      if (isAlive()) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
    } finally { opened = false; }
  }
  api.registerConfigHandler(open);
  return open;
}
