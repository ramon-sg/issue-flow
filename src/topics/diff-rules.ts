/**
 * @file Rules 8 to 11 of `topics check`: what a branch adds that has to leave a trace.
 * They do not touch the disk: they get what was read.
 */
import { posix } from "node:path";
import { type Shortcut, shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";
import type { Messages } from "../messages/index.js";
import { decisionsPath } from "./decisions.js";
import type { AddedLine } from "./diff.js";
import { opensSkip, type SkipFile, skipFile } from "./skip-call.js";
import { splitFrontmatter, withoutFences } from "./fields.js";
import { DECISIONS_DIR, type Problem } from "./parse.js";

/** The sections of a `package.json` that name dependencies. */
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

/** A version that brings another package under the name it is given. */
const ALIASED = /^npm:(@?[^@]+)/u;

/** What the `Fuente` of a decision may start with to cite a file. */
const CITING = /^(?:decidido|plan|diseño|código)\s+—/u;

const SOURCE_LINE = /^- Fuente:\s*(.*)$/u;

const CONTINUATION = /^\s+\S/u;

const BACKTICKED = /`([^`]+)`/gu;

/**
 * What a citation adds to a path: a commit, some lines or a heading. No piece of it can
 * be read in two ways, which would take forever on a long one.
 */
const ANCHOR = /(?:(?::\d+(?:[-,]\d+)*|@[0-9a-f]{6,40})+(?:#[^/]*)?|#[^/]*)$/u;

/** A longer citation is no path, and is not looked into. */
const MAX_CITATION = 1024;

/** A call or an index, as code writes them: `arr[0].py`. */
const CODE_BRACKET = /[\w)\]][([]/u;

/** What is no path of this repo: a pattern, a package, a URL, a command. */
const NOT_PATH = /[\s*?{}<>|$:…=,"']|^[@~/-]/u;

/** A host written without its scheme. */
const HOST = /^[\w-]+(?:\.[\w-]+)*\.(?:ai|app|cl|co|com|dev|io|net|org)\//u;

/** The extension of a file, after a folder. */
const FILE_EXTENSION =
  /[^/]\.(?:c|cc|cfg|cjs|conf|cpp|cs|css|csv|dart|env|ex|exs|go|graphql|h|hpp|html|ini|java|js|json|jsonc|jsx|kt|lock|md|mdx|mjs|php|png|pdf|prisma|proto|py|rb|rs|scss|sh|sql|svelte|svg|swift|tf|toml|ts|tsx|txt|vue|xml|yaml|yml)$/u;

/**
 * A name alone that no word of the code is written like: `res.json`, `Node.js`,
 * `user.id` or `.ts` are not files.
 */
const FILE_NAME =
  /^(?!\.)[^/]+\.(?:astro|cjs|cpp|cs|csv|graphql|hpp|java|jsonc|jsx|md|mdx|mjs|pdf|php|png|prisma|py|rb|rs|scss|sh|sql|svelte|svg|swift|toml|ts|tsx|vue|yaml|yml)$/u;

/** Names of files that are known as such. */
const KNOWN_NAME =
  /^(?:(?:package|package-lock|composer|deno|biome|turbo|vercel)\.json|(?:ts|js)config(?:\.[\w-]+)?\.json|\.[\w-]+rc\.(?:json|js|cjs))$/u;

/** The lines of a file, by the path it has now. */
export type FileLines = (path: string) => string[];

/** The files the lines are of: as they are and as they were. */
export interface Versions {
  now?: FileLines;
  before?: FileLines;
}

/**
 * Puts the lines of a diff where they were, for who has not the files.
 * @param lines - The lines of the diff.
 * @returns Each file with only those, and holes between them.
 */
function sparse(lines: AddedLine[]): FileLines {
  const files = new Map<string, string[]>();

  for (const { path, line, text } of lines) {
    const file = files.get(path) ?? [];

    files.set(path, file);
    file[line - 1] = text;
  }

  return (path) => files.get(path) ?? [];
}

/**
 * Reads the skips of each file, once.
 * @param lines - Gives the lines of a file.
 * @returns The skips of the file of a path.
 */
function skips(lines: FileLines): (path: string) => SkipFile {
  const read = new Map<string, SkipFile>();

  return (path) => {
    const file = read.get(path) ?? skipFile(lines(path));

    read.set(path, file);

    return file;
  };
}

/**
 * What tells a line from another, to know whether the diff only moved it. A split skip is
 * its whole call, so an explained one that goes does not pay for one without a reason.
 * @param added - The line.
 * @param of - The skips of each file it may be of.
 * @returns Its file and its text, without indentation.
 */
function moveKey(added: AddedLine, of: (path: string) => SkipFile): string {
  const { path, line, text } = added;
  const said = opensSkip(text) ? of(path).said(line - 1) : text.trim();

  return `${path}\0${said}`;
}

/**
 * Rules 8 and 9: a TODO-like mark without its issue, a rule turned off and a test
 * skipped without saying why. A line the same file loses was only moved or reindented,
 * and each removed one pays for one added.
 * @param lines - What the branch adds.
 * @param t - The messages of the topics.
 * @param removed - What it takes out, with the numbers it had.
 * @param files - The whole files, where a split skip is read; without them, what the
 * lines say.
 * @returns One problem per line, with its file and number.
 * @example shortcutProblems([{ path: "a.py", line: 1, text: "x  # noqa" }], t)
 */
// oxlint-disable-next-line eslint/max-params -- what changed and where it is read, with the messages second as in the brief
export function shortcutProblems(
  lines: AddedLine[],
  t: Messages["topics"],
  removed: AddedLine[] = [],
  files: Versions = {},
): Problem[] {
  const says: Record<Shortcut, string> = {
    todo: t.diff.todo,
    "disabled-rule": t.diff.disabledRule,
    "skipped-test": t.diff.skippedTest,
  };

  const now = skips(files.now ?? sparse(lines));
  const found = lines.flatMap((added) => {
    const kind = shortcutOf(added.text);
    const explained =
      kind === "skipped-test" &&
      opensSkip(added.text) &&
      now(added.path).explained(added.line - 1);

    return kind === null || explained ? [] : [{ added, kind }];
  });

  // NOTE: with nothing to pay for, what was taken out is not read.
  if (found.length === 0) return [];

  const before = skips(files.before ?? sparse(removed));
  const gone = new Map<string, number>();

  for (const line of removed) {
    const key = moveKey(line, before);

    gone.set(key, (gone.get(key) ?? 0) + 1);
  }

  return found.flatMap(({ added, kind }) => {
    const key = moveKey(added, now);
    const left = gone.get(key) ?? 0;

    if (left > 0) {
      gone.set(key, left - 1);

      return [];
    }

    return [{ place: `${added.path}:${added.line}`, text: says[kind] }];
  });
}

/**
 * Parses a `package.json`, with or without a byte order mark.
 * @param content - The file.
 * @returns Its keys; none if it is no object.
 * @throws SyntaxError if it is not JSON.
 */
function manifest(content: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(content.replace(/^\uFEFF/u, ""));

  return Object(parsed) as Record<string, unknown>;
}

/**
 * The names a `package.json` depends on.
 * @param content - The file.
 * @returns The names, from every section.
 * @throws SyntaxError if it is not JSON.
 */
function dependencies(content: string): string[] {
  const root = manifest(content);

  return DEPENDENCY_SECTIONS.flatMap((section) => {
    const value = root[section];

    return typeof value === "object" && value !== null
      ? Object.entries(value).map(
          ([name, version]) => ALIASED.exec(String(version))?.[1] ?? name,
        )
      : [];
  });
}

/**
 * The name of the package a `package.json` describes.
 * @param content - The file.
 * @returns It, or null without one.
 * @throws SyntaxError if it is not JSON.
 * @example packageName('{"name":"@acme/kernel"}') // "@acme/kernel"
 */
export function packageName(content: string): string | null {
  const { name } = manifest(content);

  return typeof name === "string" ? name : null;
}

/**
 * Rule 10: the dependencies a `package.json` gains. A new version, or one moved between
 * its sections, is not one.
 * @param before - The file when the branch started, or null if it is new.
 * @param after - The file now.
 * @returns Their names, each once.
 * @throws SyntaxError if one of them is not JSON.
 * @example newDependencies(null, '{"dependencies":{"zod":"1"}}') // ["zod"]
 */
export function newDependencies(
  before: string | null,
  after: string,
): string[] {
  const old = new Set(before === null ? [] : dependencies(before));

  return [...new Set(dependencies(after))].filter((name) => !old.has(name));
}

/**
 * Tells whether a text names something, in backticks or as a whole word: a longer name
 * that holds it is another one. A path may lead with `./`, `../` or `/`.
 * @param text - Where to look.
 * @param name - What to find.
 * @returns True if it is there.
 */
function names(text: string, name: string): boolean {
  const escaped = name.replaceAll(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`);

  const lead = name.includes("/") && !name.startsWith("@") ? "{0,2}" : "{1,2}";

  return new RegExp(
    String.raw`(?<![\p{L}\p{N}_@/.\-])(?:\.${lead}/)*${escaped}(?![\p{L}\p{N}_/\-]|\.[\p{L}\p{N}_])`,
    "u",
  ).test(text);
}

/**
 * The folders of a path that are enough to name it, written with their last `/`.
 * @param change - A path, or a dependency.
 * @returns Those of at least two parts; none for a scoped dependency.
 */
function folders(change: string): string[] {
  if (change.startsWith("@")) return [];
  const parts = change.split("/").slice(0, -1);

  return parts
    .slice(1)
    .map((_, index) => `${parts.slice(0, index + 2).join("/")}/`);
}

/**
 * Takes the HTML comments out of a text, in one pass however many are left open.
 * @param text - What a person wrote.
 * @returns It without them.
 */
function withoutComments(text: string): string {
  let kept = "";
  let from = 0;

  for (;;) {
    const start = text.indexOf("<!--", from);
    const end = start === -1 ? -1 : text.indexOf("-->", start + "<!--".length);

    if (end === -1) return kept + text.slice(from);
    kept += text.slice(from, start);
    from = end + "-->".length;
  }
}

/**
 * Rule 10: what the decisions file must name and does not.
 * @param id - The id of the topic whose file it is.
 * @param decisions - The content of the file, or of those of every topic worked on.
 * @param changes - The dependencies added and the paths changed.
 * @param t - The messages of the topics.
 * @returns One problem per name that is missing.
 * @example unnamedChanges("server", text, ["zod"], messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function unnamedChanges(
  id: string,
  decisions: string,
  changes: string[],
  t: Messages["topics"],
): Problem[] {
  // NOTE: code and comments say nothing to who reads, and the head is not the decisions.
  const text = withoutComments(
    withoutFences(splitFrontmatter(decisions).body).join("\n"),
  );

  return changes
    .filter(
      (change) =>
        !names(text, change) &&
        !folders(change).some((folder) => names(text, folder)),
    )
    .map((change) => ({
      place: decisionsPath(id),
      text: t.diff.unnamed(change),
    }));
}

/**
 * The value of each `Fuente`, with the lines that go on with it.
 * @param decisions - The content of a decisions file.
 * @returns The values that cite a file.
 */
function citingSources(decisions: string): string[] {
  const values: string[] = [];
  let open = false;

  for (const line of withoutFences(splitFrontmatter(decisions).body)) {
    const value = SOURCE_LINE.exec(line)?.[1];

    if (value !== undefined) {
      values.push(value);
      open = true;
    } else if (open && CONTINUATION.test(line)) {
      values.push(`${values.pop() ?? ""} ${line.trim()}`);
    } else {
      open = false;
    }
  }

  return values.filter((source) => CITING.test(source));
}

/**
 * The path a backticked piece cites. In doubt it is none: rule 11 is there to catch
 * slips.
 * @param cited - What is between the backticks.
 * @param exists - Answers for a path of the checked ref.
 * @returns The path from the repo's root, or nothing if it is no file.
 */
function citedPath(
  cited: string,
  exists: (path: string) => boolean,
): string | null {
  if (cited.length > MAX_CITATION) return null;

  const bare = cited.trim().replace(ANCHOR, "");
  const path = posix
    .normalize(bare.startsWith("../") ? `${DECISIONS_DIR}/${bare}` : bare)
    .replace(/\/$/u, "");

  if (NOT_PATH.test(bare) || HOST.test(bare) || path.startsWith("..")) {
    return null;
  }

  if (!bare.includes("/")) {
    // NOTE: a repo with no file of the kind is not being quoted one: `db.sql`.
    const kind = `*${path.slice(path.lastIndexOf("."))}`;
    const file =
      FILE_NAME.test(path) && !CODE_BRACKET.test(path) && exists(kind);

    return KNOWN_NAME.test(path) || file ? path : null;
  }

  // NOTE: `origin/main` and `text/html` are no files: a folder of theirs would be there.
  const [folder = ""] = path.split("/");

  return FILE_EXTENSION.test(path) || exists(folder) ? path : null;
}

/**
 * Rule 11: the files a decision gives as its source are there. Only what is in backticks
 * and reads as a file is looked up.
 * @param id - The id of the topic.
 * @param decisions - The content of its decisions file.
 * @param exists - Answers for a path of the checked ref; `*.ext`, whether it has files
 * of that extension.
 * @param t - The messages of the topics.
 * @returns One problem per missing file.
 * @example missingSources("server", text, (path) => path === "src/a.ts", messages("es").topics)
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function missingSources(
  id: string,
  decisions: string,
  exists: (path: string) => boolean,
  t: Messages["topics"],
): Problem[] {
  const paths = citingSources(decisions).flatMap((source) =>
    [...source.matchAll(BACKTICKED)].flatMap(
      ([, cited = ""]) => citedPath(cited, exists) ?? [],
    ),
  );

  return [...new Set(paths)]
    .filter((path) => !exists(path))
    .map((path) => ({
      place: decisionsPath(id),
      text: t.diff.missingSource(path),
    }));
}
