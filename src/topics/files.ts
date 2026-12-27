/**
 * @file Reads from a ref or from the disk what the topics need: the files of
 * `docs/topics/`, the stubs and the concession marks of the code.
 */
import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Messages } from "../messages/index.js";
import type { ConcessionMark } from "./marks.js";
import { CONCESSIONS_DIR, DECISIONS_DIR, TOPICS_DIR } from "./parse.js";

/** The content of each file, by its path from the repo's root. */
export interface TopicFiles {
  /** Everything in the topics folder, records included, to report what is out of place. */
  topics: Map<string, string>;
  decisions: Map<string, string>;
  concessions: Map<string, string>;
  stubs: Map<string, string>;
  marks: ConcessionMark[];
}

/** Git could not read what was asked. */
export class GitReadError extends Error {
  /** The exit code of git, if it ran to its end. */
  readonly status: number | null;

  /**
   * Keeps what git said and how it ended.
   * @param message - What to say.
   * @param status - Its exit code, if any.
   */
  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

/** A file to read; `id` is its blob in a ref, or its path on disk. */
interface Entry {
  path: string;
  id: string;
}

/** The largest output of git that is taken: a whole tree, or every topic file. */
export const MAX_OUTPUT = 268_435_456;

/** A file that stands for something another topic will deliver. */
const STUB_FILE = /\.stub\.[^./]+$/u;

/** A concession mark, built in parts so this file does not carry one. */
const MARK = new RegExp(
  String.raw`(?<!\w)${"CONCES"}SION\(([^()]*)(\)?)`,
  "gu",
);

/** A blob of a tree as `ls-tree -z` writes it: a regular file, not a link. */
const TREE_ENTRY = /^100\d+ blob ([0-9a-f]+)\t(.*)$/su;

/** A match of `git grep -z -n`: path, line and text. */
const GREP_MATCH = /^([^\0]*)\0(\d+)\0(.*)$/u;

/**
 * Runs git and gives its raw output.
 * @param root - The repo's root.
 * @param args - The arguments.
 * @param t - The messages.
 * @param options - How to run it.
 * @param options.input - What to write to it.
 * @param options.fine - The exit codes that are no failure.
 * @returns Its standard output.
 * @throws GitReadError if git fails.
 */
export function read(
  root: string,
  args: string[],
  t: Messages,
  options: { input?: string; fine?: number[] } = {},
): Buffer {
  const { input, fine = [0] } = options;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    GIT_TERMINAL_PROMPT: "0",
  };

  // NOTE: they would change what the pathspecs given here match.
  for (const name of ["GLOB", "NOGLOB", "ICASE", "LITERAL"]) {
    delete env[`GIT_${name}_PATHSPECS`];
  }

  const run = spawnSync("git", args, {
    cwd: root,
    env,
    input,
    maxBuffer: MAX_OUTPUT,
  });

  if (run.status === null || !fine.includes(run.status)) {
    const why = run.error?.message ?? run.stderr.toString().trim();

    const message = t.topics.list.gitFailed(args.join(" "), why);

    throw new GitReadError(message, run.status);
  }

  return run.stdout;
}

/**
 * Tells whether a file is one the topics read.
 * @param path - Its path from the repo's root.
 * @returns True for a stub and for what is in the topics folder, hidden files aside.
 */
function isWanted(path: string): boolean {
  return (
    STUB_FILE.test(path) ||
    (path.startsWith(`${TOPICS_DIR}/`) && !path.includes("/."))
  );
}

/**
 * Lists the files of the ref or of the disk that are read, ignored ones left out.
 * @param root - The repo's root.
 * @param ref - The ref, or null for the disk.
 * @param t - The messages.
 * @returns The files.
 */
function entries(root: string, ref: string | null, t: Messages): Entry[] {
  if (ref === null) {
    const args = ["ls-files", "-z", "-c", "-o", "--exclude-standard"];

    return read(root, args, t)
      .toString()
      .split("\0")
      .filter((path) => isWanted(path) && isFile(join(root, path)))
      .map((path) => ({ path, id: path }));
  }

  return read(root, ["ls-tree", "-r", "-z", "--full-tree", ref], t)
    .toString()
    .split("\0")
    .flatMap((line) => {
      const [, id, path] = TREE_ENTRY.exec(line) ?? [];

      return id === undefined || path === undefined || !isWanted(path)
        ? []
        : [{ path, id }];
    });
}

/**
 * Tells whether a path of the disk is a regular file; a tracked one may be deleted.
 * @param path - Where to look.
 * @returns False for a link, a folder or nothing.
 */
function isFile(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isFile() ?? false;
}

/**
 * Reads the blobs of a ref in one run of git.
 * @param root - The repo's root.
 * @param wanted - The files.
 * @param t - The messages.
 * @returns The content of each, by its path.
 */
function blobs(
  root: string,
  wanted: Entry[],
  t: Messages,
): Map<string, string> {
  const input = wanted.map(({ id }) => `${id}\n`).join("");
  const output = read(root, ["cat-file", "--batch"], t, { input });
  let start = 0;

  return new Map(
    wanted.map(({ path }) => {
      const body = output.indexOf("\n", start) + 1;
      const size = Number(
        output.toString("utf8", start, body).trim().split(" ").at(-1),
      );

      start = body + size + 1;

      return [path, output.toString("utf8", body, body + size)];
    }),
  );
}

/**
 * Finds the concession marks of the code; Markdown files only talk about them.
 * @param root - The repo's root.
 * @param ref - The ref, or null for the disk.
 * @param t - The messages.
 * @returns Each mark, well written or not.
 */
function readMarks(
  root: string,
  ref: string | null,
  t: Messages,
): ConcessionMark[] {
  const args = [
    "grep",
    "-z",
    "-n",
    "-I",
    "-E",
    "--no-color",
    "--no-column",
    // NOTE: with `submodule.recurse`, git refuses `--untracked`.
    ...(ref === null ? ["--no-recurse-submodules", "--untracked"] : []),
    "-e",
    String.raw`${"CONCES"}SION\(`,
    ...(ref === null ? [] : [ref]),
    "--",
    ":(top,exclude,icase)*.md",
  ];

  // NOTE: git grep exits 1 when nothing matches.
  const output = read(root, args, t, { fine: [0, 1] }).toString();
  const prefix = ref === null ? 0 : ref.length + 1;

  return output.split("\n").flatMap((match) => {
    const [, path = "", line = "", text = ""] = GREP_MATCH.exec(match) ?? [];

    return [...text.matchAll(MARK)].map(([, inside = "", closed]) => ({
      path: path.slice(prefix),
      line: Number(line),
      // NOTE: one never closed is kept with a sign that no slug has, to be reported.
      slug: closed === ")" ? inside : `${inside}…`,
    }));
  });
}

/**
 * Finds where the branch of the checkout started: its merge base with the base branch of
 * origin.
 * @param root - The checkout.
 * @param base - The base branch.
 * @param t - The messages.
 * @returns The commit.
 * @throws GitReadError without one; in a shallow clone it says how to get the history.
 * @example mergeBase("/repo", "main", messages("es"))
 */
export function mergeBase(root: string, base: string, t: Messages): string {
  try {
    const args = ["merge-base", `refs/remotes/origin/${base}`, "HEAD"];

    return read(root, args, t).toString().trim();
  } catch (error) {
    const args = ["rev-parse", "--is-shallow-repository"];

    if (!(error instanceof GitReadError)) throw error;

    const shallow = read(root, args, t).toString().trim() === "true";
    const { check } = t.topics;

    // NOTE: with no common commit, `merge-base` fails without saying why.
    throw new GitReadError(
      shallow ? check.shallow(base) : check.noMergeBase(base, error.message),
    );
  }
}

/**
 * Lists what the branch of the checkout adds, changes or deletes since it started. A
 * rename counts as both paths.
 * @param root - The checkout.
 * @param base - The base branch.
 * @param committed - Whether to look only at HEAD, without what is on the disk.
 * @param t - The messages.
 * @returns The paths from the root.
 * @throws GitReadError if git fails or there is no merge base.
 * @example changedPaths("/repo", "main", true, messages("es")).has("src/api.ts")
 */
// oxlint-disable-next-line eslint/max-params -- the signature the check calls, with the messages last as everywhere here
export function changedPaths(
  root: string,
  base: string,
  committed: boolean,
  t: Messages,
): Set<string> {
  const from = mergeBase(root, base, t);
  const diff = ["diff", "-z", "--name-only", "--no-renames", from];
  const runs = committed
    ? [[...diff, "HEAD", "--"]]
    : [
        [...diff, "--"],
        ["ls-files", "-z", "--others", "--exclude-standard"],
      ];

  return new Set(
    runs
      .flatMap((args) => read(root, args, t).toString().split("\0"))
      .filter((path) => path !== ""),
  );
}

/**
 * Reads everything the topics need.
 * @param root - The repo's root.
 * @param ref - The ref to read, or null to read the disk.
 * @param t - The messages.
 * @returns The files, by their path from the root, and the marks.
 * @throws GitReadError if git fails, for example because the ref does not exist.
 * @example readTopicFiles("/repo", "origin/main", messages("es")).topics
 */
export function readTopicFiles(
  root: string,
  ref: string | null,
  t: Messages,
): TopicFiles {
  const wanted = entries(root, ref, t);

  const contents =
    ref === null
      ? new Map(
          wanted.map(({ path }) => [
            path,
            readFileSync(join(root, path), "utf8"),
          ]),
        )
      : blobs(root, wanted, t);

  // oxlint-disable-next-line unicorn/no-array-sort -- a new array; toSorted needs ES2023
  const sorted = [...contents].sort(([first], [second]) =>
    first < second ? -1 : 1,
  );

  /**
   * Keeps the files that pass a test, in path order.
   * @param test - Whether a path is kept.
   * @returns Those files.
   */
  const only = (test: (path: string) => boolean): Map<string, string> =>
    new Map(sorted.filter(([path]) => test(path)));

  /**
   * Tells the records of a folder: the Markdown right inside it, but its README.
   * @param folder - Decisions or concessions, from the root.
   * @returns What is read as a record.
   */
  const records = (folder: string): Map<string, string> =>
    only(
      (path) =>
        path.startsWith(`${folder}/`) &&
        !path.slice(folder.length + 1).includes("/") &&
        path.endsWith(".md") &&
        path !== `${folder}/README.md`,
    );

  return {
    topics: only((path) => path.startsWith(`${TOPICS_DIR}/`)),
    decisions: records(DECISIONS_DIR),
    concessions: records(CONCESSIONS_DIR),
    stubs: only((path) => STUB_FILE.test(path)),
    marks: readMarks(root, ref, t),
  };
}
