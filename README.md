# Rule-Based Task Colors

> **This is a fork** of [Task Colors by Zombiehamser](https://github.com/Zombiehamser/sp-task-color-plugin). It adds automatic colors based on rules for the task title, tag, project, priority, due date or deadline. The fork's changes have automated tests but have not been verified on every platform.

Color-code tasks and subtasks in [Super Productivity](https://super-productivity.com). Pick a color from the task context menu, or color tasks automatically by title, tag, project, priority, due date or deadline.

[Download the latest release](https://github.com/eclix2/sp-rule-based-task-colors/releases/latest) · [All releases](https://github.com/eclix2/sp-rule-based-task-colors/releases) · [MIT license](LICENSE)

## Features

- Ten color swatches for tasks and rules, plus a custom color or no color for single tasks.
- Independent colors for tasks and subtasks, visible while hovering and selecting.
- Color rules for task titles, tags, projects, priorities, due dates and deadlines.
- Sliders for the opacity and saturation of all task colors.
- Optional: subtasks copy their parent's color.
- A separate bulk action for existing tasks, with preview, cancellation and recovery.
- Assignments, rules and the latest bulk recovery journal use the app's plugin sync storage.

## Screenshots

Super Productivity 19.3.1 with the original Task Colors 0.3.0. All tasks shown are demonstration data. Red, yellow and green follow task priorities; the blue parent task and purple subtask have independent manual colors.

### Light theme

![Task Colors in the light theme: priority colors and independent task and subtask colors](docs/images/task-colors-light.png)

### Dark theme

![The same tasks and colors in the dark theme](docs/images/task-colors-dark.png)

## Compatibility and upstream support

**Requires Super Productivity 19.3.1 or later. The original 0.3.0 was tested on Windows and web 19.3.1.** The reports below are also about the original 0.3.0. Later versions may need verification because rendering uses an adapter for the app's internal task-row markup. Board cards, calendar blocks and archived views are not verified.

**Mobile reports:** Android is reported working by a user; app/OS versions and full scenario coverage have not been recorded. On the App Store build 19.3.1I with iOS 26.6.2, a user confirmed installation, task color selection and opening priority-color settings. Installation initially failed with `Failed to execute 'transaction' on 'IDBDatabase': the database connection is closing`; fully closing the app, reopening it and retrying the ZIP installation worked. If you encounter this installation error, try that restart-and-retry sequence. This is a reported workaround, not a permanent fix or a full mobile test matrix.

[PR #10262: task context menu actions](https://github.com/super-productivity/super-productivity/pull/10262) was merged into Super Productivity and is included in v19.2.0. It adds the official `registerTaskContextMenuEntry` API, passes the clicked task ID and places plugin actions in the task menu. This plugin's current release requires 19.3.1 for its priority integration; 19.2.0 is not the supported version for this release.

[PR #10844: group task actions by plugin name](https://github.com/super-productivity/super-productivity/pull/10844) remains open as of November 4, 2026. It is a proposed host improvement, not a feature installed by this plugin. On the tested official app, use **Plugin actions**. Task colors themselves use a CSS adapter; the context-menu API does not provide a stable task-background styling API.

## Install or update

**Requires Super Productivity 19.3.1 or later.**

1. **Back up Super Productivity first**, using the export in its settings.
2. Download the `sp-rule-based-task-colors` ZIP file from **Assets** on the [latest release](https://github.com/eclix2/sp-rule-based-task-colors/releases/latest). The `.sha256` file next to it is an optional checksum.
3. In Super Productivity, open **Settings > Plugins** and choose the ZIP file. In newer versions, the button is under **Community > Install from file**. Turn on **Rule-Based Task Colors** if it is off.
4. Click the plugin's gear icon, add your rules and click **Save settings**. See [Color rules](#color-rules).

To set a color by hand, right-click a task or subtask and choose **More > Task color…** (or **Plugin actions > Task color…**). Then click a swatch, **✕** for no color, or **Custom color**.

To update from 0.9.3 or later, install the new ZIP over it. Your rules and colors are kept. No task titles, notes, tags or priorities are changed.

**Update every device that runs the plugin before you save rules again.** All devices share the same synced data. An older version drops the rule types and switches it does not know when it saves rules.

### Switch from the original Task Colors, or from a version before 0.9.3

This plugin has its own plugin ID, so the app treats it as a separate plugin and an update of the original cannot replace it. It cannot read the colors and rules of the other plugin.

1. Back up Super Productivity.
2. Turn off the old plugin. If both are on, both color your tasks.
3. Install this plugin, add your rules and save.
4. Click **Apply color rules to existing tasks**. Set any other colors by hand again.
5. When everything looks right, uninstall the old plugin. That deletes its saved colors and rules.

## Color rules

1. In **Settings > Plugins**, click the Rule-Based Task Colors gear icon.
2. Click **Add rule**. Choose **Title contains**, **Title starts with**, **Has tag**, **In project**, **Has priority**, **Due date** or **Deadline**, then the text, tag, project, priority or period. Click the colored square to choose a swatch.
3. Use the arrows to change the order. If several rules match, the highest one wins, so put **Today** above **This week** and **This week** above **This month**.
4. Click **Save settings**.

Turn on **Show in sidebar** to add a **Task color rules** link to the app's sidebar. After you turn it off, restart the app to remove the link.

How rules behave:

- New tasks are colored automatically. A change of title, tags, project or priority checks the rules again.
- Text rules are not case sensitive. Spaces at either end of the rule text are ignored.
- A color set or reset by hand is kept until the task's title, tags, project or priority change. A matching rule then replaces it. If nothing matches, your color stays.
- When a task stops matching, its rule color is removed. Changing or deleting a rule updates the tasks colored by rules.
- Subtasks are checked on their own title, tags, project and priority. They do not inherit the parent's tags.
- Saving rules does not color older tasks that have no automatic color. Use **Apply color rules to existing tasks** for that.
- Tasks created while the plugin was not running are colored the next time it starts, if they are newer than your last save of the rules. Older tasks that arrive with a first sync or a restored backup are left to the button. Changes made to an uncolored older task during that time are not noticed.
- A task that arrives by sync normally brings its color from the device that created it. If that device does not run this plugin, the task is colored at the next task change or restart on a device that does.

### Due dates, deadlines and subtasks

- The periods are **Overdue**, **Today**, **Tomorrow**, **This week**, **Next 7 days**, **Next week**, **This month** and **Next 30 days**. This week and this month run from today to the end of the week or month; earlier dates are overdue. The next 7 and 30 days count today as the first day. Weeks start on the first day of the week set in the app, or on Monday.
- Due date and deadline rules apply to every unfinished task at once, without the button for existing tasks. The color appears and disappears as the day changes. Due **Today** includes every task planned for today, so it colors most of the Today view.
- A task counts as overdue from the day after its due date, like in the app. A task with a time earlier today is still due **Today**. A deadline with a time is overdue as soon as that time has passed.
- **Subtasks use their parent's color when no rule matches them** is a switch below the rules. It copies the color that the parent shows, including a color set by hand or by a date rule.
- A color set by hand wins over both.
- A subtask that matches a rule never copies its parent. If it is an older subtask that is still uncolored, use the button for existing tasks.
- These colors are worked out on each device and are not saved with the task. Changes that arrive by sync show within about a minute.

## Color existing tasks

1. Open the settings and click **Apply color rules to existing tasks**. This also saves your rules, as does every button except **Cancel**.
2. Check the number of changes and of replaced manual colors. Tick **Also color completed tasks** if you want those too, then click **Apply**.

All projects and subtasks are included. Archived tasks are excluded. Changes made after the preview are skipped. Cancel through the progress notification or reopen settings to stop the remaining queue; completed writes stay applied. The result reports applied, skipped and failed items.

**Restore colors before the last bulk operation** restores only assignments whose revision still matches that operation. Colors chosen later, even the same color again, are skipped. A task that was only renamed and kept its color is restored. A new nonempty bulk operation replaces the previous recovery point after a warning. An unchanged repeat preserves it. Restored automatic colors remain subject to your rules.

## Sync, storage and limits

Colors are stored per task in synced plugin data. Set up sync in Super Productivity to exchange colors, settings and recovery data between devices. A visible tint is an optimistic UI update, not confirmation that a disk write or sync has finished. The host may coalesce rapid writes; immediate exit can lose the last update. The plugin API has no flush acknowledgement or atomic conditional write.

Finish sync before a bulk action and avoid changing the same tasks simultaneously on another device. Revision checks protect against already observed later edits; the app resolves concurrent cross-device writes. Cancellation does not roll back completed writes.

The **Color opacity** slider in the settings sets how opaque all task colors are, from 10% to 100%. It starts at 20%. A lower value is more transparent and keeps the text easier to read. **Color saturation** goes from 0% (grey) to 100% (the color as chosen) and starts at 60%. Forced-colors mode retains system colors. Disabling the plugin removes its styling and keeps assignments. Before uninstalling or clearing app data, use the app's backup feature. **Uninstalling deletes all rules and colors, on every synced device.** To keep them, turn the plugin off instead.

## For plugin developers

Another plugin on the same device can ask which color a task shows. This needs version 0.10.1 or later of this plugin.

```js
const getColor = globalThis[Symbol.for('rule-based-task-colors.lookup')];
const color = getColor?.(taskId); // 'red', 'blue', … or null
```

- The names are `red`, `orange`, `yellow`, `green`, `cyan`, `blue`, `purple`, `pink`, `black` and `white`.
- All shown colors count: set by hand, by a rule, or copied from a parent. The opacity and saturation sliders do not change the answer.
- `null` means no color, or a custom color. It is also returned for a moment after the app starts, and just after a task is created or changed.
- `color` is `undefined` if this plugin is not installed or is turned off.
- Look the function up each time. Do not store it, because the app can restart the plugin.
- It works from a plugin's `plugin.js`, not from inside an iframe.

## Build from source

Requires Node.js 22+ and npm:

```sh
npm ci
npm run check
```

This runs the unit tests and builds the plugin ZIP and its checksum in `artifacts/`. Install that ZIP, not the repository source archive. The installed plugin has no runtime dependencies.

## Support and license

[Report an issue](https://github.com/eclix2/sp-rule-based-task-colors/issues) with plugin/app versions, platform, theme and reproduction steps using sample tasks. Remove personal information from screenshots. Never include credentials, sync databases or task exports.

The [original plugin](https://github.com/Zombiehamser/sp-task-color-plugin) code and icon, and this fork, are [MIT licensed](LICENSE). Super Productivity is a separate project with its own license.
