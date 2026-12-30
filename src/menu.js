import { showColorDialog } from './dialog.js';

export function registerColorMenu(api, controller, doc, isAlive) {
  let dialogOpen = false;
  const apply = async (taskId, color) => {
    if (!isAlive()) return;
    try {
      await controller.setColor(taskId, color);
      if (isAlive()) api.showSnack({ msg: api.translate('saved'), type: 'SUCCESS' });
    } catch {
      if (isAlive()) api.showSnack({ msg: api.translate('error'), type: 'ERROR' });
    }
  };
  // One entry only: the app can show text in this menu but not colors, and a
  // separate line for each color makes the menu long.
  function refresh() {
    if (!isAlive()) return;
    api.registerTaskContextMenuEntry({
      id: 'task-color',
      label: api.translate('colorMenu'),
      icon: 'palette',
      showFor: ['TASK', 'SUBTASK'],
      onClick: async ({ taskId }) => {
        if (!isAlive() || dialogOpen) return;
        dialogOpen = true;
        try {
          await showColorDialog(api, controller.colors.get(taskId), (color) => apply(taskId, color), doc);
        } finally {
          dialogOpen = false;
        }
      },
    });
  }
  refresh();
  return { refresh };
}
