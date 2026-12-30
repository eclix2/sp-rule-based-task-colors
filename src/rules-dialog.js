import { PALETTE } from './colors.js';
import { RULE_TYPES } from './rules.js';

const COLOR_STYLE = 'width:3rem;height:2.25rem;padding:2px;border:1px solid currentColor;vertical-align:middle';
const BUTTON_STYLE = 'min-width:2.25rem;height:2.25rem;margin:2px;border:1px solid currentColor;border-radius:4px;background:transparent;color:inherit;cursor:pointer';

/**
 * Builds the editable rule list inside an open dialog. User text only ever goes
 * through DOM properties, never through HTML. Returns a function that reads
 * the rows in their current order.
 */
export function mountRules(doc, container, { rules, tags, projects, t }) {
  const el = (name, props = {}, children = []) => {
    const node = Object.assign(doc.createElement(name), props);
    node.append(...children);
    return node;
  };
  const button = (label, name, onClick) => {
    const node = el('button', { type: 'button', textContent: label, title: name });
    node.setAttribute('aria-label', name);
    node.style.cssText = BUTTON_STYLE;
    node.addEventListener('click', onClick);
    return node;
  };
  const label = (node, name) => { node.setAttribute('aria-label', name); return node; };
  let rows = [];
  const list = el('div');

  function valueInput(type, value) {
    if (type !== 'tag' && type !== 'project') {
      const input = label(el('input', { type: 'text', value, placeholder: t('ruleText') }), t('ruleText'));
      input.style.maxWidth = '100%';
      return input;
    }
    const items = type === 'tag' ? tags : projects;
    const choices = [{ id: '', title: t(type === 'tag' ? 'ruleChooseTag' : 'ruleChooseProject') }, ...items];
    // Keep a rule whose tag or project was deleted visible instead of silently changing it.
    if (value && !items.some((item) => item.id === value)) choices.push({ id: value, title: t('ruleMissing') });
    const select = label(
      el('select', {}, choices.map((item) => el('option', { value: item.id, textContent: item.title }))),
      t(type === 'tag' ? 'ruleChooseTag' : 'ruleChooseProject'),
    );
    select.style.maxWidth = '100%';
    select.value = value;
    return select;
  }

  function addRow(rule) {
    const type = label(
      el('select', {}, RULE_TYPES.map((id) => el('option', { value: id, textContent: t(`rule_${id}`) }))),
      t('ruleType'),
    );
    type.value = rule.type;
    let value = valueInput(rule.type, rule.value);
    const color = label(el('input', { type: 'color', value: rule.color }), t('ruleColor'));
    color.style.cssText = COLOR_STYLE;
    const row = { read: () => ({ type: type.value, value: value.value, color: color.value }) };
    const move = (offset) => {
      const from = rows.indexOf(row);
      const to = from + offset;
      if (to < 0 || to >= rows.length) return;
      rows.splice(from, 1);
      rows.splice(to, 0, row);
      list.replaceChildren(...rows.map((item) => item.node));
    };
    let isText = rule.type === 'contains' || rule.type === 'starts';
    type.addEventListener('change', () => {
      const nextIsText = type.value === 'contains' || type.value === 'starts';
      // Switching between the two text types keeps what was typed.
      const next = valueInput(type.value, isText && nextIsText ? value.value : '');
      isText = nextIsText;
      value.replaceWith(next);
      value = next;
    });
    row.node = el('div', {}, [
      type, value, color,
      button('↑', t('ruleUp'), () => move(-1)),
      button('↓', t('ruleDown'), () => move(1)),
      button('✕', t('ruleDelete'), () => {
        rows = rows.filter((item) => item !== row);
        row.node.remove();
      }),
    ]);
    row.node.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:8px';
    rows.push(row);
    list.append(row.node);
  }

  rules.forEach(addRow);
  const add = button(t('ruleAdd'), t('ruleAdd'), () => addRow({ type: 'contains', value: '', color: PALETTE[rows.length % PALETTE.length][1] }));
  add.style.padding = '0 12px';
  container.replaceChildren(list, add);
  return () => rows.map((row) => row.read());
}
