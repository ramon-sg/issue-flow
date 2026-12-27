/**
 * @file Whether the repo's own code uses one of the flow's packages as a library. The
 * clean-up of the old devDependencies mode takes them out of `package.json`, and a repo
 * that imports one (this one imports `github-rest`) needs it to stay. `agent-kitchen` looks
 * for the same (its `usedInCode`).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./git.js";

/** The files a repo's own code can be in; the skills are copies, not its code. */
const CODE = [
  ...["js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx"].map(
    (extension) => `*.${extension}`,
  ),
  ":(exclude).agents",
  ":(exclude).claude",
];

/** Between the parts of a path, written whole or joined, on one line or several. */
const BETWEEN = `["'/,\\s]+`;

/**
 * Whether the repo's code imports a package or reads it from node_modules.
 * @param root - The repo.
 * @param name - The package.
 * @returns True if some file does; ignored files do not count.
 * @example usedInCode("/repo", "@ramon-sg/github-rest") // false
 */
export function usedInCode(root: string, name: string): boolean {
  const imported = `(?:from|import|require|resolve)[\\s(]*["']${name}["'/]`;
  const read = `node_modules${BETWEEN}${name.split("/").join(BETWEEN)}["'/]`;
  const use = new RegExp(`${imported}|${read}`);
  const word = name.split("/").at(-1) ?? name;
  const search = ["grep", "--untracked", "-lzF", "-e", word, "--", ...CODE];

  return git(root, search)
    .out.split("\0")
    .some(
      (file) => file !== "" && use.test(readFileSync(join(root, file), "utf8")),
    );
}
