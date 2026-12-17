/**
 * The part of vscode.workspace the startup decision reads. isAgentManaged
 * arrived in VSCode 1.150, so it is optional here: older versions leave it
 * undefined and keep restoring on startup as before.
 */
export interface StartupWorkspace {
  readonly isAgentManaged?: boolean;
}

export type StartupDecision =
  { restore: true } | { restore: false; reason: 'disabled' | 'agentManaged' };

/**
 * An agent-managed workspace is one the editor opened for agent sessions, not
 * one the user opened. Its folders follow the active session and change when
 * the user switches sessions, so restoring there would start the user's
 * terminal layout and dev servers in a window they never asked for, with cwd
 * values resolved against folders that may be swapped out moments later. The
 * Restore Terminals command still works there for anyone who wants it.
 */
export function decideStartupRestore(
  runOnStartup: boolean | undefined,
  workspace: StartupWorkspace,
): StartupDecision {
  if (!runOnStartup) return { restore: false, reason: 'disabled' };
  if (workspace.isAgentManaged === true) {
    return { restore: false, reason: 'agentManaged' };
  }
  return { restore: true };
}
