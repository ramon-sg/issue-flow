/**
 * @file What `topics` puts together from the repos of its topics: the warnings about each
 * one and the concessions of all.
 */
import type { Messages } from "../messages/index.js";
import { parseConcessions, type Concession } from "../topics/concessions.js";
import type { Problem, Topic } from "../topics/parse.js";
import type { GroupConcession } from "../topics/render.js";
import { isForeign, type RepoState } from "../topics/repos.js";
import { openIssuesOf, topicOfIssue } from "../topics/status.js";
import type { TopicIssue } from "../topics/status.js";

/** The line of an issue that comes from a topic of another main repo. */
const FOREIGN_LINE = /^Tema:[ \t]*`[\w.-]+\/[\w.-]+:[a-z0-9-]+`[ \t]*\r?$/mu;

/**
 * What the person has to know about the issues of the main repo.
 * @param read - What to warn about.
 * @param read.topics - Those of the base branch.
 * @param read.issues - Those with the label, open and closed.
 * @param read.cut - Whether a list came back incomplete.
 * @param repo - The main one, as `owner/repo`.
 * @param t - The messages of the topics.
 * @returns One line for each thing to look at.
 */
export function warningsOf(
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

  // NOTE: the issue of a topic of another repo goes there, naming this one.
  const misplaced = issues.flatMap(({ number, state, body }) => {
    const id = topicOfIssue(body);
    const topic = topics.find((one) => one.id === id);

    return state === "OPEN" && topic !== undefined && isForeign(topic, repo)
      ? [t.list.misplacedIssue(number, topic.id, topic.repo ?? "")]
      : [];
  });

  return [
    ...(cut ? [t.list.truncated] : []),
    ...orphans.map(({ number }) => t.list.orphanIssue(`#${number}`)),
    ...misplaced,
  ];
}

/**
 * What the person has to know about another repo of the topics.
 * @param name - Its `owner/repo`.
 * @param state - What it gave.
 * @param topics - Those of the base branch.
 * @param t - The messages of the topics.
 * @returns One line for each thing to look at.
 */
// oxlint-disable-next-line eslint/max-params -- the repo, what it gave, the topics and the words
export function repoWarnings(
  name: string,
  state: RepoState,
  topics: Topic[],
  t: Messages["topics"],
): string[] {
  const own = topics
    .filter((topic) => topic.repo?.toLowerCase() === name.toLowerCase())
    .map(({ id }) => id);

  if ("unread" in state) {
    return [t.list.unread(name, own.join(", "), state.unread)];
  }

  const { issues, issuesCut, prsCut, concessionsUnread } = state;
  const orphans = issues.filter(
    (issue) =>
      issue.state === "OPEN" && !own.includes(topicOfIssue(issue.body) ?? ""),
  );

  return [
    ...(issuesCut || prsCut ? [t.list.truncatedIn(name)] : []),
    ...(concessionsUnread === null
      ? []
      : [t.list.concessionsUnread(name, concessionsUnread)]),
    ...orphans.map(({ number }) => t.list.orphanIssue(`${name}#${number}`)),
  ];
}

/**
 * The topics with more than one open issue where they are worked.
 * @param topics - Those of the base branch.
 * @param issues - Those of the main repo.
 * @param group - The main repo and what the other ones gave.
 * @param group.repo - The main one, as `owner/repo`.
 * @param group.others - As `readGroupRepos` gives them.
 * @param t - The messages of the topics.
 * @returns One line for each.
 */
// oxlint-disable-next-line eslint/max-params -- the topics, their issues here and elsewhere and the words
export function severalWarnings(
  topics: Topic[],
  issues: TopicIssue[],
  group: { repo: string; others: ReadonlyMap<string, RepoState> },
  t: Messages["topics"],
): string[] {
  const { repo, others } = group;
  const places = new Map(
    topics.map((topic) => [
      topic.id,
      isForeign(topic, repo) ? (topic.repo?.toLowerCase() ?? "") : null,
    ]),
  );

  return [...places].flatMap(([id, place]) => {
    const found = [...others].find(([name]) => name.toLowerCase() === place);
    const [name, state] = found ?? ["", undefined];
    const theirs = state === undefined || "unread" in state ? [] : state.issues;
    const open = openIssuesOf(id, place === null ? issues : theirs).map(
      ({ number }) => `${name}#${number}`,
    );

    return open.length > 1 ? [t.list.severalIssues(id, open.join(", "))] : [];
  });
}

/**
 * The concessions of every repo: those of the main one and, of the others, those of its
 * topics. What is badly written in another repo is not reported here.
 * @param files - Those of the concessions of the main repo.
 * @param group - What is needed to read them.
 * @param group.ids - The ids of the topics.
 * @param group.repo - The main one, as `owner/repo`.
 * @param group.others - As `readGroupRepos` gives them.
 * @param t - The messages of the topics.
 * @returns The concessions and the problems of the main repo.
 */
export function concessionsOf(
  files: ReadonlyMap<string, string>,
  group: {
    ids: ReadonlySet<string>;
    repo: string;
    others: ReadonlyMap<string, RepoState>;
  },
  t: Messages["topics"],
): { concessions: GroupConcession[]; problems: Problem[] } {
  const { ids, repo, others } = group;
  const main = parseConcessions(files, ids, t, { main: repo, here: repo });
  const elsewhere = [...others].flatMap(([name, state]) =>
    "unread" in state
      ? []
      : parseConcessions(state.concessions, ids, t, { main: repo, here: name })
          .concessions.filter(({ topic }) => ids.has(topic))
          .map((one) => ({ ...one, elsewhere: name })),
  );

  return {
    concessions: [
      ...main.concessions.map((one) => ({ ...one, elsewhere: null })),
      ...elsewhere,
    ],
    problems: main.problems,
  };
}

/**
 * The concessions as `--json` gives them, each with the repo that holds it.
 * @param concessions - As shown.
 * @param repo - The main one, as `owner/repo`.
 * @returns Them.
 */
export function concessionData(
  concessions: Array<GroupConcession & { due: boolean }>,
  repo: string,
): Array<Concession & { due: boolean; repo: string }> {
  return concessions.map(({ elsewhere, ...one }) => ({
    ...one,
    repo: elsewhere ?? repo,
  }));
}
