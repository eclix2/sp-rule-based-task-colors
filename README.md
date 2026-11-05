# sp-task-color-plugin

[Русская версия](README.ru.md)

Color-code tasks and subtasks in [Super Productivity](https://super-productivity.com). Pick a color from the task context menu or automatically match task colors to their priority.

[Download the latest release](https://github.com/Zombiehamser/sp-task-color-plugin/releases/latest) · [All releases](https://github.com/Zombiehamser/sp-task-color-plugin/releases) · [MIT license](LICENSE)

## Features

- Eight preset colors, a custom color picker, reset and repeat-last-color actions.
- Independent colors for tasks and subtasks, visible while hovering and selecting.
- Optional priority colors: High red, Medium yellow, Low green. Each is editable.
- A separate bulk action for existing tasks, with preview, cancellation and recovery.
- Assignments, priority settings and the latest bulk recovery journal use the app's plugin sync storage.

## Screenshots

Super Productivity 19.3.1 with Task Colors 0.3.0. All tasks shown are demonstration data. Red, yellow and green follow task priorities; the blue parent task and purple subtask have independent manual colors.

### Light theme

![Task Colors in the light theme: priority colors and independent task and subtask colors](docs/images/task-colors-light.png)

### Dark theme

![The same tasks and colors in the dark theme](docs/images/task-colors-dark.png)

## Compatibility and upstream support

**Requires Super Productivity 19.3.1 or later. Windows and web 19.3.1 are the tested baseline.** Later versions may need verification because rendering uses an adapter for the app's internal task-row markup. Board cards, calendar blocks and archived views are not verified.

**Mobile reports:** Android is reported working by a user; app/OS versions and full scenario coverage have not been recorded. On the App Store build 19.3.1I with iOS 26.6.2, a user confirmed installation, task color selection and opening priority-color settings. Installation initially failed with `Failed to execute 'transaction' on 'IDBDatabase': the database connection is closing`; fully closing the app, reopening it and retrying the ZIP installation worked. If you encounter this installation error, try that restart-and-retry sequence. This is a reported workaround, not a permanent fix or a full mobile test matrix.

[PR #10262: task context menu actions](https://github.com/super-productivity/super-productivity/pull/10262) was merged into Super Productivity and is included in v19.2.0. It adds the official `registerTaskContextMenuEntry` API, passes the clicked task ID and places plugin actions in the task menu. This plugin's current release requires 19.3.1 for its priority integration; 19.2.0 is not the supported version for this release.

[PR #10844: group task actions by plugin name](https://github.com/super-productivity/super-productivity/pull/10844) remains open as of November 4, 2026. It is a proposed host improvement, not a feature installed by this plugin. On the tested official app, use **Plugin actions**. Task colors themselves use a CSS adapter; the context-menu API does not provide a stable task-background styling API.

## Install or update

1. Open the [Release page](https://github.com/Zombiehamser/sp-task-color-plugin/releases/latest) and download `sp-task-color-plugin-0.3.0.zip`. Compare its SHA-256 with `SHA256SUMS.txt`.
2. In Super Productivity open **Settings → Plugins**, choose the ZIP and confirm installation. Enable **Task Colors**.
3. Right-click a task or subtask, open **Plugin actions** and choose a preset, **Custom task color…**, or **Reset task color**.

Only ZIP is directly installable in Super Productivity. RAR and 7z downloads are alternative transport packages: extract them first, then install the ZIP inside. GitHub's automatic **Source code** downloads contain the project sources and are not installable plugins.

To update an existing Task Colors installation, install the new ZIP over it. The plugin ID and existing v=1 color records are preserved. No task titles, notes, tags or priorities are changed. Use the same version on both devices for consistent behavior.

## Configure priority colors

1. In **Settings → Plugins**, click the Task Colors gear icon.
2. Enable **Automatically color by priority**, adjust High/Medium/Low colors and click **Save settings**. Automation defaults to off. Enabling it preserves existing assignments; new tasks and changes of priority acquire the configured colors. Each subtask uses its own priority.
3. Reopen settings and choose **Apply priority colors to existing tasks** when you want to recolor existing tasks. Review the change count and manual-color replacements, then confirm **Apply**. Unfinished, non-archived tasks in all projects are included by default; **Include completed tasks** is optional. This action also works with automation off.

Priority always overrides manual colors while automation is on. A manual color command on a prioritized task applies the configured priority color instead. Removing priority clears only an automatically assigned color. Changing the palette updates managed tasks. Disabling automation keeps the last assignments.

Save palette changes before reopening settings for a bulk action. Changes made after preview are skipped. Cancel through the progress notification or reopen settings to stop the remaining queue; completed writes stay applied. The result reports applied, skipped and failed items.

**Restore colors before the last bulk operation** restores only assignments whose revision still matches that operation. Later assignments, even selecting the same color again, are skipped. A new nonempty bulk operation replaces the previous recovery point after a warning. An unchanged repeat preserves it. Restored automatic assignments remain subject to enabled automation.

## Sync, storage and limits

Colors are stored per task in synced plugin data. Set up sync in Super Productivity to exchange colors, settings and recovery data between devices. A visible tint is an optimistic UI update, not confirmation that a disk write or sync has finished. The host may coalesce rapid writes; immediate exit can lose the last update. The plugin API has no flush acknowledgement or atomic conditional write.

Finish sync before a bulk action and avoid changing the same tasks simultaneously on another device. Revision checks protect against already observed later edits; the app resolves concurrent cross-device writes. Cancellation does not roll back completed writes.

Colors use a 30% tint to retain theme readability. Forced-colors mode retains system colors. Disabling the plugin removes its styling and keeps assignments. Before uninstalling or clearing app data, use the app's backup feature. Do not assume uninstall removes synced assignments.

## Build from source

Requires Node.js 22+ and npm:

```sh
npm ci
npm run check
```

This runs the unit tests and builds `artifacts/sp-task-color-plugin-0.3.0.zip` and its checksum. Install that ZIP, not the repository source archive. The installed plugin has no runtime dependencies.

## Support and license

[Report an issue](https://github.com/Zombiehamser/sp-task-color-plugin/issues) with plugin/app versions, platform, theme and reproduction steps using sample tasks. Remove personal information from screenshots. Never include credentials, sync databases or task exports.

Original plugin code and icon are [MIT licensed](LICENSE). Super Productivity is a separate project with its own license.
