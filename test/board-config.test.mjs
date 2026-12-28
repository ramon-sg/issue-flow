// Tests of `issue-flow topics register` and of `checkoutOf`, in real checkouts and always
// with HOME and XDG_CONFIG_HOME in a temporary folder.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkoutOf } from "../dist/board-config.js";
import { messages } from "../dist/messages/index.js";

const CLI = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "dist",
  "cli.js",
);
const t = messages("en");
const FAKE_HOME = realpathSync(mkdtempSync(join(tmpdir(), "issue-flow-home-")));
// Nothing here, in process or not, may see the real home.
const saved = {
  HOME: process.env.HOME,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
};
process.env.HOME = FAKE_HOME;
process.env.XDG_CONFIG_HOME = join(FAKE_HOME, ".config");
after(() => {
  // Bun runs every test file in one process: the next ones need the real ones back.
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }

  rmSync(FAKE_HOME, { recursive: true, force: true });
});

const GIT_ENV = {
  PATH: process.env.PATH,
  HOME: FAKE_HOME,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, env: GIT_ENV, stdio: "pipe" });

// A home with checkouts under it and an XDG folder of its own.
function sandbox(context) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "issue-flow-board-")));
  context.after(() => rmSync(tmp, { recursive: true, force: true }));
  const home = join(tmp, "home");
  const xdg = join(tmp, "xdg");
  mkdirSync(home);
  const env = {
    ...GIT_ENV,
    HOME: home,
    XDG_CONFIG_HOME: xdg,
    ISSUE_FLOW_LANG: "en",
  };
  const file = join(xdg, "agent-kitchen", "board.json");
  const checkout = (path, repo = "acme/widgets") => {
    const root = join(tmp, path);
    mkdirSync(root, { recursive: true });
    git(root, "init", "-q", "-b", "main");
    if (repo !== null) {
      git(root, "remote", "add", "origin", `https://github.com/${repo}.git`);
    }
    return root;
  };
  const args = (flags) => [CLI, "topics", "register", ...flags];
  return {
    tmp,
    home,
    env,
    file,
    checkout,
    register(cwd, flags = [], extra = {}) {
      const r = spawnSync(process.execPath, args(flags), {
        cwd,
        env: { ...env, ...extra },
        encoding: "utf8",
      });
      return { status: r.status, out: r.stdout, err: r.stderr };
    },
    start(cwd) {
      const child = spawn(process.execPath, args([]), { cwd, env });
      let err = "";
      child.stderr.setEncoding("utf8").on("data", (chunk) => (err += chunk));
      return new Promise((resolve) => {
        child.on("close", (status) => resolve({ status, err }));
      });
    },
    write(value, path = file) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(
        path,
        typeof value === "string" ? value : JSON.stringify(value),
      );
    },
    read: (path = file) => JSON.parse(readFileSync(path, "utf8")),
    check: (repo, extra = {}) => checkoutOf(repo, t, { ...env, ...extra }),
  };
}

const mode = (path) => statSync(path).mode & 0o777;

describe("topics register", () => {
  test("creates the file, private, with the path under the home as ~/", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/Projects/widgets");

    const result = s.register(root);

    assert.equal(result.status, 0, result.err);
    assert.deepEqual(s.read(), {
      repos: { "acme/widgets": { path: "~/Projects/widgets" } },
    });
    assert.equal(mode(s.file), 0o600);
    assert.equal(mode(dirname(s.file)), 0o700);
    assert.match(result.out, /acme\/widgets/);
    assert.deepEqual(readdirSync(dirname(s.file)), ["board.json"]);
  });

  test("outside the home the path is absolute", (context) => {
    const s = sandbox(context);
    const root = s.checkout("elsewhere/widgets");

    assert.equal(s.register(root).status, 0);
    assert.equal(s.read().repos["acme/widgets"].path, root);
  });

  test("keeps everything else, and the file's permissions", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    const before = {
      slots: 10,
      port: 4780,
      terminal: "auto",
      tailscale: true,
      startAtLogin: true,
      repos: {
        "acme/gadgets": { path: "~/gadgets", permissions: "auto" },
        "acme/widgets": { path: "~/old", permissions: "auto" },
      },
    };
    s.write(before);
    chmodSync(s.file, 0o640);

    const result = s.register(root);

    assert.equal(result.status, 0, result.err);
    assert.match(result.out, /~\/old/);
    before.repos["acme/widgets"].path = "~/widgets";
    assert.deepEqual(s.read(), before);
    assert.equal(mode(s.file), 0o640);
  });

  test("a name that differs only in case is the same entry", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets", "Acme/Widgets");
    s.write({ repos: { "acme/widgets": { path: "~/old" } } });

    assert.equal(s.register(root).status, 0);
    assert.deepEqual(s.read().repos, {
      "acme/widgets": { path: "~/widgets" },
    });
  });

  for (const [name, path] of [
    ["~/", () => "~/widgets"],
    ["absolute", (root) => root],
  ]) {
    test(`the same path, written ${name}, writes nothing`, (context) => {
      const s = sandbox(context);
      const root = s.checkout("home/widgets");
      const text = `{"repos":{"acme/widgets":{"path":"${path(root)}"}}}`;
      s.write(text);

      const result = s.register(root);

      assert.equal(result.status, 0, result.err);
      assert.match(result.out, /already registered/);
      assert.equal(readFileSync(s.file, "utf8"), text);
    });
  }

  test("a moved checkout replaces the path and says which one was there", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    s.register(root);
    const moved = join(s.home, "moved");
    renameSync(root, moved);

    const result = s.register(moved);

    assert.equal(result.status, 0, result.err);
    assert.match(result.out, /~\/widgets/);
    assert.equal(s.read().repos["acme/widgets"].path, "~/moved");
  });

  test("from a linked worktree, or a folder inside, it registers the main checkout", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    git(root, "commit", "-q", "--allow-empty", "-m", "a");
    const linked = join(s.home, "linked");
    git(root, "worktree", "add", "-q", linked);
    mkdirSync(join(linked, "src"));

    const result = s.register(join(linked, "src"));

    assert.equal(result.status, 0, result.err);
    assert.equal(s.read().repos["acme/widgets"].path, "~/widgets");
  });

  test("a submodule is registered at its own folder", (context) => {
    const s = sandbox(context);
    const source = s.checkout("source", "acme/gadgets");
    git(source, "commit", "-q", "--allow-empty", "-m", "a");
    const root = s.checkout("home/widgets");
    git(
      root,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      "-q",
      source,
      "sub",
    );
    const sub = join(root, "sub");
    git(sub, "remote", "set-url", "origin", "git@github.com:acme/gadgets.git");

    const result = s.register(sub);

    assert.equal(result.status, 0, result.err);
    assert.equal(s.read().repos["acme/gadgets"].path, "~/widgets/sub");
    assert.deepEqual(s.check("acme/gadgets"), { path: sub });
  });

  test("the repo is the origin's, not the one of -R nor GH_REPO", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");

    const result = s.register(root, ["-R", "acme/other"], {
      GH_REPO: "acme/another",
    });

    assert.equal(result.status, 0, result.err);
    assert.deepEqual(Object.keys(s.read().repos), ["acme/widgets"]);
  });

  test("without a GitHub origin, outside a checkout or in a bare repo it refuses", (context) => {
    const s = sandbox(context);
    const bare = join(s.tmp, "bare");
    git(s.tmp, "init", "-q", "--bare", bare);
    git(bare, "remote", "add", "origin", "https://github.com/acme/widgets.git");

    for (const cwd of [s.checkout("home/widgets", null), s.tmp, bare]) {
      const result = s.register(cwd, [], { GH_REPO: "acme/widgets" });

      assert.equal(result.status, 1, cwd);
    }
    assert.equal(existsSync(s.file), false);
  });

  for (const text of [
    "{ broken",
    "[1]",
    "null",
    '{"repos": []}',
    '{"repos": null}',
    '{"repos": {"acme/widgets": null}}',
    '{"repos": {"acme/widgets": "~/x"}}',
  ]) {
    test(`a file with ${text} is left alone and said so`, (context) => {
      const s = sandbox(context);
      const root = s.checkout("home/widgets");
      s.write(text);

      const result = s.register(root);

      assert.equal(result.status, 1);
      assert.ok(result.err.includes(s.file), result.err);
      assert.equal(readFileSync(s.file, "utf8"), text);
      assert.deepEqual(readdirSync(dirname(s.file)), ["board.json"]);
    });
  }

  test("in the cloud it writes nothing and says so in one line", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");

    const result = s.register(root, [], { CLAUDE_CODE_REMOTE: "true" });

    assert.equal(result.status, 0, result.err);
    assert.equal(result.out.trim().split("\n").length, 1);
    assert.match(result.out, /cloud/);
    assert.equal(existsSync(join(s.tmp, "xdg")), false);
  });

  test("--json says the repo, the path and what was found", (context) => {
    const s = sandbox(context);
    const path = s.checkout("home/widgets");
    const other = s.checkout("home/other");
    const json = (cwd, flags = [], extra = {}) =>
      JSON.parse(s.register(cwd, ["--json", ...flags], extra).out);
    const repo = "acme/widgets";

    const fresh = { repo, path, status: "new", was: null };
    assert.deepEqual(json(path, ["--dry-run"]), fresh);
    assert.deepEqual(json(path), fresh);
    assert.deepEqual(json(path), { ...fresh, status: "registered" });
    assert.deepEqual(json(other, ["--dry-run"]), {
      repo,
      path: other,
      status: "moved",
      was: path,
    });
    assert.deepEqual(json(path, [], { CLAUDE_CODE_REMOTE: "true" }), {
      repo: null,
      path: null,
      status: "cloud",
      was: null,
    });
  });

  test("--dry-run says what it would do and writes nothing", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");

    const fresh = s.register(root, ["--dry-run"]);

    assert.equal(fresh.status, 0, fresh.err);
    assert.match(fresh.out, /would/);
    assert.equal(existsSync(join(s.tmp, "xdg")), false);
    s.write('{"repos":{"acme/widgets":{"path":"~/old"}}}');
    assert.match(s.register(root, ["--dry-run"]).out, /~\/old/);
    assert.equal(s.read().repos["acme/widgets"].path, "~/old");
  });

  test("takes no arguments nor flags of others", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");

    assert.equal(s.register(root, ["extra"]).status, 2);
    assert.equal(s.register(root, ["--due"]).status, 2);
  });

  for (const [name, value] of [
    ["empty", ""],
    ["relative", "relative/config"],
  ]) {
    test(`XDG_CONFIG_HOME ${name} is ignored`, (context) => {
      const s = sandbox(context);
      const root = s.checkout("home/widgets");

      const result = s.register(root, [], { XDG_CONFIG_HOME: value });

      assert.equal(result.status, 0, result.err);
      const file = join(s.home, ".config", "agent-kitchen", "board.json");
      assert.ok(s.read(file).repos["acme/widgets"]);
      assert.equal(existsSync(join(root, "relative")), false);
    });
  }

  for (const exists of [true, false]) {
    test(`a symlink to a file that ${exists ? "exists" : "is not there"} is written through`, (context) => {
      const s = sandbox(context);
      const root = s.checkout("home/widgets");
      const target = join(s.tmp, "dotfiles", "board.json");
      if (exists) s.write({ port: 1 }, target);
      mkdirSync(dirname(s.file), { recursive: true });
      symlinkSync(join("..", "..", "dotfiles", "board.json"), s.file);

      const result = s.register(root);

      assert.equal(result.status, 0, result.err);
      assert.equal(lstatSync(s.file).isSymbolicLink(), true);
      assert.equal(s.read(target).repos["acme/widgets"].path, "~/widgets");
      assert.equal(s.read(target).port, exists ? 1 : undefined);
    });
  }

  test("registers of different repos at once all end up in the file", async (context) => {
    const s = sandbox(context);
    const names = ["a", "b", "c", "d", "e", "f"];
    const roots = names.map((name) =>
      s.checkout(`home/${name}`, `acme/${name}`),
    );

    const results = await Promise.all(roots.map((root) => s.start(root)));

    for (const result of results) assert.equal(result.status, 0, result.err);
    assert.deepEqual(
      Object.keys(s.read().repos).sort(),
      names.map((name) => `acme/${name}`),
    );
  });

  test("it waits for a lock that is held, and takes over a dead one", async (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    const lock = `${s.file}.lock`;
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "pid"), `${process.pid}\n`);
    let ended = false;
    const run = s.start(root).finally(() => (ended = true));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    assert.equal(ended, false);
    rmSync(lock, { recursive: true });

    const waited = await run;

    assert.equal(waited.status, 0, waited.err);
    mkdirSync(lock);
    const dead = spawnSync(process.execPath, ["-e", ""]).pid;
    writeFileSync(join(lock, "pid"), `${dead}\n`);
    rmSync(s.file);
    assert.equal(s.register(root).status, 0);
    assert.equal(existsSync(lock), false);
  });

  test("a lock that stays is refused naming the folder to delete", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    const lock = `${s.file}.lock`;
    mkdirSync(lock, { recursive: true });
    writeFileSync(join(lock, "pid"), `${process.pid}\n`);

    const result = s.register(root);

    assert.equal(result.status, 1);
    assert.ok(result.err.includes(lock), result.err);
    assert.equal(existsSync(s.file), false);
    assert.equal(existsSync(lock), true);
  });
});

describe("checkoutOf", () => {
  const missing = (result, pattern) => {
    assert.equal(result.path, undefined);
    assert.match(result.missing, pattern);
    assert.match(result.missing, /issue-flow topics register/);
  };

  test("gives the absolute path of what was registered, ignoring case", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    s.register(root);

    assert.deepEqual(s.check("Acme/Widgets"), { path: root });
    s.write({ repos: { "acme/widgets": { path: root } } });
    assert.deepEqual(s.check("acme/widgets"), { path: root });
  });

  test("without a file, an entry or a path it is missing", (context) => {
    const s = sandbox(context);

    missing(s.check("acme/widgets"), /not registered/);
    s.write({ repos: {} });
    missing(s.check("acme/widgets"), /not registered/);
    s.write({ repos: { "acme/widgets": { permissions: "auto" } } });
    missing(s.check("acme/widgets"), /not registered/);
    s.write({ repos: { "acme/widgets": { path: "relative" } } });
    missing(s.check("acme/widgets"), /relative/);
  });

  test("a broken file is said", (context) => {
    const s = sandbox(context);
    s.write("{ broken");

    missing(s.check("acme/widgets"), /board\.json/);
  });

  test("a path that is gone, not a checkout or inside one is not valid", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    mkdirSync(join(root, "src"));
    mkdirSync(join(s.home, "plain"));
    writeFileSync(join(s.home, "file"), "");

    for (const [path, pattern] of [
      ["~/gone", /is not there/],
      ["~/plain", /main checkout/],
      ["~/file", /main checkout/],
      ["~/widgets/src", /main checkout/],
    ]) {
      s.write({ repos: { "acme/widgets": { path } } });
      missing(s.check("acme/widgets"), pattern);
    }
  });

  test("a linked worktree is not valid", (context) => {
    const s = sandbox(context);
    const root = s.checkout("home/widgets");
    git(root, "commit", "-q", "--allow-empty", "-m", "a");
    git(root, "worktree", "add", "-q", join(s.home, "linked"));
    s.write({ repos: { "acme/widgets": { path: "~/linked" } } });

    missing(s.check("acme/widgets"), /main checkout/);
  });

  test("an origin of another repo is not valid", (context) => {
    const s = sandbox(context);
    s.checkout("home/widgets", "acme/gadgets");
    s.write({ repos: { "acme/widgets": { path: "~/widgets" } } });

    missing(s.check("acme/widgets"), /acme\/gadgets/);
  });
});
