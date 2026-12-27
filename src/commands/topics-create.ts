/**
 * @file Creates the issue of a topic with a `claude -p "/topics … --create"` in the main
 * checkout of the repo it is worked in. GitHub is read before creating, holding a lock of
 * the topic, so it never gets two issues.
 */
import { spawn } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { read } from "../family.js";
import { launchOf } from "../launch-as.js";
import { permissionArgs } from "../launch.js";
import { flowCommand } from "../start-state.js";
import { readTopicIssues } from "../topics/github.js";
import { openIssuesOf, type TopicIssue } from "../topics/status.js";
import { canHold, withTextFile } from "../topics/text-file.js";
import { tryLock } from "../worktree-steps.js";
import { type Job, nameIn, ownIssues, type Place } from "./topics-place.js";

/** How many times the new issue is looked for. */
const LOOKS = 5;

/** The wait between two looks, in milliseconds. */
const WAIT_MS = 1000;

/** The folder, inside the shared `.git`, with the lock of each topic being created. */
const LOCKS_DIR = "issue-flow-topic-locks";

/** The folder, inside the shared `.git`, with the text of the topics of other repos. */
const TEXTS_DIR = "issue-flow-topic-texts";

/** The open issues of a topic after trying to create one, or why there are none to start. */
export type Creation =
  { open: TopicIssue[]; cut: boolean; created: boolean } | { refused: string };

/**
 * The name of what a topic keeps inside the shared `.git`. That of another main repo has it
 * in front, with a sign no id has, so equal ids do not meet.
 * @param job - The topic and its place.
 * @returns The name.
 */
function keyOfTopic(job: Job): string {
  const { topic, place } = job;

  return place.mainRepo === null
    ? topic.id
    : `${place.mainRepo.toLowerCase().replace("/", "+")}+${topic.id}`;
}

/**
 * Runs Claude in this terminal, in the main checkout of the place.
 * @param place - Where the topic is worked.
 * @param args - The permissions and the prompt.
 * @param onSignal - Gets how to pass it a signal, if someone has to.
 * @returns How it failed (`exit 1`, a signal), or null if it ended well.
 */
function runClaude(
  place: Place,
  args: string[],
  onSignal?: (stop: (signal: NodeJS.Signals) => void) => void,
): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn("claude", args, {
      cwd: place.mainRoot,
      stdio: "inherit",
      // NOTE: whatever its `gh` would pick, it creates in the repo where it is looked for.
      env: { ...process.env, GH_REPO: place.repo },
    });

    onSignal?.((signal) => child.kill(signal));
    child.on("error", (error) => resolve(error.message));
    child.on("close", (status, signal) => {
      if (status === 0) resolve(null);
      else resolve(status === null ? `${signal}` : `exit ${status}`);
    });
  });
}

/**
 * Asks Claude to create the issue. In another repo the files of the topics are not there,
 * so it also gets one with their text.
 * @param job - The topic and its place.
 * @param text - The text of the topic, for another repo.
 * @returns How it failed, or null if it ended well.
 */
function askForIssue(job: Job, text: string): Promise<string | null> {
  const { topic, place, asked, run } = job;
  const { id } = topic;
  const { repo, mainRepo, mainRoot, commonDir } = place;
  const { out } = run;
  const { start } = out.t.topics;
  const { args } = permissionArgs(
    asked.free ? "free" : "default",
    mainRoot,
    mainRoot,
    out.t.start.permissions,
  );

  if (mainRepo === null) {
    out.stdout(`${start.creating(id)}\n`);

    return runClaude(place, [...args, "-p", `/topics ${id} --create`]);
  }

  out.stdout(`${start.other.creating(id, repo, mainRoot)}\n`);
  const file = join(commonDir, TEXTS_DIR, `${keyOfTopic(job)}.md`);
  const prompt = `/topics ${mainRepo}:${id} --create ${file}`;

  return withTextFile(file, text, (onSignal) =>
    runClaude(place, [...args, "-p", prompt], onSignal),
  );
}

/**
 * Looks for the open issue just created, which GitHub may take a moment to list.
 * @param job - The topic and its place.
 * @returns The open issues of the topic (none if it did not show) and whether the last
 * list was incomplete.
 * @throws GitHubError if GitHub fails.
 */
async function lookForIssue(
  job: Job,
): Promise<{ open: TopicIssue[]; cut: boolean }> {
  const { topic, place } = job;
  let found = { open: [] as TopicIssue[], cut: false };

  for (let look = 0; look < LOOKS && found.open.length === 0; look += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one look after another is the point
    if (look > 0) await sleep(WAIT_MS);
    // oxlint-disable-next-line eslint/no-await-in-loop -- one look after another is the point
    const { issues, truncated } = await readTopicIssues(place.repo);
    found = {
      open: openIssuesOf(topic.id, ownIssues(place, issues)),
      cut: truncated,
    };
  }

  return found;
}

/**
 * Whether whoever uses `gh` here wrote an issue. Being new does not prove that this run
 * created it: anyone can open one with the label in those seconds.
 * @param number - The number of the issue.
 * @param place - Whose issue it is.
 * @returns True only if GitHub gave both and they are the same.
 */
function isMine(number: number, place: Place): boolean {
  const { cwd, repo } = place;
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

/**
 * Says that Claude left no issue, and what to do.
 * @param job - The topic and its place.
 * @param failed - How Claude failed, or null if it ended well.
 * @param retry - The command to try again.
 * @returns The reason.
 */
function nothingCreated(
  job: Job,
  failed: string | null,
  retry: string,
): string {
  const { topic, place, run } = job;
  const { start } = run.out.t.topics;
  const { repo, mainRepo } = place;

  return mainRepo === null
    ? start.nothingCreated(topic.id, failed)
    : start.other.nothingCreated(
        `${mainRepo}:${topic.id}`,
        repo,
        failed,
        retry,
      );
}

/**
 * Creates the issue of a topic, whose lock is held. It looks again first: another run may
 * have created it since the state was read.
 * @param job - The topic and its place.
 * @param text - The text of the topic, for another repo.
 * @returns What there is to start.
 * @throws GitHubError if GitHub fails.
 */
async function createHeld(job: Job, text: string): Promise<Creation> {
  const { topic, place, asked, run } = job;
  const { creatable, start } = run.out.t.topics;
  const { issues, truncated } = await readTopicIssues(place.repo);
  const already = openIssuesOf(topic.id, ownIssues(place, issues));

  if (already.length > 0) {
    return { open: already, cut: truncated, created: false };
  }

  if (truncated) return { refused: creatable.issuesCut };
  const before = new Set(issues.map(({ number }) => number));
  const failed = await askForIssue(job, text);
  const found = await lookForIssue(job);
  const [issue, ...others] = found.open;
  const { flags } = launchOf(process.env, asked);
  const command = flowCommand(run.cwd, ["topics", "start", topic.id, ...flags]);

  if (issue === undefined) {
    return { refused: nothingCreated(job, failed, command) };
  }

  if (failed !== null && others.length === 0) {
    const name = nameIn(place, issue.number);

    return { refused: start.createdButFailed(name, failed, command) };
  }

  return {
    ...found,
    created: !before.has(issue.number) && isMine(issue.number, place),
  };
}

/**
 * Creates the issue of a topic, unless another run is doing it.
 * @param job - The topic and its place.
 * @param text - The text of the topic, for another repo.
 * @returns What there is to start, or why there is nothing.
 * @throws GitHubError if GitHub fails.
 * @example await createIssue(job, topicText(topic, files, "acme/widgets"))
 */
export async function createIssue(job: Job, text: string): Promise<Creation> {
  const { topic, place, run } = job;
  const { start } = run.out.t.topics;
  const texts = join(place.commonDir, TEXTS_DIR);

  if (place.mainRepo !== null && !canHold(texts)) {
    return { refused: start.other.badTexts(texts) };
  }

  const lock = join(place.commonDir, LOCKS_DIR, keyOfTopic(job));
  const release = lockTopic(lock);

  if (release === null) {
    return { refused: start.busy(topic.id, lock) };
  }

  try {
    return await createHeld(job, text);
  } finally {
    release();
  }
}
