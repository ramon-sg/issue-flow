/**
 * @file `issue-flow topics start <id>`: turns a planned topic into a running session. It
 * creates its issue if there is none, with `claude -p "/topics <id> --create"` in the main
 * checkout, and starts it as `issue start` does. GitHub is read before creating, so a topic
 * never gets two issues.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { resolveRepo } from "@ramon-sg/github-rest";
import { locateRepo } from "../git.js";
import { launchOf } from "../launch-as.js";
import { AUTO_MODE_FILE, inPath, permissionArgs } from "../launch.js";
import { warn } from "../output.js";
import { StartError, type StartOptions } from "../start-state.js";
import { readTopicIssues } from "../topics/github.js";
import {
  hasHumanLabel,
  openIssuesOf,
  type TopicIssue,
} from "../topics/status.js";
import { issueStart } from "./issue-start.js";
import {
  foreignObstacles,
  obstacles,
  readState,
  type TopicsRun,
  type TopicsState,
} from "./topics.js";

/** How many times the new issue is looked for. */
const LOOKS = 5;

/** The wait between two looks, in milliseconds. */
const WAIT_MS = 1000;

/** What `topics start` was asked. */
interface Asked {
  free: boolean;
}

/**
 * Says why nothing was done.
 * @param reasons - One line each.
 * @param run - Where the command runs.
 * @returns The exit code of a refusal.
 */
function refuse(reasons: string[], run: TopicsRun): number {
  for (const reason of reasons) warn(run.out, reason);

  return 1;
}

/**
 * Starts the open issue of a topic, unless there is a reason not to.
 * @param id - The id of the topic.
 * @param found - What GitHub gave.
 * @param found.open - The open issues of the topic, at least one.
 * @param found.cut - Whether the list was incomplete, so another may be missing.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns The exit code.
 * @throws StartError if something stops the start; GitHubError if GitHub fails.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, what was found, the flags and the run
async function startIssue(
  id: string,
  found: { open: TopicIssue[]; cut: boolean },
  asked: Asked,
  run: TopicsRun,
): Promise<number> {
  const { out, cwd, config, repo } = run;
  const { list, start } = out.t.topics;
  const [issue, ...others] = found.open as [TopicIssue, ...TopicIssue[]];

  if (others.length > 0) {
    const numbers = found.open.map(({ number }) => `#${number}`).join(", ");

    return refuse([start.several(list.severalIssues(id, numbers))], run);
  }

  if (found.cut) return refuse([start.cutWithIssue(issue.number)], run);
  if (hasHumanLabel(issue.labels)) {
    return refuse([start.needsHuman(issue.number)], run);
  }

  const options: StartOptions = {
    repo,
    config,
    cwd,
    number: issue.number,
    dryRun: false,
    yes: true,
    resume: null,
    forceNew: false,
    branchMode: false,
    launch: true,
    permissions: asked.free ? "free" : "default",
    plan: false,
    cloud: false,
    here: false,
    teleport: false,
    adopt: false,
    remoteSession: process.env.CLAUDE_CODE_REMOTE_SESSION_ID || null,
    launchedAs: launchOf(process.env, { free: asked.free }),
  };

  return issueStart(options, out);
}

/**
 * Why Claude cannot be asked to create the issue here.
 * @param id - The id of the topic.
 * @param mainRoot - The main checkout.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns The reason, or nothing.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, the checkout, the flags and the run
function creationObstacles(
  id: string,
  mainRoot: string,
  asked: Asked,
  run: TopicsRun,
): string[] {
  const { out, repo } = run;
  const { start } = out.t.topics;
  const { error } = out.t.start;
  // NOTE: the issue would be created in the origin's repo and looked for in another, so
  // each run would create one more.
  const origin = resolveRepo(undefined, mainRoot, {});

  if (origin === null || origin.toLowerCase() !== repo.toLowerCase()) {
    return [error.wrongOrigin(origin ?? error.notOnGithub, repo)];
  }

  if (!asked.free && !existsSync(join(mainRoot, AUTO_MODE_FILE))) {
    return [start.noGuard(id)];
  }

  return inPath("claude") ? [] : [start.noClaude(id)];
}

/**
 * Asks Claude to create the issue, in the main checkout and in this terminal.
 * @param id - The id of the topic, a slug.
 * @param mainRoot - The main checkout.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns How it failed (`exit 1`, a signal), or null if it ended well.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, the checkout, the flags and the run
function askForIssue(
  id: string,
  mainRoot: string,
  asked: Asked,
  run: TopicsRun,
): string | null {
  const { out } = run;
  const permissions = permissionArgs(
    asked.free ? "free" : "default",
    mainRoot,
    mainRoot,
    out.t.start.permissions,
  ).args;

  out.stdout(`${out.t.topics.start.creating(id)}\n`);
  const { status, signal, error } = spawnSync(
    "claude",
    [...permissions, "-p", `/topics ${id} --create`],
    { cwd: mainRoot, stdio: "inherit" },
  );

  if (status === 0) return null;

  return error?.message ?? (status === null ? `${signal}` : `exit ${status}`);
}

/**
 * Looks for the open issue just created, which GitHub may take a moment to list.
 * @param id - The id of the topic.
 * @param repo - As `owner/repo`.
 * @returns The open issues of the topic (none if it did not show) and whether the last
 * list was incomplete.
 * @throws GitHubError if GitHub fails.
 */
async function lookForIssue(
  id: string,
  repo: string,
): Promise<{ open: TopicIssue[]; cut: boolean }> {
  let found = { open: [] as TopicIssue[], cut: false };

  for (let look = 0; look < LOOKS && found.open.length === 0; look += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one look after another is the point
    if (look > 0) await sleep(WAIT_MS);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one look after another is the point
    const { issues, truncated } = await readTopicIssues(repo);
    found = { open: openIssuesOf(id, issues), cut: truncated };
  }

  return found;
}

/**
 * Creates the issue of a topic that has none, and starts it.
 * @param id - The id of the topic.
 * @param state - What was read before creating.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns The exit code.
 * @throws StartError if something stops the start; GitHubError if GitHub fails.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, what was read, the flags and the run
async function createAndStart(
  id: string,
  state: TopicsState,
  asked: Asked,
  run: TopicsRun,
): Promise<number> {
  const { out, cwd, repo } = run;
  const { start } = out.t.topics;
  const reasons = obstacles(id, state, repo, out.t.topics);

  if (reasons.length > 0) return refuse(reasons, run);
  const mainRoot = locateRepo(cwd)?.mainRoot;
  if (mainRoot === undefined) {
    throw new StartError(out.t.start.error.outsideCheckout);
  }

  const held = creationObstacles(id, mainRoot, asked, run);

  if (held.length > 0) return refuse(held, run);
  const failed = askForIssue(id, mainRoot, asked, run);
  const found = await lookForIssue(id, repo);
  const [issue] = found.open;

  if (issue === undefined) {
    return refuse([start.nothingCreated(id, failed)], run);
  }

  if (failed !== null) {
    return refuse([start.createdButFailed(issue.number, failed, id)], run);
  }

  return startIssue(id, found, asked, run);
}

/**
 * `topics start <id> [--free]`: creates the issue of a topic if it has none, and starts it
 * in its own worktree, with Remote Control under the name of the topic.
 * @param id - The id of the topic, a slug.
 * @param asked - The flags.
 * @param asked.free - No sandbox nor questions, for creating and for the session.
 * @param run - Where the command runs.
 * @returns The exit code: 1 if it is refused or nothing could be created.
 * @throws StartError if something stops the start; GitReadError if git fails; GitHubError
 * if GitHub does.
 * @example await topicsStart("connect-mac", { free: false }, run)
 */
export async function topicsStart(
  id: string,
  asked: Asked,
  run: TopicsRun,
): Promise<number> {
  const { out, repo } = run;
  const state = await readState(run);
  const { topics } = state.parsed;

  for (const warning of state.warnings) warn(out, warning);
  if (!state.statuses.has(id)) {
    return refuse(obstacles(id, state, repo, out.t.topics), run);
  }

  const foreign = foreignObstacles(id, topics, repo, out.t.topics);

  if (foreign.length > 0) return refuse(foreign, run);
  const open = openIssuesOf(id, state.issues);

  return open.length > 0
    ? startIssue(id, { open, cut: state.issuesCut }, asked, run)
    : createAndStart(id, state, asked, run);
}
