import { setTimeout as delay } from 'node:timers/promises';
import * as vscode from 'vscode';
import { getLogger, reportError } from './log.ts';
import type {
  Configuration,
  TerminalConfig,
  TerminalWindow,
  TerminalWindowLocation,
} from './model.ts';
import {
  resolveTerminalCwd,
  type WorkspaceFolderForCwd,
} from './terminalCwd.ts';

/** How long to wait for a shell to actually spawn before giving up on it. */
const PROCESS_START_TIMEOUT = 10_000;
/** Shell integration is optional; never block restoration on it for long. */
const SHELL_INTEGRATION_TIMEOUT = 5_000;
/**
 * When a command has run this long, say so in the log. The commands behind it
 * are still waiting, which is correct but looks like a hang from the outside.
 */
const SLOW_COMMAND_WARNING_DELAY = 60_000;

interface PlannedTerminal {
  config: TerminalConfig;
  cwd: string | undefined;
}

interface PlannedWindow {
  /** Left undefined when unconfigured, so VSCode's own default still applies. */
  location: TerminalWindowLocation | undefined;
  splits: PlannedTerminal[];
}

interface CreatedTerminal {
  config: TerminalConfig;
  terminal: vscode.Terminal;
}

export default async function restoreTerminals(configuration: Configuration) {
  const log = getLogger();
  const {
    keepExistingTerminalsOpen,
    artificialDelayMilliseconds,
    terminalWindows,
  } = configuration;

  if (!terminalWindows) {
    log.debug('No terminal window configuration to restore');
    return;
  }

  const workspaceFolders = vscode.workspace.workspaceFolders?.map((folder) => ({
    name: folder.name,
    fsPath: folder.uri.fsPath,
  }));

  // Resolve every configured cwd before disposing an existing terminal. A typo
  // or missing named workspace folder must fail closed without destroying the
  // user's current terminal layout.
  const plan = planTerminals(terminalWindows, workspaceFolders);
  if (plan.length === 0) {
    log.debug('Nothing to restore');
    return;
  }

  if (!keepExistingTerminalsOpen) {
    for (const terminal of vscode.window.terminals) {
      log.trace(`Disposing terminal ${terminal.name}`);
      terminal.dispose();
    }
  }

  // Creating a terminal is a direct API call now, so no pacing is needed between
  // steps. artificialDelayMilliseconds stays as an escape hatch for anyone whose
  // setup still needs the old behaviour.
  const stepDelay = artificialDelayMilliseconds ?? 0;
  if (stepDelay > 0) await delay(stepDelay);

  const created: CreatedTerminal[] = [];
  for (const { location, splits } of plan) {
    const [first, ...remaining] = splits;

    const parentTerminal = vscode.window.createTerminal({
      ...terminalOptionsFor(first),
      // Only the first terminal of a window picks its location. The splits then
      // follow their parent, which the API supports in either area. Passing
      // undefined leaves terminal.integrated.defaultLocation in charge.
      location: terminalLocationFor(location),
    });
    parentTerminal.show();
    created.push({ config: first.config, terminal: parentTerminal });
    if (stepDelay > 0) await delay(stepDelay);

    // VSCode places a split directly beside its parent, so splitting off the
    // first terminal every time would reverse the configured order. Chaining
    // from the terminal created last keeps splitTerminals left to right.
    let previousTerminal = parentTerminal;
    for (const split of remaining) {
      const terminal = vscode.window.createTerminal({
        ...terminalOptionsFor(split),
        location: { parentTerminal: previousTerminal },
      });
      created.push({ config: split.config, terminal });
      previousTerminal = terminal;
      if (stepDelay > 0) await delay(stepDelay);
    }
  }

  // Wait for the shells to actually be up rather than guessing with a sleep.
  // Every terminal is waited on concurrently, so this costs one shell start.
  await Promise.all(
    created.map(({ terminal }) => waitForProcess(terminal, log)),
  );

  // Resolving every shell integration before running anything is what keeps the
  // terminals in configured order. Awaiting them one terminal at a time instead
  // lets whichever shell activates first run first, so a single slow shell — a
  // laggy machine, or one that never reports integration at all and waits out
  // SHELL_INTEGRATION_TIMEOUT — silently reorders the whole restore.
  const shellIntegrations = await Promise.all(
    created.map(async ({ config, terminal }) =>
      usesShellIntegration(config)
        ? waitForShellIntegration(terminal)
        : undefined,
    ),
  );

  // Dispatched in order but deliberately not awaited. Each terminal's commands
  // wait on the one before it, and a list that ends in a dev server never
  // finishes — the restore itself is done once the terminals exist. The loop
  // body runs synchronously as far as the first command of every terminal, so
  // configured order still decides what is sent first.
  for (const [index, { config, terminal }] of created.entries()) {
    void runCommands(terminal, config, shellIntegrations[index], log).catch(
      (error: unknown) => {
        reportError(`Restore Terminals could not run commands`, error);
      },
    );
  }

  log.info(`Restored ${created.length} terminals`);
}

/**
 * A split inherits its window's cwd unless it sets its own. Windows with no
 * splits are dropped here so one empty entry cannot affect the others.
 */
function planTerminals(
  terminalWindows: readonly TerminalWindow[],
  workspaceFolders: readonly WorkspaceFolderForCwd[] | undefined,
): PlannedWindow[] {
  return terminalWindows
    .map((terminalWindow) => {
      const windowCwd = resolveTerminalCwd(
        terminalWindow.cwd,
        workspaceFolders,
      );
      return {
        location: terminalWindow.location,
        splits: (terminalWindow.splitTerminals ?? []).map((config) => ({
          config,
          cwd: config.cwd
            ? resolveTerminalCwd(config.cwd, workspaceFolders)
            : windowCwd,
        })),
      };
    })
    .filter(({ splits }) => splits.length > 0);
}

function terminalLocationFor(location: TerminalWindowLocation | undefined) {
  switch (location) {
    case 'editor':
      return vscode.TerminalLocation.Editor;
    case 'panel':
      return vscode.TerminalLocation.Panel;
    default:
      return undefined;
  }
}

/**
 * Icon and colour are applied per split terminal, since every split is its own
 * createTerminal call rather than a terminal-split command.
 */
function terminalOptionsFor({
  config,
  cwd,
}: PlannedTerminal): vscode.TerminalOptions {
  return {
    name: config.name,
    cwd,
    shellPath: config.shellPath,
    shellArgs: config.shellArgs,
    env: config.env,
    iconPath: config.icon ? new vscode.ThemeIcon(config.icon) : undefined,
    // The terminal.ansi* theme keys are what VSCode recommends here; they keep
    // contrast sane across light and dark themes.
    color: config.color ? new vscode.ThemeColor(config.color) : undefined,
  };
}

/** Resolves once the shell process exists, or after a timeout. */
async function waitForProcess(
  terminal: vscode.Terminal,
  log: vscode.LogOutputChannel,
) {
  const timedOut = Symbol('timeout');
  const result = await Promise.race([
    terminal.processId,
    delay(PROCESS_START_TIMEOUT, timedOut),
  ]);
  if (result === timedOut) {
    log.warn(`Terminal ${terminal.name} did not start in time`);
  }
}

/**
 * Shell integration activates asynchronously and never arrives for some shells,
 * so this is a bounded wait that resolves to undefined rather than failing.
 */
async function waitForShellIntegration(
  terminal: vscode.Terminal,
): Promise<vscode.TerminalShellIntegration | undefined> {
  if (terminal.shellIntegration) return terminal.shellIntegration;

  return new Promise((resolve) => {
    const subscription = vscode.window.onDidChangeTerminalShellIntegration(
      (event) => {
        if (event.terminal !== terminal) return;
        subscription.dispose();
        resolve(event.shellIntegration);
      },
    );
    void delay(SHELL_INTEGRATION_TIMEOUT).then(() => {
      subscription.dispose();
      resolve(undefined);
    });
  });
}

/** Whether this terminal's commands go through executeCommand or sendText. */
function usesShellIntegration({ commands, shouldRunCommands }: TerminalConfig) {
  return Boolean(commands?.length) && shouldRunCommands !== false;
}

async function runCommands(
  terminal: vscode.Terminal,
  { commands, shouldRunCommands = true }: TerminalConfig,
  shellIntegration: vscode.TerminalShellIntegration | undefined,
  log: vscode.LogOutputChannel,
) {
  if (!commands?.length) return;

  for (const [index, command] of commands.entries()) {
    if (!shouldRunCommands || !shellIntegration) {
      // sendText only writes to the terminal's input, so the shell reads the
      // lines in order itself and there is nothing to wait for.
      //add semicolon so all commands can run properly after user presses enter
      terminal.sendText(
        command + (shouldRunCommands ? '' : ';'),
        shouldRunCommands,
      );
      continue;
    }

    // Runs the command as a real shell execution the terminal reports on,
    // instead of typing characters into the buffer and hoping. The catch is
    // that executeCommand sends ^C to interrupt whatever is still running, so
    // the previous command has to be finished before the next one goes out.
    const execution = shellIntegration.executeCommand(command);
    const remaining = commands.length - index - 1;
    if (!(await waitForExecution(execution, terminal, remaining, log))) return;
  }
}

/**
 * Resolves true once the command is done, or false if its terminal is closed
 * first. There is no timeout: a command that runs for minutes, or forever, is
 * a normal thing to configure, and the only way to cut the wait short would be
 * to interrupt it. The commands behind it wait instead of being dropped.
 */
function waitForExecution(
  execution: vscode.TerminalShellExecution,
  terminal: vscode.Terminal,
  remaining: number,
  log: vscode.LogOutputChannel,
): Promise<boolean> {
  return new Promise((resolve) => {
    const subscriptions: vscode.Disposable[] = [];
    const settle = (finished: boolean) => {
      clearTimeout(timer);
      for (const subscription of subscriptions) subscription.dispose();
      resolve(finished);
    };

    const timer = setTimeout(() => {
      if (remaining === 0) return;
      log.warn(
        `A command in terminal ${terminal.name} is still running after a minute, so its ${remaining} remaining command(s) are queued behind it: ${execution.commandLine.value}`,
      );
    }, SLOW_COMMAND_WARNING_DELAY);

    subscriptions.push(
      vscode.window.onDidEndTerminalShellExecution((event) => {
        if (event.execution === execution) settle(true);
      }),
      // A closed terminal never reports its execution ending, and there is
      // nowhere left to send the remaining commands anyway.
      vscode.window.onDidCloseTerminal((closedTerminal) => {
        if (closedTerminal === terminal) settle(false);
      }),
    );
  });
}
