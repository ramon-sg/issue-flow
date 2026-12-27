/**
 * @file What `topics setup` puts in a repo: the README of the topics, the CI workflow and
 * the line of the `pre-push` hook. What makes a line ours is told only here.
 */
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { toolCommandText, type Runner } from "@ramon-sg/runner";
import { git } from "../git.js";
import { ownText, PACKAGE } from "../setup-files.js";
import { TOPICS_DIR } from "./parse.js";

/** The README of the topics. */
export const README_PATH = `${TOPICS_DIR}/README.md`;

/** The CI workflow of the check. */
export const WORKFLOW_PATH = ".github/workflows/topics.yml";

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

/** The shells whose hooks can take our line. */
const SHELLS = new Set(["sh", "bash", "zsh", "dash"]);

/** A statement that leaves the script, so nothing after it runs. */
const LEAVES = /^(?:exit|exec)(?:\s|$)/u;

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
 * The workflow that checks the topics of a PR, as in this package's README.
 * @param runner - The repo's runner.
 * @param version - The version to run.
 * @returns The YAML.
 * @example workflowText("bun", "0.7.0")
 */
export function workflowText(runner: Runner, version: string): string {
  const setup =
    runner === "bun"
      ? "      - uses: oven-sh/setup-bun@v2"
      : "      - uses: actions/setup-node@v4\n        with: { node-version: 24 }";

  const run =
    runner === "bun"
      ? `bunx --bun ${PACKAGE}@${version}`
      : `npx --yes ${PACKAGE}@${version}`;

  return `on: pull_request
permissions: { contents: read, issues: read, pull-requests: read }
jobs:
  topics:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
${setup}
      - run: ${run} topics check --committed --strict --pull-request "$PR_NUMBER"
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
 * Why a hook cannot take a line at its end.
 * @param text - The content of the pre-push.
 * @returns `shell` if it is not a sh script, `leaves` if it ends with `exit` or `exec` (or
 * with an unfinished line), else null.
 * @example hookObstacle("npm test\nexit 0\n") // "leaves"
 */
export function hookObstacle(text: string): "shell" | "leaves" | null {
  const [, interpreter = "", argument = ""] =
    /^#![ \t]*(\S+)(?:[ \t]+(?:-\S+[ \t]+)*(\S+))?/u.exec(text) ?? [];

  const path = interpreter.endsWith("/env") ? argument : interpreter;
  if (path !== "" && !SHELLS.has(path.split("/").at(-1) ?? "")) return "shell";
  if (text.includes("\0")) return "shell";
  if (text.endsWith("\\\n") || text.endsWith("\\")) return "leaves";

  const last =
    text
      .replaceAll("\\\n", " ")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
      .at(-1) ?? "";

  // NOTE: what follows `&&` or `||` only runs sometimes, so only `;` starts a statement.
  const statement =
    last
      .split(";")
      .filter((part) => part.trim() !== "")
      .at(-1) ?? "";

  return LEAVES.test(statement.trim()) ? "leaves" : null;
}

/**
 * Tells whether a path goes out of the folder it was taken from.
 * @param path - A relative path.
 * @returns True if it does.
 */
function isOutside(path: string): boolean {
  return path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
}

/**
 * The repo's `pre-push`, whether it exists or not: the one of `core.hooksPath` if that is
 * inside the checkout, else husky's.
 * @param root - The checkout.
 * @returns The path from the root.
 * @example hookPath("/repo") // ".husky/pre-push"
 */
export function hookPath(root: string): string {
  const configured = git(root, [
    "config",
    "--type=path",
    "--get",
    "core.hooksPath",
  ]);

  if (!configured.ok || configured.out === "") return HUSKY_HOOK;
  let folder = resolve(root, configured.out);
  if (isOutside(relative(root, folder)) && existsSync(folder)) {
    folder = realpathSync(folder);
  }

  const inside = relative(root, folder);

  // NOTE: husky 9 points git at `.husky/_`, generated scripts that leave before their end
  // and run the hook of `.husky`.
  return isOutside(inside) || inside === join(".husky", "_")
    ? HUSKY_HOOK
    : join(inside, "pre-push");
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

/**
 * The files of the repo that have a line of ours; links are left out.
 * @param root - The checkout.
 * @returns The path from the root and the content of each.
 * @example topicsPinned("/repo").map(({ path }) => path)
 */
export function topicsPinned(
  root: string,
): Array<{ path: string; text: string }> {
  return [README_PATH, WORKFLOW_PATH, hookPath(root)].flatMap((path) => {
    const text = linkIn(root, path) === null ? readOptional(root, path) : null;

    return text !== null && OUR_LINE.test(text) ? [{ path, text }] : [];
  });
}
