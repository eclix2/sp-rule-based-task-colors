import { normalizeColor } from './colors.js';

export const RULE_TYPES = ['contains', 'starts', 'tag', 'project', 'priority', 'due', 'deadline'];
const SPECIAL_TODAY = 'TODAY';

export const PRIORITIES = ['3', '2', '1'];
// In time order, as the menus show them.
export const PERIODS = ['overdue', 'today', 'tomorrow', 'thisWeek', 'next7Days', 'nextWeek', 'thisMonth', 'next30Days'];
/** Rules that depend on the clock. They are never saved with a task. */
export const isDateRule = (rule) => rule?.type === 'due' || rule?.type === 'deadline';

// Rules without a value would match everything or nothing.
export function cleanRules(list) {
  if (!Array.isArray(list)) return [];
  return list.flatMap((rule) => {
    const value = typeof rule?.value === 'string' ? rule.value.trim() : '';
    const color = normalizeColor(rule?.color);
    return RULE_TYPES.includes(rule?.type) && value && color &&
      (rule.type !== 'priority' || PRIORITIES.includes(value)) &&
      (!isDateRule(rule) || PERIODS.includes(value))
      ? [{ type: rule.type, value, color }]
      : [];
  });
}

const text = (value) => String(value ?? '').trim().toLowerCase();

/** `dates` holds the periods of the task's due date and deadline; without it, date rules never match. */
export function matches(rule, task, dates) {
  if (isDateRule(rule)) return !!dates?.[rule.type].includes(rule.value);
  if (rule.type === 'tag') return !!task.tagIds?.includes(rule.value);
  if (rule.type === 'project') return task.projectId === rule.value;
  if (rule.type === 'priority') return typeof task.priority === 'number' && String(task.priority) === rule.value;
  const wanted = text(rule.value);
  if (!wanted) return false;
  const title = text(task.title);
  return rule.type === 'starts' ? title.startsWith(wanted) : title.includes(wanted);
}

/** The color to save for a task. Date rules are left to view.js.
 * The first matching rule wins, so the order of the list is significant.
 */
export function ruleColor(rules, task) {
  return rules.find((rule) => matches(rule, task))?.color ?? null;
}

/**
 * Fingerprint of everything that can decide a color. It is stored with each
 * color, so it is a short hash: task titles are never copied into plugin data.
 */
export function signature(task) {
  const tags = (task.tagIds || []).filter((id) => id !== SPECIAL_TODAY).sort();
  const source = JSON.stringify([
    String(task.title ?? '').trim(), tags, task.projectId ?? null, task.priority ?? null,
  ]);
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < source.length; i++) {
    const c = source.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) + i;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
