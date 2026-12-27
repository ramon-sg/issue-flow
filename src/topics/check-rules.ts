/**
 * @file The rules of `topics check`, one function each. They do not touch the disk nor
 * GitHub: they get what was read.
 */
import { closesIssue, type Pr, prIssues } from "@ramon-sg/github-rest";
import type { Messages } from "../messages/index.js";
import { parseConcessions, type Concession } from "./concessions.js";
import {
  decisionProblems,
  decisionsPath,
  referenceProblems,
} from "./decisions.js";
import type { TopicFiles } from "./files.js";
import {
  concessionsToPay,
  markProblems,
  readStubs,
  stubsToConnect,
  type ConcessionMark,
  type Stub,
} from "./marks.js";
import { parseTopics, type Problem, type Topic } from "./parse.js";
import { shortReferences } from "./status.js";

/** What is in the checkout, and what was there when the branch started. */
export interface Checkout {
  root: string;
  files: TopicFiles;
  /** The files at the merge base; null if it cannot be read. */
  before: TopicFiles | null;
  /** The paths the branch changes; none if they cannot be read. */
  changed: ReadonlySet<string>;
}

/** What the files say, and what is badly written in them. */
export interface Form {
  topicIds: Set<string>;
  topics: Topic[];
  concessions: Concession[];
  stubs: Stub[];
  problems: Problem[];
}

/** A branch worked on and its PR, if it has one. */
export interface Work {
  branch: string;
  pr: Pick<Pr, "number" | "body"> | null;
}

/** An issue of a topic that the branch works on. */
export interface Worked {
  issue: number;
  id: string;
  /** The PRs that work on it. */
  prs: number[];
  /** Whether one of them closes it: without it there are stages left. */
  closes: boolean;
}

/**
 * The concessions that lose their last mark: the branch changes them, even if it does
 * not touch their files.
 * @param before - The marks when the branch started.
 * @param concessions - As they are now.
 * @returns Their paths.
 */
function unmarkedPaths(
  before: ConcessionMark[],
  concessions: Concession[],
): string[] {
  const slugs = new Set(before.map(({ slug }) => slug));

  return concessions
    .filter(({ slug }) => slugs.has(slug))
    .map(({ path }) => path);
}

/**
 * Rules 1 to 5 about what is written: topics, decisions, concessions, marks and stubs.
 * @param files - What was read.
 * @param changed - The paths the branch changes.
 * @param before - The marks when the branch started.
 * @param t - The messages of the topics.
 * @returns What the files say and what is wrong.
 * @example formOf(files, changed, before.marks, messages("es").topics).problems
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function formOf(
  files: TopicFiles,
  changed: ReadonlySet<string>,
  before: ConcessionMark[],
  t: Messages["topics"],
): Form {
  const { topics, problems } = parseTopics(files.topics, t);
  const topicIds = new Set(topics.map(({ id }) => id));
  const concessions = parseConcessions(files.concessions, topicIds, t);
  const stubs = readStubs(files.stubs, topicIds, t);
  const touched = new Set([
    ...changed,
    ...unmarkedPaths(before, concessions.concessions),
  ]);

  return {
    topicIds,
    topics,
    concessions: concessions.concessions,
    stubs: stubs.stubs,
    problems: [
      ...problems,
      ...[...files.decisions].flatMap(([path, text]) =>
        decisionProblems(
          path.slice(path.lastIndexOf("/") + 1, -".md".length),
          text,
          topicIds,
          t,
        ),
      ),
      ...concessions.problems,
      ...stubs.problems,
      ...markProblems(files.marks, concessions.concessions, touched, t),
    ],
  };
}

/**
 * Leaves out what the branch did not cause, so that something badly written already in
 * the base does not stop the push of who does not touch it. Its own are those of what it
 * changes (a folder is changed by changing something in it) and those that were not
 * there when it started, such as a reference to what it deleted.
 * @param problems - The problems of HEAD.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns Those of the branch.
 * @example ownProblems(form.problems, checkout, messages("es").topics)
 */
export function ownProblems(
  problems: Problem[],
  checkout: Checkout,
  t: Messages["topics"],
): Problem[] {
  const { before, changed } = checkout;

  if (before === null) return [];

  const old = new Set(
    formOf(before, new Set(), [], t).problems.map(
      ({ place, text }) => `${place}: ${text}`,
    ),
  );

  const paths = [...changed];

  return problems.filter(
    ({ place, text }) =>
      !old.has(`${place}: ${text}`) ||
      paths.some((path) => path === place || path.startsWith(`${place}/`)),
  );
}

/**
 * The numbers of the issues each branch works on, with its PR.
 * @param works - The branches and their PRs.
 * @param repo - As `owner/repo`.
 * @returns For each issue, the PRs that work on it and whether one closes it.
 * @example issueNumbers([{ branch: "feat/12-x", pr: null }], "acme/widgets").get(12)
 */
export function issueNumbers(
  works: Work[],
  repo: string,
): Map<number, Pick<Worked, "prs" | "closes">> {
  const numbers = new Map<number, Pick<Worked, "prs" | "closes">>();

  for (const { branch, pr } of works) {
    const body = shortReferences(pr?.body ?? "", repo);

    for (const number of prIssues(branch, body)) {
      const known = numbers.get(number) ?? { prs: [], closes: false };

      numbers.set(number, {
        prs: [...new Set([...known.prs, ...(pr === null ? [] : [pr.number])])],
        closes: known.closes || closesIssue(body, number),
      });
    }
  }

  return numbers;
}

/**
 * Rule 1: each topic worked on brings its decisions file, with its issue and its PR.
 * @param worked - The issues of topics.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns What is missing.
 * @example decisionsBrought(worked, checkout, messages("es").topics)
 */
export function decisionsBrought(
  worked: Worked[],
  checkout: Checkout,
  t: Messages["topics"],
): Problem[] {
  return worked.flatMap(({ issue, id, prs }) => {
    const path = decisionsPath(id);
    const text = checkout.files.decisions.get(path);

    if (text === undefined) {
      return [{ place: path, text: t.check.noDecisions(issue, id) }];
    }

    // NOTE: one already in the base, left as it was, is not brought.
    const old = checkout.changed.has(path)
      ? []
      : [{ place: path, text: t.check.oldDecisions(issue) }];

    const wrong = (prs.length === 0 ? [null] : prs).flatMap((pr) =>
      referenceProblems(id, text, issue, pr, t),
    );

    return [...old, ...wrong];
  });
}

/**
 * Rule 6: the PR that finishes the second topic of a stub connects them.
 * @param stubs - The stubs still in the code.
 * @param closing - The ids of the topics the PR closes.
 * @param done - The ids of the topics with nothing left to do.
 * @param t - The messages of the topics.
 * @returns The ones to connect.
 * @example stubsLeft(form.stubs, new Set(["server"]), done, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function stubsLeft(
  stubs: Stub[],
  closing: ReadonlySet<string>,
  done: ReadonlySet<string>,
  t: Messages["topics"],
): Problem[] {
  return stubsToConnect(stubs, closing, done).map(
    ({ path, consumer, provider }) => ({
      place: path,
      text: t.check.connectStub(consumer, provider),
    }),
  );
}

/**
 * The topic a concession waits for.
 * @param revisit - When it is taken up again.
 * @returns Its id, or nothing if it waits for something else.
 */
function awaited(revisit: Concession["revisit"]): string {
  return revisit.kind === "topic" ? revisit.id : "";
}

/**
 * Rule 7: the PR that closes what a concession waited for pays it or moves it. Deleting
 * it does neither.
 * @param closing - The ids of the topics the PR closes.
 * @param form - What the files say.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns One problem on the file of each concession still owed.
 * @example concessionsOwed(closing, form, checkout, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function concessionsOwed(
  closing: ReadonlySet<string>,
  form: Form,
  checkout: Checkout,
  t: Messages["topics"],
): Problem[] {
  const { files, before } = checkout;
  const old = parseConcessions(
    before?.concessions ?? new Map(),
    form.topicIds,
    t,
  );

  const removed = old.concessions.filter(
    ({ path }) => !files.concessions.has(path),
  );

  return [
    ...concessionsToPay(form.concessions, closing).map(({ path, revisit }) => ({
      place: path,
      topic: awaited(revisit),
      wrong: t.check.payConcession,
    })),
    ...concessionsToPay(removed, closing).map(({ path, revisit }) => ({
      place: path,
      topic: awaited(revisit),
      wrong: t.check.removedConcession,
    })),
  ].map(({ place, topic, wrong }) => ({ place, text: wrong(topic) }));
}
