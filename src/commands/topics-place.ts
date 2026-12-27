/**
 * @file Where a topic is worked: the main repo or, with `Repo`, another one and its checkout
 * in this computer. `topics start` does the same in both; only what a place says differs.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveRunner, type Runner } from "@ramon-sg/runner";
import { checkoutOf, originOf } from "../board-config.js";
import type { Flags } from "../cli-flags.js";
import { CONFIG_PATH, ConfigError } from "../config-base.js";
import { type FlowConfig, loadConfig } from "../config.js";
import { locateRepo } from "../git.js";
import { type Launch, launchOf } from "../launch-as.js";
import { AUTO_MODE_FILE, inPath } from "../launch.js";
import type { Messages } from "../messages/index.js";
import { isNewer } from "../package-edits.js";
import { applyCommand, readRunnerFile } from "../runner-file.js";
import { ownVersions, PACKAGE, SetupError } from "../setup-files.js";
import { flowCommand, StartError } from "../start-state.js";
import { hasLabel, hasTopicsFolder, issuesOfMain } from "../topics/github.js";
import type { Topic } from "../topics/parse.js";
import { TOPIC_LABEL, type TopicIssue } from "../topics/status.js";
import { issueName, mainObstacle, otherRepoOf } from "./topics-creatable.js";
import type { TopicsRun } from "./topics.js";

/** The skill Claude creates the issue with, where it is installed. */
const SKILL = ".agents/skills/topics/SKILL.md";

/** How that skill is called for a topic of another main repo, as its own text writes it. */
const SKILL_FORM = "/topics <owner>/<repo>:<id> --create <";

/** The first issue-flow whose skill has that form. */
const FIRST_FLOW = "0.9.0";

/** Where agent-kitchen keeps what a repo uses of it. */
const KITCHEN = ".agents/kitchen.json";

/** What `topics start` was asked; the ways to go on repeat it. */
export type Asked = Pick<Flags, "free" | "repo" | "lang">;

/** Where a topic is worked. */
export interface Place {
  /** Its repo, as `owner/repo`. */
  repo: string;
  /** The main repo if it is another one, or null. */
  mainRepo: string | null;
  /** Where the start runs. */
  cwd: string;
  mainRoot: string;
  commonDir: string;
  /** The config of that repo. */
  config: FlowConfig;
  /** How to repeat the start of an issue of this place. */
  launchedAs: Launch;
}

/** A topic to start: which, where, what was asked and from where. */
export interface Job {
  topic: Topic;
  place: Place;
  asked: Asked;
  run: TopicsRun;
}

/**
 * Names an issue of a place.
 * @param place - Where it is worked.
 * @param number - The number of the issue.
 * @returns `#12`, with its repo in front if it is not the main one.
 * @example nameIn(place, 12) // "acme/api#12"
 */
export function nameIn(place: Place, number: number): string {
  return issueName(number, place.mainRepo === null ? null : place.repo);
}

/**
 * Keeps, of the issues of a place, those that can be of the topics of the main repo.
 * @param place - Where they were read.
 * @param issues - Those with the label of the topics.
 * @returns Them, with their line as the main repo writes it.
 * @example openIssuesOf("connect-mac", ownIssues(place, issues))
 */
export function ownIssues(place: Place, issues: TopicIssue[]): TopicIssue[] {
  return place.mainRepo === null
    ? issues
    : issuesOfMain(issues, place.mainRepo);
}

/**
 * Checks that a checkout is of a repo.
 * @param root - The checkout.
 * @param repo - `owner/repo`.
 * @param t - The messages.
 * @returns The reason, or nothing.
 */
function originObstacle(root: string, repo: string, t: Messages): string[] {
  const { error } = t.start;
  const origin = originOf(root);

  return origin?.toLowerCase() === repo.toLowerCase()
    ? []
    : [error.wrongOrigin(origin ?? error.notOnGithub, repo)];
}

/**
 * The runner of a checkout and the issue-flow it pins; without a `runner.json` that can be
 * used, Node and none.
 * @param root - The checkout.
 * @returns Both.
 * @throws whatever reading it throws that is not its content's fault.
 */
function pinnedIn(root: string): { runner: Runner; version: string | null } {
  try {
    const config = readRunnerFile(root);

    return config === null
      ? { runner: "node", version: null }
      : {
          runner: effectiveRunner(config),
          version: config.tools[PACKAGE] ?? null,
        };
  } catch (error) {
    if (!(error instanceof SetupError)) throw error;

    return { runner: "node", version: null };
  }
}

/**
 * The command that leaves a checkout ready for issue-flow, to copy and run in it: with the
 * runner and the version it pins or, without a `runner.json` that can be used, with npx.
 * @param root - The checkout.
 * @returns The command line.
 */
function applyIn(root: string): string {
  const { runner, version } = pinnedIn(root);

  return applyCommand(runner, version ?? ownVersions().issueFlow);
}

/**
 * The command that brings a checkout to this issue-flow, with the skill of the topics.
 * @param root - The checkout.
 * @returns The command line.
 */
function updateIn(root: string): string {
  if (existsSync(join(root, KITCHEN))) return "agent-kitchen apply";
  const { runner } = pinnedIn(root);
  const run = runner === "bun" ? "bun x --bun" : "npx --yes";
  const flow = applyCommand(runner, ownVersions().issueFlow);

  return `${flow} && ${run} @ramon-sg/skills-manager update topics`;
}

/**
 * Whether Claude can create the issue of a topic of another main repo in a checkout: older
 * skills do not know how it is asked.
 * @param root - The checkout.
 * @returns False if the issue-flow it pins, or the skill installed, is older.
 */
function knowsOtherRepos(root: string): boolean {
  const { version } = pinnedIn(root);

  return (
    (version === null || !isNewer(FIRST_FLOW, version)) &&
    readFileSync(join(root, SKILL), "utf8").includes(SKILL_FORM)
  );
}

/**
 * Reads the config of the checkout of another repo.
 * @param root - The checkout.
 * @param repo - The repo it has to be of.
 * @param t - The messages.
 * @returns It, or why it cannot be used and how to fix it.
 * @throws whatever reading it throws that is not its content's fault.
 */
function configOf(
  root: string,
  repo: string,
  t: Messages,
): FlowConfig | { refused: string } {
  const { other } = t.topics.start;

  if (!existsSync(join(root, CONFIG_PATH))) {
    return { refused: other.noFlow(repo, root, applyIn(root)) };
  }

  let config: FlowConfig;
  try {
    config = loadConfig(root, t);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;

    return { refused: other.badFlow(root, error.message) };
  }

  const named = config.repo;

  return named === null || named.toLowerCase() === repo.toLowerCase()
    ? config
    : { refused: other.otherFlow(root, named, repo) };
}

/**
 * Finds where a topic is worked.
 * @param topic - The one to start.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns The place, or why it cannot be worked in this computer and how to fix it.
 * @throws StartError outside git.
 * @example placeOfTopic(topic, { free: false }, run)
 */
export function placeOfTopic(
  topic: Topic,
  asked: Asked,
  run: TopicsRun,
): Place | { refused: string } {
  const { out, cwd, config, repo: main } = run;
  const located = locateRepo(cwd);

  if (located === null) {
    throw new StartError(out.t.start.error.outsideCheckout);
  }

  const other = otherRepoOf(topic, main);

  if (other === null) {
    const launchedAs = launchOf(process.env, asked);

    return { repo: main, mainRepo: null, cwd, config, launchedAs, ...located };
  }

  const [wrong] = mainObstacle(run);

  if (wrong !== undefined) return { refused: wrong };
  const found = checkoutOf(other, out.t);

  if ("missing" in found) return { refused: found.missing };
  const theirs = configOf(found.path, other, out.t);

  if ("refused" in theirs) return theirs;
  const there = locateRepo(found.path);

  if (there === null) {
    throw new StartError(out.t.start.error.outsideCheckout);
  }

  return {
    repo: other,
    mainRepo: main,
    cwd: found.path,
    config: theirs,
    // NOTE: a script or a GH_REPO of the main repo would not start the issue there.
    launchedAs: {
      ...launchOf({}, { ...asked, repo: other }),
      folder: found.path,
    },
    ...there,
  };
}

/**
 * What another repo lacks for Claude to create the issue there, besides its guard.
 * @param place - Of another repo.
 * @param t - The messages.
 * @returns One line for each thing, with how to fix it.
 * @throws GitHubError if GitHub fails.
 */
async function missingThere(place: Place, t: Messages): Promise<string[]> {
  const { repo, mainRoot, config } = place;
  const { other } = t.topics.start;
  const [labelled, planned] = await Promise.all([
    hasLabel(repo, TOPIC_LABEL),
    hasTopicsFolder(repo, config.baseBranch),
  ]);

  const skill = existsSync(join(mainRoot, SKILL));
  const old = skill && !knowsOtherRepos(mainRoot);

  return [
    ...(skill ? [] : [other.noSkill(repo, mainRoot)]),
    ...(old
      ? [other.oldFlow(repo, mainRoot, FIRST_FLOW, updateIn(mainRoot))]
      : []),
    ...(planned
      ? []
      : [
          other.noTopics(
            repo,
            mainRoot,
            flowCommand(mainRoot, ["topics", "setup"]),
          ),
        ]),
    ...(labelled
      ? []
      : [
          other.noLabel(
            repo,
            mainRoot,
            flowCommand(mainRoot, ["labels", "sync"]),
          ),
        ]),
  ];
}

/**
 * Why Claude cannot be asked to create the issue in its place.
 * @param job - The topic and its place.
 * @returns The reasons, or nothing.
 * @throws GitHubError if GitHub fails.
 * @example await placeObstacles(job)
 */
export async function placeObstacles(job: Job): Promise<string[]> {
  const { topic, place, asked, run } = job;
  const { t } = run.out;
  const { start } = t.topics;
  const { repo, mainRepo, mainRoot } = place;
  // NOTE: the issue would be created in the origin's repo and looked for in another, so
  // each run would create one more.
  const wrong = originObstacle(mainRoot, repo, t);

  if (wrong.length > 0) return wrong;
  const guarded = asked.free || existsSync(join(mainRoot, AUTO_MODE_FILE));
  const noGuard =
    mainRepo === null
      ? start.noGuard(topic.id)
      : start.other.noGuard(repo, mainRoot);

  const missing = [
    ...(mainRepo === null ? [] : await missingThere(place, t)),
    ...(guarded ? [] : [noGuard]),
  ];

  if (missing.length > 0) return missing;
  if (inPath("claude")) return [];

  return [mainRepo === null ? start.noClaude(topic.id) : start.other.noClaude];
}
