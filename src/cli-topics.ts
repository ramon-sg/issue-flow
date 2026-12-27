/** @file The arguments of `issue-flow topics …`. */
import type { Flags } from "./cli-flags.js";
import {
  type TopicsRun,
  topicsConcessions,
  topicsCreatable,
  topicsList,
} from "./commands/topics.js";
import { loadConfig } from "./config.js";
import { type Output, UsageError } from "./output.js";
import { repoOf } from "./repo-of.js";

/** The commands of `topics`. */
export const TOPICS_COMMANDS = [
  "list",
  "creatable",
  "concessions",
  "check",
  "start",
];

/** What a command does with its arguments once they fit. */
type Command = (run: TopicsRun) => Promise<number>;

/**
 * Checks the arguments of a command.
 * @param sub - The word after `topics`.
 * @param rest - The positionals after it.
 * @param flags - The flags, already checked to be the command's.
 * @param out - Where to write.
 * @returns What to run.
 * @throws UsageError if they do not fit.
 */
function commandOf(
  sub: string | undefined,
  rest: string[],
  flags: Flags,
  out: Output,
): Command {
  const { cli } = out.t;
  const [first, ...extra] = rest;
  const json = flags.json ?? false;

  switch (sub) {
    case "list":
      if (extra.length > 0) throw new UsageError(cli.topicsListArguments);

      return (run) => topicsList(first ?? null, json, run);
    case "creatable":
      if (first === undefined || extra.length > 0) {
        throw new UsageError(cli.topicsNeedsId);
      }

      return (run) => topicsCreatable(first, run);
    case "concessions":
      if (first !== undefined) {
        throw new UsageError(cli.takesNoArguments("topics concessions"));
      }

      return (run) => topicsConcessions({ due: flags.due ?? false, json }, run);
    case "check":
    case "start":
      throw new UsageError(cli.topicsNotYet(sub));
    default:
      throw new UsageError(cli.groupExpects("topics", TOPICS_COMMANDS));
  }
}

/**
 * Runs `issue-flow topics …`.
 * @param sub - The word after `topics`.
 * @param rest - The positionals after it.
 * @param flags - As parsed, already checked to be the command's.
 * @param run - Where it writes and runs.
 * @param run.out - Where to write.
 * @param run.cwd - Where it runs.
 * @returns The exit code.
 * @throws UsageError, ConfigError, GitReadError or GitHubError.
 * @example await runTopics("list", [], {}, { out, cwd })
 */
export function runTopics(
  sub: string | undefined,
  rest: string[],
  flags: Flags,
  run: { out: Output; cwd: string },
): Promise<number> {
  const { out, cwd } = run;
  const command = commandOf(sub, rest, flags, out);
  const config = loadConfig(cwd, out.t);

  return command({
    out,
    cwd,
    config,
    repo: repoOf(flags.repo, config, cwd, out.t),
  });
}
