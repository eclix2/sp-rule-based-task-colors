import { colorCss } from './colors.js';
import { createController } from './controller.js';
import { registerColorMenu } from './menu.js';
import english from '../i18n/en.json';
import { createAutomation } from './automation.js';
import { registerSettings } from './settings-dialog.js';

const api = PluginAPI;
const RESTORE_ACTIONS = new Set(['[Task Shared] restoreTask', '[Task Shared] restoreDeletedTask']);
const OTHER_TASK_ACTIONS = new Set([
  '[Task] Add SubTask',
  '[Task] Update multiple Tasks (simple)',
  '[Task] Remove Tags from all Tasks',
  '[Tag] Delete Tag',
  '[Tag] Delete multiple Tags',
]);
// The packaged Windows host can initialize an installed plugin twice. Release
// any prior instance's resources before taking ownership of this namespace.
const lifecycleKey = Symbol.for('sp-task-color-plugin.lifecycle');
globalThis[lifecycleKey]?.();
let alive = true;
const translate = (key) => {
  const text = api.translate(key);
  return text && text !== key ? text : english[key] || key;
};
const facade = {
  getTasks: () => api.getTasks(),
  getAllTags: () => api.getAllTags(),
  getAllProjects: () => api.getAllProjects(),
  loadSyncedData: (key) => api.loadSyncedData(key),
  persistDataSynced: (value, key) => api.persistDataSynced(value, key),
  showSnack: (cfg) => api.showSnack(cfg),
  openDialog: (cfg) => api.openDialog(cfg),
  translate,
};
const style = document.createElement('style');
style.id = 'sp-task-color-plugin-styles';
document.head.append(style);
const controller = createController(facade, (colors) => {
  if (alive) style.textContent = colorCss(colors, CSS.escape);
});
const automation = createAutomation(facade, controller);
let automationTimer;
const scheduleAutomation = () => {
  clearTimeout(automationTimer);
  automationTimer = setTimeout(() => automation.refresh().catch(() => {
    if (alive) api.showSnack({ msg: translate('error'), type: 'ERROR' });
  }), 80);
};
registerSettings({ ...facade, registerConfigHandler: fn => api.registerConfigHandler(fn) }, automation, document, () => alive);
const cleanup = () => {
  alive = false;
  controller.stop();
  automation.stop();
  clearTimeout(automationTimer);
  style.remove();
  if (globalThis[lifecycleKey] === cleanup) delete globalThis[lifecycleKey];
};
globalThis[lifecycleKey] = cleanup;
api.onUnload(cleanup);
const menu = registerColorMenu(
  {
    ...facade,
    registerTaskContextMenuEntry: (cfg) => api.registerTaskContextMenuEntry(cfg),
  },
  { ...controller, setColor: (id, color) => automation.manual(id, color) },
  document,
  () => alive,
);
// The host updates its translator before delivering this hook. Registering the
// same IDs replaces their labels; it does not duplicate actions or lose state.
api.registerHook(api.Hooks.LANGUAGE_CHANGE, () => menu.refresh());
api.registerHook(api.Hooks.PERSISTED_DATA_CHANGED, () => { controller.schedule(true); scheduleAutomation(); });
api.registerHook(api.Hooks.ANY_TASK_UPDATE, () => { controller.schedule(false); scheduleAutomation(); });
api.registerHook(api.Hooks.WORK_CONTEXT_CHANGE, () => controller.schedule(false));
// v19.2.0's ANY_TASK_UPDATE excludes restored tasks. Its ACTION hook sends
// the original action object, so only this specific restoration needs a read.
api.registerHook(api.Hooks.ACTION, ({ action }) => {
  if (RESTORE_ACTIONS.has(action?.type)) controller.schedule(false);
  // ANY_TASK_UPDATE also leaves out project moves, bulk edits and tags or
  // projects typed into a title, which all belong to the Task Shared group.
  if (action?.type?.startsWith('[Task Shared]') || OTHER_TASK_ACTIONS.has(action?.type)) scheduleAutomation();
});
api.onReady(() =>
  Promise.all([controller.refresh(), automation.refresh()]).catch(() => {
    if (alive) api.showSnack({ msg: translate('error'), type: 'ERROR' });
  }),
);
