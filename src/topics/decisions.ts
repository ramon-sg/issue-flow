/**
 * @file The shape of the decisions file of each topic
 * (`docs/topics/decisions/<id>.md`): a frontmatter with its topic, issue and PRs, and the
 * sections "Decisiones" and "Cambios" with numbered entries. It does not touch the disk.
 * Section and field names are Spanish in both languages.
 */
import type { Messages } from "../messages/index.js";
import {
  fieldBlockEnd,
  frontmatter,
  readFields,
  sectionLines,
  splitFrontmatter,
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
import { mayExist, nameTopic, type Repos } from "./names.js";
import { DECISIONS_DIR } from "./parse.js";
import type { Problem } from "./parse.js";

/** A decision as data. */
export interface Decision {
  title: string;
  risk: string | null;
  decidedBy: string;
  source: string;
  discarded: string | null;
  /** What it says besides its fields. */
  text: string;
}

/** A required section and the fields of each of its entries. */
interface SectionRule {
  title: string;
  required: string[];
  optional: string[];
}

const SOURCE_FIELD = "Fuente";

/** The number that opens the heading of an entry, with what comes before it. */
const ENTRY_NUMBER = /^ {0,3}###[ \t]*(?:\d+[.)])?/u;

const SECTIONS: SectionRule[] = [
  {
    title: "Decisiones",
    required: [SOURCE_FIELD, "Decidió"],
    optional: ["Riesgo", "Se descartó"],
  },
  {
    title: "Cambios",
    required: ["Pidió", "Antes", "Ahora"],
    optional: ["Por qué"],
  },
];

const NAMES: FieldNames = {
  known: new Map(
    SECTIONS.flatMap(({ required, optional }) => [
      ...required,
      ...optional,
    ]).map((name) => [name.toLowerCase(), name]),
  ),
  optional: new Set(SECTIONS.flatMap(({ optional }) => optional)),
};

/** Where a decision comes from. */
const SOURCES = [
  "pedido",
  "issue",
  "grupo",
  "decidido",
  "plan",
  "diseño",
  "código",
  "propia",
];

/** Sources that are a document or a file: it has to be named. */
const CITED_SOURCES = new Set(["decidido", "plan", "diseño", "código"]);

/** Something that can be opened: a file, a link, an issue or a section. */
const CITATION = /`[^`]+`|\]\([^)]+\)|#\d+|§/u;

const SOURCE = /^(\S+)(?:\s+—\s+(\S.*))?$/u;
const ENTRY_HEADING = /^### (\d+)\. \S/u;

/** A line that heads an entry, well written or not; indented further it is code. */
const ENTRY_LIKE = /^ {0,3}###(?!#)/u;

/** A numbered heading of another level: an entry gone wrong if none is open. */
const WRONG_LEVEL = /^ {0,3}#{2,}\s*\d+[.)]/u;

/** A numbered `##` heading: an entry that would be a section of its own. */
const LEVEL_TWO = /^ {0,3}##\s*\d+[.)]/u;

const NO_ENTRIES = /^Ningun[ao]\.$/u;
const NUMBER = /^\d+$/u;
const PRS = /^\[\d+(?:, ?\d+)*\]$/u;

/**
 * Where the decisions of a topic are written.
 * @param id - The id of the topic.
 * @returns The path from the repo's root.
 * @example decisionsPath("connect-mac") // "docs/topics/decisions/connect-mac.md"
 */
export function decisionsPath(id: string): string {
  return `${DECISIONS_DIR}/${id}.md`;
}

/**
 * Checks the shape of the decisions file of a topic.
 * @param id - The id of the topic, from the name of the file.
 * @param text - The content of the file.
 * @param topicIds - The ids of the topics that exist.
 * @param t - The messages of the topics.
 * @param repos - As in `nameTopic`. The file of a topic of another main repo has its id too,
 * and names that repo in its frontmatter.
 * @returns What is wrong; nothing if it is fine.
 * @example decisionProblems("connect-mac", text, ids, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- what is read, what it may name, the words and from where
export function decisionProblems(
  id: string,
  text: string,
  topicIds: ReadonlySet<string>,
  t: Messages["topics"],
  repos: Repos | null = null,
): Problem[] {
  const { head, body } = splitFrontmatter(text);
  const content = body.join("\n");
  const values = frontmatter(text);
  const topic = decidedTopic(text, repos);
  const elsewhere = topic.endsWith(`:${id}`) && mayExist(topic, topicIds);

  if (elsewhere || topic === id) values.set("topic", id);

  return inFile(id, [
    ...(elsewhere || topicIds.has(id) ? [] : [t.decisions.noTopic(id)]),
    ...headProblems(id, values, t),
    ...frontmatterProblems(head, ["topic", "issue", "prs"], t.parse),
    ...unclosedFence(body, t.parse),
    ...SECTIONS.flatMap((rule) => sectionProblems(content, rule, t)),
    ...outsideProblems(withoutFences(body), t),
  ]);
}

/**
 * Reads the decisions of a file, well written or not: a field that is missing comes empty.
 * @param text - The content of the file.
 * @returns One per entry of "Decisiones", in order.
 * @example readDecisions(text)[0]?.risk // "permisos"
 */
export function readDecisions(text: string): Decision[] {
  const lines = sectionLines(text, "Decisiones") ?? [];
  const visible = withoutFences(lines);
  const starts = visible.flatMap((line, index) =>
    ENTRY_LIKE.test(line) ? [index] : [],
  );

  return starts.map((start, position) => {
    const next = starts[position + 1];
    const body = lines.slice(start + 1, next);
    const shown = visible.slice(start + 1, next);
    const end = fieldBlockEnd(shown, 0);
    // NOTE: only the lines of a code block differ from those shown: among the fields, they
    // are text, with their blank lines.
    const code = body
      .slice(0, end)
      .filter((line, index) => line !== shown[index] || line.trim() === "");

    const fields = new Map(readFields(shown.slice(0, end)).fields);

    /**
     * Takes a field out, so what is left goes to the text.
     * @param name - As the file writes it.
     * @returns Its value; null without one.
     */
    const take = (name: string): string | null => {
      const value = fields.get(name) ?? "";
      fields.delete(name);

      return value === "" ? null : value;
    };

    const known = {
      title: (lines[start] ?? "").replace(ENTRY_NUMBER, "").trim(),
      risk: take("Riesgo"),
      decidedBy: take("Decidió") ?? "",
      source: take(SOURCE_FIELD) ?? "",
      discarded: take("Se descartó"),
    };

    const others = [...fields].map(([name, value]) => `- ${name}: ${value}`);

    return {
      ...known,
      text: [...others, "", ...code, ...body.slice(end)].join("\n").trim(),
    };
  });
}

/**
 * Tells which topic a decisions file says it is of.
 * @param text - Its content.
 * @param repos - As in `nameTopic`.
 * @returns The name, as `nameTopic` gives it; empty without one.
 * @example decidedTopic("---\ntopic: list\n---", null) // "list"
 */
export function decidedTopic(text: string, repos: Repos | null): string {
  return nameTopic(frontmatter(text).get("topic") ?? "", repos);
}

/**
 * The file must name the issue and, if given, the PR.
 * @param id - The id of the topic.
 * @param text - The content of its decisions file.
 * @param issue - The issue of the branch.
 * @param pr - The PR of the branch, or null if it is not known.
 * @param t - The messages of the topics.
 * @returns What is wrong; nothing if both are named.
 * @example referenceProblems("connect-mac", text, 12, 20, messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function referenceProblems(
  id: string,
  text: string,
  issue: number,
  pr: number | null,
  t: Messages["topics"],
): Problem[] {
  const head = frontmatter(text);
  const prs = head.get("prs")?.match(/\d+/gu) ?? [];

  return inFile(id, [
    ...(Number(head.get("issue")) === issue
      ? []
      : [t.decisions.wrongIssue(issue)]),
    ...(pr === null || prs.some((written) => Number(written) === pr)
      ? []
      : [t.decisions.missingPr(pr)]),
  ]);
}

/**
 * Places the problems in the decisions file of a topic.
 * @param id - The id of the topic.
 * @param texts - What is wrong.
 * @returns The problems.
 */
function inFile(id: string, texts: string[]): Problem[] {
  return texts.map((text) => ({ place: decisionsPath(id), text }));
}

/**
 * Checks the values of the frontmatter.
 * @param id - The id of the topic.
 * @param head - What the frontmatter says.
 * @param t - The messages.
 * @returns What is missing or badly written.
 */
function headProblems(
  id: string,
  head: ReadonlyMap<string, string>,
  t: Messages["topics"],
): string[] {
  return [
    ...(head.get("topic") === id ? [] : [t.decisions.headTopic(id)]),
    ...(NUMBER.test(head.get("issue") ?? "") ? [] : [t.decisions.headIssue]),
    ...(PRS.test(head.get("prs") ?? "") ? [] : [t.decisions.headPrs]),
  ];
}

/**
 * Checks a section: that it is there once, says something and has complete entries in
 * order.
 * @param content - The file without its frontmatter.
 * @param rule - The section expected.
 * @param t - The messages.
 * @returns What is wrong.
 */
function sectionProblems(
  content: string,
  rule: SectionRule,
  t: Messages["topics"],
): string[] {
  const lines = sectionLines(content, rule.title);

  if (lines === null) return [t.decisions.noSection(rule.title)];

  const times = withoutFences(content.split("\n")).filter(
    (line) => line.trimEnd() === `## ${rule.title}`,
  ).length;

  const visible = withoutFences(lines);
  const first = visible.findIndex(
    (line) => ENTRY_LIKE.test(line) || WRONG_LEVEL.test(line),
  );

  const headings = visible.flatMap((line, index) =>
    index === first || ENTRY_LIKE.test(line) ? [index] : [],
  );

  const empty =
    headings.length === 0 && !NO_ENTRIES.test(lines.join("").trim());

  return [
    ...(times > 1 ? [t.parse.repeatedSection(rule.title)] : []),
    ...(empty ? [t.decisions.noEntries(rule.title)] : []),
    ...strayFields(visible.slice(0, headings[0]), t.decisions, NAMES),
    ...headings.flatMap((start, position) =>
      entryProblems(
        visible.slice(start, headings[position + 1]),
        position + 1,
        rule,
        t,
      ),
    ),
  ];
}

/**
 * Checks an entry: its heading, its number, its fields and, if it has one, its source.
 * @param lines - Its lines without code blocks, from its heading.
 * @param expected - The number it should have.
 * @param rule - The section it is in.
 * @param t - The messages.
 * @returns What is wrong.
 */
function entryProblems(
  lines: string[],
  expected: number,
  rule: SectionRule,
  t: Messages["topics"],
): string[] {
  const [heading = "", ...rest] = lines;
  const written = ENTRY_HEADING.exec(heading)?.[1];
  const end = fieldBlockEnd(rest, 0);
  const block = rest.slice(0, end);
  const { fields } = readFields(block);
  const source = fields.get(SOURCE_FIELD) ?? "";
  const names = [...rule.required, ...rule.optional];

  const problems = [
    ...(written === undefined || Number(written) === expected
      ? []
      : [t.decisions.wrongNumber(expected)]),
    ...missingFields(fields, rule.required, t.parse),
    ...ignoredFields(block, names, t.parse),
    ...strayFields(
      [...notFields(block), ...rest.slice(end)],
      t.decisions,
      NAMES,
    ),
    ...(source === "" || !rule.required.includes(SOURCE_FIELD)
      ? []
      : sourceProblems(source, t)),
  ];

  const misleveled = rest.filter((line) => LEVEL_TWO.test(line));

  return [
    ...(written === undefined ? [t.decisions.badHeading(heading.trim())] : []),
    ...misleveled.map((line) => t.decisions.badHeading(line.trim())),
    ...problems.map((problem) =>
      t.decisions.inEntry(rule.title, expected, problem),
    ),
  ];
}

/**
 * Checks where a decision says it comes from.
 * @param value - The value of "Fuente".
 * @param t - The messages.
 * @returns What is wrong.
 */
function sourceProblems(value: string, t: Messages["topics"]): string[] {
  const [, source = "", detail] = SOURCE.exec(value) ?? [];

  if (!SOURCES.includes(source)) return [t.decisions.unknownSource(SOURCES)];

  if (detail === undefined) return [t.decisions.noDetail(source)];

  return CITED_SOURCES.has(source) && !CITATION.test(detail)
    ? [t.decisions.noCitation(source)]
    : [];
}

/**
 * Finds what is lost outside the two sections: fields, and numbered `##` headings.
 * @param lines - The file without its frontmatter nor code blocks.
 * @param t - The messages.
 * @returns One problem per line.
 */
function outsideProblems(lines: string[], t: Messages["topics"]): string[] {
  const titles = new Set(SECTIONS.map(({ title }) => `## ${title}`));
  let inside = false;

  const outside = lines.filter((line) => {
    if (/^##? /u.test(line)) inside = titles.has(line.trimEnd());

    return !inside;
  });

  return [
    ...outside
      .filter((line) => LEVEL_TWO.test(line))
      .map((line) => t.decisions.badHeading(line.trim())),
    ...strayFields(outside, t.decisions, NAMES),
  ];
}
