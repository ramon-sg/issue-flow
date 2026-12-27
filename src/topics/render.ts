/** @file The text `topics list` and `topics concessions` print for a person. */
import type { Messages } from "../messages/index.js";
import type { Concession } from "./concessions.js";
import type { Stub } from "./marks.js";
import { TOPICS_DIR } from "./parse.js";
import type { Topic, TopicGroup } from "./parse.js";
import type { TopicPr, TopicStatus } from "./status.js";

/** What the list shows. */
export interface Shown {
  groups: TopicGroup[];
  topics: Topic[];
  /** The open concessions that are due. */
  due: Concession[];
  pendingStubs: Stub[];
  /** The ids of the topics worked in another repo, whose state cannot be seen. */
  foreign: ReadonlySet<string>;
}

/**
 * Writes the list: the loose topics, each group with its own, what is left half done and
 * a total.
 * @param shown - What to show, in order.
 * @param statuses - The state of each topic.
 * @param t - The messages of the topics.
 * @returns The text, without a final line break.
 * @example renderList(shown, statuses, messages("es").topics)
 */
export function renderList(
  shown: Shown,
  statuses: ReadonlyMap<string, TopicStatus>,
  t: Messages["topics"],
): string {
  const { groups, topics, due, pendingStubs, foreign } = shown;

  if (topics.length === 0 && groups.length === 0) {
    return t.list.empty(TOPICS_DIR);
  }

  /**
   * The blocks of the topics of a group.
   * @param group - The group, or null for the loose ones.
   * @returns One block per topic.
   */
  const blocksOf = (group: string | null): string[] =>
    topics
      .filter((topic) => topic.group === group)
      .map((topic) =>
        topicBlock(
          { ...topic, foreign: foreign.has(topic.id) },
          statuses.get(topic.id),
          t,
        ),
      );

  const states = topics.map(({ id }) => statuses.get(id)?.state);
  const free = topics.filter(
    ({ id }) => !foreign.has(id) && statuses.get(id)?.state === "free",
  );

  return [
    ...blocksOf(null),
    ...groups.flatMap((group) => [groupBlock(group, t), ...blocksOf(group.id)]),
    ...section(
      t.list.dueTitle,
      due.map(({ slug, title }) => `${slug} · ${title}`),
    ),
    ...section(
      t.list.stubsTitle,
      pendingStubs.map(
        ({ path, consumer, provider }) => `${path}: ${consumer}, ${provider}`,
      ),
    ),
    t.list.total(
      topics.length,
      free.length,
      states.filter((state) => state === "done").length,
    ),
  ].join("\n\n");
}

/**
 * A titled list, only if it has something.
 * @param title - What heads it.
 * @param lines - What goes under it, indented.
 * @returns The block, or nothing.
 */
function section(title: string, lines: string[]): string[] {
  return lines.length === 0
    ? []
    : [[title, ...lines.map((line) => `  ${line}`)].join("\n")];
}

/**
 * The head of a group: what it wants and in which order.
 * @param group - Read from its README.
 * @param t - What to say it with.
 * @returns A heading with goal, limits and order.
 */
function groupBlock(group: TopicGroup, t: Messages["topics"]): string {
  return [
    `== ${group.id} · ${group.title} ==`,
    `  ${t.list.goal(group.goal)}`,
    `  ${t.list.outOfScope(group.outOfScope)}`,
    `  ${t.list.order(group.order)}`,
  ].join("\n");
}

/**
 * A topic: what it is, where it stands and what holds it.
 * @param topic - As its file says, and whether another repo works it.
 * @param status - Where GitHub says it stands.
 * @param t - What to say it with.
 * @returns Name, state, summary, waits and links.
 */
function topicBlock(
  topic: Topic & { foreign: boolean },
  status: TopicStatus | undefined,
  t: Messages["topics"],
): string {
  const { state = "free", issue = null, prs = [] } = status ?? {};
  const waitingFor = status?.waitingFor ?? [];
  const links = [
    ...(issue === null ? [] : [`Issue #${issue.number}`]),
    ...(prs.length === 0
      ? []
      : [`PR ${prs.map((pr) => prText(pr, t)).join(", ")}`]),
  ];

  return [
    `${topic.id} · ${topic.title}`,
    `  ${factsOf(topic, state, t)}`,
    `  ${topic.summary}`,
    ...(state === "done" || waitingFor.length === 0
      ? []
      : [`  ${t.list.waitsFor(waitingFor.join(", "))}`]),
    ...(links.length === 0 ? [] : [`  ${links.join(" · ")}`]),
  ].join("\n");
}

/**
 * Where a topic stands, its phase and its repo.
 * @param topic - As its file says, and whether another repo works it.
 * @param state - What this repo's GitHub says.
 * @param t - What to say it with.
 * @returns One line.
 */
function factsOf(
  topic: Topic & { foreign: boolean },
  state: TopicStatus["state"],
  t: Messages["topics"],
): string {
  // NOTE: free only says that this repo has no issue for it.
  const unseen = topic.foreign && state === "free";

  return [
    unseen ? t.list.ofRepo(topic.repo ?? "") : t.list.state[state],
    topic.phase,
    unseen ? null : topic.repo,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * A PR with what it asks of the person.
 * @param pr - One that works on the issue.
 * @param t - What to say it with.
 * @returns Its number, and the mark if it has one.
 */
function prText(pr: TopicPr, t: Messages["topics"]): string {
  return pr.attention === null
    ? `#${pr.number}`
    : `#${pr.number} (${t.list.attention[pr.attention]})`;
}

/**
 * Writes the open concessions.
 * @param concessions - Those to show, in order.
 * @param t - The messages of the topics.
 * @returns The text, without a final line break.
 * @example renderConcessions(open, messages("es").topics)
 */
export function renderConcessions(
  concessions: Array<Concession & { due: boolean }>,
  t: Messages["topics"],
): string {
  return concessions
    .map((one) =>
      [
        `${one.slug} · ${one.title}`,
        `  ${[t.list.origin(one.topic, one.issue, one.pr), ...(one.due ? [t.list.due] : [])].join(" · ")}`,
        `  Hoy: ${one.today}`,
        `  Completo: ${one.complete}`,
        `  Mientras tanto: ${one.meanwhile}`,
        `  Se retoma: ${revisitText(one)}`,
      ].join("\n"),
    )
    .join("\n\n");
}

/**
 * Writes a condition as the file does.
 * @param concession - As read from its file.
 * @param concession.revisit - When it is taken up again.
 * @returns The condition.
 */
function revisitText({ revisit }: Concession): string {
  if (revisit.kind === "topic") return `tema ${revisit.id}`;

  return revisit.kind === "date"
    ? `fecha ${revisit.date}`
    : `señal: ${revisit.text}`;
}
