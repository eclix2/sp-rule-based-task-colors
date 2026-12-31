import { PALETTE } from './colors.js';
import { PERIODS, PRIORITIES, RULE_TYPES } from './rules.js';
import { paintSwatch, swatchRow } from './swatches.js';

const BUTTON_STYLE = 'min-width:2.25rem;height:2.25rem;margin:2px;border:1px solid currentColor;border-radius:4px;background:transparent;color:inherit;cursor:pointer';

// The value takes all the space that is left, whether it is a text field or a
// menu. In a list narrower than 480px, NARROW is huge, so each field gets a line
// of its own; otherwise it is negative and counts as 0. Inline styles cannot
// hold a media query.
const NARROW = 'calc((480px - 100%) * 999)';
// The app pads fields by 8px, which cuts off the text at this fixed height.
const FIELD_STYLE = `box-sizing:border-box;height:2.25rem;margin:0;padding-top:0;padding-bottom:0;max-width:100%;flex-basis:${NARROW};flex-shrink:0;`;
const TYPE_STYLE = `${FIELD_STYLE}min-width:152px;flex-grow:0`;
const VALUE_STYLE = `${FIELD_STYLE}min-width:8rem;flex-grow:1`;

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

  const isTextType = (type) => type === 'contains' || type === 'starts';
  const periods = { name: 'ruleChooseWhen', items: PERIODS.map((id) => ({ id, title: t(`when_${id}`) })) };
  const pickers = {
    tag: { name: 'ruleChooseTag', items: tags },
    project: { name: 'ruleChooseProject', items: projects },
    priority: { name: 'ruleChoosePriority', items: PRIORITIES.map((id) => ({ id, title: t(`priority${id}`) })) },
    due: periods,
    deadline: periods,
  };

  function valueInput(type, value) {
    if (isTextType(type)) {
      const input = label(el('input', { type: 'text', value, placeholder: t('ruleText') }), t('ruleText'));
      input.style.cssText = VALUE_STYLE;
      return input;
    }
    const { name, items } = pickers[type];
    const choices = [{ id: '', title: t(name) }, ...items];
    // Keep a rule whose tag or project was deleted visible instead of silently changing it.
    if (value && !items.some((item) => item.id === value)) choices.push({ id: value, title: t('ruleMissing') });
    const select = label(
      el('select', {}, choices.map((item) => el('option', { value: item.id, textContent: item.title }))),
      t(name),
    );
    select.style.cssText = VALUE_STYLE;
    select.value = value;
    return select;
  }

  function addRow(rule) {
    const type = label(
      el('select', {}, RULE_TYPES.map((id) => el('option', { value: id, textContent: t(`rule_${id}`) }))),
      t('ruleType'),
    );
    type.style.cssText = TYPE_STYLE;
    type.value = rule.type;
    let value = valueInput(rule.type, rule.value);
    let chosen = rule.color;
    // The rule shows its color; clicking it opens the swatches below.
    let swatches;
    const closeSwatches = () => {
      swatches?.remove();
      swatches = undefined;
      color.setAttribute('aria-expanded', 'false');
    };
    const color = button('', t('ruleColor'), () => {
      if (swatches) { closeSwatches(); return; }
      swatches = swatchRow(doc, {
        current: chosen,
        t,
        onPick: (next) => {
          chosen = next;
          paintSwatch(color, chosen);
          closeSwatches();
          color.focus();
        },
      });
      swatches.style.flexBasis = '100%';
      row.node.append(swatches);
      color.setAttribute('aria-expanded', 'true');
    });
    color.setAttribute('aria-expanded', 'false');
    paintSwatch(color, chosen);
    const row = { read: () => ({ type: type.value, value: value.value, color: chosen }) };
    const move = (offset) => {
      const from = rows.indexOf(row);
      const to = from + offset;
      if (to < 0 || to >= rows.length) return;
      rows.splice(from, 1);
      rows.splice(to, 0, row);
      list.replaceChildren(...rows.map((item) => item.node));
    };
    let isText = isTextType(rule.type);
    type.addEventListener('change', () => {
      const nextIsText = isTextType(type.value);
      // Switching between the two text types keeps what was typed.
      const next = valueInput(type.value, isText && nextIsText ? value.value : '');
      isText = nextIsText;
      value.replaceWith(next);
      value = next;
    });
    const buttons = el('div', {}, [
      color,
      button('↑', t('ruleUp'), () => move(-1)),
      button('↓', t('ruleDown'), () => move(1)),
      button('✕', t('ruleDelete'), () => {
        rows = rows.filter((item) => item !== row);
        row.node.remove();
      }),
    ]);
    buttons.style.cssText = 'display:flex;gap:4px';
    row.node = el('div', {}, [type, value, buttons]);
    row.node.style.cssText = `display:flex;flex-wrap:wrap;gap:4px;align-items:center;margin-bottom:clamp(8px, ${NARROW}, 20px)`;
    rows.push(row);
    list.append(row.node);
  }

  rules.forEach(addRow);
  // Suggest a color that no other rule uses yet.
  const freshColor = () => {
    const used = rows.map((row) => row.read().color);
    return (PALETTE.find(([, hex]) => !used.includes(hex)) || PALETTE[rows.length % PALETTE.length])[1];
  };
  const add = button(t('ruleAdd'), t('ruleAdd'), () => addRow({ type: 'contains', value: '', color: freshColor() }));
  add.style.padding = '0 12px';
  container.replaceChildren(list, add);
  return () => rows.map((row) => row.read());
}
