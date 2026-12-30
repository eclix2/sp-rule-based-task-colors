import { matches } from './rules.js';

const pad = (n) => String(n).padStart(2, '0');
const dateStr = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** The app's own day, which can start later than midnight (a user setting). */
export async function readDay(api, now = Date.now()) {
  let offset = 0;
  try {
    // Hosts before getDayContext only offer the raw setting.
    if (api.getDayContext) {
      const day = await api.getDayContext();
      return { today: day.todayStr, offset: day.startOfNextDayDiffMs };
    }
    const misc = (await api.getAppState())?.globalConfig?.misc;
    const [hours, minutes = 0] = String(misc?.startOfNextDayTime ?? misc?.startOfNextDay ?? 0).split(':').map(Number);
    offset = (hours * 60 + minutes) * 60000 || 0;
  } catch { /* midnight is the app's default */ }
  return { today: dateStr(now - offset), offset };
}

/** 'overdue', 'today' or null, for an unfinished task. */
export function dueState(task, day) {
  if (task.isDone || !day) return null;
  const due = task.dueWithTime ? dateStr(task.dueWithTime - day.offset) : task.dueDay;
  if (typeof due !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return null;
  return due < day.today ? 'overdue' : due === day.today ? 'today' : null;
}

/**
 * The colors to show. Saved colors are the base. Due dates and colors copied
 * from a parent are worked out here and never saved: they change with the clock
 * or with another task, and every device can work them out for itself.
 */
export function shownColors({ tasks, colors, hand, rules, inherit, day }) {
  const shown = new Map(colors);
  const byId = new Map(tasks.map((task) => [task.id, task]));
  // `matched` covers rules that are not applied to an older task yet.
  const own = (task) => {
    const saved = colors.get(task.id);
    if (hand.has(task.id)) return { color: saved, final: true };
    const due = dueState(task, day);
    const first = rules.find((rule) => matches(rule, task, due));
    if (first?.type === 'due') return { color: first.color };
    return { color: saved || rules.find((rule) => rule.type === 'due' && matches(rule, task, due))?.color, matched: !!first };
  };
  for (const task of tasks) {
    let { color, final, matched } = own(task);
    const parent = inherit && !color && !final && !matched ? byId.get(task.parentId) : undefined;
    if (parent) color = own(parent).color;
    if (color) shown.set(task.id, color);
    else shown.delete(task.id);
  }
  return shown;
}

/** Keeps the shown colors up to date and hands them to `paint`. */
export function createView(api, loadRules, paint) {
  let state = { tasks: [], colors: new Map(), hand: new Set(), rules: [], inherit: false, day: undefined };
  let shown = new Map();
  let latest = 0;
  let ready = false;
  const draw = () => {
    // Without the saved colors, a hand-set color could briefly show as overdue.
    if (!ready) return;
    shown = shownColors(state);
    paint(shown);
  };
  return {
    get: (id) => shown.get(id),
    /** True when colors can change without any event from the app. */
    get needsClock() { return state.inherit || state.rules.some((rule) => rule.type === 'due'); },
    setColors(colors, hand) {
      ready = true;
      state = { ...state, colors, hand };
      draw();
    },
    async refresh() {
      const turn = ++latest;
      const [tasks, { rules, inherit }, day] = await Promise.all([api.getTasks(), loadRules(), readDay(api)]);
      if (turn !== latest) return;
      state = { ...state, tasks, rules, inherit, day };
      draw();
    },
    stop() { latest = -1; },
  };
}
