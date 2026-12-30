import { normalizeColor, readColor } from './colors.js';
import { cleanRules, ruleColor, signature } from './rules.js';

const RULES = 'rules/settings';
const JOURNAL = 'priority/undo';
// Before 0.5.0, priority colors had their own switch and palette here.
const OLD_PRIORITY = 'priority/settings';
const OLD_PALETTE = { 1: '#34a853', 2: '#fbbc04', 3: '#ea4335' };
function record(raw) {
  try { return JSON.parse(raw) || {}; } catch { return {}; }
}
/** Turns switched-on priority colors into rules, below the existing ones as before. */
function oldPriorityRules(raw) {
  const value = record(raw);
  if (value.enabled !== true) return [];
  return [3, 2, 1].map((p) => ({ type: 'priority', value: String(p), color: normalizeColor(value.palette?.[p]) || OLD_PALETTE[p] }));
}

export function createAutomation(api, controller) {
  let alive = true;
  let baseline;
  let lastConfig;
  const removed = new Set();
  let queue = Promise.resolve();
  let cancel = false;
  let busy = false;
  const serial = fn => {
    const result = queue.then(() => alive ? fn() : undefined);
    queue = result.catch(() => {});
    return result;
  };
  const loadRules = async () => {
    const raw = await api.loadSyncedData(RULES);
    const value = record(raw);
    const rules = cleanRules(value.rules);
    // Deleting every rule still saves an empty list. Without a readable list the
    // rules may only be unavailable, so their colors must not be cleared.
    const missing = !Array.isArray(value.rules);
    if (!(value.v >= 2)) rules.push(...oldPriorityRules(await api.loadSyncedData(OLD_PRIORITY)));
    return { since: Number(value.since) || 0, rules, missing, inherit: value.inherit === true };
  };
  // Records written by 0.3.0 for a priority have `auto` but no `source`. `sig` is
  // the task state the color was decided for, so a later change is noticed even
  // after a restart.
  async function write(task, { color, auto, source, hand }, revision = crypto.randomUUID()) {
    if (!alive) return;
    const sig = signature(task);
    await controller.setColor(task.id, color, { auto, revision, sig, ...(source === 'rule' ? { source } : {}), ...(hand === undefined ? {} : { hand }) });
    baseline?.set(task.id, sig);
  }
  const isRule = saved => saved.auto === true && saved.source === 'rule';
  const NONE = { color: null, auto: false };
  function resolve(task, cfg) {
    const color = ruleColor(cfg.rules, task);
    return color ? { color, auto: true, source: 'rule' } : undefined;
  }
  /** What to write for a task during automatic coloring; undefined means leave it. */
  function decide(task, saved, changed, isNew, cfg) {
    const target = resolve(task, cfg);
    if (isRule(saved)) return target || (cfg.missing && !changed ? undefined : NONE);
    // Priority colors left by an older version stay until the task changes.
    if (saved.auto) return target || (changed ? NONE : undefined);
    return changed || isNew ? target : undefined;
  }
  async function reconcile() {
    const cfg = await loadRules();
    const tasks = await api.getTasks();
    const previous = baseline;
    // Until a task is handled it keeps its old entry, so a failed write is
    // still seen as a change by the next event.
    baseline = previous ? new Map(previous) : new Map(tasks.map(t => [t.id, signature(t)]));
    // With nothing switched on, only changed tasks need a look, except right
    // after the settings changed: deleting the last rule clears its colors.
    const config = JSON.stringify(cfg);
    const lookAtAll = cfg.rules.length > 0 || config !== lastConfig;
    for (const task of tasks) {
      if (!alive) break;
      const sig = signature(task);
      const unseen = !!previous && !previous.has(task.id);
      const differs = !!previous && previous.get(task.id) !== sig;
      if (!lookAtAll && !differs) continue;
      const raw = await api.loadSyncedData(`task/${task.id}`);
      const saved = record(raw);
      // A task that returns (undo, archive, sync) with a color is not a change.
      const changed = saved.sig ? saved.sig !== sig : differs && !unseen;
      // The date covers tasks added while the plugin was not running. It cannot
      // be the only test, because the app backdates repeating tasks.
      const isNew = !raw && !removed.has(task.id) && (unseen || (cfg.since > 0 && task.created >= cfg.since));
      const target = decide(task, saved, changed, isNew, cfg);
      if (target) {
        const same = readColor(raw) === target.color && saved.auto === target.auto && isRule(saved) === target.auto;
        if (!same || (saved.sig && changed)) await write(task, target, same ? saved.revision : undefined);
      } else if (raw && changed) {
        // Nothing applies: keep the color, but remember this state so that
        // saving a new rule later does not recolor the task, and that a color
        // set by hand no longer outranks date rules.
        await write(task, { color: readColor(raw), auto: saved.auto === true, hand: false }, saved.revision);
      }
      baseline.set(task.id, sig);
    }
    if (alive) lastConfig = config;
    const ids = new Set(tasks.map(task => task.id));
    for (const id of baseline.keys()) if (!ids.has(id)) { baseline.delete(id); removed.add(id); }
  }
  /** Bulk coloring touches matching tasks only; undefined means nothing to do. */
  function bulkTarget(task, raw, cfg) {
    const target = resolve(task, cfg);
    return target && !(isRule(record(raw)) && readColor(raw) === target.color) ? target : undefined;
  }
  async function plan(includeDone = false) {
    const cfg = await loadRules();
    const changes = [];
    for (const task of await api.getTasks()) {
      if (!includeDone && task.isDone) continue;
      const before = await api.loadSyncedData(`task/${task.id}`);
      const target = bulkTarget(task, before, cfg);
      if (!target) continue;
      changes.push({ id: task.id, sig: signature(task), before, target, manual: !!readColor(before) && !record(before).auto });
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
            const cfg = await loadRules();
            if (!task || (!preview.includeDone && task.isDone) || signature(task) !== item.sig || raw !== item.before || bulkTarget(task, raw, cfg)?.color !== item.target.color) {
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
    loadRules,
    refresh: () => serial(reconcile),
    saveRules: (rules, inherit = false) => serial(async () => {
      // Establish the old-task baseline before the new rules apply.
      await reconcile();
      // Existing tasks are colored only by the separate bulk action, so
      // "new" means created after the rules were last saved.
      await api.persistDataSynced(JSON.stringify({ v: 2, since: Date.now(), rules: cleanRules(rules), inherit }), RULES);
      // The old switch would bring its rules back if an older version saved
      // rules, and an older version would keep rewriting priority colors.
      const old = record(await api.loadSyncedData(OLD_PRIORITY));
      if (old.enabled === true) await api.persistDataSynced(JSON.stringify({ ...old, enabled: false }), OLD_PRIORITY);
      await reconcile();
    }),
    manual: (id, color) => serial(async () => {
      const task = (await api.getTasks()).find(t => t.id === id);
      if (!task) throw new Error('TASK_NOT_FOUND');
      // Kept until the task's title, tags, project or priority change.
      await write(task, { color, auto: false, hand: true });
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
          const task = (await api.getTasks()).find(t => t.id === item.id);
          if (!task) { report.skipped++; continue; }
          const saved = record(item.before);
          await write(task, { color: readColor(item.before), auto: saved.auto === true, source: saved.source, hand: saved.hand });
          report.applied++;
        } catch { report.errors++; }
      }
      return report;
    }),
    stop() { alive = false; cancel = true; },
  };
}
