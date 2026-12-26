/**
 * @file Reads the topics of `docs/topics/`, one per file, loose or in the folder of a
 * group, and finds the ones that are badly written or badly chained. It does not touch
 * the disk: it gets the content of each file. Field and section names are Spanish in
 * both languages.
 */
import type { Messages } from "../messages/index.js";
import type { MarkdownFields } from "./fields.js";
import { readFields, sectionLines, titleOf, toLines } from "./fields.js";

/** The folder with one file per topic. */
export const TOPICS_DIR = "docs/topics";

/** The folder with the decisions of each topic; not a group. */
export const DECISIONS_DIR = `${TOPICS_DIR}/decisions`;

/** The folder with one file per concession; not a group. */
export const CONCESSIONS_DIR = `${TOPICS_DIR}/concessions`;

/** How the id of a topic or of a group is written. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Something badly written; `place` is a file or folder from the repo's root. */
export interface Problem {
  place: string;
  text: string;
}

/** A short piece of work that can become an issue. */
export interface Topic {
  id: string;
  path: string;
  group: string | null;
  title: string;
  summary: string;
  phase: string | null;
  repo: string | null;
  waitsFor: string[];
  invents: string[];
  doneWhen: string;
  description: string;
}

/** What a group says to do when in doubt. */
export interface Guidelines {
  prioritize: string;
  sources: string;
  neverConcede: string;
  stopAndAsk: string;
}

/** A folder of topics that together achieve something. */
export interface TopicGroup {
  id: string;
  path: string;
  title: string;
  goal: string;
  outOfScope: string;
  order: string;
  phase: string | null;
  guidelines: Guidelines;
}

/** What was read, also the items with problems, and those problems. */
export interface ParsedTopics {
  topics: Topic[];
  groups: TopicGroup[];
  problems: Problem[];
}

/** The messages of this module. */
type Texts = Messages["topics"]["parse"];

/** An item read from a file and what is wrong in it. */
interface Parsed<Item> {
  item: Item;
  problems: Problem[];
}

/** A file and the folders it is in, from the topics folder. */
interface Located {
  file: string;
  text: string;
  folders: string[];
}

const PHASE = "Fase";
const REPO = "Repo";

const TOPIC_FIELDS = {
  summary: "En simple",
  waitsFor: "Espera a",
  invents: "Inventa",
  doneWhen: "Hecho cuando",
} as const;

const GROUP_FIELDS = {
  goal: "Objetivo",
  outOfScope: "Fuera",
  order: "Orden",
} as const;

const GUIDELINES_TITLE = "Ante la duda";

const GUIDELINE_FIELDS = {
  prioritize: "Priorizar",
  sources: "Fuentes",
  neverConcede: "No se concede",
  stopAndAsk: "Parar y preguntar",
} as const;

/** The file that explains a folder; never a topic. */
const README = "README.md";

const EXTENSION = ".md";

/** What a field of ids says when it names none. */
const NONE = "nada";

const REPO_NAME = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/u;

/** A line that means to be an optional field but is not written as one. */
const STRAY = /^\s*(?:[*+-]\s*)?(Repo|Fase)\s*:/iu;

/**
 * Reads every topic and group, and checks each one and how they are chained.
 * @param files - The content of each file of the topics folder, by its path from the
 * repo's root.
 * @param t - The messages of the topics.
 * @returns The topics and the groups, in the order received, and their problems.
 * @example parseTopics(new Map([["docs/topics/a.md", text]]), messages("es").topics)
 */
export function parseTopics(
  files: ReadonlyMap<string, string>,
  t: Messages["topics"],
): ParsedTopics {
  const located = [...files].map(([file, text]) => ({
    file,
    text,
    folders: file
      .slice(TOPICS_DIR.length + 1)
      .split("/")
      .slice(0, -1),
  }));

  const groupIds = new Set(
    located
      .flatMap(({ folders }) => folders.slice(0, 1))
      .filter((folder) => !isRecords(groupPath(folder))),
  );

  const parsedGroups = [...groupIds].map((id) =>
    parseGroup(id, files.get(`${groupPath(id)}/${README}`), t.parse),
  );

  const groups = parsedGroups.map(({ item }) => item);
  const phases = new Map(groups.map(({ id, phase }) => [id, phase]));
  const parsedTopics = located
    .filter((entry) => isTopic(entry, groupIds))
    .map((entry) => parseTopic(entry, phases, t.parse));

  const topics = parsedTopics.map(({ item }) => item);

  return {
    topics,
    groups,
    problems: [
      ...parsedGroups.flatMap(({ problems }) => problems),
      ...parsedTopics.flatMap(({ problems }) => problems),
      ...unreadFiles(located, t.parse),
      ...repeatedNames(topics, groupIds, t.parse),
      ...badReferences(topics, t.parse),
      ...waitingCycles(topics, t.parse),
    ],
  };
}

/**
 * The folder of a group.
 * @param id - Its folder name.
 * @returns Its path from the repo's root.
 */
function groupPath(id: string): string {
  return `${TOPICS_DIR}/${id}`;
}

/**
 * Tells the folders that hold records about topics from the groups.
 * @param folder - A folder from the repo's root.
 * @returns Whether it is the one of the decisions or of the concessions.
 */
function isRecords(folder: string): boolean {
  return folder === DECISIONS_DIR || folder === CONCESSIONS_DIR;
}

/**
 * Tells whether a file is a topic: loose or right inside a group.
 * @param entry - The file.
 * @param groupIds - The folders that are groups.
 * @returns Whether it is read as a topic.
 */
function isTopic(entry: Located, groupIds: ReadonlySet<string>): boolean {
  const { file, folders } = entry;
  const [group] = folders;

  return (
    (group === undefined || (folders.length === 1 && groupIds.has(group))) &&
    file.endsWith(EXTENSION) &&
    !file.endsWith(`/${README}`)
  );
}

/**
 * Reads a group.
 * @param id - The name of its folder.
 * @param text - Its `README.md`, if there is one.
 * @param t - The messages.
 * @returns The group, with blanks for what is missing, and what is wrong.
 */
function parseGroup(
  id: string,
  text: string | undefined,
  t: Texts,
): Parsed<TopicGroup> {
  const { head, fields, rest } = readHead(text ?? "");
  const section = sectionLines(text ?? "", GUIDELINES_TITLE);
  const title = titleOf(text ?? "");

  /**
   * What is wrong inside the README.
   * @returns The problems.
   */
  const content = (): string[] => [
    ...(title === "" ? [t.noTitle] : []),
    ...missingFields(fields, Object.values(GROUP_FIELDS), t),
    ...emptyPhase(fields, t),
    ...ignoredFields(head, [...Object.values(GROUP_FIELDS), PHASE], t),
    ...strayFields(rest, t),
    ...guidelineProblems(section, t),
  ];

  const problems = [
    ...(SLUG.test(id) ? [] : [t.folderSlug]),
    ...(text === undefined ? [t.noReadme] : content()),
  ];

  return {
    item: {
      id,
      path: groupPath(id),
      title,
      goal: fields.get(GROUP_FIELDS.goal) ?? "",
      outOfScope: fields.get(GROUP_FIELDS.outOfScope) ?? "",
      order: fields.get(GROUP_FIELDS.order) ?? "",
      phase: fields.get(PHASE) || null,
      guidelines: readGuidelines(section ?? []),
    },
    problems: problems.map((problem) => ({
      place: groupPath(id),
      text: problem,
    })),
  };
}

/**
 * Reads what is before the first `##` of a group, where its fields are.
 * @param text - The content of its `README.md`.
 * @returns Those lines, their fields and the other lines.
 */
function readHead(text: string): MarkdownFields & { head: string[] } {
  const lines = toLines(text);
  const end = lines.findIndex((line) => line.startsWith("## "));
  const head = end === -1 ? lines : lines.slice(0, end);

  return { head, ...readFields(head) };
}

/**
 * Reads the guidelines of a group.
 * @param section - The lines under "Ante la duda".
 * @returns Each one, blank if it is missing.
 */
function readGuidelines(section: string[]): Guidelines {
  const { fields } = readFields(section);

  return {
    prioritize: fields.get(GUIDELINE_FIELDS.prioritize) ?? "",
    sources: fields.get(GUIDELINE_FIELDS.sources) ?? "",
    neverConcede: fields.get(GUIDELINE_FIELDS.neverConcede) ?? "",
    stopAndAsk: fields.get(GUIDELINE_FIELDS.stopAndAsk) ?? "",
  };
}

/**
 * Checks the guidelines section of a group.
 * @param section - Its lines, or null without the section.
 * @param t - The messages.
 * @returns What is wrong.
 */
function guidelineProblems(section: string[] | null, t: Texts): string[] {
  const names = Object.values(GUIDELINE_FIELDS);

  if (section === null) return [t.noSection(GUIDELINES_TITLE, names)];

  return [
    ...missingFields(readFields(section).fields, names, t),
    ...ignoredFields(section, names, t),
  ];
}

/**
 * Reads a topic.
 * @param entry - Its file; the id comes from its name.
 * @param phases - The phase of each group.
 * @param t - The messages.
 * @returns The topic, with blanks for what is missing, and what is wrong.
 */
function parseTopic(
  entry: Located,
  phases: ReadonlyMap<string, string | null>,
  t: Texts,
): Parsed<Topic> {
  const { file, text, folders } = entry;
  const group = folders[0] ?? null;
  const id = file.slice(file.lastIndexOf("/") + 1, -EXTENSION.length);
  const lines = toLines(text);
  const { fields, rest } = readFields(lines);
  const title = titleOf(text);
  const titleLine = rest.findIndex((line) => line.startsWith("# "));
  const body = rest.filter((_line, index) => index !== titleLine);
  const described = body.some(
    (line) => line.trim() !== "" && !line.startsWith("#"),
  );

  const groupPhase = phases.get(group ?? "") ?? null;
  const repo = fields.get(REPO)?.replaceAll("`", "") ?? null;
  const validRepo = repo !== null && REPO_NAME.test(repo);
  const problems = [
    ...(SLUG.test(id) ? [] : [t.fileSlug]),
    ...(title === "" ? [t.noTitle] : []),
    ...fieldProblems(lines, fields, groupPhase, t),
    ...(repo === null || validRepo ? [] : [t.badRepo(repo)]),
    ...strayFields(body, t),
    ...(described ? [] : [t.noDescription]),
  ];

  return {
    item: {
      id,
      path: file,
      group,
      title,
      phase: groupPhase ?? (fields.get(PHASE) || null),
      repo: validRepo ? repo : null,
      ...readValues(fields),
      description: body.join("\n").trim(),
    },
    problems: problems.map((problem) => ({ place: file, text: problem })),
  };
}

/**
 * Reads the values of the required fields of a topic.
 * @param fields - What the file says.
 * @returns Each value, blank if it is missing.
 */
function readValues(
  fields: ReadonlyMap<string, string>,
): Pick<Topic, keyof typeof TOPIC_FIELDS> {
  return {
    summary: fields.get(TOPIC_FIELDS.summary) ?? "",
    waitsFor: readIds(fields.get(TOPIC_FIELDS.waitsFor)),
    invents: readIds(fields.get(TOPIC_FIELDS.invents)),
    doneWhen: fields.get(TOPIC_FIELDS.doneWhen) ?? "",
  };
}

/**
 * Checks the fields of a topic.
 * @param lines - The whole file.
 * @param fields - What was read from them.
 * @param groupPhase - The phase its group says, or null.
 * @param t - The messages.
 * @returns What is wrong.
 */
function fieldProblems(
  lines: string[],
  fields: ReadonlyMap<string, string>,
  groupPhase: string | null,
  t: Texts,
): string[] {
  const required = Object.values(TOPIC_FIELDS);

  return [
    ...missingFields(fields, required, t),
    ...emptyPhase(fields, t),
    ...(groupPhase !== null && fields.has(PHASE) ? [t.extraPhase] : []),
    ...ignoredFields(lines, [...required, REPO, PHASE], t),
  ];
}

/**
 * Finds the fields that are missing or empty.
 * @param fields - The fields read.
 * @param names - The ones that have to be there.
 * @param t - The messages.
 * @returns One problem per field.
 */
function missingFields(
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
function emptyPhase(fields: ReadonlyMap<string, string>, t: Texts): string[] {
  return fields.get(PHASE) === "" ? [t.missingField(PHASE)] : [];
}

/**
 * Finds the fields whose value would be lost: unknown names and repeated ones.
 * @param lines - The lines of a block.
 * @param known - The names that are read in it.
 * @param t - The messages.
 * @returns One problem per name.
 */
function ignoredFields(lines: string[], known: string[], t: Texts): string[] {
  const names = lines.flatMap((line) => [...readFields([line]).fields.keys()]);
  const repeated = names.filter((name, index) => names.indexOf(name) !== index);
  const unknown = names.filter((name) => !known.includes(name));

  return [
    ...[...new Set(unknown)].map((name) => t.unknownField(name, known)),
    ...[...new Set(repeated)].map((name) => t.repeatedField(name)),
  ];
}

/**
 * Finds the optional fields written without the shape of a field.
 * @param lines - The lines that are part of no field.
 * @param t - The messages.
 * @returns One problem per line.
 */
function strayFields(lines: string[], t: Texts): string[] {
  return lines.flatMap((line) => {
    const name = STRAY.exec(line)?.[1];

    return name === undefined ? [] : [t.strayField(name)];
  });
}

/**
 * Reads a list of ids separated by commas, with or without backticks.
 * @param value - What the field says.
 * @returns The ids; none if it is missing or says "nada".
 */
function readIds(value = ""): string[] {
  const ids = value
    .replaceAll("`", "")
    .replace(/\.$/u, "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => id !== "");

  return ids.length === 1 && ids[0]?.toLowerCase() === NONE ? [] : ids;
}

/**
 * Finds what is not read, so that nothing disappears silently: folders inside a group or
 * inside the records, and files that are not Markdown.
 * @param located - All of them, read or not.
 * @param t - The messages.
 * @returns One problem per folder and per file.
 */
function unreadFiles(located: Located[], t: Texts): Problem[] {
  const folders = located
    .filter((entry) => entry.folders.length > 1)
    .map((entry) => `${TOPICS_DIR}/${entry.folders.slice(0, 2).join("/")}`);

  const files = located.filter(
    (entry) => entry.folders.length <= 1 && !entry.file.endsWith(EXTENSION),
  );

  return [
    ...[...new Set(folders)].map((place) => ({ place, text: t.extraFolder })),
    ...files.map(({ file }) => ({ place: file, text: t.notMarkdown })),
  ];
}

/**
 * Finds the ids used twice and the topics named like a group. Issues name only the id:
 * there would be no telling which one it is.
 * @param topics - All that were read.
 * @param groupIds - The ids of the groups.
 * @param t - The messages.
 * @returns One problem per place that repeats a name.
 */
function repeatedNames(
  topics: Topic[],
  groupIds: ReadonlySet<string>,
  t: Texts,
): Problem[] {
  return topics.flatMap(({ id, path }) => [
    ...topics
      .filter((other) => other.id === id && other.path !== path)
      .map((other) => ({ place: path, text: t.repeatedId(id, other.path) })),
    ...(groupIds.has(id)
      ? [
          { place: path, text: t.sameAsGroup(groupPath(id)) },
          { place: groupPath(id), text: t.sameAsTopic(path) },
        ]
      : []),
  ]);
}

/**
 * Finds the topics that name one that does not exist, or that invent the result of a
 * topic of another repo. Repo names do not tell upper from lower case.
 * @param topics - All that were read.
 * @param t - The messages.
 * @returns One problem per reference.
 */
function badReferences(topics: Topic[], t: Texts): Problem[] {
  const repos = new Map(
    topics.map(({ id, repo }) => [id, repo?.toLowerCase() ?? null]),
  );

  return topics.flatMap(({ path, repo, waitsFor, invents }) => {
    const unknown = [...waitsFor, ...invents]
      .filter((id) => !repos.has(id))
      .map((id) => t.unknownTopic(id));

    const foreign = invents
      .filter(
        (id) =>
          repos.has(id) && repos.get(id) !== (repo?.toLowerCase() ?? null),
      )
      .map((id) =>
        t.inventsOtherRepo(
          id,
          topics.find((other) => other.id === id)?.repo ?? null,
        ),
      );

    return [...unknown, ...foreign].map((text) => ({ place: path, text }));
  });
}

/**
 * Finds the topics that wait for each other: none of them would ever be free.
 * @param topics - All that were read.
 * @param t - The messages.
 * @returns One problem per circle, with its path.
 */
function waitingCycles(topics: Topic[], t: Texts): Problem[] {
  const waitsFor = new Map(topics.map((topic) => [topic.id, topic.waitsFor]));
  const paths = new Map(topics.map((topic) => [topic.id, topic.path]));
  const visited = new Set<string>();
  const problems: Problem[] = [];

  /**
   * Follows what a topic waits for until it ends or passes through one again.
   * @param id - The topic.
   * @param trail - The topics walked to get to it.
   */
  const visit = (id: string, trail: string[]): void => {
    const start = trail.indexOf(id);

    if (start !== -1) {
      const cycle = [...trail.slice(start), id].join(" → ");

      problems.push({
        place: paths.get(id) ?? id,
        text: t.waitingCycle(cycle),
      });

      return;
    }

    if (visited.has(id)) return;
    visited.add(id);
    for (const next of waitsFor.get(id) ?? []) visit(next, [...trail, id]);
  };

  for (const { id } of topics) visit(id, []);

  return problems;
}
