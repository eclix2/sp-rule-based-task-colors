import { colorCss } from './colors.js';
import { createController } from './controller.js';
import { registerColorMenu } from './menu.js';
import english from '../i18n/en.json';
import { createPriority } from './priority.js';
import { registerPrioritySettings } from './priority-dialog.js';

const api = PluginAPI;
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
const priority = createPriority(facade, controller);
let priorityTimer;
const schedulePriority = () => {
  clearTimeout(priorityTimer);
  priorityTimer = setTimeout(() => priority.refresh().catch(() => {
    if (alive) api.showSnack({ msg: translate('error'), type: 'ERROR' });
  }), 80);
};
registerPrioritySettings({ ...facade, registerConfigHandler: fn => api.registerConfigHandler(fn) }, priority, document, () => alive);
const cleanup = () => {
  alive = false;
  controller.stop();
  priority.stop();
  clearTimeout(priorityTimer);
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
  { ...controller, setColor: (id, color) => priority.manual(id, color) },
  document,
  () => alive,
);
// The host updates its translator before delivering this hook. Registering the
// same IDs replaces their labels; it does not duplicate actions or lose state.
api.registerHook(api.Hooks.LANGUAGE_CHANGE, () => menu.refresh());
api.registerHook(api.Hooks.PERSISTED_DATA_CHANGED, () => { controller.schedule(true); schedulePriority(); });
api.registerHook(api.Hooks.ANY_TASK_UPDATE, () => { controller.schedule(false); schedulePriority(); });
api.registerHook(api.Hooks.WORK_CONTEXT_CHANGE, () => controller.schedule(false));
// v19.2.0's ANY_TASK_UPDATE excludes restored tasks. Its ACTION hook sends
// the original action object, so only this specific restoration needs a read.
api.registerHook(api.Hooks.ACTION, ({ action }) => {
  if (action?.type === '[Task Shared] restoreTask') controller.schedule(false);
  // ANY_TASK_UPDATE also leaves out project moves, bulk edits and tags or
  // projects typed into a title, which all belong to this action group.
  if (action?.type?.startsWith('[Task Shared]')) schedulePriority();
});
api.onReady(() =>
  Promise.all([controller.refresh(), priority.refresh()]).catch(() => {
    if (alive) api.showSnack({ msg: translate('error'), type: 'ERROR' });
  }),
);
