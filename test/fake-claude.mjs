// Fake claude for the tests: logs its arguments, stdin, folder and the worktree's lock to
// FAKE_CLAUDE_LOG, then prints FAKE_CLAUDE_OUTPUT and exits with FAKE_CLAUDE_EXIT (0 by
// default). Like the real one, `--session-id <id>` saves the session under
// CLAUDE_CONFIG_DIR. FAKE_CLAUDE_MERGE=<n> marks that PR merged in FAKE_GH_WORLD, as if it
// was merged during the session. It also logs the folder's .claude/settings.json and git
// status; FAKE_CLAUDE_SETTINGS=<text> writes that file, as a session that edits it, and
// FAKE_CLAUDE_WRITE=<path> with FAKE_CLAUDE_TEXT=<text> writes any file. With
// FAKE_CLAUDE_CREATE_ISSUE=<json>, a `-p "/topics …"` call adds that issue (or those, in an
// array) to FAKE_GH_WORLD, in the repo FAKE_CLAUDE_CREATE_IN of its `repos` if it is set. A
// file that follows `--create` is logged with its mode, and with FAKE_CLAUDE_HANG that call
// stays until it is killed; with FAKE_CLAUDE_ENDS_IN=<ms> it ends that long after the signal.
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
// NOTE: only the naming call (`--output-format`) reads stdin, as a session would not.
const input = args.includes("--output-format") ? readFileSync(0, "utf8") : "";
let lock = null;
try {
  const list = execFileSync("git", ["worktree", "list", "--porcelain"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const here = list
    .split("\n\n")
    .find((entry) => entry.startsWith(`worktree ${process.cwd()}\n`));
  lock = /^locked ?(.*)$/m.exec(here ?? "")?.[1] ?? null;
} catch {}
let settings = null;
try {
  settings = readFileSync(".claude/settings.json", "utf8");
} catch {}
let status = null;
try {
  status = execFileSync("git", ["status", "--porcelain"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
} catch {}
let file = null;
const [, path] = / --create (.+)$/.exec(args.at(-1) ?? "") ?? [];
if (path !== undefined)
  file = {
    path,
    text: readFileSync(path, "utf8"),
    mode: statSync(path).mode & 0o777,
  };
appendFileSync(
  process.env.FAKE_CLAUDE_LOG,
  `${JSON.stringify({ args, input, cwd: process.cwd(), lock, settings, status, ghRepo: process.env.GH_REPO ?? null, file })}\n`,
);
if (process.env.FAKE_CLAUDE_SETTINGS && !args.includes("-p"))
  writeFileSync(".claude/settings.json", process.env.FAKE_CLAUDE_SETTINGS);
if (process.env.FAKE_CLAUDE_WRITE && !args.includes("-p"))
  writeFileSync(
    process.env.FAKE_CLAUDE_WRITE,
    process.env.FAKE_CLAUDE_TEXT ?? "",
  );
const session = args.indexOf("--session-id");
if (session !== -1 && process.env.CLAUDE_CONFIG_DIR) {
  mkdirSync(join(process.env.CLAUDE_CONFIG_DIR, "projects", "p"), {
    recursive: true,
  });
  writeFileSync(
    join(
      process.env.CLAUDE_CONFIG_DIR,
      "projects",
      "p",
      `${args[session + 1]}.jsonl`,
    ),
    "",
  );
}
if (
  process.env.FAKE_CLAUDE_CREATE_ISSUE &&
  args[args.indexOf("-p") + 1]?.startsWith("/topics") &&
  args.includes("-p")
) {
  const world = JSON.parse(readFileSync(process.env.FAKE_GH_WORLD, "utf8"));
  const where = world.repos?.[process.env.FAKE_CLAUDE_CREATE_IN] ?? world;
  for (const issue of [JSON.parse(process.env.FAKE_CLAUDE_CREATE_ISSUE)].flat())
    where.issues[issue.number] = issue;
  writeFileSync(process.env.FAKE_GH_WORLD, JSON.stringify(world, null, 2));
}
if (process.env.FAKE_CLAUDE_MERGE && !args.includes("-p")) {
  const world = JSON.parse(readFileSync(process.env.FAKE_GH_WORLD, "utf8"));
  const pull = world.pulls.find(
    (item) => item.number === Number(process.env.FAKE_CLAUDE_MERGE),
  );
  pull.state = "merged";
  writeFileSync(process.env.FAKE_GH_WORLD, JSON.stringify(world, null, 2));
}
if (process.env.FAKE_CLAUDE_HANG && file !== null) setTimeout(() => {}, 60_000);
if (process.env.FAKE_CLAUDE_ENDS_IN && file !== null)
  for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"])
    process.on(signal, () =>
      setTimeout(
        () => process.exit(1),
        Number(process.env.FAKE_CLAUDE_ENDS_IN),
      ),
    );
process.stdout.write(process.env.FAKE_CLAUDE_OUTPUT ?? "");
process.exitCode = Number(process.env.FAKE_CLAUDE_EXIT ?? 0);
