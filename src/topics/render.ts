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
  due: GroupConcession[];
  pendingStubs: Stub[];
}

/** A concession and, if it is not of the main one, the repo that holds its file. */
export type GroupConcession = Concession & { elsewhere: string | null };

/** The C0 and C1 control characters: a terminal takes them as orders. */
const CONTROLS = /\p{Cc}/gu;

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
  const { groups, topics, due, pendingStubs } = shown;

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
      .map((topic) => topicBlock(topic, statuses.get(topic.id), t));

  const states = topics.map(({ id }) => statuses.get(id)?.state);

  return [
    ...blocksOf(null),
    ...groups.flatMap((group) => [groupBlock(group, t), ...blocksOf(group.id)]),
    ...section(
      t.list.dueTitle,
      due.map(({ slug, title, elsewhere }) =>
        elsewhere === null
          ? `${slug} · ${title}`
          : printable(`${slug} · ${title} · ${elsewhere}`),
      ),
    ),
    ...section(
      t.list.stubsTitle,
      pendingStubs.map(
        ({ path, consumer, provider }) => `${path}: ${consumer}, ${provider}`,
      ),
    ),
    t.list.total(
      topics.length,
      states.filter((state) => state === "free").length,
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
 * @param topic - As its file says.
 * @param status - Where GitHub says it stands.
 * @param t - What to say it with.
 * @returns Name, state, summary, waits and links.
 */
function topicBlock(
  topic: Topic,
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
 * @param topic - As its file says.
 * @param state - What the GitHub of its repo says.
 * @param t - What to say it with.
 * @returns One line.
 */
function factsOf(
  topic: Topic,
  state: TopicStatus["state"],
  t: Messages["topics"],
): string {
  return [t.list.state[state], topic.phase, topic.repo]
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
  concessions: Array<GroupConcession & { due: boolean }>,
  t: Messages["topics"],
): string {
  return concessions
    .map((one) => {
      const lines = [
        `${one.slug} · ${one.title}`,
        `  ${[
          t.list.origin(one.topic, one.issue, one.pr),
          ...(one.elsewhere === null ? [] : [one.elsewhere]),
          ...(one.due ? [t.list.due] : []),
        ].join(" · ")}`,
        `  Hoy: ${one.today}`,
        `  Completo: ${one.complete}`,
        `  Mientras tanto: ${one.meanwhile}`,
        `  Se retoma: ${revisitText(one)}`,
      ];

      // NOTE: the text of another repo is not of whoever runs this.
      return (one.elsewhere === null ? lines : lines.map(printable)).join("\n");
    })
    .join("\n\n");
}

/**
 * A line without control characters.
 * @param line - Without its end.
 * @returns It, safe to print.
 */
export function printable(line: string): string {
  return line.replaceAll(CONTROLS, "");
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
