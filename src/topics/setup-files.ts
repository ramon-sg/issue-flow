/**
 * @file What `topics setup` puts in a repo: the README of the topics, the CI workflow and
 * the line of the `pre-push` hook. What makes a line ours is told only here.
 */
import {
  existsSync,
  lstatSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { toolCommandText, type Runner } from "@ramon-sg/runner";
import { git } from "../git.js";
import { ownText, PACKAGE } from "../setup-files.js";
import { TOPICS_DIR } from "./parse.js";

/** The README of the topics. */
export const README_PATH = `${TOPICS_DIR}/README.md`;

/** The CI workflow of the check. */
export const WORKFLOW_PATH = ".github/workflows/topics.yml";

/** The machine a new workflow runs on. */
const RUNS_ON = "ubicloud-standard-2-ubuntu-2404";

/** The hook used when `core.hooksPath` does not give one inside the repo. */
const HUSKY_HOOK = ".husky/pre-push";

/**
 * A line of ours: it runs `topics check` with a version of this package and is not a comment.
 * The first group is that version.
 */
export const OUR_LINE = new RegExp(
  String.raw`^(?![ \t]*#).*${PACKAGE}@([^\s"']+).*\btopics check\b`,
  "mu",
);

/** The executable bits of a mode. */
const EXECUTABLE = 0o111;

/** The shells whose hooks can take our line. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);

/**
 * An `exit` that may let the push through: any but one with a literal status from 1 to 255.
 * With such a status the push is blocked, so skipping what comes after it is harmless.
 */
const MAY_PASS =
  /(?<![\w$.-])exit(?![\w=.-])(?![ \t]+(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]\d?)(?=$|[\s;&|)}'"`#]))/mu;

/** The word `exec`, as a command would have it. */
const EXEC = /(?<![\w$.-])exec(?![\w=.-])/u;

/**
 * The only line with `exec` that goes on: it redirects to a descriptor or a plain path and
 * runs nothing. A descriptor number is only taken after a space, so the pattern cannot split
 * a run of digits in two ways and stays linear.
 */
const REDIRECT_ONLY =
  /^[ \t]*exec(?:(?:[ \t]+\d+|[ \t]*)(?:[<>]&(?:\d+|-)|(?:>>|>\||<>|>|<)[ \t]*[\w./-]+))+(?:[ \t]+(?:#.*)?)?$/u;

/** A `#` that may start a comment. */
const COMMENT = /(?:^|[ \t;&|()])#/u;

/** The start of a heredoc; the second group is the word that closes it. */
const HEREDOC = /(?<!<)<<(?!<)(-?)[ \t]*\\?["']?([^\s'";&|<>()\\]+)/gu;

/**
 * The README of the topics: what one is, the commands and the rules of the skill.
 * @returns The Markdown.
 */
export function topicsReadme(): string {
  return `# Temas

Un tema es un trabajo corto, escrito en unas diez líneas, del que después sale una issue. Un grupo es una carpeta de temas que juntos logran un objetivo. Sirven para planear mucho de una vez, que varios agentes avancen en paralelo y que cada decisión quede escrita.

\`\`\`text
${TOPICS_DIR}/<id>.md                  un tema suelto
${TOPICS_DIR}/<grupo>/README.md        el grupo: objetivo, orden y «Ante la duda»
${TOPICS_DIR}/<grupo>/<id>.md          un tema del grupo
${TOPICS_DIR}/decisions/<id>.md        lo que se decidió al hacer ese tema
${TOPICS_DIR}/concessions/<slug>.md    algo entregado a medias a propósito
\`\`\`

El formato completo está en la skill \`topics\`, que también arma un grupo contigo (\`/topics new\`).

## Comandos

\`issue-flow\` se corre con el ejecutor y la versión de \`.agents/runner.json\`.

\`\`\`sh
issue-flow topics list [<grupo>]              # los temas y en qué está cada uno
issue-flow topics creatable <id>              # si se puede crear su issue y, si no, por qué
issue-flow topics start <id>                  # crea la issue si falta y la empieza
issue-flow topics concessions [--due]         # lo entregado a medias
issue-flow topics check [--committed]         # revisa los temas y lo que trae la rama
\`\`\`

${ownText("skills/topics/rules.md")}`;
}

/**
 * The workflow that checks the topics of a PR, as in this package's README. It names the
 * repo, as the `repo` of the branch's config would win over origin, and it also runs on
 * `edited`, which is how a change of base arrives.
 * @param runner - The repo's runner.
 * @param version - The version to run.
 * @param runsOn - The machine it runs on.
 * @returns The YAML.
 * @example workflowText("bun", "0.7.0")
 */
export function workflowText(
  runner: Runner,
  version: string,
  runsOn: string = RUNS_ON,
): string {
  const setup =
    runner === "bun"
      ? "      - uses: oven-sh/setup-bun@v2"
      : "      - uses: actions/setup-node@v4\n        with: { node-version: 24 }";

  const run =
    runner === "bun"
      ? `bunx --bun ${PACKAGE}@${version}`
      : `npx --yes ${PACKAGE}@${version}`;

  return `on:
  pull_request:
    types: [opened, synchronize, reopened, edited]
permissions: { contents: read, issues: read, pull-requests: read }
jobs:
  topics:
    runs-on: ${runsOn}
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
${setup}
      - run: ${run} topics check --committed --strict --pull-request "$PR_NUMBER" -R "$GITHUB_REPOSITORY"
        env:
          PR_NUMBER: "\${{ github.event.pull_request.number }}"
          GH_TOKEN: "\${{ github.token }}"
`;
}

/**
 * The command the hook runs: it checks the current branch and reads no input.
 * @param runner - The repo's runner.
 * @param version - Which issue-flow the repo pins.
 * @returns The command, with the package at that version.
 * @example hookCommand("node", "0.7.0")
 */
export function hookCommand(runner: Runner, version: string): string {
  return toolCommandText(runner, PACKAGE, version, [
    "topics",
    "check",
    "--committed",
  ]);
}

/**
 * The line added at the end of the hook. The guard keeps the failure of what was the last
 * command, which a plain extra line would hide.
 * @param command - What `hookCommand` gave.
 * @returns The line, without its newline.
 */
export function hookLine(command: string): string {
  return `[ $? -eq 0 ] || exit 1; ${command}`;
}

/**
 * The line to add by hand in a hook left alone, before where it leaves. It keeps the status
 * the hook had, for an `exit $?` after it, and blocks if the check fails.
 * @param command - What `hookCommand` gave.
 * @returns The line, without its newline.
 */
export function adviceLine(command: string): string {
  return `s=$?; ${command} || exit 1; (exit $s)`;
}

/** Why a hook cannot take a line at its end. */
export type HookObstacle = "shell" | "crlf" | "leaves" | "unfinished";

/**
 * Tells whether a heredoc of the script is never closed.
 * @param code - The script, without its comment lines.
 * @returns True if one is.
 */
function hasOpenHeredoc(code: string): boolean {
  return [...code.matchAll(HEREDOC)].some((match) => {
    const [, dash, word] = match;

    return !code
      .slice(match.index)
      .split("\n")
      .slice(1)
      .some((line) => (dash ? line.replace(/^\t+/u, "") : line) === word);
  });
}

/**
 * Why a line added at the end of a hook might never run. It is no shell parser: it often
 * leaves alone more than it must (an `exit` in a message counts), but it misses a top-level
 * `return`, a sourced file that leaves, `kill $$`, and what was on a `#` line inside a
 * string or a heredoc, which goes out with the comments.
 * @param text - The content of the pre-push.
 * @returns `shell` if it is not a sh script, `crlf` with Windows line endings, `leaves` if it
 * has an `exec` or an `exit` that may not block, `unfinished` if it ends inside a command,
 * else null.
 * @example hookObstacle("npm test\nexit 0\n") // "leaves"
 */
export function hookObstacle(text: string): HookObstacle | null {
  const [, interpreter = "", argument = ""] =
    /^#![ \t]*(\S+)(?:[ \t]+(?:-\S+[ \t]+)*(\S+))?/u.exec(text) ?? [];

  const path = interpreter.endsWith("/env") ? argument : interpreter;
  if (path !== "" && !SHELLS.has(path.split("/").at(-1) ?? "")) return "shell";
  if (text.includes("\0")) return "shell";
  if (text.includes("\r")) return "crlf";

  // NOTE: comments go before the continuations are joined, and a line with one is not joined
  // to the next: a comment ending in `\` does not swallow it.
  const code = text
    .replaceAll(/^[ \t]*#.*$/gmu, "")
    .replaceAll(/^.*\\\n/gmu, (line) =>
      COMMENT.test(line) ? line : line.replace("\\\n", ""),
    );

  const runsInstead = code
    .split("\n")
    .some((line) => EXEC.test(line) && !REDIRECT_ONLY.test(line));

  if (MAY_PASS.test(code) || runsInstead) return "leaves";

  return text.endsWith("\\\n") || text.endsWith("\\") || hasOpenHeredoc(code)
    ? "unfinished"
    : null;
}

/**
 * Tells whether a path goes out of the folder it was taken from.
 * @param path - A relative path.
 * @returns True if it does.
 */
function isOutside(path: string): boolean {
  return path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
}

/** The repo's `pre-push`. */
export interface RepoHook {
  /** From the root. */
  path: string;
  /** Whether git itself runs that file, and so ignores it without the executable bit. */
  needsBit: boolean;
}

/**
 * The repo's `pre-push`, whether it exists or not: the one of `core.hooksPath` if that is
 * inside the checkout, else husky's.
 * @param root - The checkout.
 * @returns Where it is and how it is run.
 * @example repoHook("/repo").path // ".husky/pre-push"
 */
export function repoHook(root: string): RepoHook {
  const husky = { path: HUSKY_HOOK, needsBit: false };
  const configured = git(root, [
    "config",
    "--type=path",
    "--get",
    "core.hooksPath",
  ]);

  if (!configured.ok || configured.out === "") return husky;
  let folder = resolve(root, configured.out);
  if (isOutside(relative(root, folder)) && existsSync(folder)) {
    folder = realpathSync(folder);
  }

  const inside = relative(root, folder);
  if (isOutside(inside)) return husky;

  // NOTE: husky 9 points git at `.husky/_`, generated scripts that leave before their end
  // and run, with sh, the hook of the folder above.
  return basename(inside) === "_" && basename(dirname(inside)) === ".husky"
    ? { path: join(dirname(inside), "pre-push"), needsBit: false }
    : { path: join(inside, "pre-push"), needsBit: true };
}

/**
 * Tells whether git would ignore a hook it runs itself.
 * @param root - The checkout.
 * @param hook - The repo's hook.
 * @returns True if it exists, git runs it and it is not executable.
 */
export function isIgnored(root: string, hook: RepoHook): boolean {
  const stats = statSync(join(root, hook.path), { throwIfNoEntry: false });

  return (
    hook.needsBit && stats !== undefined && (stats.mode & EXECUTABLE) === 0
  );
}

/**
 * The first part of a path of the repo that is a symbolic link.
 * @param root - The checkout.
 * @param path - The path from the root.
 * @returns That part, or null if there is none.
 */
export function linkIn(root: string, path: string): string | null {
  const parts = path.split(sep);

  for (let end = 1; end <= parts.length; end += 1) {
    const part = join(...parts.slice(0, end));
    const stats = lstatSync(join(root, part), { throwIfNoEntry: false });
    if (stats?.isSymbolicLink()) return part;
  }

  return null;
}

/**
 * Reads a file of the repo.
 * @param root - The checkout.
 * @param path - The path from the root.
 * @returns Its content, or null if there is no such file.
 */
export function readOptional(root: string, path: string): string | null {
  const file = join(root, path);

  return existsSync(file) ? readFileSync(file, "utf8") : null;
}

/** A file of the repo with a line of ours. */
export interface TopicsFile {
  path: string;
  text: string;
  /** Whether it is reached through a symbolic link, and so is never written. */
  linked: boolean;
}

/**
 * The files of the repo that have a line of ours, linked ones too.
 * @param root - The checkout.
 * @returns Each one with its content.
 * @example topicsFiles("/repo").filter((file) => file.linked)
 */
export function topicsFiles(root: string): TopicsFile[] {
  return [README_PATH, WORKFLOW_PATH, repoHook(root).path].flatMap((path) => {
    const text = readOptional(root, path);

    return text !== null && OUR_LINE.test(text)
      ? [{ path, text, linked: linkIn(root, path) !== null }]
      : [];
  });
}

/**
 * The files of the repo that have a line of ours; links are left out.
 * @param root - The checkout.
 * @returns The path from the root and the content of each.
 * @example topicsPinned("/repo").map(({ path }) => path)
 */
export function topicsPinned(
  root: string,
): Array<{ path: string; text: string }> {
  return topicsFiles(root)
    .filter((file) => !file.linked)
    .map(({ path, text }) => ({ path, text }));
}

/** Each of our commands on a line: the package and, before the next command, `topics check`. */
const OUR_COMMAND = new RegExp(
  String.raw`${PACKAGE}@([^\s"']+)(?=[^\n\r;&|]*\btopics check\b)`,
  "dgu",
);

/**
 * The version of each command of ours, on the lines of ours, and where it is.
 * @param text - The content of a file.
 * @returns The versions, in order.
 * @example ourLines("bun x @ramon-sg/issue-flow@0.7.0 topics check")[0].version // "0.7.0"
 */
export function ourLines(
  text: string,
): Array<{ version: string; start: number; end: number }> {
  const lines = new RegExp(OUR_LINE, "gmu");

  return [...text.matchAll(lines)].flatMap((line) =>
    [...line[0].matchAll(OUR_COMMAND)].map((match) => {
      const [start = 0, end = 0] = match.indices?.[1] ?? [];

      return {
        version: match[1] ?? "",
        start: line.index + start,
        end: line.index + end,
      };
    }),
  );
}

/**
 * Tells whether a line names a version, which `apply` can move, and not something such as a
 * shell variable or a GitHub expression.
 * @param version - What the line has after the package's `@`.
 * @returns True if it is a version, a range or a tag.
 * @example isLiteralVersion("$VERSION") // false
 */
export function isLiteralVersion(version: string): boolean {
  return /^[\w.+~^=*-]+$/u.test(version);
}
