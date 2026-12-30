import { readColor, encodeColor, isHandSet, normalizeColor } from './colors.js';

export function createController(api, render, timers = globalThis) {
  const colors = new Map();
  const hand = new Set();
  const pending = new Map();
  const known = new Set();
  let alive = true;
  let refreshTimer;
  let running;
  let dirty = false;
  let fullRequested = false;
  const setHand = (id, value) => { if (value) hand.add(id); else hand.delete(id); };

  async function refresh(full = true) {
    if (!alive) return;
    fullRequested ||= full;
    dirty = true;
    if (running) return running;
    running = (async () => {
      while (alive && dirty) {
        dirty = false;
        const loadAll = fullRequested;
        fullRequested = false;
        const tasks = await api.getTasks();
        if (!alive) return;
        const ids = new Set(tasks.map((task) => task.id));
        const toLoad = [...ids].filter((id) => loadAll || !known.has(id));
        for (const id of colors.keys()) if (!ids.has(id)) colors.delete(id);
        for (const id of known) if (!ids.has(id)) { known.delete(id); hand.delete(id); }
        let cursor = 0;
        const worker = async () => {
          while (alive && cursor < toLoad.length) {
            const id = toLoad[cursor++];
            const localWrite = pending.get(id);
            const raw = await api.loadSyncedData(`task/${id}`);
            if (!alive) return;
            // A read begun before a local edit must not overwrite that edit.
            if (localWrite || pending.has(id)) continue;
            const color = readColor(raw);
            if (color) colors.set(id, color);
            else colors.delete(id);
            setHand(id, isHandSet(raw));
            known.add(id);
          }
        };
        await Promise.all(Array.from({ length: Math.min(8, toLoad.length) }, worker));
        if (alive) render(colors, hand);
      }
    })();
    try {
      await running;
    } finally {
      running = undefined;
    }
  }

  function schedule(full = true) {
    if (!alive) return;
    fullRequested ||= full;
    timers.clearTimeout(refreshTimer);
    refreshTimer = timers.setTimeout(() => {
      refresh(fullRequested).catch(() => {
        if (alive) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
      });
    }, 80);
  }

  async function setColor(id, value, metadata) {
    if (!alive) return;
    const color = value === null ? null : normalizeColor(value);
    if (value !== null && !color) throw new Error('INVALID_COLOR');
    const tasks = await api.getTasks();
    if (!alive) return;
    if (!tasks.some((task) => task.id === id)) throw new Error('TASK_NOT_FOUND');
    const previous = colors.get(id);
    const previousHand = hand.has(id);
    const raw = metadata ? JSON.stringify({ v: 1, color, ...metadata }) : encodeColor(color);
    const previousWrite = pending.get(id);
    if (previousWrite) timers.clearTimeout(previousWrite.timer);
    const write = {};
    pending.set(id, write);
    if (color) colors.set(id, color);
    else colors.delete(id);
    setHand(id, isHandSet(raw));
    render(colors, hand);
    try {
      await api.persistDataSynced(raw, `task/${id}`);
      if (!alive || pending.get(id) !== write) return;
      // The host coalesces same-key writes for one second. This is one
      // reconciliation per edit, not polling; it does not claim disk durability.
      write.timer = timers.setTimeout(() => {
        if (pending.get(id) !== write) return;
        pending.delete(id);
        schedule(true);
      }, 1200);
    } catch (error) {
      if (alive && pending.get(id) === write) {
        pending.delete(id);
        if (previous) colors.set(id, previous);
        else colors.delete(id);
        setHand(id, previousHand);
        render(colors, hand);
      }
      throw error;
    }
  }

  return {
    colors,
    refresh,
    schedule,
    setColor,
    stop() {
      alive = false;
      timers.clearTimeout(refreshTimer);
      for (const write of pending.values()) timers.clearTimeout(write.timer);
      pending.clear();
      colors.clear();
    },
  };
}
