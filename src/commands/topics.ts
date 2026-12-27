/**
 * @file `issue-flow topics list | creatable | concessions`: the topics of the base branch
 * of origin and where each one stands on GitHub. Nothing is written, besides the fetch.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { FlowConfig } from "../config.js";
import { fromOrigin } from "../credentials.js";
import { checkoutRoot, failure, locateRepo } from "../git.js";
import { messages } from "../messages/index.js";
import type { Messages } from "../messages/index.js";
import { emitJson, type Output, warn } from "../output.js";
import { dueConcessions, parseConcessions } from "../topics/concessions.js";
import type { Concession } from "../topics/concessions.js";
import { GitReadError, readTopicFiles } from "../topics/files.js";
import { readPrs, readTopicIssues } from "../topics/github.js";
import { pendingStubs, readStubs } from "../topics/marks.js";
import type { Stub } from "../topics/marks.js";
import { CONCESSIONS_DIR, parseTopics, TOPICS_DIR } from "../topics/parse.js";
import type { ParsedTopics, Problem, Topic } from "../topics/parse.js";
import { renderConcessions, renderList } from "../topics/render.js";
import { openIssuesOf, topicOfIssue, topicStatuses } from "../topics/status.js";
import type { TopicIssue, TopicStatus } from "../topics/status.js";
import { baseBranch } from "./worktree.js";

/** The version of the shape of `--json`; the panel reads it. */
const DATA_VERSION = 1;

/** The format guide, where the skill of the topics is installed. */
const GUIDE = ".agents/skills/topics/format.md";

/** The line of an issue that comes from a topic of another main repo. */
const FOREIGN_LINE = /^Tema:[ \t]*`[\w.-]+\/[\w.-]+:[a-z0-9-]+`[ \t]*\r?$/mu;

/** What a stub mark names, well written or not. */
const STUB_NAMES = /STUB\s*\(([^()]*)/gu;

/** Where a command of the topics runs. */
export interface TopicsRun {
  out: Output;
  cwd: string;
  config: FlowConfig;
  repo: string;
}

/** The topics of the base branch and where they stand. */
export interface TopicsState {
  parsed: ParsedTopics;
  statuses: Map<string, TopicStatus>;
  issues: TopicIssue[];
  concessions: Concession[];
  stubs: Stub[];
  /** The content of each stub file, by its path. */
  stubFiles: Map<string, string>;
  /** Whether GitHub did not give every issue: a free topic may already have one. */
  issuesCut: boolean;
  /** Everything badly written: topics, groups, concessions and stubs. */
  problems: Problem[];
  warnings: string[];
}

/**
 * Says, after what is badly written, where the format is explained, if the skill of the
 * topics is in the checkout.
 * @param run - Where the command runs.
 */
function nameGuide(run: TopicsRun): void {
  const { out, cwd } = run;
  const root = checkoutRoot(cwd);

  if (root !== null && existsSync(join(root, GUIDE))) {
    warn(out, out.t.topics.check.guide(GUIDE));
  }
}

/**
 * Prints what is wrong, one line each, and where the format is explained.
 * @param problems - Each one with its place; nothing is printed without any.
 * @param run - Where the command runs.
 * @example showProblems(["docs/topics/a.md: no title"], run)
 */
export function showProblems(problems: string[], run: TopicsRun): void {
  for (const problem of problems) run.out.stderr(`${problem}\n`);
  if (problems.length > 0) nameGuide(run);
}

/**
 * The repo of the command and its base branch.
 * @param run - Where the command runs.
 * @returns The main checkout and the base.
 * @throws GitReadError outside git.
 */
function placeOf(run: TopicsRun): { root: string; base: string } {
  const located = locateRepo(run.cwd);

  if (located === null) {
    throw new GitReadError(run.out.t.worktree.insideCheckout);
  }

  const root = located.mainRoot;

  return { root, base: baseBranch(run.config, root) };
}

/**
 * Whether a topic is worked in another repo; its state cannot be seen from here.
 * @param topic - Whose `Repo` is compared; without one it is of the main repo.
 * @param repo - The main one, as `owner/repo`.
 * @returns True if so.
 */
function isForeign(topic: Topic, repo: string): boolean {
  return topic.repo !== null && topic.repo.toLowerCase() !== repo.toLowerCase();
}

/**
 * What the person has to know about what was read from GitHub.
 * @param read - What to warn about.
 * @param read.topics - Those of the base branch.
 * @param read.issues - Those with the label, open and closed.
 * @param read.cut - Whether a list came back incomplete.
 * @param repo - As `owner/repo`.
 * @param t - The messages of the topics.
 * @returns One line for each thing to look at.
 */
function warningsOf(
  read: { topics: Topic[]; issues: TopicIssue[]; cut: boolean },
  repo: string,
  t: Messages["topics"],
): string[] {
  const { topics, issues, cut } = read;
  const ids = new Set(topics.map(({ id }) => id));
  // NOTE: a closed one is history: its topic may have been removed since.
  const orphans = issues.filter(
    ({ state, body }) =>
      state === "OPEN" &&
      !ids.has(topicOfIssue(body) ?? "") &&
      !FOREIGN_LINE.test(body),
  );

  const repeated = [...ids].flatMap((id) => {
    const open = openIssuesOf(id, issues).map(({ number }) => `#${number}`);

    return open.length > 1 ? [t.list.severalIssues(id, open.join(", "))] : [];
  });

  const foreign = topics
    .filter((topic) => isForeign(topic, repo))
    .map(({ id }) => id);

  return [
    ...(cut ? [t.list.truncated] : []),
    ...orphans.map(({ number }) => t.list.orphanIssue(number)),
    ...repeated,
    ...(foreign.length === 0 ? [] : [t.list.foreign(foreign.join(", "))]),
  ];
}

/**
 * Reads the topics of `origin/<base>`, after fetching it, and where each stands.
 * @param run - Where the command runs.
 * @returns The topics, their states and what is wrong.
 * @throws GitReadError if the fetch or git fails; GitHubError if GitHub does.
 * @example (await readState(run)).statuses.get("connect-mac")?.state
 */
export async function readState(run: TopicsRun): Promise<TopicsState> {
  const { out, repo } = run;
  const { t } = out;
  const { root, base } = placeOf(run);
  const ref = `refs/remotes/origin/${base}`;
  const fetched = await fromOrigin(out, run.config, root, [
    "fetch",
    "-q",
    "origin",
    `+refs/heads/${base}:${ref}`,
  ]);

  if (!fetched.ok) {
    throw new GitReadError(
      failure(t.topics.list.fetchFailed(base), fetched, t),
    );
  }

  const files = readTopicFiles(root, ref, t);
  const [read, pulls] = await Promise.all([
    readTopicIssues(repo),
    readPrs(repo),
  ]);

  const parsed = parseTopics(files.topics, t.topics);
  const ids = new Set(parsed.topics.map(({ id }) => id));
  const concessions = parseConcessions(files.concessions, ids, t.topics);
  const stubs = readStubs(files.stubs, ids, t.topics);

  return {
    parsed,
    statuses: topicStatuses(parsed.topics, read.issues, pulls.prs, repo),
    issues: read.issues,
    concessions: concessions.concessions,
    stubs: stubs.stubs,
    stubFiles: files.stubs,
    issuesCut: read.truncated,
    problems: [...parsed.problems, ...concessions.problems, ...stubs.problems],
    warnings: warningsOf(
      {
        topics: parsed.topics,
        issues: read.issues,
        cut: read.truncated || pulls.truncated,
      },
      repo,
      t.topics,
    ),
  };
}

/**
 * The local date.
 * @returns As `YYYY-MM-DD`.
 * @example today() // "2026-12-26"
 */
export function today(): string {
  const now = new Date();

  /**
   * Pads a month or a day.
   * @param value - The number.
   * @returns It with two digits.
   */
  const two = (value: number): string => String(value).padStart(2, "0");

  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/**
 * The ids of the topics with nothing left to do.
 * @param statuses - Where each topic stands, by id.
 * @returns Those that are done.
 */
function doneIds(statuses: ReadonlyMap<string, TopicStatus>): Set<string> {
  return new Set(
    [...statuses].filter(([, { state }]) => state === "done").map(([id]) => id),
  );
}

/**
 * The concessions, each with whether it is due, the due ones first.
 * @param state - What was read.
 * @returns All of them, open and paid.
 */
function withDue(state: TopicsState): Array<Concession & { due: boolean }> {
  const due = new Set(
    dueConcessions(state.concessions, doneIds(state.statuses), today()),
  );

  const all = state.concessions.map((one) => ({ ...one, due: due.has(one) }));

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  return all.sort((first, second) => Number(second.due) - Number(first.due));
}

/**
 * Finds the stub files that name one of some topics, also in a mark badly written.
 * @param files - The content of each stub file.
 * @param ids - The topics.
 * @returns Their paths.
 */
function stubsNaming(
  files: ReadonlyMap<string, string>,
  ids: ReadonlySet<string>,
): string[] {
  return [...files]
    .filter(([, text]) =>
      [...text.matchAll(STUB_NAMES)].some(([, inside = ""]) =>
        inside.split(/[^a-z0-9-]+/u).some((name) => ids.has(name)),
      ),
    )
    .map(([path]) => path);
}

/**
 * Keeps what concerns a group.
 * @param state - What was read.
 * @param group - The group, or null for everything.
 * @returns Its groups, topics, concessions, stubs and problems.
 */
function scope(
  state: TopicsState,
  group: string | null,
): {
  groups: ParsedTopics["groups"];
  topics: Topic[];
  concessions: Array<Concession & { due: boolean }>;
  stubs: Stub[];
  problems: Problem[];
} {
  const { groups, topics } = state.parsed;
  const concessions = withDue(state);
  const stubs = pendingStubs(state.stubs, doneIds(state.statuses));
  const { problems } = state;

  if (group === null) {
    return { groups, topics, concessions, stubs, problems };
  }

  const own = topics.filter((topic) => topic.group === group);
  const ids = new Set(own.map(({ id }) => id));
  const mine = concessions.filter(({ topic }) => ids.has(topic));
  const paths = new Set([
    ...mine.map(({ path }) => path),
    ...stubsNaming(state.stubFiles, ids),
  ]);

  const folder = `${TOPICS_DIR}/${group}`;

  return {
    groups: groups.filter(({ id }) => id === group),
    topics: own,
    concessions: mine,
    stubs: stubs.filter(
      ({ consumer, provider }) => ids.has(consumer) || ids.has(provider),
    ),
    problems: problems.filter(
      ({ place }) =>
        place === folder || place.startsWith(`${folder}/`) || paths.has(place),
    ),
  };
}

/**
 * The same run with its messages in English, as every `--json` of the CLI.
 * @param run - Whose messages are replaced.
 * @returns A copy.
 */
function inEnglish(run: TopicsRun): TopicsRun {
  return { ...run, out: { ...run.out, t: messages("en"), lang: "en" } };
}

/**
 * Prints the data `topics list --json` gives the panel.
 * @param group - The group, or null.
 * @param state - What was read.
 * @param run - Where the command runs.
 */
function emitList(
  group: string | null,
  state: TopicsState,
  run: TopicsRun,
): void {
  const shown = scope(state, group);

  emitJson(run.out, {
    dataVersion: DATA_VERSION,
    repo: run.repo,
    base: placeOf(run).base,
    groups: shown.groups,
    topics: shown.topics.map((topic) => {
      const status = state.statuses.get(topic.id);
      const issue = status?.issue ?? null;

      return {
        ...topic,
        state: status?.state,
        issue:
          issue === null
            ? null
            : { number: issue.number, url: issue.url, labels: issue.labels },
        prs: status?.prs ?? [],
        waitingFor: status?.waitingFor ?? [],
        unblocks: state.parsed.topics
          .filter(
            ({ id, waitsFor }) =>
              waitsFor.includes(topic.id) &&
              state.statuses.get(id)?.state !== "done",
          )
          .map(({ id }) => id),
      };
    }),
    concessions: shown.concessions,
    pendingStubs: shown.stubs,
    problems: shown.problems,
    warnings: state.warnings,
  });
}

/**
 * `topics list [<group>] [--json]`: the topics and where each one stands.
 * @param group - The only group to show, or null.
 * @param json - Whether to print the data of the panel.
 * @param run - Where the command runs.
 * @returns 0; 1 if there is no such group or, without `--json`, something is badly written.
 * @throws GitReadError if git fails; GitHubError if GitHub does.
 * @example await topicsList(null, false, run)
 */
export async function topicsList(
  group: string | null,
  json: boolean,
  run: TopicsRun,
): Promise<number> {
  const here = json ? inEnglish(run) : run;
  const { out } = here;
  const state = await readState(here);

  if (group !== null && !state.parsed.groups.some(({ id }) => id === group)) {
    const isTopic = state.statuses.has(group);
    const { list } = out.t.topics;

    warn(out, isTopic ? list.notAGroup(group) : list.noGroup(group));

    return 1;
  }

  if (json) {
    emitList(group, state, here);

    return 0;
  }

  const shown = scope(state, group);
  const { concessions, stubs, problems } = shown;

  out.stdout(
    `${renderList(
      {
        groups: shown.groups,
        topics: shown.topics,
        due: concessions.filter(({ due }) => due),
        pendingStubs: stubs,
        foreign: new Set(
          shown.topics
            .filter((topic) => isForeign(topic, here.repo))
            .map(({ id }) => id),
        ),
      },
      state.statuses,
      out.t.topics,
    )}\n`,
  );
  for (const warning of state.warnings) warn(out, warning);
  showProblems(
    problems.map(({ place, text }) => `${place}: ${text}`),
    here,
  );

  return problems.length > 0 ? 1 : 0;
}

/**
 * Why the state of a topic does not let its issue be created.
 * @param status - Where the topic stands.
 * @param t - What to say it with.
 * @returns The reason, or nothing if it is free.
 */
function stateObstacle(status: TopicStatus, t: Messages["topics"]): string[] {
  const issue = status.issue?.number ?? 0;
  const { creatable } = t;

  switch (status.state) {
    case "free":
      return [];
    case "blocked":
      return [creatable.waits(status.waitingFor.join(", "))];
    case "with-issue":
    case "in-progress":
      return [creatable.hasIssue(issue)];
    case "done":
      return [creatable.done(issue)];
    case "discarded":
      return [creatable.discarded(issue)];
  }
}

/**
 * Why a topic cannot be worked from this repo.
 * @param id - The id of the topic.
 * @param topics - Those of the base branch.
 * @param repo - The main one, as `owner/repo`.
 * @param t - What to say it with.
 * @returns The reason, or nothing if it is of this repo or there is no such topic.
 * @example foreignObstacles("connect-mac", topics, "acme/widgets", messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the same four as `obstacles`
export function foreignObstacles(
  id: string,
  topics: Topic[],
  repo: string,
  t: Messages["topics"],
): string[] {
  return topics
    .filter((topic) => topic.id === id && isForeign(topic, repo))
    .map((topic) => t.creatable.otherRepo(id, topic.repo ?? ""));
}

/**
 * What is badly written in a topic or in its group: the issue would lack its goal.
 * @param id - The id of the topic.
 * @param state - What was read.
 * @returns One line for each problem, with its place.
 */
function formatProblems(id: string, state: TopicsState): string[] {
  const { topics, problems } = state.parsed;
  const places = new Set(
    topics
      .filter((topic) => topic.id === id)
      .flatMap(({ path, group }) =>
        group === null ? [path] : [path, `${TOPICS_DIR}/${group}`],
      ),
  );

  return problems
    .filter(({ place }) => places.has(place))
    .map(({ place, text }) => `${place}: ${text}`);
}

/**
 * Finds why the issue of a topic cannot be created: the guard against creating it twice,
 * too early or in the wrong repo.
 * @param id - The id of the topic.
 * @param state - What was read.
 * @param repo - The main one, as `owner/repo`.
 * @param t - What to say it with.
 * @returns The reasons; none if it is free and well written.
 * @example obstacles("connect-mac", state, "acme/widgets", messages("es").topics)
 */
export function obstacles(
  id: string,
  state: TopicsState,
  repo: string,
  t: Messages["topics"],
): string[] {
  const status = state.statuses.get(id);

  if (status === undefined) {
    return state.parsed.groups.some((group) => group.id === id)
      ? [t.creatable.isGroup(id)]
      : [t.creatable.unknown(id)];
  }

  const named = state.parsed.topics.filter((topic) => topic.id === id);

  return [
    ...foreignObstacles(id, named, repo, t),
    ...stateObstacle(status, t),
    ...(state.issuesCut ? [t.creatable.issuesCut] : []),
    ...formatProblems(id, state),
  ];
}

/**
 * `topics creatable <id>`: says whether the issue of a topic can be created.
 * @param id - The id of the topic.
 * @param run - Where the command runs.
 * @returns 0 if it can; 1 with the reasons if not.
 * @throws GitReadError if git fails; GitHubError if GitHub does.
 * @example await topicsCreatable("connect-mac", run)
 */
export async function topicsCreatable(
  id: string,
  run: TopicsRun,
): Promise<number> {
  const { out, repo } = run;
  const state = await readState(run);
  const reasons = obstacles(id, state, repo, out.t.topics);

  for (const warning of state.warnings) warn(out, warning);
  for (const reason of reasons) warn(out, reason);
  if (formatProblems(id, state).length > 0) nameGuide(run);
  if (reasons.length > 0) return 1;
  out.stdout(`${out.t.topics.creatable.yes(id)}\n`);

  return 0;
}

/**
 * `topics concessions [--due] [--json]`: the open concessions.
 * @param options - What was asked.
 * @param options.due - Only those whose topic is done or whose date came.
 * @param options.json - Whether to print them as data.
 * @param run - Where the command runs.
 * @returns 0; 1 if, without `--json`, a concession is badly written.
 * @throws GitReadError if git fails; GitHubError if GitHub does.
 * @example await topicsConcessions({ due: true, json: false }, run)
 */
export async function topicsConcessions(
  options: { due: boolean; json: boolean },
  run: TopicsRun,
): Promise<number> {
  const here = options.json ? inEnglish(run) : run;
  const { out } = here;
  const state = await readState(here);
  const shown = withDue(state).filter(
    ({ status, due }) => status === "open" && (due || !options.due),
  );

  const problems = state.problems.filter(({ place }) =>
    place.startsWith(`${CONCESSIONS_DIR}/`),
  );

  if (options.json) {
    emitJson(out, {
      dataVersion: DATA_VERSION,
      repo: here.repo,
      base: placeOf(here).base,
      concessions: shown,
      problems,
      warnings: state.warnings,
    });

    return 0;
  }

  const { list } = out.t.topics;
  const none = options.due ? list.noneDue : list.noConcessions;

  out.stdout(
    `${shown.length === 0 ? none : renderConcessions(shown, out.t.topics)}\n`,
  );
  for (const warning of state.warnings) warn(out, warning);
  showProblems(
    problems.map(({ place, text }) => `${place}: ${text}`),
    here,
  );

  return problems.length > 0 ? 1 : 0;
}
