/**
 * @file `issue-flow topics register [--dry-run]`: notes in `board.json` where the main
 * checkout of this repo is, so that topics of several repos can be started.
 */
import { accessSync, constants, mkdirSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  BoardError,
  boardFile,
  OWN_FOLDER,
  expandPath,
  keyOf,
  mainCheckout,
  originOf,
  readBoard,
  real,
  storedPath,
  writeBoard,
} from "../board-config.js";
import { isObject } from "../config-base.js";
import type { Messages } from "../messages/index.js";
import type { Output } from "../output.js";
import { SetupError } from "../setup-files.js";
import { tryLock } from "../worktree-steps.js";

/** How long another register is waited for. */
const WAIT_MS = 3000;

/** The shortest pause between two tries of the lock; up to three times it, at random. */
const PAUSE_MS = 50;

/** What is noted: a repo and where its main checkout is. */
interface Noted {
  repo: string;
  root: string;
}

/**
 * Looks at the file and, unless asked not to, notes the checkout in it.
 * @param file - The path of `board.json`.
 * @param noted - The repo and its checkout.
 * @param options - How.
 * @param options.dryRun - Whether to write nothing.
 * @param options.t - The messages.
 * @returns What to say.
 * @throws BoardError if the file, or the entry of the repo, is not what it should.
 */
function note(
  file: string,
  noted: Noted,
  options: { dryRun: boolean; t: Messages },
): string {
  const { dryRun, t } = options;
  const { register, board } = t.topics;
  const { data, repos } = readBoard(file, t);
  const key = keyOf(repos, noted.repo) ?? noted.repo;
  const entry = repos[key] === undefined ? {} : repos[key];
  if (!isObject(entry)) {
    throw new BoardError(board.entryNotObject(file, key));
  }

  const path = storedPath(noted.root, process.env);
  const was = typeof entry.path === "string" ? entry.path : null;
  const expanded = was === null ? null : expandPath(was, process.env);
  if (expanded !== null && real(expanded) === noted.root) {
    return register.already(key, was ?? path);
  }

  if (dryRun) return register.would(key, path, was, file);
  writeBoard(file, {
    ...data,
    repos: { ...repos, [key]: { ...entry, path } },
  });

  return register.registered(key, path, was);
}

/**
 * Notes the checkout while no other register writes the file.
 * @param file - The path of `board.json`.
 * @param noted - The repo and its checkout.
 * @param t - The messages.
 * @returns What to say.
 * @throws BoardError if the file is not what it should; SetupError if the lock stays.
 */
async function noteLocked(
  file: string,
  noted: Noted,
  t: Messages,
): Promise<string> {
  const folder = dirname(file);
  mkdirSync(folder, { recursive: true, mode: OWN_FOLDER });
  // NOTE: tryLock would take a folder that cannot be written for a lock that is held.
  accessSync(folder, constants.W_OK);
  const lock = `${file}.lock`;
  const until = Date.now() + WAIT_MS;
  while (!tryLock(lock)) {
    if (Date.now() > until) {
      throw new SetupError(t.topics.register.busy(lock));
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- each try waits for the one before
    await sleep(PAUSE_MS * (1 + 2 * Math.random()));
  }

  try {
    return note(file, noted, { dryRun: false, t });
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/**
 * Runs `issue-flow topics register`. In the cloud there is no computer to remember, so it
 * writes nothing.
 * @param options - The flags.
 * @param options.dryRun - Whether to write nothing.
 * @param run - Where it writes and runs.
 * @param run.out - Where to write.
 * @param run.cwd - Where it runs.
 * @returns 0 when noted, already there or in the cloud.
 * @throws SetupError without a main checkout with a GitHub origin, or if the file cannot
 *   be used.
 * @example await topicsRegister({ dryRun: true }, { out, cwd })
 */
export async function topicsRegister(
  options: { dryRun: boolean },
  run: { out: Output; cwd: string },
): Promise<number> {
  const { out } = run;
  const { register, board } = out.t.topics;
  if (process.env.CLAUDE_CODE_REMOTE === "true") {
    out.stdout(`${register.cloud}\n`);

    return 0;
  }

  const root = mainCheckout(run.cwd);
  if (root === null) throw new SetupError(register.noCheckout);
  const repo = originOf(root);
  if (repo === null) throw new SetupError(register.noOrigin(root));
  const file = boardFile(process.env);
  const noted = { repo, root };
  try {
    const said = options.dryRun
      ? note(file, noted, { dryRun: true, t: out.t })
      : await noteLocked(file, noted, out.t);

    out.stdout(`${said}\n`);
  } catch (error) {
    if (error instanceof SetupError) throw error;
    if (error instanceof BoardError) throw new SetupError(error.message);
    const reason = error instanceof Error ? error.message : String(error);
    throw new SetupError(board.unwritable(file, reason));
  }

  return 0;
}
