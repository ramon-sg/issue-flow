/**
 * @file Rules 8 to 11 of `topics check`: what a branch adds that has to leave a trace.
 * They do not touch the disk: they get what was read.
 */
import { posix } from "node:path";
import { type Shortcut, shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";
import type { Messages } from "../messages/index.js";
import { decisionsPath } from "./decisions.js";
import type { AddedLine } from "./diff.js";
import { splitFrontmatter, withoutFences } from "./fields.js";
import { DECISIONS_DIR, type Problem } from "./parse.js";

/** The sections of a `package.json` that name dependencies. */
const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
];

/** A bound for a split skip that never closes. */
const MAX_JOINED = 400;

/** `shortcutOf` does not read a longer line. */
const MAX_LINE = 10_000;

/** A version that brings another package under the name it is given. */
const ALIASED = /^npm:(@?[^@]+)/u;

/** A string of one line. */
const QUOTED = /(["'`])(?:\\.|(?!\1)[^\\])*\1/gu;

/** Where a comment of JavaScript starts. */
const COMMENT = /\/\/|\/\*/u;

/** What the `Fuente` of a decision may start with to cite a file. */
const CITING = /^(?:decidido|plan|diseño|código)\s+—/u;

const SOURCE_LINE = /^- Fuente:\s*(.*)$/u;

const CONTINUATION = /^\s+\S/u;

const BACKTICKED = /`([^`]+)`/gu;

/** What a citation adds to a path: a commit, some lines or a heading. */
const ANCHOR = /(?::\d+(?:[-:,]\d+)*|@[0-9a-f]{6,40}|#[^/]*)+$/u;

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

/**
 * Splits a line of JavaScript into its code and its comment.
 * @param line - One line of JavaScript or TypeScript.
 * @returns Both; strings are kept in the code.
 */
function split(line: string): { code: string; comment: string } {
  const masked = line.replaceAll(QUOTED, (text) => "_".repeat(text.length));
  const start = COMMENT.exec(masked)?.index ?? line.length;

  return { code: line.slice(0, start), comment: line.slice(start) };
}

/**
 * Counts how many parentheses a piece of code leaves open.
 * @param code - Without comments.
 * @returns Those opened minus those closed.
 */
function unclosed(code: string): number {
  const bare = code.replaceAll(QUOTED, "");

  return bare.split("(").length - bare.split(")").length;
}

/**
 * The added lines that follow one without a gap, until its parentheses close.
 * @param lines - All the added lines.
 * @param start - The first one.
 * @returns Each split into code and comment, and whether they closed.
 */
function call(
  lines: AddedLine[],
  start: number,
): { parts: Array<ReturnType<typeof split>>; closed: boolean } {
  const parts: Array<ReturnType<typeof split>> = [];
  const { path, line } = lines[start] ?? { path: "", line: 0 };
  let depth = 0;

  for (const [offset, next] of lines
    .slice(start, start + MAX_JOINED)
    .entries()) {
    if (next.path !== path || next.line !== line + offset) break;
    const part = split(next.text);

    parts.push(part);
    depth += unclosed(part.code);
    if (depth <= 0) return { parts, closed: true };
  }

  return { parts, closed: false };
}

/**
 * Tells whether a skip split over several lines says why: the whole call is a skip on a
 * condition with its reason, or one of its lines names an issue or a concession.
 * @param lines - All the added lines.
 * @param start - The one that opens the skip.
 * @returns True if it is no unexplained skip.
 */
function explainedBelow(lines: AddedLine[], start: number): boolean {
  const opening = split(lines[start]?.text ?? "").code.trimEnd();

  if (!opening.endsWith(".skip(")) return false;

  const { parts, closed } = call(lines, start);
  const code = parts.map((part) => part.code.trim()).join(" ");

  if (closed && code.length < MAX_LINE && shortcutOf(code) === null) {
    return true;
  }

  // NOTE: each line goes back as a string of the skip, so what it names still counts.
  return parts.some((part) => {
    const said = `${part.code} ${part.comment}`.replaceAll(/["\\]/gu, "");
    const asked = `${opening} "${said.slice(0, MAX_LINE - opening.length - ".. ".length)}"`;

    return shortcutOf(asked) !== "skipped-test";
  });
}

/**
 * Rules 8 and 9: a TODO-like mark without its issue, a rule turned off and a test
 * skipped without saying why.
 * @param lines - What the branch adds.
 * @param t - The messages of the topics.
 * @returns One problem per line, with its file and number.
 * @example shortcutProblems([{ path: "a.py", line: 1, text: "x  # noqa" }], t)
 */
export function shortcutProblems(
  lines: AddedLine[],
  t: Messages["topics"],
): Problem[] {
  const says: Record<Shortcut, string> = {
    todo: t.diff.todo,
    "disabled-rule": t.diff.disabledRule,
    "skipped-test": t.diff.skippedTest,
  };

  return lines.flatMap((added, index) => {
    const found = added.old ? null : shortcutOf(added.text);

    return found === null ||
      (found === "skipped-test" && explainedBelow(lines, index))
      ? []
      : [{ place: `${added.path}:${added.line}`, text: says[found] }];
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
  const text = withoutFences(splitFrontmatter(decisions).body)
    .join("\n")
    .replaceAll(/<!--[\s\S]*?-->/gu, "");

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
  const bare = cited.trim().replace(ANCHOR, "");
  const path = posix
    .normalize(bare.startsWith("../") ? `${DECISIONS_DIR}/${bare}` : bare)
    .replace(/\/$/u, "");

  if (NOT_PATH.test(bare) || HOST.test(bare) || path.startsWith("..")) {
    return null;
  }

  if (!bare.includes("/")) {
    return FILE_NAME.test(path) || KNOWN_NAME.test(path) ? path : null;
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
 * @param exists - Answers for a path of the checked ref.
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
