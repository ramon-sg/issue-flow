/**
 * @file The field names of topics and groups, and the checks that keep what is written
 * in a file of topics from being silently lost.
 */
import type { Messages } from "../messages/index.js";
import { readFields, withoutFences } from "./fields.js";

/** The messages about what is badly written. */
export type Texts = Messages["topics"]["parse"];

export const PHASE = "Fase";
export const REPO = "Repo";

export const TOPIC_FIELDS = {
  summary: "En simple",
  waitsFor: "Espera a",
  invents: "Inventa",
  doneWhen: "Hecho cuando",
} as const;

export const GROUP_FIELDS = {
  goal: "Objetivo",
  outOfScope: "Fuera",
  order: "Orden",
} as const;

export const GUIDELINES_TITLE = "Ante la duda";

export const GUIDELINE_FIELDS = {
  prioritize: "Priorizar",
  sources: "Fuentes",
  neverConcede: "No se concede",
  stopAndAsk: "Parar y preguntar",
} as const;

/** Every field a topic or a group can have, by its name in lower case. */
const KNOWN_FIELDS = new Map(
  [
    ...Object.values(TOPIC_FIELDS),
    REPO,
    PHASE,
    ...Object.values(GROUP_FIELDS),
    ...Object.values(GUIDELINE_FIELDS),
  ].map((name) => [name.toLowerCase(), name]),
);

/** The fields a kind of file has, to find them written where they are not read. */
export interface FieldNames {
  /** Each name by itself in lower case. */
  known: ReadonlyMap<string, string>;
  /** Those that nothing would miss if they were not read. */
  optional: ReadonlySet<string>;
}

const TOPIC_NAMES: FieldNames = {
  known: KNOWN_FIELDS,
  optional: new Set([REPO, PHASE]),
};

/** A line of a frontmatter that is read, or a comment or a blank one. */
const HEAD_LINE = /^(?:[^\s:#][^:]*:.*|\s*(?:#.*)?)$/u;

/** The mark that makes a line a list item. */
const LIST_MARK = /^\s*[-*+]\s+/u;

/** Every mark before the name of a line, with or without a space after it. */
const MARKS = /^\s*(?:(?:[-*+>]|\d+[.)])\s*)*/u;

/**
 * Finds the fields that are missing or empty.
 * @param fields - The fields read.
 * @param names - The ones that have to be there.
 * @param t - The messages.
 * @returns One problem per field.
 */
export function missingFields(
  fields: ReadonlyMap<string, string>,
  names: string[],
  t: Texts,
): string[] {
  return names
    .filter((name) => (fields.get(name) ?? "") === "")
    .map((name) => t.missingField(name));
}

/**
 * Reports an optional phase written without a value.
 * @param fields - The fields read.
 * @param t - The messages.
 * @returns The problem, or nothing.
 */
export function emptyPhase(
  fields: ReadonlyMap<string, string>,
  t: Texts,
): string[] {
  return fields.get(PHASE) === "" ? [t.missingField(PHASE)] : [];
}

/**
 * Finds the fields whose value would be lost: unknown names and repeated ones.
 * @param lines - The lines of a block.
 * @param known - The names that are read in it.
 * @param t - The messages.
 * @returns One problem per name.
 */
export function ignoredFields(
  lines: string[],
  known: string[],
  t: Texts,
): string[] {
  const names = lines.flatMap((line) => [...readFields([line]).fields.keys()]);
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  const unknown = names.filter((name) => !known.includes(name));

  return [
    ...[...new Set(unknown)].map((name) => t.unknownField(name, known)),
    ...[...new Set(repeated)].map((name) => t.repeatedField(name)),
  ];
}

/**
 * The lines of a block that are not a field themselves, such as continuations.
 * @param lines - The lines of a block of fields.
 * @returns Those lines.
 */
export function notFields(lines: string[]): string[] {
  return lines.filter((line) => readFields([line]).fields.size === 0);
}

/**
 * Finds the lines written as a known field where they are not read as one: indented,
 * after the block of fields, in bold or without the dash. Prose may start with a name
 * and a colon, so only a list item counts, except for the optional fields: losing one
 * of those would go unnoticed.
 * @param lines - Lines that are no field.
 * @param t - The messages.
 * @param names - The fields to look for; the ones of topics and groups by default.
 * @returns One problem per line.
 */
export function strayFields(
  lines: string[],
  t: Pick<Texts, "strayField">,
  names: FieldNames = TOPIC_NAMES,
): string[] {
  return lines.flatMap((line) => {
    const item = LIST_MARK.test(line);
    const plain = line.replace(MARKS, "").replaceAll(/[*_`]/gu, "");
    const written = plain.slice(0, Math.max(plain.indexOf(":"), 0));
    const name = names.known.get(written.trim().toLowerCase());
    const lost = name !== undefined && (item || names.optional.has(name));

    return lost ? [t.strayField(name)] : [];
  });
}

/**
 * Finds what would be lost in a frontmatter: lines that are no `key: value`, unknown
 * keys and repeated ones.
 * @param head - The lines of the frontmatter.
 * @param known - The keys that are read.
 * @param t - The messages.
 * @returns One problem per line and per key.
 */
export function frontmatterProblems(
  head: string[],
  known: string[],
  t: Texts,
): string[] {
  const keys = head.flatMap((line) =>
    /^[^\s:#][^:]*:/u.test(line)
      ? [line.slice(0, line.indexOf(":")).trim()]
      : [],
  );

  const repeated = keys.filter((key, index) => keys.indexOf(key) !== index);
  const unknown = keys.filter((key) => !known.includes(key));

  return [
    ...head
      .filter((line) => !HEAD_LINE.test(line))
      .map((line) => t.unreadEntry(line.trim())),
    ...[...new Set(unknown)].map((key) => t.unknownKey(key, known)),
    ...[...new Set(repeated)].map((key) => t.repeatedField(key)),
  ];
}

/**
 * Reports a code block that is never closed: nothing after it would be read.
 * @param lines - The lines of a text.
 * @param t - The messages.
 * @returns The problem, or nothing.
 */
export function unclosedFence(lines: string[], t: Texts): string[] {
  return withoutFences([...lines, "after"]).at(-1) === ""
    ? [t.unclosedFence]
    : [];
}
