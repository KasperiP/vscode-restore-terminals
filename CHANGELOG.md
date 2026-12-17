# Change Log

Versions up to and including 1.1.9 are from the original [Restore Terminals](https://github.com/EthanSK/restore-terminals-vscode) by Ethan Sarif-Kattan. From 1.2.3 onwards this is the community fork.

## 1.3.2

- A new icon and Marketplace header, no functional changes: the icon is now a terminal prompt inside a restore arrow on a blue tile, redrawn to stay clear at small sizes, and the gallery header colour matches the new README banner.

## 1.3.1

- Terminals are no longer restored on startup in a workspace that VSCode manages for agent sessions, rather than one you opened yourself. Its folders follow the active agent session, so restoring there opened your layout and started your commands in a window you never asked for, with working directories that could change when you switched sessions. The Restore Terminals command still works there, and Output > Restore Terminals notes when startup was skipped. Nothing changes on VSCode versions before 1.150, which cannot tell the two kinds of workspace apart.

## 1.3.0

- Fixed: commands could run out of order, which showed up mainly on a loaded machine. Terminals each started as soon as their own shell integration activated, so one slow shell let later terminals run first. Every shell is now ready before any command is sent, and the configured order decides what runs first.
- Fixed: a slow command was killed by the next one in its list. VSCode's shell integration interrupts a running command when asked to run another, and the commands were being sent without waiting, so anything that did not finish instantly got cut off. Each command now waits for the one before it.
- A command that runs for more than a minute is noted in Output > Restore Terminals, along with how many commands are waiting behind it in that terminal. Nothing is interrupted or dropped; a long-running command such as a dev server simply holds up the rest of its own terminal's list, so list it last or give it a terminal of its own.

## 1.2.7

- Added a terminal-window `location` option. Set it to `"editor"` to open that window and its splits as editor tabs, or `"panel"` for the terminal panel. Leave it unset and VSCode's own `terminal.integrated.defaultLocation` decides, as before.
- Fixed: splits now open in the order they are listed in `splitTerminals`. Every split was previously created beside the first terminal of its window, which reversed everything after the first one.

## 1.2.6

- Documentation only, no functional changes: a banner and status badges on the README, clearer settings and timing sections, and a contributor list.

## 1.2.5

- Marketplace listing only, no functional changes: a fuller description, more search keywords, a dark gallery banner, the Q&A tab enabled, and a new icon. The settings section is now titled "Restore Terminals" instead of "Restore Terminals Config".

## 1.2.3

- First release of the community fork, published as `KasperiP.vscode-restore-terminals`. Your existing `restoreTerminals.*` settings and `.vscode/restore-terminals.json` work unchanged, but **uninstall the original extension first** — both register the same command and having both enabled will break one of them.

- **Requires VSCode 1.125.0 or newer.**
- Split terminals are now created with the supported `parentTerminal` API instead of firing the terminal-split command and polling until a new terminal appeared. Splitting and naming should be more reliable.
- Added `icon` and `color` options for terminal customization. `icon` takes a [product icon id](https://code.visualstudio.com/api/references/icons-in-labels) such as `"server-process"`; `color` takes a [theme colour id](https://code.visualstudio.com/api/references/theme-color#integrated-terminal-colors) such as `"terminal.ansiGreen"`. Both apply per split terminal, not just to the first one in a group. `icon` had been documented in the settings schema but never implemented.
- Fixed: a terminal window with no `splitTerminals` no longer stops every later window from being restored.
- Fixed: existing terminals are now closed when `keepExistingTerminalsOpen` is `false` even if no terminal is currently focused.
- Fixed: in a multi-root workspace, `.vscode/restore-terminals.json` is now read from the first workspace folder that has one, instead of the last.
- **Much faster.** Restoration used to sleep for a fixed delay after every single step. It now waits for each shell to actually start, for all terminals at once, so a typical config restores in a fraction of the time. `artificialDelayMilliseconds` is now unset by default and kept only as an escape hatch — set it to a number to get the old pacing back.
- Commands are now run through [shell integration](https://code.visualstudio.com/docs/terminal/shell-integration) when the shell supports it, which is more reliable than typing them into the terminal buffer. Falls back to the old behaviour otherwise, and `shouldRunCommands: false` still just pastes.
- Added per-split `cwd`, `env`, `shellPath` and `shellArgs`, so a single terminal window can hold splits in different directories or under different shells.
- Added a JSON schema for `.vscode/restore-terminals.json`, so that file now gets completion and validation while you edit it.
- Fixed: a `restore-terminals.json` with a syntax error now reports the error instead of silently falling back to `settings.json`. Config values with the wrong type are now reported too, naming the exact field, rather than causing an unrelated failure later.
- Fixed: errors during restoration — including the "workspace folder is not available" failure — are now shown to you. They were previously lost to an unhandled rejection, so restoration just did nothing with no explanation.
- Extension logs now go to Output > Restore Terminals instead of the extension host console.
- The extension is now bundled and has no runtime dependencies (the deprecated `text-encoding` package is gone).

## 1.1.9

- Added a terminal-window `cwd` option with named multi-root workspace-folder resolution.
- Invalid or ambiguous workspace-folder paths now fail before existing terminals are closed.

## 1.1.6

- Added ability to prevent commands running, just pastes them there, as per [this feature request](https://github.com/EthanSK/restore-terminals-vscode/issues/11#issuecomment-834582672).

## [Unreleased]

- Initial release
