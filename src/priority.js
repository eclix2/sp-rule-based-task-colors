import { normalizeColor, readColor } from './colors.js';
import { cleanRules, ruleColor, signature } from './rules.js';

export const DEFAULT_SETTINGS = { enabled: false, palette: { 1: '#34a853', 2: '#fbbc04', 3: '#ea4335' } };
const SETTINGS = 'priority/settings';
const JOURNAL = 'priority/undo';
const RULES = 'rules/settings';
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
  let lastConfig;
  let queue = Promise.resolve();
  let cancel = false;
  let busy = false;
  const serial = fn => {
    const result = queue.then(() => alive ? fn() : undefined);
    queue = result.catch(() => {});
    return result;
  };
  const loadSettings = async () => settings(await api.loadSyncedData(SETTINGS));
  const loadRules = async () => {
    const value = record(await api.loadSyncedData(RULES));
    return { since: Number(value.since) || 0, rules: cleanRules(value.rules) };
  };
  const loadConfig = async () => ({ ...await loadSettings(), ...await loadRules() });
  // `source` separates rule colors from priority colors. Records written by
  // 0.3.0 have no source and are always priority colors. `sig` is the task state
  // the color was decided for, so a later change is noticed even after a restart.
  async function write(task, { color, auto, source }, revision = crypto.randomUUID()) {
    if (!alive) return;
    const sig = signature(task);
    await controller.setColor(task.id, color, { auto, revision, sig, ...(source === 'rule' ? { source } : {}) });
    baseline?.set(task.id, sig);
  }
  const isRule = saved => saved.auto === true && saved.source === 'rule';
  const NONE = { color: null, auto: false };
  /** The automatic color a task should have; undefined means none applies. */
  function resolve(task, cfg, usePriority = cfg.enabled) {
    const color = ruleColor(cfg.rules, task);
    if (color) return { color, auto: true, source: 'rule' };
    const p = priorityOf(task);
    return usePriority && p ? { color: cfg.palette[p], auto: true } : undefined;
  }
  /** What to write for a task during automatic coloring; undefined means leave it. */
  function decide(task, saved, changed, isNew, cfg) {
    const target = resolve(task, cfg);
    if (isRule(saved)) return target || NONE;
    if (saved.auto) {
      // Disabling priority colors freezes them until the task itself changes.
      if (!cfg.enabled) return changed ? target : undefined;
      if (target) return target;
      return priorityOf(task) === null ? NONE : undefined;
    }
    if (changed) return target;
    return isNew && target?.source === 'rule' ? target : undefined;
  }
  async function reconcile() {
    const cfg = await loadConfig();
    const tasks = await api.getTasks();
    const previous = baseline;
    // Until a task is handled it keeps its old entry, so a failed write is
    // still seen as a change by the next event.
    baseline = previous ? new Map(previous) : new Map(tasks.map(t => [t.id, signature(t)]));
    // With nothing switched on, only changed tasks need a look, except right
    // after the settings changed: deleting the last rule clears its colors.
    const config = JSON.stringify(cfg);
    const lookAtAll = cfg.enabled || cfg.rules.length > 0 || config !== lastConfig;
    for (const task of tasks) {
      if (!alive) break;
      const sig = signature(task);
      const differs = !!previous && previous.get(task.id) !== sig;
      if (!lookAtAll && !differs) continue;
      const raw = await api.loadSyncedData(`task/${task.id}`);
      const saved = record(raw);
      const changed = saved.sig ? saved.sig !== sig : differs;
      // Covers tasks added while the plugin was not running.
      const isNew = !raw && cfg.since > 0 && task.created > cfg.since;
      const target = decide(task, saved, changed, isNew, cfg);
      if (target) {
        const same = readColor(raw) === target.color && saved.auto === target.auto && isRule(saved) === (target.source === 'rule');
        if (!same || (saved.sig && changed)) await write(task, target, same ? saved.revision : undefined);
      } else if (saved.sig && changed) {
        // Nothing applies: keep the color, but remember this state so that
        // saving a new rule later does not recolor the task.
        await write(task, { color: readColor(raw), auto: saved.auto === true }, saved.revision);
      }
      baseline.set(task.id, sig);
    }
    if (alive) lastConfig = config;
    const ids = new Set(tasks.map(task => task.id));
    for (const id of baseline.keys()) if (!ids.has(id)) baseline.delete(id);
  }
  /** Bulk target: rules color only matching tasks; priority never replaces a rule color. */
  function bulkTarget(task, raw, cfg, kind) {
    const saved = record(raw);
    const target = resolve(task, cfg, kind === 'priority');
    if (kind === 'rules') {
      if (!target || (isRule(saved) && readColor(raw) === target.color)) return undefined;
      return target;
    }
    if (target?.source === 'rule' || isRule(saved) || priorityOf(task) === undefined) return undefined;
    if (!target) return saved.auto ? NONE : undefined;
    return saved.auto && readColor(raw) === target.color ? undefined : target;
  }
  async function plan(includeDone = false, kind = 'priority') {
    const cfg = await loadConfig();
    const changes = [];
    for (const task of await api.getTasks()) {
      if (!includeDone && task.isDone) continue;
      const before = await api.loadSyncedData(`task/${task.id}`);
      const target = bulkTarget(task, before, cfg, kind);
      if (!target) continue;
      changes.push({ id: task.id, sig: signature(task), before, target, manual: !!readColor(before) && !record(before).auto });
    }
    return { includeDone, kind, changes };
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
            const cfg = await loadConfig();
            if (!task || (!preview.includeDone && task.isDone) || signature(task) !== item.sig || raw !== item.before || bulkTarget(task, raw, cfg, preview.kind)?.color !== item.target.color) {
              report.skipped++; continue;
            }
            const revision = crypto.randomUUID();
            journal.entries.push({ id: item.id, before: item.before, revision });
            await api.persistDataSynced(JSON.stringify(journal), JOURNAL);
            const latest = (await api.getTasks()).find(t => t.id === item.id);
            if (cancel || !alive) { report.cancelled = true; break; }
            if (!latest || signature(latest) !== item.sig || (!preview.includeDone && latest.isDone) || await api.loadSyncedData(`task/${item.id}`) !== item.before) {
              report.skipped++; continue;
            }
            await write(latest, item.target, revision);
            report.applied++;
          } catch { report.errors++; }
        }
        return report;
      } finally { busy = false; }
    });
  }
  return {
    loadSettings,
    loadRules,
    refresh: () => serial(reconcile),
    // Omitting rules keeps the saved ones.
    saveSettings: (cfg, rules) => serial(async () => {
      // Establish the old-task baseline before enabling the feature.
      await reconcile();
      const clean = settings(JSON.stringify(cfg));
      await api.persistDataSynced(JSON.stringify(clean), SETTINGS);
      if (rules) {
        // Existing tasks are colored only by the separate bulk action, so
        // "new" means created after the rules were last saved.
        await api.persistDataSynced(JSON.stringify({ v: 1, since: Date.now(), rules: cleanRules(rules) }), RULES);
      }
      await reconcile();
    }),
    manual: (id, color) => serial(async () => {
      const task = (await api.getTasks()).find(t => t.id === id);
      if (!task) throw new Error('TASK_NOT_FOUND');
      // Kept until the task's title, tags, project or priority change.
      await write(task, { color, auto: false });
    }),
    plan: (includeDone, kind) => serial(() => plan(includeDone, kind)),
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
          const task = (await api.getTasks()).find(t => t.id === item.id);
          if (!task) { report.skipped++; continue; }
          const saved = record(item.before);
          await write(task, { color: readColor(item.before), auto: saved.auto === true, source: saved.source });
          report.applied++;
        } catch { report.errors++; }
      }
      return report;
    }),
    stop() { alive = false; cancel = true; },
  };
}
