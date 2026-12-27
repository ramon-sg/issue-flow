/**
 * @file The family of an issue: its mother issue and the mother's sub-issues, read from
 * GitHub over REST (`gh api`, the only thing Claude's cloud authenticates). The work of a
 * family shares one worktree, so `issue start` and `worktree prune` ask here who is in it
 * and which sub-issues are still open.
 */
import { spawnSync } from "node:child_process";

/** Sub-issues read per mother: one page, the most GitHub gives at once. */
const PAGE_SIZE = 100;

/** What `gh api` prints when the route has nothing (`gh: Not Found (HTTP 404)`). */
const NOT_FOUND = "HTTP 404";

/** The mother issue, with what is needed to name the family's worktree. */
export interface Mother {
  number: number;
  title: string;
  body: string;
  labels: string[];
}

/** An issue's family. An issue with no mother and no sub-issues is a family of one. */
export interface Family {
  /** The mother's number, or the issue's own when it has none. */
  head: number;
  /** The mother, when the issue is a sub-issue; null when the issue heads the family. */
  mother: Mother | null;
  /** The head and every sub-issue of it, open or closed. */
  numbers: number[];
  /** The open sub-issues, in the mother's order. */
  open: number[];
}

/**
 * A REST read with `gh api`: the data, or whether the route had nothing (404).
 * @param cwd - Where to run gh.
 * @param path - The path, without a leading `/`.
 * @returns The data; `missing` on a 404; neither if GitHub could not be read.
 * @example read("/repo", "user")
 */
export function read(
  cwd: string,
  path: string,
): { data: unknown } | { missing: boolean } {
  const run = spawnSync("gh", ["api", "--method", "GET", path], {
    cwd,
    encoding: "utf8",
  });

  if (run.status !== 0) {
    return { missing: (run.stderr ?? "").includes(NOT_FOUND) };
  }

  try {
    return { data: JSON.parse(run.stdout) as unknown };
  } catch {
    return { missing: false };
  }
}

/**
 * The fields of a REST issue the family needs.
 * @param raw - The issue as GitHub gives it.
 * @returns The mother, or null if it is not an issue.
 */
function toMother(raw: unknown): Mother | null {
  if (typeof raw !== "object" || raw === null) return null;
  const issue = raw as {
    number?: unknown;
    title?: unknown;
    body?: unknown;
    labels?: unknown;
  };

  if (typeof issue.number !== "number") return null;
  const labels = Array.isArray(issue.labels) ? issue.labels : [];

  return {
    number: issue.number,
    title: typeof issue.title === "string" ? issue.title : "",
    body: typeof issue.body === "string" ? issue.body : "",
    labels: labels.flatMap((label: unknown) => {
      const name =
        typeof label === "string"
          ? label
          : (label as { name?: unknown } | null)?.name;

      return typeof name === "string" ? [name] : [];
    }),
  };
}

/**
 * The family of an issue: its mother (GitHub answers 404 when it has none, which is not an
 * error) and the sub-issues of the family's head.
 * @param repo - `owner/repo`.
 * @param number - The issue.
 * @param cwd - Where to run gh.
 * @returns The family, or null if GitHub could not be read.
 * @example readFamily("acme/widgets", 71, root) // { head: 70, mother: {…}, numbers: [70, 71, 72], open: [72] }
 */
export function readFamily(
  repo: string,
  number: number,
  cwd: string,
): Family | null {
  const parent = read(cwd, `repos/${repo}/issues/${number}/parent`);
  if ("missing" in parent && !parent.missing) return null;
  const mother = "data" in parent ? toMother(parent.data) : null;
  const head = mother?.number ?? number;
  const subs = read(
    cwd,
    `repos/${repo}/issues/${head}/sub_issues?per_page=${PAGE_SIZE}`,
  );

  if ("missing" in subs && !subs.missing) return null;
  const list =
    "data" in subs && Array.isArray(subs.data)
      ? (subs.data as Array<{ number?: unknown; state?: unknown }>)
      : [];

  const members = list.filter(
    (sub): sub is { number: number; state?: unknown } =>
      typeof sub?.number === "number",
  );

  return {
    head,
    mother,
    numbers: [head, ...members.map((sub) => sub.number)],
    open: members
      .filter((sub) => sub.state === "open")
      .map((sub) => sub.number),
  };
}

/**
 * The open sub-issues of a family other than one issue: the work that still needs the
 * family's worktree once that issue's PR is merged.
 * @param family - The family.
 * @param number - The issue whose PR was merged or closed.
 * @returns Their numbers.
 * @example openSiblings(family, 71) // [72]
 */
export function openSiblings(family: Family, number: number): number[] {
  return family.open.filter((sub) => sub !== number);
}
