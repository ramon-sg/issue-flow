/**
 * @file Reads what the branch of the checkout adds since it started: the lines, the
 * files and, of one file, its content. The diff is read with fixed options, so the git
 * config of the person does not change it.
 */
import { lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type { Messages } from "../messages/index.js";
import { GitReadError, MAX_OUTPUT, mergeBase, read } from "./files.js";

/** A line the branch adds. */
export interface AddedLine {
  path: string;
  line: number;
  text: string;
}

/** What the branch adds and takes out, line by line. */
export interface DiffLines {
  added: AddedLine[];
  /** With the numbers they had when the branch started. */
  removed: AddedLine[];
  /** The files the branch moved: the name each had, by the one it has. */
  renamed: Map<string, string>;
}

/** A file the branch adds or changes. */
export interface Changed {
  path: string;
  /** Where it was when the branch started; null if it is new. */
  before: string | null;
}

/** What is compared: the checkout, from where, and whether only HEAD is read. */
export interface Range {
  root: string;
  from: string;
  committed: boolean;
}

/** What goes before `diff`, for the attributes and pathspecs of the person. */
const GLOBAL = [
  "-c",
  "core.quotePath=false",
  "-c",
  "core.attributesFile=/dev/null",
  "-c",
  "core.bigFileThreshold=512m",
];

/** What the config of the person could change of a diff. */
const FIXED = [
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--no-relative",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  "--find-renames=50%",
  "-l0",
  "--diff-algorithm=histogram",
  "--indent-heuristic",
  "--inter-hunk-context=0",
  "--ignore-submodules=all",
  "--submodule=short",
];

/** Files whose lines nobody writes, and Markdown, which only talks. */
const NOT_CODE =
  /(?:\.(?:md|lock|snap|map)|\.min\.(?:js|cjs|mjs|css)|(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml))$/iu;

/** What `check-attr -z` writes per path: the path, the attribute and its value. */
const ATTR_FIELDS = 3;

/** An escaped byte: three octal digits. */
const OCTAL_LENGTH = 3;

/** The exit code of a git that gives up. */
const CANNOT_TELL = 128;

/** How much of a file git looks at to call it binary. */
const BINARY_PROBE = 8000;

/** A hunk header: how many lines it takes out, where and how many it puts in. */
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

/** An escape of a path git writes between quotes. */
const ESCAPE = /\\([0-7]{3}|.)/gu;

const ESCAPES: Record<string, string> = {
  a: "\u0007",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

/**
 * Builds the arguments of a diff of the branch.
 * @param range - What is compared.
 * @param options - What the diff is asked for.
 * @param paths - The pathspecs, if only some.
 * @returns The arguments.
 */
function diffArgs(
  range: Range,
  options: string[],
  paths: string[] = [],
): string[] {
  const { from, committed } = range;
  const to = committed ? ["HEAD"] : [];

  return [...GLOBAL, "diff", ...FIXED, ...options, from, ...to, "--", ...paths];
}

/**
 * The files of the disk that git does not follow and does not ignore.
 * @param root - The checkout.
 * @param t - The messages.
 * @param paths - The pathspecs, if only some.
 * @returns Their paths.
 */
function untracked(root: string, t: Messages, paths: string[] = []): string[] {
  const args = [...GLOBAL, "ls-files", "-z", "--others", "--exclude-standard"];

  return read(root, [...args, "--", ...paths], t)
    .toString()
    .split("\0")
    .filter((path) => path !== "");
}

/**
 * Reads the path of a `---` or `+++` line.
 * @param written - What follows the sign.
 * @returns The path; null for a file that is not there on that side.
 */
function headerPath(written: string): string | null {
  // NOTE: a path with spaces ends in a tab.
  const text = written.replace(/\t$/u, "");
  const quoted = text.startsWith('"');
  const path = quoted
    ? text
        .slice(1, -1)
        .replaceAll(ESCAPE, (_match, code: string) =>
          code.length === OCTAL_LENGTH
            ? String.fromCodePoint(Number.parseInt(code, 8))
            : (ESCAPES[code] ?? code),
        )
    : text;

  return /^[ab]\//u.test(path) ? path.slice(2) : null;
}

/** What is left to read of a hunk. */
interface Hunk {
  /** The number of the next line of the new file. */
  line: number;
  /** The number of the next line of the old one. */
  oldLine: number;
  removals: number;
  additions: number;
}

/**
 * Reads one line of the body of a hunk, which may start like a header.
 * @param hunk - What is left of it; it is moved forward.
 * @param text - The line of the patch.
 * @returns Whether it was of the hunk.
 */
function consume(hunk: Hunk, text: string): boolean {
  const taken = hunk.removals > 0 && text.startsWith("-");
  const put = hunk.additions > 0 && text.startsWith("+");
  // NOTE: `GIT_DIFF_OPTS` asks for context even with `-U0`.
  const kept = hunk.additions > 0 && text.startsWith(" ");

  if (taken || kept) {
    hunk.removals -= 1;
    hunk.oldLine += 1;
  }

  if (put || kept) {
    hunk.additions -= 1;
    hunk.line += 1;
  }

  return taken || put || kept;
}

/** The file the hunks that follow are of, by the name it had and the one it has. */
interface Header {
  old: string | null;
  path: string | null;
}

/**
 * Reads a line outside the body of a hunk: a header of a file or of a hunk.
 * @param text - The line of the patch.
 * @param at - What it moves forward.
 * @param at.hunk - What is left of a hunk.
 * @param at.header - The file it is of.
 */
function headerLine(
  text: string,
  { hunk, header }: { hunk: Hunk; header: Header },
): void {
  const head = HUNK.exec(text);

  if (text.startsWith("--- ")) {
    header.old = headerPath(text.slice("--- ".length));
  } else if (text.startsWith("+++ ")) {
    header.path = headerPath(text.slice("+++ ".length));
  } else if (head !== null) {
    hunk.oldLine = Number(head[1]);
    hunk.removals = Number(head[2] ?? 1);
    hunk.line = Number(head[3]);
    hunk.additions = Number(head[4] ?? 1);
  }
}

/**
 * Takes the added and removed lines out of a patch.
 * @param patch - As `git diff -U0` writes it.
 * @returns Each one with its file, the new name of a moved one, and its number.
 */
function patchLines(patch: string): DiffLines {
  const lines: DiffLines = { added: [], removed: [], renamed: new Map() };
  const hunk: Hunk = { line: 0, oldLine: 0, removals: 0, additions: 0 };
  const header: Header = { old: null, path: null };

  for (const text of patch.split("\n")) {
    if (!consume(hunk, text)) {
      headerLine(text, { hunk, header });
      continue;
    }

    const { old, path } = header;

    if (path === null) continue;
    const written = text.slice(1).replace(/\r$/u, "");

    if (old !== null && old !== path) lines.renamed.set(path, old);

    if (text.startsWith("+")) {
      lines.added.push({ path, line: hunk.line - 1, text: written });
    } else if (text.startsWith("-")) {
      lines.removed.push({ path, line: hunk.oldLine - 1, text: written });
    }
  }

  return lines;
}

/**
 * The lines of a file git does not follow, all of them new.
 * @param root - The checkout.
 * @param path - From the root.
 * @param t - The messages.
 * @returns Its lines; none for a link, a folder or a binary file.
 * @throws GitReadError if it is too large to read.
 */
function fileLines(root: string, path: string, t: Messages): AddedLine[] {
  const full = join(root, path);
  const stats = lstatSync(full, { throwIfNoEntry: false });

  if (!stats?.isFile()) return [];

  if (stats.size > MAX_OUTPUT) {
    throw new GitReadError(t.topics.diff.tooLarge(path));
  }

  const content = readFileSync(full);

  if (content.subarray(0, BINARY_PROBE).includes(0)) return [];

  const lines = content.toString().split(/\r?\n/u);

  if (lines.at(-1) === "") lines.pop();

  return lines.map((text, index) => ({ path, line: index + 1, text }));
}

/**
 * Tells which files the repo declares generated, with `linguist-generated`.
 * @param root - The checkout.
 * @param paths - The files.
 * @param t - The messages.
 * @returns Those.
 */
function generated(root: string, paths: string[], t: Messages): Set<string> {
  if (paths.length === 0) return new Set();

  const args = [...GLOBAL, "check-attr", "-z", "--stdin", "linguist-generated"];
  const input = paths.map((path) => `${path}\0`).join("");
  const fields = read(root, args, t, { input }).toString().split("\0");

  return new Set(
    paths.filter((_path, index) => {
      const value = fields[index * ATTR_FIELDS + ATTR_FIELDS - 1];

      return value === "set" || value === "true";
    }),
  );
}

/**
 * The lines the branch of the checkout adds since it started: not those of a moved file,
 * of a binary one, of Markdown nor of what is generated (lock files, snapshots, minified
 * files and what `.gitattributes` marks `linguist-generated`); and, filtered the same way,
 * those it takes out.
 * @param root - The checkout.
 * @param base - The base branch.
 * @param committed - Whether to look only at HEAD, without what is on the disk.
 * @param t - The messages.
 * @returns The lines, in order within each file.
 * @throws GitReadError if git fails or there is no merge base.
 * @example diffLines("/repo", "main", true, messages("es")).added[0]?.path
 */
// oxlint-disable-next-line eslint/max-params -- as changedPaths, with the messages last as everywhere here
export function diffLines(
  root: string,
  base: string,
  committed: boolean,
  t: Messages,
): DiffLines {
  const range = { root, committed, from: mergeBase(root, base, t) };
  const patch = read(root, diffArgs(range, ["-U0"]), t).toString();
  const loose = committed ? [] : untracked(root, t);
  const changed = patchLines(patch);
  const lines = [
    ...changed.added,
    ...loose
      .filter((path) => !NOT_CODE.test(path))
      .flatMap((path) => fileLines(root, path, t)),
  ].filter(({ path }) => !NOT_CODE.test(path));

  const removed = changed.removed.filter(({ path }) => !NOT_CODE.test(path));
  const paths = [...lines, ...removed].map(({ path }) => path);
  const skipped = generated(root, [...new Set(paths)], t);

  return {
    added: lines.filter(({ path }) => !skipped.has(path)),
    removed: removed.filter(({ path }) => !skipped.has(path)),
    renamed: changed.renamed,
  };
}

/**
 * The files the branch adds or changes under some paths, or anywhere. One moved out of
 * those paths shows with the path it had.
 * @param range - What is compared.
 * @param paths - The pathspecs; all the repo without them.
 * @param t - The messages.
 * @returns The files, each with where it was; a deleted one, with the path it had.
 * @throws GitReadError if git fails.
 * @example changedFiles(range, [":(top,glob)**\/package.json"], messages("es"))
 */
export function changedFiles(
  range: Range,
  paths: string[],
  t: Messages,
): Changed[] {
  const { root, committed } = range;
  const args = diffArgs(range, ["-z", "--name-status"], paths);
  const fields = read(root, args, t).toString().split("\0");
  const changed: Changed[] = [];

  for (let index = 0; index < fields.length - 1; index += 2) {
    const status = fields[index] ?? "";
    const first = fields[index + 1] ?? "";

    if (status.startsWith("R")) {
      changed.push({ path: fields[index + 2] ?? "", before: first });
      index += 1;
    } else {
      changed.push({ path: first, before: status === "A" ? null : first });
    }
  }

  const loose = committed ? [] : untracked(root, t, paths);

  return [...changed, ...loose.map((path) => ({ path, before: null }))];
}

/**
 * The content of a file in a ref or on the disk.
 * @param root - The checkout.
 * @param ref - The ref, or null for the disk.
 * @param path - From the root.
 * @param t - The messages.
 * @returns It; null if there is no such file there.
 * @throws GitReadError if git fails.
 * @example contentOf("/repo", "HEAD", "package.json", messages("es"))
 */
// oxlint-disable-next-line eslint/max-params -- where, which ref and which file, with the messages last
export function contentOf(
  root: string,
  ref: string | null,
  path: string,
  t: Messages,
): string | null {
  if (ref === null) {
    const full = join(root, path);

    return lstatSync(full, { throwIfNoEntry: false })?.isFile()
      ? readFileSync(full, "utf8")
      : null;
  }

  const args = [...GLOBAL, "ls-tree", "-z", "--full-tree", ref, "--", path];

  return read(root, args, t).length === 0
    ? null
    : read(root, ["cat-file", "blob", `${ref}:${path}`], t).toString();
}

/**
 * The files of a ref or of the disk, ignored ones left out.
 * @param root - The checkout.
 * @param ref - The ref, or null for the disk.
 * @param t - The messages.
 * @returns Their paths from the root.
 * @throws GitReadError if git fails.
 * @example filesOf("/repo", "HEAD", messages("es"))
 */
export function filesOf(
  root: string,
  ref: string | null,
  t: Messages,
): string[] {
  const args =
    ref === null
      ? ["ls-files", "-z", "-c", "-o", "--exclude-standard"]
      : ["ls-tree", "-r", "-z", "--full-tree", "--name-only", ref];

  // NOTE: a tracked file may be gone from the disk.
  return read(root, args, t)
    .toString()
    .split("\0")
    .filter(
      (path) =>
        path !== "" &&
        (ref !== null ||
          lstatSync(join(root, path), { throwIfNoEntry: false }) !== undefined),
    );
}

/**
 * Lists what is in a ref or on the disk, to tell whether a cited path is there.
 * @param root - The checkout.
 * @param ref - The ref, or null for the disk.
 * @param t - The messages.
 * @returns Whether a path names a file or a folder, from the root or by its last parts. What
 * git ignores, such as a build, counts as there: no ref ever has it.
 * @throws GitReadError if git fails.
 * @example pathsOf("/repo", "HEAD", messages("es"))("src/cart.ts")
 */
export function pathsOf(
  root: string,
  ref: string | null,
  t: Messages,
): (path: string) => boolean {
  const files = filesOf(root, ref, t);

  const names = new Set<string>();
  const leaves = new Set(files);

  for (const file of files) {
    const parts = file.split("/");

    for (let end = 1; end <= parts.length; end += 1) {
      names.add(parts.slice(0, end).join("/"));
    }
  }

  /**
   * Tells whether a path goes on past a link or into a submodule, where there is no
   * telling what it holds.
   * @param path - From the root.
   * @returns True if one of its folders is either.
   */
  const beyond = (path: string): boolean => {
    const parts = path.split("/");

    return parts.slice(1).some((_part, index) => {
      const folder = parts.slice(0, index + 1).join("/");
      const stats = lstatSync(join(root, folder), { throwIfNoEntry: false });

      // NOTE: git lists a folder as one entry only when it is another repo.
      return (
        stats !== undefined &&
        (stats.isSymbolicLink() || (stats.isDirectory() && leaves.has(folder)))
      );
    });
  };

  /**
   * Tells whether git ignores a path, there or not.
   * @param path - From the root.
   * @returns True if the ignore files of the repo match it.
   * @throws GitReadError if git fails in another way.
   */
  const ignored = (path: string): boolean => {
    const own = [...GLOBAL, "-c", "core.excludesFile=/dev/null"];
    const query = [...own, "check-ignore", "--no-index", "--", path];

    try {
      // NOTE: it exits 1 for what is not ignored.
      return read(root, query, t, { fine: [0, 1] }).length > 0;
    } catch (error) {
      // NOTE: it cannot tell, as of what is past a link: that is not reported.
      if (!(error instanceof GitReadError) || error.status !== CANNOT_TELL) {
        throw error;
      }

      return true;
    }
  };

  // NOTE: a file is often cited from the folder of its package, or by its name alone.
  return (path) =>
    // NOTE: `*.ext` asks whether there are files of that extension.
    (path.startsWith("*.") &&
      files.some((file) => file.endsWith(path.slice(1)))) ||
    names.has(path) ||
    files.some((file) => file.endsWith(`/${path}`)) ||
    (!path.includes("/") && files.some((file) => basename(file) === path)) ||
    beyond(path) ||
    ignored(path);
}
