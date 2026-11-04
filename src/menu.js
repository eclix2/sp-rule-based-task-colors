import { PALETTE } from './colors.js';
import { showCustomColorDialog } from './dialog.js';

export function registerColorMenu(api, controller, doc, isAlive) {
  let dialogOpen = false;
  let lastColor;
  const apply = async (taskId, color) => {
    if (!isAlive()) return;
    try {
      await controller.setColor(taskId, color);
      if (isAlive() && color) {
        lastColor = color;
        registerLastColor();
      }
      if (isAlive()) api.showSnack({ msg: api.translate('saved'), type: 'SUCCESS' });
    } catch {
      if (isAlive()) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
    }
  };
  const register = (id, label, onClick, icon = 'palette') =>
    api.registerTaskContextMenuEntry({
      id,
      label,
      icon,
      showFor: ['TASK', 'SUBTASK'],
      onClick,
    });
  function registerLastColor() {
    if (!lastColor) return;
    register(
      'task-color-last',
      `${api.translate('lastColor')} (${lastColor})`,
      ({ taskId }) => apply(taskId, lastColor),
      'replay',
    );
  }

  function refresh() {
    if (!isAlive()) return;
    for (const [name, color] of PALETTE) {
      register(
        `task-color-${name}`,
        `${api.translate('menuPrefix')}: ${api.translate(name)}`,
        ({ taskId }) => apply(taskId, color),
      );
    }
    register(
      'task-color-reset',
      api.translate('resetMenu'),
      ({ taskId }) => apply(taskId, null),
      'format_color_reset',
    );
    register('task-color-custom', api.translate('customMenu'), async ({ taskId }) => {
      if (!isAlive() || dialogOpen) return;
      dialogOpen = true;
      try {
        await showCustomColorDialog(
          api,
          controller.colors.get(taskId) || PALETTE[0][1],
          (color) => apply(taskId, color),
          doc,
        );
      } finally {
        dialogOpen = false;
      }
    });
    registerLastColor();
  }
  refresh();
  return { refresh };
}
