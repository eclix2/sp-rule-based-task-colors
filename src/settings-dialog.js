import { escapeHtml } from './colors.js';
import { cleanRules } from './rules.js';
import { mountRules } from './rules-dialog.js';

export function registerSettings(api, automation, doc, isAlive) {
  let opened = false;
  const t = key => escapeHtml(api.translate(key));
  const report = result => api.showSnack({
    msg: `${api.translate('bulkResult')}: ${result.applied}; ${api.translate('bulkSkipped')}: ${result.skipped}; ${api.translate('bulkErrors')}: ${result.errors}${result.cancelled ? `; ${api.translate('bulkCancelled')}` : ''}`,
    type: result.errors ? 'WARNING' : 'SUCCESS',
  });
  async function preview() {
    const unfinished = await automation.plan(false);
    const all = await automation.plan(true);
    if (!isAlive()) return;
    const uid = `task-colors-${crypto.randomUUID()}`;
    const manual = plan => plan.changes.filter(c => c.manual).length;
    let plan;
    await api.openDialog({
      title: api.translate('rulesBulk'),
      htmlContent: `<p>${t('bulkScope')}</p><p>${t('bulkUnfinished')}: ${unfinished.changes.length} (${t('bulkManual')}: ${manual(unfinished)})</p><p><label><input id="${uid}" type="checkbox"> ${t('bulkIncludeDone')}: ${all.changes.length - unfinished.changes.length} (${t('bulkManual')}: ${manual(all) - manual(unfinished)})</label></p><p>${t('bulkBackupWarning')}</p>`,
      buttons: [{ label: api.translate('cancel') }, { label: api.translate('bulkApply'), raised: true, onClick: () => { plan = doc.getElementById(uid)?.checked ? all : unfinished; } }],
    });
    if (!plan || !isAlive()) return;
    api.showSnack({ msg: api.translate('bulkWorking'), type: 'INFO', action: { label: api.translate('cancel'), onClick: () => automation.cancel() } });
    report(await automation.bulk(plan));
  }
  async function open() {
    if (!isAlive()) return;
    if (automation.busy) { automation.cancel(); return; }
    if (opened) return;
    opened = true;
    try {
      const { rules } = await automation.loadRules();
      const [tags, projects] = await Promise.all([api.getAllTags(), api.getAllProjects()]);
      if (!isAlive()) return;
      const uid = `task-colors-${crypto.randomUUID()}`;
      let next;
      let readRules;
      let closed = false;
      // The host renders the dialog after openDialog is called, so wait for it.
      const mount = (attempt = 0) => {
        if (closed || !isAlive()) return;
        const container = root()?.querySelector('#rules-list');
        if (container) {
          readRules = mountRules(doc, container, {
            rules,
            tags: tags.filter(tag => tag.id !== 'TODAY'),
            projects: projects.filter(project => !project.isArchived),
            t: api.translate,
          });
        } else if (attempt < 100) setTimeout(() => mount(attempt + 1), 20);
      };
      const root = () => doc.getElementById(uid);
      const dialog = api.openDialog({
        title: api.translate('settingsTitle'),
        htmlContent: `<div id="${uid}"><p>${t('rulesExplanation')}</p><div id="rules-list"></div><p>${t('saveFirst')}</p></div>`,
        buttons: [
          { label: api.translate('cancel') },
          { label: api.translate('bulkUndo'), onClick: () => { next = 'undo'; } },
          { label: api.translate('rulesBulk'), onClick: () => { next = 'bulk'; } },
          { label: api.translate('saveSettings'), raised: true, onClick: async () => {
            try {
              // Without a rendered list there is nothing to save; never erase the rules.
              if (!readRules) throw new Error('NOT_READY');
              const edited = readRules();
              await automation.saveRules(edited);
              if (cleanRules(edited).length < edited.length) api.showSnack({ msg: api.translate('rulesIncomplete'), type: 'WARNING' });
            } catch {
              if (isAlive()) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
            }
          } },
        ],
      });
      mount();
      try { await dialog; } finally { closed = true; }
      if (!isAlive()) return;
      if (next === 'bulk') await preview();
      if (next === 'undo') {
        let confirmed = false;
        await api.openDialog({ title: api.translate('bulkUndo'), htmlContent: `<p>${t('bulkUndoWarning')}</p>`, buttons: [{ label: api.translate('cancel') }, { label: api.translate('bulkApply'), onClick: () => { confirmed = true; } }] });
        if (confirmed && isAlive()) report(await automation.undo());
      }
    } catch {
      if (isAlive()) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
    } finally { opened = false; }
  }
  api.registerConfigHandler(open);
  return open;
}
