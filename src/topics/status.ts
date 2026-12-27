/**
 * @file Works out the state of each topic from its issues and PRs. No file says it: it
 * comes from GitHub, so it does not get old. It does not call GitHub: it gets what was
 * read.
 */
import { prIssues, type Pr, type PrState } from "@ramon-sg/github-rest";
import { attentionOf, type Attention } from "../pr-marks.js";
import type { Topic } from "./parse.js";

/** The label of the issues that come from a topic. */
export const TOPIC_LABEL = "topic";

/** The label of the issues an agent works on alone. */
export const AUTOPILOT_LABEL = "autopilot";

/** The label of the issues no agent takes. */
export const HUMAN_LABEL = "needs-human";

/** Where a topic stands. */
export type TopicState =
  "free" | "blocked" | "with-issue" | "in-progress" | "done" | "discarded";

/** An issue with the label of the topics. */
export interface TopicIssue {
  number: number;
  url: string;
  state: "OPEN" | "CLOSED";
  /** Why it was closed: `completed`, `not_planned`, `duplicate`… */
  stateReason: string | null;
  body: string;
  labels: string[];
}

/** A PR that works on the issue of a topic. */
export interface TopicPr {
  number: number;
  url: string;
  state: PrState;
  draft: boolean;
  /** What it asks of the person; read only while the PR is open, null otherwise. */
  attention: Attention | null;
}

/** The state of a topic and where it comes from. */
export interface TopicStatus {
  state: TopicState;
  issue: TopicIssue | null;
  prs: TopicPr[];
  /** The topics it waits for that are not done. */
  waitingFor: string[];
}

/** How a closed issue ended. */
type Ending = "done" | "discarded";

/**
 * The line of an issue that says which topic of this repo it comes from. A topic of
 * another repo is written `owner/repo:id`, so it does not match.
 */
const TOPIC_LINE = /^Tema:[ \t]*`([a-z0-9-]+)`[ \t]*\r?$/gmu;

/** A topic line that names its main repo too. */
const REPO_TOPIC_LINE =
  /^Tema:[ \t]*`([\w.-]+\/[\w.-]+):([a-z0-9-]+)`[ \t]*\r?$/gmu;

/**
 * Whether the labels of an issue include the one of the topics. GitHub does not tell
 * upper from lower case in them.
 * @param names - The names of its labels.
 * @returns True if it came from a topic.
 * @example hasTopicLabel(["Topic"]) // true
 */
export function hasTopicLabel(names: string[]): boolean {
  return names.some((name) => name.toLowerCase() === TOPIC_LABEL);
}

/**
 * Whether the labels of an issue include the one no agent takes, in any case.
 * @param names - The names of its labels.
 * @returns True if only a person works on it.
 * @example hasHumanLabel(["Needs-Human"]) // true
 */
export function hasHumanLabel(names: string[]): boolean {
  return names.some((name) => name.toLowerCase() === HUMAN_LABEL);
}

/**
 * Shortens the topic line that names this repo too: it is a topic of this repo.
 * @param body - The body of an issue.
 * @param repo - This repo, as `owner/repo`.
 * @returns The same text, with those of other repos untouched.
 * @example ownTopicLine("Tema: `acme/widgets:list`", "acme/widgets") // "Tema: `list`"
 */
export function ownTopicLine(body: string, repo: string): string {
  return body.replaceAll(REPO_TOPIC_LINE, (line, named: string, id: string) =>
    named.toLowerCase() === repo.toLowerCase() ? `Tema: \`${id}\`` : line,
  );
}

/**
 * Reads which topic an issue comes from. The line goes at the end, so the last one wins
 * over an example quoted before it.
 * @param body - Its whole text, with either line ending.
 * @returns The id of the topic, or null if it does not say it.
 * @example topicOfIssue("Text\n\nTema: `list`") // "list"
 */
export function topicOfIssue(body: string): string | null {
  return [...body.matchAll(TOPIC_LINE)].at(-1)?.[1] ?? null;
}

/**
 * Finds the open issues of a topic. More than one means two sessions created it at once.
 * @param id - The id of the topic.
 * @param issues - The issues of the topics.
 * @returns The open ones, newest first.
 * @example openIssuesOf("list", issues).map(({ number }) => number) // [25, 12]
 */
export function openIssuesOf(id: string, issues: TopicIssue[]): TopicIssue[] {
  const open = issues.filter(
    ({ state, body }) => state === "OPEN" && topicOfIssue(body) === id,
  );

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  return open.sort((first, second) => second.number - first.number);
}

/**
 * Works out the state of each topic.
 * @param topics - All of them, also the awaited ones.
 * @param issues - Those with the label of the topics, open and closed.
 * @param prs - The PRs of the repo, open and closed.
 * @param repo - The repo, as `owner/repo`.
 * @returns The state of each topic, by id.
 * @example topicStatuses(topics, issues, prs, "acme/widgets").get("list")?.state
 */
// oxlint-disable-next-line eslint/max-params -- the four are separate readings, and later commands call it so
export function topicStatuses(
  topics: Topic[],
  issues: TopicIssue[],
  prs: Pr[],
  repo: string,
): Map<string, TopicStatus> {
  const chosen = new Map(
    topics.map(({ id }) => [id, issueOfTopic(id, issues)]),
  );

  const worked = prs
    .filter(({ fork, state }) => !fork && state !== "CLOSED")
    .map((pr) => ({
      pr,
      issues: prIssues(pr.branch, shortReferences(pr.body, repo)),
    }));

  return new Map(
    topics.map(({ id, waitsFor }) => {
      const issue = chosen.get(id) ?? null;
      const working =
        issue === null
          ? []
          : worked
              .filter((entry) => entry.issues.includes(issue.number))
              .map(({ pr }) => toTopicPr(pr));

      const waitingFor = waitsFor.filter((awaited) => {
        const other = chosen.get(awaited) ?? null;

        return other === null || endingOf(other) !== "done";
      });

      return [
        id,
        {
          state: stateOf(issue, working, waitingFor),
          issue,
          prs: working,
          waitingFor,
        },
      ];
    }),
  );
}

/**
 * Shortens to `#n` the other ways of naming an issue of this repo, its URL and
 * `owner/repo#n`: GitHub also closes it with them.
 * @param body - The body of a PR or of an issue.
 * @param repo - The repo, as `owner/repo`.
 * @returns The same text, with those of other repos untouched.
 * @example shortReferences("Closes acme/widgets#7", "acme/widgets") // "Closes #7"
 */
export function shortReferences(body: string, repo: string): string {
  const name = repo.replaceAll(".", String.raw`\.`);
  const reference = new RegExp(
    String.raw`https://github\.com/${name}/issues/(?=\d)|(?<![\w./-])${name}#(?=\d)`,
    "giu",
  );

  return body.replaceAll(reference, "#");
}

/**
 * Chooses the issue of a topic when several name it: an open one first, then a done one
 * and, among equals, the newest.
 * @param id - What the last line of its issues says.
 * @param issues - Those with the label of the topics.
 * @returns The chosen one, or null if none names it.
 */
function issueOfTopic(id: string, issues: TopicIssue[]): TopicIssue | null {
  const order = [null, "done", "discarded"];

  const named = issues.filter(({ body }) => topicOfIssue(body) === id);

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  const [chosen] = named.sort(
    (first, second) =>
      order.indexOf(endingOf(first)) - order.indexOf(endingOf(second)) ||
      second.number - first.number,
  );

  return chosen ?? null;
}

/**
 * Says how an issue ended. Closing it for a reason other than completing it discards it:
 * what another topic waits for does not exist.
 * @param issue - Open or closed.
 * @returns How it ended, or null if it is still open.
 */
function endingOf(issue: TopicIssue): Ending | null {
  const { state, stateReason } = issue;

  if (state === "OPEN") return null;

  return stateReason === null || stateReason.toLowerCase() === "completed"
    ? "done"
    : "discarded";
}

/**
 * Keeps what a topic shows of a PR.
 * @param pr - As GitHub gives it.
 * @returns It, with what it asks of the person about its last commit while it is open.
 */
function toTopicPr(pr: Pr): TopicPr {
  const { number, url, state, draft, body, head } = pr;

  const attention = state === "OPEN" ? attentionOf(body, head) : null;

  return { number, url, state, draft, attention };
}

/**
 * Decides the state of a topic. A merged PR with the issue still open is a topic with
 * stages left: it is still in progress.
 * @param issue - The chosen one, or null without any.
 * @param working - The PRs that work on it.
 * @param waitingFor - The topics it waits for that are not done.
 * @returns Where the topic stands.
 */
function stateOf(
  issue: TopicIssue | null,
  working: TopicPr[],
  waitingFor: string[],
): TopicState {
  if (issue === null) return waitingFor.length === 0 ? "free" : "blocked";

  return endingOf(issue) ?? (working.length > 0 ? "in-progress" : "with-issue");
}
