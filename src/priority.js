import { normalizeColor, readColor } from './colors.js';

export const DEFAULT_SETTINGS = { enabled: false, palette: { 1: '#34a853', 2: '#fbbc04', 3: '#ea4335' } };
const SETTINGS = 'priority/settings';
const JOURNAL = 'priority/undo';
export function priorityOf(task) {
  return task.priority == null ? null : [1, 2, 3].includes(task.priority) ? task.priority : undefined;
}
function record(raw) {
  try { return JSON.parse(raw) || {}; } catch { return {}; }
}
function settings(raw) {
  const value = record(raw);
  return { enabled: value.enabled === true, palette: Object.fromEntries([1, 2, 3].map(p => [p, normalizeColor(value.palette?.[p]) || DEFAULT_SETTINGS.palette[p]])) };
}

export function createPriority(api, controller) {
  let alive = true;
  let baseline;
  let queue = Promise.resolve();
  let cancel = false;
  let busy = false;
  const serial = fn => {
    const result = queue.then(() => alive ? fn() : undefined);
    queue = result.catch(() => {});
    return result;
  };
  const loadSettings = async () => settings(await api.loadSyncedData(SETTINGS));
  async function write(id, color, automatic, revision = crypto.randomUUID()) {
    if (!alive) return;
    await controller.setColor(id, color, { auto: automatic, revision });
  }
  async function reconcile() {
    const cfg = await loadSettings();
    const tasks = await api.getTasks();
    const previous = baseline;
    if (!cfg.enabled || !previous) {
      baseline = new Map(tasks.map(t => [t.id, priorityOf(t)]));
      if (!cfg.enabled) return;
    } else baseline = new Map(previous);
    for (const task of tasks) {
      if (!alive) break;
      const p = priorityOf(task);
      if (p === undefined) { baseline.set(task.id, p); continue; }
      const raw = await api.loadSyncedData(`task/${task.id}`);
      const saved = record(raw);
      const changed = previous && (!previous.has(task.id) || previous.get(task.id) !== p);
      if (!saved.auto && !changed) { baseline.set(task.id, p); continue; }
      if (p === null && !saved.auto) { baseline.set(task.id, p); continue; }
      const color = p === null ? null : cfg.palette[p];
      if (readColor(raw) === color && saved.auto === (p !== null)) { baseline.set(task.id, p); continue; }
      try {
        await write(task.id, color, p !== null);
        baseline.set(task.id, p);
      } catch (error) {
        // Keep a failed priority transition eligible for the next event/retry.
        if (previous?.has(task.id)) baseline.set(task.id, previous.get(task.id));
        else baseline.delete(task.id);
        throw error;
      }
    }
    const ids = new Set(tasks.map(task => task.id));
    for (const id of baseline.keys()) if (!ids.has(id)) baseline.delete(id);
  }
  async function plan(includeDone = false) {
    const cfg = await loadSettings();
    const changes = [];
    for (const task of await api.getTasks()) {
      const p = priorityOf(task);
      if ((!includeDone && task.isDone) || p === undefined) continue;
      const before = await api.loadSyncedData(`task/${task.id}`);
      const saved = record(before);
      if (p === null && !saved.auto) continue;
      const color = p === null ? null : cfg.palette[p];
      if (readColor(before) === color && saved.auto === (p !== null)) continue;
      changes.push({ id: task.id, priority: p, before, color, auto: p !== null, manual: !!readColor(before) && !saved.auto });
    }
    return { includeDone, changes };
  }
  async function bulk(preview) {
    if (busy) throw new Error('BUSY');
    busy = true;
    cancel = false;
    return serial(async () => {
      const report = { applied: 0, skipped: 0, errors: 0, cancelled: false };
      const journal = { v: 1, entries: [] };
      try {
        if (!preview.changes.length) return report;
        // Save each backup before its corresponding write. Never erase an older
        // recovery point until the caller explicitly confirms a new operation.
        await api.persistDataSynced(JSON.stringify(journal), JOURNAL);
        for (const item of preview.changes) {
          if (cancel || !alive) { report.cancelled = true; break; }
          try {
            const task = (await api.getTasks()).find(t => t.id === item.id);
            const raw = await api.loadSyncedData(`task/${item.id}`);
            const cfg = await loadSettings();
            if (!task || (!preview.includeDone && task.isDone) || priorityOf(task) !== item.priority || raw !== item.before || (item.priority !== null && cfg.palette[item.priority] !== item.color)) {
              report.skipped++; continue;
            }
            const revision = crypto.randomUUID();
            journal.entries.push({ id: item.id, before: item.before, revision });
            await api.persistDataSynced(JSON.stringify(journal), JOURNAL);
            const latest = (await api.getTasks()).find(t => t.id === item.id);
            if (cancel || !alive) { report.cancelled = true; break; }
            if (!latest || priorityOf(latest) !== item.priority || (!preview.includeDone && latest.isDone) || await api.loadSyncedData(`task/${item.id}`) !== item.before) {
              report.skipped++; continue;
            }
            await write(item.id, item.color, item.auto, revision);
            report.applied++;
          } catch { report.errors++; }
        }
        return report;
      } finally { busy = false; }
    });
  }
  return {
    loadSettings,
    refresh: () => serial(reconcile),
    saveSettings: cfg => serial(async () => {
      // Establish the old-task baseline before enabling the feature.
      await reconcile();
      const clean = settings(JSON.stringify(cfg));
      await api.persistDataSynced(JSON.stringify(clean), SETTINGS);
      await reconcile();
    }),
    manual: (id, color) => serial(async () => {
      const cfg = await loadSettings();
      const task = (await api.getTasks()).find(t => t.id === id);
      if (!task) throw new Error('TASK_NOT_FOUND');
      const p = priorityOf(task);
      if (cfg.enabled && p != null) {
        await write(id, cfg.palette[p], true);
        api.showSnack({ msg: api.translate('priorityControls'), type: 'INFO' });
        return;
      }
      await write(id, color, false);
    }),
    plan: includeDone => serial(() => plan(includeDone)),
    bulk,
    cancel() { cancel = true; },
    get busy() { return busy; },
    undo: () => serial(async () => {
      const journal = record(await api.loadSyncedData(JOURNAL));
      const report = { applied: 0, skipped: 0, errors: 0 };
      for (const item of journal.entries || []) {
        try {
          const raw = await api.loadSyncedData(`task/${item.id}`);
          if (record(raw).revision !== item.revision) { report.skipped++; continue; }
          const saved = record(item.before);
          await write(item.id, readColor(item.before), saved.auto === true);
          report.applied++;
        } catch { report.errors++; }
      }
      return report;
    }),
    stop() { alive = false; cancel = true; },
  };
}
