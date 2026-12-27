// Helpers of the `issue start` tests: a bare origin and a clone whose origin says
// github.com/acme/widgets (git rewrites it to the bare one), the GitHub world of
// fake-github.mjs, the fake claude, and the compiled CLI.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, "..", "dist", "cli.js");
const URL = "https://github.com/acme/widgets.git";

export const BODY =
  "Cuando un reclamo termina en reembolso, la API no le avisa a Odoo.\n\n**Slug de rama**\n`odoo-refund-notice`\n\n**Detalle**\nMás texto.";
export const BRANCH = "feat/214-odoo-refund-notice";
export const WT = ".claude/worktrees/feat+214-odoo-refund-notice";

const GIT_ENV = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

function which(command) {
  return execFileSync("sh", ["-c", `command -v ${command}`], {
    encoding: "utf8",
  }).trim();
}

// Whether a program is installed; lsof and ps go in the PATH only if they are.
export function installed(command) {
  return spawnSync("sh", ["-c", `command -v ${command}`]).status === 0;
}

function wrapper(dir, name, script) {
  writeFileSync(
    join(dir, name),
    `#!/bin/sh\nexec node "${join(HERE, script)}" "$@"\n`,
  );
  chmodSync(join(dir, name), 0o755);
}

export function rawIssue(number, extra = {}) {
  return {
    number,
    title: "Avisar devoluciones a Odoo",
    state: "open",
    body: BODY,
    html_url: `https://github.com/acme/widgets/issues/${number}`,
    labels: [{ name: "enhancement" }, { name: "P1: urgent" }],
    assignees: [],
    user: { login: "me" },
    ...extra,
  };
}

// An HTTP origin, in another process, that answers every request with 401: git there needs
// credentials it does not have. The sandbox's origin points there until `stop`; `restore`
// is a shell command that points it back (what a working `gh auth setup-git` amounts to).
export async function originWithoutCredentials(s) {
  const code = `require("node:http").createServer((_, res) => { res.writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' }); res.end(); }).listen(0, "127.0.0.1", function () { console.log(this.address().port); }); setTimeout(() => process.exit(0), 60_000);`;
  const child = spawn(process.execPath, ["-e", code], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  const port = await new Promise((resolve) =>
    child.stdout.once("data", (data) => resolve(String(data).trim())),
  );
  const http = `url.http://127.0.0.1:${port}/acme/widgets.git.insteadOf`;
  s.git(s.main, "config", "--unset-all", `url.${s.origin}.insteadOf`);
  s.git(s.main, "config", http, URL);
  const restore = `git -C '${s.main}' config --unset-all '${http}' && git -C '${s.main}' config 'url.${s.origin}.insteadOf' '${URL}'`;
  return { restore, stop: () => child.kill() };
}

export function startSandbox() {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "issue-start-")));
  const origin = join(tmp, "origin.git");
  const main = join(tmp, "main");
  const g = (cwd, ...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      env: { ...process.env, ...GIT_ENV },
    }).trim();
  g(tmp, "init", "-q", "--bare", "-b", "main", origin);
  g(tmp, "init", "-q", "-b", "main", main);
  g(main, "remote", "add", "origin", URL);
  g(main, "config", `url.${origin}.insteadOf`, URL);
  writeFileSync(join(main, ".gitignore"), ".claude/worktrees/\n.local/\n");
  writeFileSync(
    join(main, ".worktreeinclude"),
    "# comment\n\n.local/credentials\n.local/keys/*.pem\nnotes.txt\n",
  );
  g(main, "add", ".gitignore", ".worktreeinclude");
  g(main, "commit", "-q", "-m", "init");
  g(main, "push", "-q", "-u", "origin", "main");
  mkdirSync(join(main, ".local", "keys"), { recursive: true });
  writeFileSync(join(main, ".local", "credentials"), "ID=x\n");
  chmodSync(join(main, ".local", "credentials"), 0o600);
  writeFileSync(join(main, ".local", "keys", "a.pem"), "k\n");
  const bin = join(tmp, "bin");
  const noClaude = join(tmp, "bin-no-claude");
  for (const dir of [bin, noClaude]) {
    mkdirSync(dir);
    symlinkSync(process.execPath, join(dir, "node"));
    symlinkSync(which("git"), join(dir, "git"));
    symlinkSync(which("sh"), join(dir, "sh"));
    for (const tool of ["lsof", "ps"])
      if (installed(tool)) symlinkSync(which(tool), join(dir, tool));
    wrapper(dir, "gh", "fake-gh.mjs");
    wrapper(dir, "docker", "fake-docker.mjs");
  }
  wrapper(bin, "claude", "fake-claude.mjs");
  const files = {
    world: join(tmp, "world.json"),
    routes: join(tmp, "routes.json"),
    gh: join(tmp, "gh.jsonl"),
    claude: join(tmp, "claude.jsonl"),
    config: join(tmp, "claude-config"),
    docker: join(tmp, "docker.json"),
    dockerLog: join(tmp, "docker.jsonl"),
  };
  writeFileSync(files.docker, JSON.stringify({ running: true, items: [] }));
  const world = {
    repo: "acme/widgets",
    defaultBranch: "main",
    origin,
    login: "me",
    issues: { 214: rawIssue(214) },
    pulls: [],
    nextPr: 900,
  };
  const lines = (file) =>
    existsSync(file)
      ? readFileSync(file, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [];
  const sandbox = {
    tmp,
    main,
    origin,
    world,
    git: (cwd, ...args) => g(cwd, ...args),
    load() {
      Object.assign(world, JSON.parse(readFileSync(files.world, "utf8")));
      return world;
    },
    issue(number, extra) {
      world.issues[number] = rawIssue(number, extra);
    },
    pull(pull) {
      world.pulls.push({
        state: "open",
        title: rawIssue(214).title,
        body: "",
        ...pull,
      });
    },
    // A branch in origin, one commit ahead of main if `commit`, without a local copy.
    pushBranch(name, { commit = false, file = null } = {}) {
      const work = join(tmp, `push-${Math.random().toString(16).slice(2)}`);
      g(tmp, "clone", "-q", origin, work);
      g(work, "checkout", "-q", "-b", name);
      if (file !== null) {
        mkdirSync(dirname(join(work, file)), { recursive: true });
        writeFileSync(join(work, file), "x\n");
        g(work, "add", file);
      }
      if (commit || file !== null)
        g(work, "commit", "-q", "--allow-empty", "-m", `work on ${name}`);
      g(work, "push", "-q", "origin", name);
      return g(work, "rev-parse", "HEAD");
    },
    // A new commit on main in origin, as a merge on GitHub; the local main stays behind.
    advanceMain() {
      const work = join(tmp, `push-${Math.random().toString(16).slice(2)}`);
      g(tmp, "clone", "-q", origin, work);
      g(work, "commit", "-q", "--allow-empty", "-m", "merged on GitHub");
      g(work, "push", "-q", "origin", "main");
      return g(work, "rev-parse", "HEAD");
    },
    ghCalls: () => lines(files.gh),
    writes: () => lines(files.gh).filter((call) => call.method !== "GET"),
    claudeCalls: () => lines(files.claude),
    sessionFiles: () => {
      const dir = join(main, ".git", "issue-flow-sessions");
      return existsSync(dir)
        ? execFileSync("ls", [dir], { encoding: "utf8" })
            .split("\n")
            .filter(Boolean)
        : [];
    },
    run(args, options) {
      return sandbox.cli(["issue", "start", ...args], options);
    },
    // The Docker of fake-docker.mjs: items are { kind, id, project, dir }.
    docker: {
      get: () => JSON.parse(readFileSync(files.docker, "utf8")),
      set: (state) => writeFileSync(files.docker, JSON.stringify(state)),
      calls: () => lines(files.dockerLog),
    },
    stateDir: join(tmp, "state"),
    // The environment of a run; also resets the logs of the fakes.
    environment({ withoutClaude = false, env = {} } = {}) {
      writeFileSync(files.world, JSON.stringify(world, null, 2));
      writeFileSync(files.routes, "{}");
      writeFileSync(files.gh, "");
      writeFileSync(files.claude, "");
      writeFileSync(files.dockerLog, "");
      return {
        ...GIT_ENV,
        HOME: tmp,
        PATH: withoutClaude ? noClaude : bin,
        FAKE_GH_WORLD: files.world,
        FAKE_GH_ROUTES: files.routes,
        FAKE_GH_LOG: files.gh,
        FAKE_CLAUDE_LOG: files.claude,
        CLAUDE_CONFIG_DIR: files.config,
        FAKE_DOCKER_STATE: files.docker,
        FAKE_DOCKER_LOG: files.dockerLog,
        ISSUE_FLOW_LANG: "en",
        ISSUE_FLOW_STATE_DIR: join(tmp, "state"),
        ...env,
      };
    },
    // Runs the CLI in a pseudo-terminal (`script`), so both streams are terminals; answers
    // `answer` once `mark` shows, if given.
    tty(
      args,
      {
        answer = null,
        mark = "[y/N]",
        env = {},
        withoutClaude = false,
        cwd = main,
      } = {},
    ) {
      const environment = {
        ...sandbox.environment({ withoutClaude, env }),
        PATH: `${withoutClaude ? noClaude : bin}:/usr/bin:/bin`,
      };
      const run =
        process.platform === "darwin"
          ? 'cat | exec script -q /dev/null "$@"'
          : 'cat | exec script -qec "$(printf "%q " "$@")" /dev/null';
      const shell = process.platform === "darwin" ? "sh" : "bash";
      return new Promise((resolve, reject) => {
        const child = spawn(
          shell,
          ["-c", run, shell, process.execPath, CLI, ...args],
          { cwd, env: environment },
        );
        let out = "";
        let typed = answer === null;
        if (typed) child.stdin.end();
        const timer = setTimeout(() => child.kill(), 20_000);
        child.stdout.setEncoding("utf8").on("data", (chunk) => {
          out += chunk;
          if (!typed && out.includes(mark)) {
            typed = true;
            child.stdin.write(`${answer}\r`);
          }
          // Closing with the answer lets the end of input overtake it on a busy machine: wait
          // until the terminal has echoed the answer's line.
          if (
            typed &&
            !child.stdin.writableEnded &&
            /\n/.test(out.slice(out.indexOf(mark)))
          )
            child.stdin.end();
        });
        child.on("error", reject);
        child.on("close", (status) => {
          clearTimeout(timer);
          sandbox.load();
          resolve({ status, out });
        });
      });
    },
    cli(
      args,
      { input = "", withoutClaude = false, env = {}, cwd = main } = {},
    ) {
      const r = spawnSync(process.execPath, [CLI, ...args], {
        cwd,
        encoding: "utf8",
        input,
        env: sandbox.environment({ withoutClaude, env }),
      });
      sandbox.load();
      assert.deepEqual(
        lines(files.gh).filter((call) => call.path === "graphql"),
        [],
        "the flow must only call GitHub over REST",
      );
      return {
        status: r.status,
        out: r.stdout,
        err: r.stderr,
        all: `${r.stdout}${r.stderr}`,
      };
    },
  };
  return sandbox;
}
