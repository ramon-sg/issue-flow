/**
 * @file `issue-flow topics start <id>`: turns a planned topic into a running session. It
 * creates its issue if there is none and starts it as `issue start` does, in the repo the
 * topic is worked in. Anyone can write an issue and give it the label, so only the one this
 * run created starts without asking.
 */
import { warn } from "../output.js";
import { again, DeclinedError, type StartOptions } from "../start-state.js";
import type { Topic } from "../topics/parse.js";
import {
  hasHumanLabel,
  openIssuesOf,
  type TopicIssue,
} from "../topics/status.js";
import { topicText } from "../topics/text-file.js";
import { issueStart } from "./issue-start.js";
import { obstacles, otherRepoOf } from "./topics-creatable.js";
import { awaitedText } from "./topics-awaited.js";
import { createIssue } from "./topics-create.js";
import {
  type Asked,
  type Job,
  nameIn,
  placeObstacles,
  placeOfTopic,
} from "./topics-place.js";
import { readState, type TopicsRun, type TopicsState } from "./topics.js";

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
 * @param job - The topic and its place.
 * @param found - What GitHub gave.
 * @param found.open - The open issues of the topic, at least one.
 * @param found.cut - Whether the list was incomplete, so another may be missing.
 * @param found.created - Whether the issue was created by this run.
 * @returns The exit code.
 * @throws StartError if something stops the start; GitHubError if GitHub fails.
 */
async function startIssue(
  job: Job,
  found: { open: TopicIssue[]; cut: boolean; created: boolean },
): Promise<number> {
  const { topic, place, asked, run } = job;
  const { out } = run;
  const { list, start } = out.t.topics;
  const [issue, ...others] = found.open as [TopicIssue, ...TopicIssue[]];
  const name = nameIn(place, issue.number);

  if (others.length > 0) {
    const names = found.open
      .map(({ number }) => nameIn(place, number))
      .join(", ");

    return refuse([start.several(list.severalIssues(topic.id, names))], run);
  }

  const options: StartOptions = {
    repo: place.repo,
    config: place.config,
    cwd: place.cwd,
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
    launchedAs: place.launchedAs,
    ...(place.mainRepo === null ? {} : { mainRepo: place.mainRepo }),
  };

  if (found.cut) return refuse([start.cutWithIssue(name, again(options))], run);
  if (hasHumanLabel(issue.labels)) return refuse([start.needsHuman(name)], run);

  // NOTE: the session and its steps inherit it, and one of the main repo would send there
  // what they do with `gh`.
  if (place.mainRepo !== null && process.env.GH_REPO !== undefined) {
    process.env.GH_REPO = place.repo;
  }

  try {
    return await issueStart(options, out);
  } catch (error) {
    if (!(error instanceof DeclinedError)) throw error;
    throw new DeclinedError(`${error.message}\n${start.goOn(again(options))}`);
  }
}

/**
 * The open issues of a topic, as they were read with the state.
 * @param topic - Whose issues are looked for.
 * @param state - What was read.
 * @param main - The main repo, as `owner/repo`.
 * @returns Them, and whether the list of its repo was incomplete.
 */
function openOf(
  topic: Topic,
  state: TopicsState,
  main: string,
): { open: TopicIssue[]; cut: boolean } {
  const other = otherRepoOf(topic, main)?.toLowerCase();

  if (other === undefined) {
    return {
      open: openIssuesOf(topic.id, state.issues),
      cut: state.issuesCut,
    };
  }

  const [, theirs] =
    [...state.others].find(([name]) => name.toLowerCase() === other) ?? [];

  return theirs === undefined || "unread" in theirs
    ? { open: [], cut: true }
    : { open: openIssuesOf(topic.id, theirs.issues), cut: theirs.issuesCut };
}

/**
 * `topics start <id> [--free]`: creates the issue of a topic if it has none, and starts it
 * in its own worktree, with Remote Control under the name of the topic. An issue that was
 * already open is asked about first. A topic with another `Repo` is created and started in
 * the checkout of that repo, and nothing is written in this one.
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
  const topic = state.parsed.topics.find((one) => one.id === id);

  for (const warning of state.warnings) warn(out, warning);
  const found =
    topic === undefined ? { open: [], cut: false } : openOf(topic, state, repo);

  if (topic === undefined || found.open.length === 0) {
    const reasons = await obstacles(id, state, run);

    if (topic === undefined || reasons.length > 0) return refuse(reasons, run);
  }

  const place = placeOfTopic(topic, asked, run);

  if ("refused" in place) return refuse([place.refused], run);
  const job = { topic, place, asked, run };

  if (found.open.length > 0) {
    return startIssue(job, { ...found, created: false });
  }

  const held = await placeObstacles(job);

  if (held.length > 0) return refuse(held, run);
  // NOTE: in the main repo Claude reads the files, and nothing else is asked.
  const awaited =
    place.mainRepo === null ? "" : await awaitedText(topic, place, state, repo);

  const text = `${topicText(topic, state.topicFiles, repo)}${awaited}`;
  const creation = await createIssue(job, text);

  return "refused" in creation
    ? refuse([creation.refused], run)
    : startIssue(job, creation);
}
