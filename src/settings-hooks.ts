/**
 * @file The Claude Code hooks `apply` registers in `.claude/settings.json`: `SessionStart`
 * (`issue-flow session`) and `WorktreeCreate` and `WorktreeRemove` (`issue-flow hook …`), each
 * pinned to this package's version. They are found again by their command, so running
 * `apply` twice changes nothing, and a new version only moves the version. The `SessionStart`
 * command names `agent-cloud-kit session`, which `issue-flow session` runs in the cloud: that
 * way `agent-cloud-kit init` sees it and does not add its own, and a hook of `agent-cloud-kit`
 * already there is dropped, so it does not run twice.
 */
import { toolCommandText, type Runner } from "@ramon-sg/runner";
import { isObject } from "./config-base.js";
import type { Messages } from "./messages/index.js";
import { PACKAGE, SETTINGS_FILE, SetupError } from "./setup-files.js";

/** Seconds each hook may take: the setup steps can install dependencies. */
const HOOK_TIMEOUT_SECONDS = 600;

/** What `agent-cloud-kit init` looks for in a `SessionStart` command. */
const CLOUD_MARKER = "agent-cloud-kit session";

/** The subcommand of each hook, and what follows it. */
const HOOK_COMMANDS: Record<string, { sub: string; note: string }> = {
  SessionStart: {
    sub: "session",
    note: ` # runs ${CLOUD_MARKER} in the cloud`,
  },
  WorktreeCreate: { sub: "hook worktree-create", note: "" },
  WorktreeRemove: { sub: "hook worktree-remove", note: "" },
};

/** The hook events `apply` registers. */
export const HOOK_EVENTS = Object.keys(HOOK_COMMANDS);

/**
 * The command of one of the hooks, at a version.
 * @param event - The hook event.
 * @param runner - The repo's runner (`bun x --bun` or `npx --yes`).
 * @param version - This package's version.
 * @returns The command.
 * @example hookCommand("WorktreeCreate", "bun", "0.1.0") // "bun x --bun @ramon-sg/issue-flow@0.1.0 hook worktree-create"
 */
export function hookCommand(
  event: string,
  runner: Runner,
  version: string,
): string {
  const hook = HOOK_COMMANDS[event];
  if (hook === undefined) throw new SetupError(`unknown hook event ${event}.`);

  return (
    toolCommandText(runner, PACKAGE, version, hook.sub.split(" ")) + hook.note
  );
}

/** A hook of a settings entry, as Claude Code keeps it. */
type Hook = { command?: unknown } & Record<string, unknown>;

/**
 * The version of our hook in a command, or null if the command is not ours for that event.
 * It looks only at the package and the subcommand, not at the runner in front, so the
 * `bunx --bun …` hooks that versions before 0.6.1 wrote are ours too and get rewritten.
 * @param command - The command.
 * @param event - The event.
 * @returns The version.
 */
function ourVersion(command: unknown, event: string): string | null {
  const sub = HOOK_COMMANDS[event]?.sub;
  if (typeof command !== "string" || sub === undefined) return null;
  const match = new RegExp(
    `${PACKAGE.replace("/", "\\/")}@(\\S+) ${sub}(?:\\s|$)`,
  ).exec(command);

  return match?.[1] ?? null;
}

/**
 * The entries of an event in the settings, checked.
 * @param hooks - The `hooks` object.
 * @param event - The event.
 * @param t - The messages.
 * @returns Its entries (a new array if there were none).
 * @throws SetupError if they are not a list of objects.
 */
function entriesOf(
  hooks: Record<string, unknown>,
  event: string,
  t: Messages,
): Array<Record<string, unknown>> {
  const entries = hooks[event] ?? [];
  if (!Array.isArray(entries) || !entries.every(isObject)) {
    throw new SetupError(t.setup.hooksNotList(SETTINGS_FILE, event));
  }

  return entries;
}

/**
 * The hooks of an entry.
 * @param entry - The entry.
 * @returns Its hooks, or an empty list.
 */
function hooksOf(entry: Record<string, unknown>): Hook[] {
  return Array.isArray(entry.hooks) ? entry.hooks.filter(isObject) : [];
}

/**
 * Registers our hooks at a version: moves the version of the ones already there and adds
 * the missing ones. In `SessionStart` it drops an `agent-cloud-kit session` hook that is not
 * ours.
 * @param settings - The settings, or null if there is no file.
 * @param runner - The repo's runner: a hook of ours with another runner is rewritten.
 * @param version - This package's version.
 * @param t - The messages, for the changes and the errors.
 * @returns The new settings and what changed, one line each.
 * @throws SetupError if `hooks` or an event of it is not what Claude Code expects.
 * @example registerHooks(null, "bun", "0.1.0", t).changes // ["added the SessionStart hook", …]
 */
export function registerHooks(
  settings: Record<string, unknown> | null,
  runner: Runner,
  version: string,
  t: Messages,
): { settings: Record<string, unknown>; changes: string[] } {
  const next = { ...settings };
  const hooks = next.hooks ?? {};
  if (!isObject(hooks)) {
    throw new SetupError(t.setup.hooksNotObject(SETTINGS_FILE));
  }

  next.hooks = { ...hooks };
  const changes: string[] = [];
  for (const event of HOOK_EVENTS) {
    const entries = entriesOf(hooks, event, t);
    const command = hookCommand(event, runner, version);
    let found = false;
    const kept = entries
      .map((entry) => {
        const inner = hooksOf(entry).flatMap((hook): Hook[] => {
          const current = ourVersion(hook.command, event);
          if (current !== null) {
            found = true;
            if (hook.command === command) return [hook];
            changes.push(
              current === version
                ? t.setup.rewroteHook(event, runner)
                : t.setup.movedHook(event, current, version),
            );

            return [{ ...hook, command }];
          }

          if (
            event === "SessionStart" &&
            typeof hook.command === "string" &&
            hook.command.includes(CLOUD_MARKER)
          ) {
            changes.push(t.setup.droppedCloud(CLOUD_MARKER));

            return [];
          }

          return [hook];
        });

        return Array.isArray(entry.hooks) ? { ...entry, hooks: inner } : entry;
      })
      .filter((entry) => !Array.isArray(entry.hooks) || entry.hooks.length > 0);

    if (!found) {
      kept.push({
        hooks: [{ type: "command", command, timeout: HOOK_TIMEOUT_SECONDS }],
      });
      changes.push(t.setup.addedHook(event));
    }

    (next.hooks as Record<string, unknown>)[event] = kept;
  }

  return { settings: next, changes };
}

/**
 * The version of each of our hooks in the settings.
 * @param settings - The settings, or null.
 * @returns Event to version, or null if the hook is missing.
 * @example hookVersions(settings).SessionStart // "0.1.0"
 */
export function hookVersions(
  settings: Record<string, unknown> | null,
): Record<string, string | null> {
  const hooks = isObject(settings?.hooks) ? settings.hooks : {};
  const versions: Record<string, string | null> = {};
  for (const event of HOOK_EVENTS) {
    const entries = Array.isArray(hooks[event])
      ? (hooks[event] as unknown[]).filter(isObject)
      : [];

    const commands = entries.flatMap((entry) =>
      hooksOf(entry).map((hook) => hook.command),
    );

    versions[event] =
      commands
        .map((command) => ourVersion(command, event))
        .find((found) => found !== null) ?? null;
  }

  return versions;
}

/**
 * The commands of our hooks in the settings, whatever their version or runner.
 * @param settings - The settings, or null.
 * @returns The commands.
 * @example ourHookCommands(settings) // ["bun x --bun @ramon-sg/issue-flow@0.1.0 hook worktree-create", …]
 */
export function ourHookCommands(
  settings: Record<string, unknown> | null,
): string[] {
  const hooks = isObject(settings?.hooks) ? settings.hooks : {};

  return HOOK_EVENTS.flatMap((event) => {
    const entries = Array.isArray(hooks[event])
      ? (hooks[event] as unknown[]).filter(isObject)
      : [];

    return entries
      .flatMap((entry) => hooksOf(entry).map((hook) => hook.command))
      .filter(
        (command): command is string => ourVersion(command, event) !== null,
      );
  });
}
