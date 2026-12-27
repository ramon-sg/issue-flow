/**
 * @file `issue-flow topics start <id>`: turns a planned topic into a running session. It
 * creates its issue if there is none, with `claude -p "/topics <id> --create"` in the main
 * checkout, and starts it as `issue start` does. GitHub is read before creating, holding a
 * lock of the topic, so it never gets two issues. Anyone can write an issue and give it the
 * label, so only the one this run created starts without asking.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { resolveRepo } from "@ramon-sg/github-rest";
import type { Flags } from "../cli-flags.js";
import { read } from "../family.js";
import { locateRepo } from "../git.js";
import { launchOf } from "../launch-as.js";
import { AUTO_MODE_FILE, inPath, permissionArgs } from "../launch.js";
import { warn } from "../output.js";
import {
  again,
  DeclinedError,
  flowCommand,
  StartError,
  type StartOptions,
} from "../start-state.js";
import { readTopicIssues } from "../topics/github.js";
import {
  hasHumanLabel,
  openIssuesOf,
  type TopicIssue,
} from "../topics/status.js";
import { tryLock } from "../worktree-steps.js";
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

/** The folder, inside the shared `.git`, with the lock of each topic being created. */
const LOCKS_DIR = "issue-flow-topic-locks";

/** What `topics start` was asked; the ways to go on repeat it. */
type Asked = Pick<Flags, "free" | "repo" | "lang">;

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
 * Starts the open issue of a topic, unless there is a reason not to. It asks first, as
 * `issue start` does, unless this run created the issue.
 * @param id - The id of the topic.
 * @param found - What GitHub gave.
 * @param found.open - The open issues of the topic, at least one.
 * @param found.cut - Whether the list was incomplete, so another may be missing.
 * @param found.created - Whether the issue was created by this run.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns The exit code.
 * @throws StartError if something stops the start; GitHubError if GitHub fails.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, what was found, the flags and the run
async function startIssue(
  id: string,
  found: { open: TopicIssue[]; cut: boolean; created: boolean },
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

  const options: StartOptions = {
    repo,
    config,
    cwd,
    number: issue.number,
    dryRun: false,
    yes: found.created,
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
    launchedAs: launchOf(process.env, asked),
  };

  if (found.cut) {
    return refuse([start.cutWithIssue(issue.number, again(options))], run);
  }

  if (hasHumanLabel(issue.labels)) {
    return refuse([start.needsHuman(issue.number)], run);
  }

  try {
    return await issueStart(options, out);
  } catch (error) {
    if (!(error instanceof DeclinedError)) throw error;
    throw new DeclinedError(`${error.message}\n${start.goOn(again(options))}`);
  }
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
    // NOTE: whatever its `gh` would pick, it creates in the repo where it is looked for.
    {
      cwd: mainRoot,
      stdio: "inherit",
      env: { ...process.env, GH_REPO: run.repo },
    },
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
 * Whether whoever uses `gh` here wrote an issue. Being new does not prove that this run
 * created it: anyone can open one with the label in those seconds.
 * @param number - The number of the issue.
 * @param cwd - Where to run gh.
 * @param repo - As `owner/repo`.
 * @returns True only if GitHub gave both and they are the same.
 */
function isMine(number: number, cwd: string, repo: string): boolean {
  const issue = read(cwd, `repos/${repo}/issues/${number}`);
  const user = read(cwd, "user");
  if (!("data" in issue) || !("data" in user)) return false;
  const author = (issue.data as { user?: { login?: unknown } | null }).user;
  const { login } = user.data as { login?: unknown };

  return typeof login === "string" && author?.login === login;
}

/**
 * Takes the lock of a topic, so two runs at once do not both create its issue.
 * @param lock - The folder of its lock.
 * @returns How to release it, or null if another run holds it.
 */
function lockTopic(lock: string): (() => void) | null {
  mkdirSync(dirname(lock), { recursive: true });

  return tryLock(lock)
    ? () => rmSync(lock, { recursive: true, force: true })
    : null;
}

/** The open issues of a topic after trying to create one, or why there are none to start. */
type Creation =
  { open: TopicIssue[]; cut: boolean; created: boolean } | { refused: string };

/**
 * Creates the issue of a topic, holding its lock. It looks again first: another run may
 * have created it since the state was read.
 * @param id - The id of the topic.
 * @param mainRoot - The main checkout.
 * @param asked - The flags.
 * @param run - Where the command runs.
 * @returns What there is to start.
 * @throws GitHubError if GitHub fails.
 */
// oxlint-disable-next-line eslint/max-params -- the topic, the checkout, the flags and the run
async function createIssue(
  id: string,
  mainRoot: string,
  asked: Asked,
  run: TopicsRun,
): Promise<Creation> {
  const { out, cwd, repo } = run;
  const { creatable, start } = out.t.topics;
  const { issues, truncated } = await readTopicIssues(repo);
  const already = openIssuesOf(id, issues);

  if (already.length > 0) {
    return { open: already, cut: truncated, created: false };
  }

  if (truncated) return { refused: creatable.issuesCut };
  const before = new Set(issues.map(({ number }) => number));
  const failed = askForIssue(id, mainRoot, asked, run);
  const found = await lookForIssue(id, repo);
  const [issue, ...others] = found.open;

  if (issue === undefined) {
    return { refused: start.nothingCreated(id, failed) };
  }

  if (failed !== null && others.length === 0) {
    const flags = launchOf(process.env, asked).flags;
    const command = flowCommand(cwd, ["topics", "start", id, ...flags]);

    return { refused: start.createdButFailed(issue.number, failed, command) };
  }

  return {
    ...found,
    created: !before.has(issue.number) && isMine(issue.number, cwd, repo),
  };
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
  const located = locateRepo(cwd);
  if (located === null) {
    throw new StartError(out.t.start.error.outsideCheckout);
  }

  const { mainRoot, commonDir } = located;

  const held = creationObstacles(id, mainRoot, asked, run);

  if (held.length > 0) return refuse(held, run);
  const lock = join(commonDir, LOCKS_DIR, id);
  const release = lockTopic(lock);

  if (release === null) return refuse([start.busy(id, lock)], run);
  let creation: Creation;

  try {
    creation = await createIssue(id, mainRoot, asked, run);
  } finally {
    release();
  }

  return "refused" in creation
    ? refuse([creation.refused], run)
    : startIssue(id, creation, asked, run);
}

/**
 * `topics start <id> [--free]`: creates the issue of a topic if it has none, and starts it
 * in its own worktree, with Remote Control under the name of the topic. An issue that was
 * already open is asked about first.
 * @param id - The id of the topic, a slug.
 * @param asked - The flags.
 * @param asked.free - No sandbox nor questions, for creating and for the session.
 * @param asked.repo - The `-R` given, for the ways to go on.
 * @param asked.lang - The `--lang` given, for the same.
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
    ? startIssue(id, { open, cut: state.issuesCut, created: false }, asked, run)
    : createAndStart(id, state, asked, run);
}
