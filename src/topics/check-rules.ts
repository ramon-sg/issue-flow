/**
 * @file The rules of `topics check`, one function each. They do not touch the disk nor
 * GitHub: they get what was read.
 */
import { closesIssue, type Pr, prIssues } from "@ramon-sg/github-rest";
import type { Messages } from "../messages/index.js";
import { parseConcessions, type Concession } from "./concessions.js";
import {
  decidedTopic,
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
import type { Repos } from "./names.js";
import { parseTopics, type Problem, type Topic } from "./parse.js";
import { shortReferences } from "./status.js";

/** What is in the checkout, and what was there when the branch started. */
export interface Checkout {
  root: string;
  /** How its files name topics; without it, only by their id. */
  repos: Repos | null;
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
  /** The id of its topic, which names its decisions file. */
  id: string;
  /** Its topic as `nameTopic` gives it: with its main repo, if it is another one. */
  name: string;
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
 * @param repos - As in `nameTopic`.
 * @returns What the files say and what is wrong.
 * @example formOf(files, changed, before.marks, messages("es").topics).problems
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function formOf(
  files: TopicFiles,
  changed: ReadonlySet<string>,
  before: ConcessionMark[],
  t: Messages["topics"],
  repos: Repos | null = null,
): Form {
  const { topics, problems } = parseTopics(files.topics, t);
  const topicIds = new Set(topics.map(({ id }) => id));
  const concessions = parseConcessions(files.concessions, topicIds, t, repos);
  const stubs = readStubs(files.stubs, topicIds, t, repos);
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
          repos,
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
    formOf(before, new Set(), [], t, checkout.repos).problems.map(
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

/** How the branches name an issue. */
export interface Named extends Pick<Worked, "prs" | "closes"> {
  /** Whether the body of a PR names it, and not only the name of a branch. */
  inBody: boolean;
}

/**
 * The numbers of the issues each branch works on, with its PR.
 * @param works - The branches and their PRs.
 * @param repo - As `owner/repo`.
 * @returns For each issue, the PRs that work on it, whether one closes it and where it
 * is named.
 * @example issueNumbers([{ branch: "feat/12-x", pr: null }], "acme/widgets").get(12)
 */
export function issueNumbers(works: Work[], repo: string): Map<number, Named> {
  const numbers = new Map<number, Named>();

  for (const { branch, pr } of works) {
    const body = shortReferences(pr?.body ?? "", repo);

    const written = new Set(prIssues("", body));

    for (const number of prIssues(branch, body)) {
      const known = numbers.get(number) ?? {
        prs: [],
        closes: false,
        inBody: false,
      };

      numbers.set(number, {
        prs: [...new Set([...known.prs, ...(pr === null ? [] : [pr.number])])],
        closes: known.closes || closesIssue(body, number),
        inBody: known.inBody || written.has(number),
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
  return worked.flatMap(({ issue, id, name, prs }) => {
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

    // NOTE: a topic of this repo with the same id has another file, or none.
    const other =
      decidedTopic(text, checkout.repos) === name
        ? []
        : [{ place: path, text: t.decisions.headTopic(name) }];

    return [...old, ...other, ...wrong];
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

/** What the PR closes and what is already met without it. */
export interface Closing {
  /** The ids of the topics the PR closes. */
  closing: ReadonlySet<string>;
  /** The ids of the topics with nothing left to do. */
  done: ReadonlySet<string>;
  /** The local date, as `YYYY-MM-DD`. */
  today: string;
}

/** A concession that waited for a topic being closed and now waits for something else. */
export interface Moved {
  now: Concession;
  /** The topic it waited for. */
  topic: string;
}

/**
 * The concessions that, when the branch started, waited for a topic being closed.
 * @param closing - The ids of the topics the PR closes.
 * @param form - What the files say.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns They, as they were.
 */
function owedBefore(
  closing: ReadonlySet<string>,
  form: Form,
  checkout: Checkout,
  t: Messages["topics"],
): Concession[] {
  const files = checkout.before?.concessions ?? new Map<string, string>();
  const { concessions } = parseConcessions(
    files,
    form.topicIds,
    t,
    checkout.repos,
  );

  return concessionsToPay(concessions, closing);
}

/**
 * The open concessions whose condition the branch changed away from a topic being closed.
 * @param closing - The ids of the topics the PR closes.
 * @param form - What the files say.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns Each one as it is now, with the topic it waited for.
 * @example movedConcessions(closing, form, checkout, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function movedConcessions(
  closing: ReadonlySet<string>,
  form: Form,
  checkout: Checkout,
  t: Messages["topics"],
): Moved[] {
  return owedBefore(closing, form, checkout, t).flatMap((old) => {
    const now = form.concessions.find(({ path }) => path === old.path);

    // NOTE: one still waiting for a topic being closed is reported as owed.
    return now === undefined ||
      now.status === "paid" ||
      closing.has(awaited(now.revisit))
      ? []
      : [{ now, topic: awaited(old.revisit) }];
  });
}

/**
 * What is wrong with the new condition of a moved concession.
 * @param moved - The concession.
 * @param closing - What is already met.
 * @param t - The messages of the topics.
 * @returns It needs a reason and a condition still to come.
 */
function movedProblems(
  moved: Moved,
  closing: Closing,
  t: Messages["topics"],
): Problem[] {
  const { now, topic } = moved;
  const { revisit, path: place } = now;
  const met =
    (revisit.kind === "date" && revisit.date <= closing.today) ||
    closing.done.has(awaited(revisit));

  if (!revisit.reason) return [{ place, text: t.check.noReason(topic) }];

  return met ? [{ place, text: t.check.alreadyMet(topic) }] : [];
}

/**
 * Rule 7: the PR that closes what a concession waited for pays it or gives it another
 * condition, with its reason and still to come. Deleting it does neither.
 * @param closed - What the PR closes and what is already met.
 * @param form - What the files say.
 * @param checkout - What was read.
 * @param t - The messages of the topics.
 * @returns One problem on the file of each concession still owed.
 * @example concessionsOwed(closed, form, checkout, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- separate readings, with the messages last as everywhere here
export function concessionsOwed(
  closed: Closing,
  form: Form,
  checkout: Checkout,
  t: Messages["topics"],
): Problem[] {
  const { closing } = closed;
  const waiting = concessionsToPay(form.concessions, closing).map(
    ({ path, revisit }) => ({
      place: path,
      text: t.check.payConcession(awaited(revisit)),
    }),
  );

  const removed = owedBefore(closing, form, checkout, t)
    .filter(({ path }) => !checkout.files.concessions.has(path))
    .map(({ path, revisit }) => ({
      place: path,
      text: t.check.removedConcession(awaited(revisit)),
    }));

  return [
    ...waiting,
    ...removed,
    ...movedConcessions(closing, form, checkout, t).flatMap((moved) =>
      movedProblems(moved, closed, t),
    ),
  ];
}
