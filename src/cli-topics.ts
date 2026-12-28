/** @file The arguments of `issue-flow topics …`. */
import type { Flags } from "./cli-flags.js";
import {
  type TopicsRun,
  topicsConcessions,
  topicsList,
} from "./commands/topics.js";
import { topicsCreatable } from "./commands/topics-creatable.js";
import { topicsDecisions } from "./commands/topics-decisions.js";
import { topicsStart } from "./commands/topics-start.js";
import { topicsCheck } from "./commands/topics-check.js";
import { topicsSetup } from "./commands/topics-setup.js";
import { topicsRegister } from "./commands/topics-register.js";
import { loadConfig } from "./config.js";
import { type Output, UsageError } from "./output.js";
import { repoOf } from "./repo-of.js";
import { SLUG } from "./topics/parse.js";

/** The commands of `topics`. */
export const TOPICS_COMMANDS = [
  "list",
  "creatable",
  "concessions",
  "decisions",
  "check",
  "start",
  "setup",
  "register",
];

/** The number of a PR. */
const POSITIVE = /^[1-9]\d*$/u;

/** What a command does with its arguments once they fit. */
type Command = (run: TopicsRun) => Promise<number>;

/**
 * Reads what `topics check` was asked.
 * @param branches - The positionals.
 * @param flags - As parsed.
 * @param out - Where to write.
 * @returns The check to run.
 * @throws UsageError if `--pull-request` is not a number.
 */
function checkCommand(branches: string[], flags: Flags, out: Output): Command {
  const number = flags["pull-request"];

  if (number !== undefined && !POSITIVE.test(number)) {
    throw new UsageError(out.t.cli.pullRequestNumber(number));
  }

  const options = {
    committed: flags.committed ?? false,
    strict: flags.strict ?? false,
    pullRequest: number === undefined ? null : Number(number),
    branches,
  };

  return (run) => topicsCheck(options, run);
}

/**
 * Reads what `topics start` was asked. The id ends as an argument of `claude`.
 * @param rest - The positionals.
 * @param flags - As parsed.
 * @param out - Where to write.
 * @returns The start to run.
 * @throws UsageError without exactly one id, or if it is not a slug.
 */
function startCommand(rest: string[], flags: Flags, out: Output): Command {
  const [id, ...extra] = rest;

  if (id === undefined || extra.length > 0) {
    throw new UsageError(out.t.cli.topicsNeedsId("start"));
  }

  if (!SLUG.test(id)) throw new UsageError(out.t.cli.topicsBadId(id));

  return (run) => topicsStart(id, flags, run);
}

/**
 * Reads what `topics decisions` was asked. It only gives data: it asks for `--json`.
 * @param rest - The positionals.
 * @param flags - As parsed.
 * @param out - Where to write.
 * @returns The read to run.
 * @throws UsageError without exactly one id, if it is not a slug or without `--json`.
 */
function decisionsCommand(rest: string[], flags: Flags, out: Output): Command {
  const [id, ...extra] = rest;

  if (id === undefined || extra.length > 0) {
    throw new UsageError(out.t.cli.topicsNeedsId("decisions"));
  }

  if (!SLUG.test(id)) throw new UsageError(out.t.cli.topicsBadId(id));
  if (!flags.json) throw new UsageError(out.t.cli.topicsDecisionsJson);

  return (run) => topicsDecisions(id, run);
}

/**
 * Runs `topics setup`, which only needs the checkout: no config and no GitHub repo.
 * @param rest - The positionals.
 * @param flags - As parsed.
 * @param run - Where it writes and runs.
 * @param run.out - Where to write.
 * @param run.cwd - Where it runs.
 * @returns The exit code.
 * @throws UsageError with a positional; SetupError when it cannot.
 */
function setupCommand(
  rest: string[],
  flags: Flags,
  run: { out: Output; cwd: string },
): number {
  if (rest.length > 0) {
    throw new UsageError(run.out.t.cli.takesNoArguments("topics setup"));
  }

  const options = {
    dryRun: flags["dry-run"] ?? false,
    json: flags.json ?? false,
  };

  return topicsSetup(options, run);
}

/**
 * Runs `topics register`, which like `setup` only needs the checkout.
 * @param rest - The positionals.
 * @param flags - As parsed.
 * @param run - Where it writes and runs.
 * @param run.out - Where to write.
 * @param run.cwd - Where it runs.
 * @returns The exit code.
 * @throws UsageError with a positional; SetupError when it cannot.
 */
function registerCommand(
  rest: string[],
  flags: Flags,
  run: { out: Output; cwd: string },
): Promise<number> {
  if (rest.length > 0) {
    throw new UsageError(run.out.t.cli.takesNoArguments("topics register"));
  }

  const options = {
    dryRun: flags["dry-run"] ?? false,
    json: flags.json ?? false,
  };

  return topicsRegister(options, run);
}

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
        throw new UsageError(cli.topicsNeedsId("creatable"));
      }

      return (run) => topicsCreatable(first, run);
    case "concessions":
      if (first !== undefined) {
        throw new UsageError(cli.takesNoArguments("topics concessions"));
      }

      return (run) => topicsConcessions({ due: flags.due ?? false, json }, run);
    case "decisions":
      return decisionsCommand(rest, flags, out);
    case "check":
      return checkCommand(rest, flags, out);
    case "start":
      return startCommand(rest, flags, out);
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
  if (sub === "setup") {
    return Promise.resolve(setupCommand(rest, flags, run));
  }

  if (sub === "register") return registerCommand(rest, flags, run);

  const command = commandOf(sub, rest, flags, out);
  const config = loadConfig(cwd, out.t);

  return command({
    out,
    cwd,
    config,
    repo: repoOf(flags.repo, config, cwd, out.t),
  });
}
