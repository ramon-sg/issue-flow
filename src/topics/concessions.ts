/**
 * @file Reads the concessions of `docs/topics/concessions/`, one per file: something
 * delivered short on purpose, with what is missing and when to take it up again. It does
 * not touch the disk. Field names are Spanish in both languages.
 */
import type { Messages } from "../messages/index.js";
import {
  fieldBlockEnd,
  frontmatter,
  readFields,
  splitFrontmatter,
  titleIndex,
  titleOf,
  withoutFences,
} from "./fields.js";
import {
  frontmatterProblems,
  ignoredFields,
  missingFields,
  notFields,
  strayFields,
  unclosedFence,
} from "./field-checks.js";
import type { FieldNames } from "./field-checks.js";
import { CONCESSIONS_DIR, SLUG } from "./parse.js";
import type { Problem } from "./parse.js";

/** When a concession is taken up again. */
export type Revisit = Condition & {
  /** Why, as written after " — "; the parser gives null without one. */
  reason?: string | null;
};

/** What has to happen to take it up again. */
type Condition =
  | { kind: "topic"; id: string }
  | { kind: "date"; date: string }
  | { kind: "signal"; text: string };

/** Something delivered short on purpose. */
export interface Concession {
  slug: string;
  path: string;
  title: string;
  topic: string;
  issue: number;
  pr: number;
  status: "open" | "paid";
  /** Whether the code has to carry its mark. */
  code: boolean;
  today: string;
  complete: string;
  meanwhile: string;
  revisit: Revisit;
}

const FIELDS = {
  today: "Hoy",
  complete: "Completo",
  meanwhile: "Mientras tanto",
  revisit: "Se retoma",
} as const;

const NAMES: FieldNames = {
  known: new Map(
    Object.values(FIELDS).map((name) => [name.toLowerCase(), name]),
  ),
  optional: new Set(),
};

const KEYS = ["topic", "issue", "pr", "status", "code"];

/** The file that explains the folder; never a concession. */
const README = "README.md";

const EXTENSION = ".md";

const NUMBER = /^\d+$/u;

/**
 * What parts a condition from its reason. A match only starts where the spaces do, so a
 * long run of them is read once and not once per space.
 */
const REASON = /(?<!\s)\s+—\s+/u;

const ON_TOPIC =
  /^tema (`?)((?:[\w.-]+\/[\w.-]+:)?[a-z0-9]+(?:-[a-z0-9]+)*)\1$/u;

const ON_DATE = /^fecha (\d{4}-\d{2}-\d{2})$/u;
const ON_SIGNAL = /^señal:\s*(\S.*)$/u;

/**
 * Where the files are read from, when topics can be named with their main repo, as
 * `owner/name:id`.
 */
export interface Repos {
  /** The main repo, the one of the topics. */
  main: string;
  /** The one that holds the files. */
  here: string;
}

/**
 * Reads every concession and checks each one. Only the Markdown files right inside the
 * concessions folder are read; the rest of the topics folder is checked with the topics.
 * @param files - The content of each file, by its path from the repo's root.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages of the topics.
 * @param repos - Without them a topic is only named by its id.
 * @returns The concessions, also the ones with problems, and those problems. A topic of
 * the main repo is given by its id; with `repos`, any other as `owner/name:id`.
 * @example parseConcessions(files, ids, messages("es").topics).concessions
 */
// oxlint-disable-next-line eslint/max-params -- what is read, what it may name, the words and from where
export function parseConcessions(
  files: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
  repos: Repos | null = null,
): { concessions: Concession[]; problems: Problem[] } {
  const parsed = [...files]
    .filter(([path]) => isConcession(path))
    .map(([path, text]) => parseConcession(path, text, { topicIds, repos }, t));

  return {
    concessions: parsed.map(({ concession }) => concession),
    problems: parsed.flatMap(({ problems }) => problems),
  };
}

/**
 * Finds the open concessions whose topic is done or whose date came.
 * @param all - Open and paid, of any topic.
 * @param done - The ids of the topics with nothing left to do.
 * @param today - The local date, as `YYYY-MM-DD`.
 * @returns Those that are due; a signal is only noticed by a person.
 * @example dueConcessions(concessions, new Set(["keychain"]), "2027-01-10")
 */
export function dueConcessions(
  all: Concession[],
  done: ReadonlySet<string>,
  today: string,
): Concession[] {
  return all.filter(
    ({ status, revisit }) =>
      status === "open" &&
      ((revisit.kind === "topic" && done.has(revisit.id)) ||
        (revisit.kind === "date" && revisit.date <= today)),
  );
}

/**
 * Tells whether a file is a concession.
 * @param path - Its path from the repo's root.
 * @returns Whether it is read as one.
 */
function isConcession(path: string): boolean {
  const name = path.slice(CONCESSIONS_DIR.length + 1);

  return (
    path.startsWith(`${CONCESSIONS_DIR}/`) &&
    !name.includes("/") &&
    name.endsWith(EXTENSION) &&
    name !== README
  );
}

/**
 * Reads a concession.
 * @param path - Its file; the slug comes from its name.
 * @param text - Its content.
 * @param known - The topics that exist and how they are named.
 * @param known.topicIds - The ids of the topics that exist.
 * @param known.repos - As in `parseConcessions`.
 * @param t - The messages.
 * @returns The concession, with blanks for what is missing, and what is wrong. A
 * condition badly written is kept as a signal, which is never due.
 */
function parseConcession(
  path: string,
  text: string,
  known: { topicIds: ReadonlySet<string>; repos: Repos | null },
  t: Messages["topics"],
): { concession: Concession; problems: Problem[] } {
  const { topicIds, repos } = known;
  const slug = path.slice(CONCESSIONS_DIR.length + 1, -EXTENSION.length);
  const { head, body } = splitFrontmatter(text);
  const values = frontmatter(text);
  const topic = nameTopic(values.get("topic") ?? "", repos);

  if (topic !== "") values.set("topic", topic);
  const title = titleOf(body.join("\n"));
  const start = titleIndex(body) + 1;
  const end = fieldBlockEnd(body, start);
  const block = body.slice(start, end);
  const { fields } = readFields(block);
  const written = fields.get(FIELDS.revisit) ?? "";
  const revisit = readRevisit(written, repos);
  const names = Object.values(FIELDS);

  const problems = [
    ...(SLUG.test(slug) ? [] : [t.parse.fileSlug]),
    ...headProblems(values, topicIds, t),
    ...frontmatterProblems(head, KEYS, t.parse),
    ...unclosedFence(body, t.parse),
    ...(title === "" ? [t.parse.noTitle] : []),
    ...missingFields(fields, names, t.parse),
    ...ignoredFields(block, names, t.parse),
    ...strayFields(
      [
        ...notFields(block),
        ...withoutFences([...body.slice(0, start), ...body.slice(end)]),
      ],
      t.concessions,
      NAMES,
    ),
    ...revisitProblems(written, revisit, topicIds, t),
  ];

  return {
    concession: {
      slug,
      path,
      title,
      topic,
      issue: readNumber(values.get("issue")),
      pr: readNumber(values.get("pr")),
      status: values.get("status") === "paid" ? "paid" : "open",
      code: values.get("code") !== "none",
      today: fields.get(FIELDS.today) ?? "",
      complete: fields.get(FIELDS.complete) ?? "",
      meanwhile: fields.get(FIELDS.meanwhile) ?? "",
      revisit: revisit ?? { kind: "signal", text: written, reason: null },
    },
    problems: problems.map((problem) => ({ place: path, text: problem })),
  };
}

/**
 * Reads the number of an issue or of a PR.
 * @param value - What the frontmatter says.
 * @returns The number; 0 if it is missing or is no number.
 */
function readNumber(value = ""): number {
  return NUMBER.test(value) ? Number(value) : 0;
}

/**
 * Checks the values of the frontmatter.
 * @param head - What the frontmatter says.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages.
 * @returns What is missing or badly written.
 */
function headProblems(
  head: ReadonlyMap<string, string>,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
): string[] {
  const topic = head.get("topic") ?? "";
  const unknown = topicIds.has(topic) ? [] : [t.concessions.noTopic(topic)];

  return [
    ...(topic === "" ? [t.concessions.headTopic] : unknown),
    ...(NUMBER.test(head.get("issue") ?? "") ? [] : [t.concessions.headIssue]),
    ...(NUMBER.test(head.get("pr") ?? "") ? [] : [t.concessions.headPr]),
    ...(["open", "paid"].includes(head.get("status") ?? "")
      ? []
      : [t.concessions.badStatus]),
    ...((head.get("code") ?? "none") === "none" ? [] : [t.concessions.badCode]),
  ];
}

/**
 * Reads when a concession is taken up again, and why.
 * @param value - What "Se retoma" says.
 * @param repos - As in `parseConcessions`.
 * @returns The condition and its reason; null if it has none of the three shapes.
 */
function readRevisit(value: string, repos: Repos | null): Revisit | null {
  const [condition = "", ...reasons] = value.split(REASON);

  if (/\s—$/u.test(condition)) return null;

  const read = readCondition(condition, repos);

  return read === null
    ? null
    : { ...read, reason: reasons.join(" — ") || null };
}

/**
 * Reads the condition of "Se retoma", without its reason.
 * @param condition - What comes before the reason.
 * @param repos - As in `parseConcessions`; without them a repo is badly written.
 * @returns It; null if it has none of the three shapes.
 */
function readCondition(
  condition: string,
  repos: Repos | null,
): Condition | null {
  const id = ON_TOPIC.exec(condition)?.[2];

  if (id !== undefined) {
    return repos === null && id.includes(":")
      ? null
      : { kind: "topic", id: nameTopic(id, repos) };
  }

  const date = ON_DATE.exec(condition)?.[1];

  if (date !== undefined) {
    return isCalendarDate(date) ? { kind: "date", date } : null;
  }

  const text = ON_SIGNAL.exec(condition)?.[1];

  return text === undefined ? null : { kind: "signal", text };
}

/**
 * Writes the name of a topic as the main repo does: its own by the id alone.
 * @param written - `id` or `owner/name:id`; a plain one is of the repo of the file.
 * @param repos - As in `parseConcessions`; without them it stays as written.
 * @returns The id if the topic is of the main repo, `owner/name:id` if not.
 */
function nameTopic(written: string, repos: Repos | null): string {
  if (repos === null || written === "") return written;
  const colon = written.indexOf(":");
  const repo = colon === -1 ? repos.here : written.slice(0, colon);
  const id = written.slice(colon + 1);

  return repo.toLowerCase() === repos.main.toLowerCase() ? id : `${repo}:${id}`;
}

/**
 * Tells whether a date exists in the calendar.
 * @param date - Written as `YYYY-MM-DD`.
 * @returns False for days such as February 31.
 */
function isCalendarDate(date: string): boolean {
  const time = Date.parse(`${date}T00:00:00Z`);

  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(date);
}

/**
 * Checks what was read from "Se retoma".
 * @param written - Its value; empty is reported as a missing field.
 * @param revisit - The condition, or null if it could not be read.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages.
 * @returns What is wrong.
 */
function revisitProblems(
  written: string,
  revisit: Revisit | null,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
): string[] {
  if (written === "") return [];
  if (revisit === null) return [t.concessions.badRevisit(written)];

  return revisit.kind === "topic" && !topicIds.has(revisit.id)
    ? [t.concessions.noTopic(revisit.id)]
    : [];
}
