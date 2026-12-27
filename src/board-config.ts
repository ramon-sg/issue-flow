/**
 * @file `~/.config/agent-kitchen/board.json`: what this computer knows of each repo, shared
 * with other tools. Only `repos.<owner/name>.path` is written here; the rest of the file
 * survives as it was. Whatever else writes it has to take the same lock, the folder
 * `board.json.lock` with the `pid` of its process, or a checkout just noted is lost.
 */
import { randomUUID } from "node:crypto";
import {
  chmodSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { resolveRepo } from "@ramon-sg/github-rest";
import { isObject } from "./config-base.js";
import { checkoutRoot, git, locateRepo } from "./git.js";
import type { Messages } from "./messages/index.js";

/** The file, parsed: all of it, and its `repos`. */
export interface Board {
  data: Record<string, unknown>;
  repos: Record<string, unknown>;
}

/** Where a repo is in this computer, or why it cannot be used. */
export type Checkout = { path: string } | { missing: string };

/** The file cannot be used as it is; the message says why. */
export class BoardError extends Error {}

/** How many links a symlink is followed through before it counts as a loop. */
const LINKS = 40;

/** The bits of a file's mode that are its permissions. */
const PERMISSIONS = 0o777;

/** The permissions of a new file: only the user's. */
const OWN_FILE = 0o600;

/** The permissions of its folder, when it is made: only the user's. */
export const OWN_FOLDER = 0o700;

/**
 * The home folder.
 * @param env - The environment.
 * @returns It.
 */
function homeOf(env: NodeJS.ProcessEnv): string {
  return env.HOME || homedir();
}

/**
 * Where the file is. As its spec says, an `XDG_CONFIG_HOME` that is empty or relative is
 * ignored.
 * @param env - The environment.
 * @returns The path.
 * @example boardFile({ HOME: "/home/ana" }) // "/home/ana/.config/agent-kitchen/board.json"
 */
export function boardFile(env: NodeJS.ProcessEnv): string {
  const xdg = env.XDG_CONFIG_HOME;
  const config =
    xdg !== undefined && isAbsolute(xdg) ? xdg : join(homeOf(env), ".config");

  return join(config, "agent-kitchen", "board.json");
}

/**
 * The file a path leads to through its symlinks, even if that file is not there yet.
 * @param file - The path.
 * @returns The file to write.
 * @throws Error on a loop of links.
 */
function targetOf(file: string): string {
  let path = file;
  for (let link = 0; link < LINKS; link += 1) {
    try {
      if (!lstatSync(path).isSymbolicLink()) return path;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return path;
      throw error;
    }

    path = resolve(realpathSync(dirname(path)), readlinkSync(path));
  }

  throw new Error(`ELOOP: ${file}`);
}

/**
 * The key of a repo among those of the file: GitHub ignores case.
 * @param repos - The `repos` of the file.
 * @param repo - `owner/name`.
 * @returns The key as written there, or undefined.
 * @example keyOf({ "Acme/Widgets": {} }, "acme/widgets") // "Acme/Widgets"
 */
export function keyOf(
  repos: Record<string, unknown>,
  repo: string,
): string | undefined {
  const wanted = repo.toLowerCase();

  return Object.keys(repos).find((key) => key.toLowerCase() === wanted);
}

/**
 * Reads the file.
 * @param file - Its path.
 * @param t - The messages.
 * @returns It; empty if there is none.
 * @throws BoardError if it cannot be read, is not a JSON object or `repos` is not one.
 * @example readBoard(boardFile(process.env), t).repos
 */
export function readBoard(file: string, t: Messages): Board {
  const { board } = t.topics;
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT") return { data: {}, repos: {} };
    throw new BoardError(board.unreadable(file, message));
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BoardError(board.notJson(file));
  }

  if (!isObject(data)) throw new BoardError(board.notObject(file));
  const repos = data.repos === undefined ? {} : data.repos;
  if (!isObject(repos)) throw new BoardError(board.reposNotObject(file));

  return { data, repos };
}

/**
 * Writes the file whole, in a temporary one beside it that takes its name, so it is never
 * read half written. A symlink stays and its target is written, with the permissions it
 * had; a new file is only the user's.
 * @param file - Its path.
 * @param data - All of it.
 * @throws Error if it cannot be written.
 * @example writeBoard(file, { ...board.data, repos })
 */
export function writeBoard(file: string, data: Record<string, unknown>): void {
  const target = targetOf(file);
  mkdirSync(dirname(target), { recursive: true, mode: OWN_FOLDER });
  let mode = OWN_FILE;
  try {
    mode = statSync(target).mode & PERMISSIONS;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, {
      flag: "wx",
      mode: OWN_FILE,
    });
    chmodSync(temporary, mode);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/**
 * A path as the file keeps it: with `~/` under the home folder, absolute otherwise.
 * @param path - A real path.
 * @param env - The environment.
 * @returns What to write.
 * @example storedPath("/home/ana/x", { HOME: "/home/ana" }) // "~/x"
 */
export function storedPath(path: string, env: NodeJS.ProcessEnv): string {
  const inside = relative(realOrNull(homeOf(env)) ?? homeOf(env), path);
  if (inside === "") return "~";

  return inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)
    ? path
    : `~/${inside.split(sep).join("/")}`;
}

/**
 * A path of the file with its `~` opened.
 * @param path - As written.
 * @param env - The environment.
 * @returns The absolute path, or null if it is relative.
 * @example expandPath("~/x", { HOME: "/home/ana" }) // "/home/ana/x"
 */
export function expandPath(
  path: string,
  env: NodeJS.ProcessEnv,
): string | null {
  if (path === "~") return homeOf(env);
  if (path.startsWith("~/")) return join(homeOf(env), path.slice(2));

  return isAbsolute(path) ? path : null;
}

/**
 * A path with its symlinks resolved.
 * @param path - Absolute or relative to the current folder.
 * @returns It, or null if it is not there.
 * @example realOrNull("/var") // "/private/var" on macOS
 */
export function realOrNull(path: string): string | null {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
}

/**
 * Whether a folder is the root of a main checkout: not a linked worktree, a folder inside
 * one, a bare repo nor something else.
 * @param path - A real path.
 * @returns True if it is.
 */
function isMainCheckout(path: string): boolean {
  if (checkoutRoot(path) !== path) return false;

  // NOTE: a linked worktree has a git dir of its own, apart from the shared one.
  const dirs = git(path, [
    "rev-parse",
    "--path-format=absolute",
    "--git-dir",
    "--git-common-dir",
  ]);

  const [own, common] = dirs.out.split("\n");

  return dirs.ok && own === common;
}

/**
 * The main checkout of the repo a directory is in.
 * @param cwd - The directory.
 * @returns Its root, or null if there is none.
 * @example mainCheckout("/repo/.claude/worktrees/feat+42-x") // "/repo"
 */
export function mainCheckout(cwd: string): string | null {
  // NOTE: the directory's own root first: git does not list a submodule by its folder.
  const own = checkoutRoot(cwd);
  if (own !== null && isMainCheckout(own)) return own;
  const main = locateRepo(cwd)?.mainRoot;

  return main !== undefined && isMainCheckout(main) ? main : null;
}

/**
 * The repo of a checkout's `origin`, whatever `GH_REPO` says.
 * @param path - The checkout.
 * @returns `owner/name`, or null without a GitHub origin.
 */
export function originOf(path: string): string | null {
  return resolveRepo(undefined, path, {});
}

/**
 * The checkout of a repo in this computer, checked: it is there, is a main checkout and
 * its origin is that repo.
 * @param repo - `owner/name`.
 * @param t - The messages.
 * @param env - The environment, which says where the file and the home are.
 * @returns Its absolute path, or why there is none and how to fix it.
 * @throws Error on what is not the file's fault.
 * @example checkoutOf("acme/widgets", out.t)
 */
export function checkoutOf(
  repo: string,
  t: Messages,
  env: NodeJS.ProcessEnv = process.env,
): Checkout {
  const { missing } = t.topics.board;
  const file = boardFile(env);
  let repos: Record<string, unknown>;
  try {
    ({ repos } = readBoard(file, t));
  } catch (error) {
    if (!(error instanceof BoardError)) throw error;

    return { missing: missing.broken(repo, error.message) };
  }

  const key = keyOf(repos, repo);
  const entry = key === undefined ? undefined : repos[key];
  const written = isObject(entry) ? entry.path : undefined;
  if (typeof written !== "string") {
    return { missing: missing.notRegistered(repo, file) };
  }

  const expanded = expandPath(written, env);
  if (expanded === null) return { missing: missing.relative(repo, written) };
  const path = realOrNull(expanded);
  if (path === null) return { missing: missing.gone(repo, written) };
  if (!isMainCheckout(path)) {
    return { missing: missing.notCheckout(repo, written) };
  }

  const origin = originOf(path);

  return origin?.toLowerCase() === repo.toLowerCase()
    ? { path }
    : { missing: missing.otherOrigin(repo, written, origin) };
}
