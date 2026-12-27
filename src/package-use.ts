/**
 * @file Whether the repo's own code uses one of the flow's packages as a library. The
 * clean-up of the old devDependencies mode takes them out of `package.json`, and a repo
 * that imports one (this one imports `github-rest`) needs it to stay. `agent-kitchen` looks
 * for the same (its `usedInCode`).
 */
import { git } from "./git.js";

/** The files a repo's own code can be in; the skills are copies, not its code. */
const CODE = [
  ...["js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx"].map(
    (extension) => `*.${extension}`,
  ),
  ":(exclude).agents",
  ":(exclude).claude",
];

/** What can go between the parts of a path, written whole or joined. */
const BETWEEN = `["'/, ]+`;

/**
 * Whether the repo's code imports a package or reads it from node_modules.
 * @param root - The repo.
 * @param name - The package.
 * @returns True if some file does; ignored files do not count.
 * @example usedInCode("/repo", "@ramon-sg/github-rest") // false
 */
export function usedInCode(root: string, name: string): boolean {
  const imported = `(from|import|require|resolve)[[:space:](]*["']${name}["'/]`;
  const read = `node_modules${BETWEEN}${name.split("/").join(BETWEEN)}["'/]`;
  const patterns = ["-e", imported, "-e", read];

  return git(root, ["grep", "--untracked", "-lE", ...patterns, "--", ...CODE])
    .ok;
}
