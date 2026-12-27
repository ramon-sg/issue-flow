// Tests of `issue-flow topics setup` in real checkouts: what it writes, what it leaves alone,
// and real pushes to a local bare remote through the hook it edits.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { topicsPinned } from "../dist/topics/setup-files.js";
import { startSandbox } from "./start-helpers.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const CLI = join(ROOT, "dist", "cli.js");
const VERSION = "0.7.0";
const BUN = `bun x --bun @ramon-sg/issue-flow@${VERSION} topics check --committed`;
const NPX = `npx --yes @ramon-sg/issue-flow@${VERSION} topics check --committed`;
const LINE = `[ $? -eq 0 ] || exit 1; ${BUN}`;
const README = "docs/topics/README.md";
const WORKFLOW = ".github/workflows/topics.yml";
const HUSKY = ".husky/pre-push";

const read = (...path) => readFileSync(join(...path), "utf8");

function write(root, path, text, mode) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
  if (mode !== undefined) chmodSync(join(root, path), mode);
}

// A checkout with `.agents/runner.json`, a bare origin and fake `bun` and `npx` that log
// their arguments and exit with $FAILS.
function sandbox(context, { runner = "bun", tools } = {}) {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "issue-flow-setup-")));
  context.after(() => rmSync(tmp, { recursive: true, force: true }));
  const [repo, bin, log] = ["repo", "bin", "log"].map((name) =>
    join(tmp, name),
  );
  const env = {
    ...process.env,
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    HOME: tmp,
    ISSUE_FLOW_LANG: "en",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@t",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@t",
    FAILS: "0",
  };
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: repo,
      env,
      encoding: "utf8",
      stdio: "pipe",
    });
  mkdirSync(repo);
  mkdirSync(bin);
  for (const name of ["bun", "npx"]) {
    write(bin, name, `#!/bin/sh\necho "$*" >> "${log}"\nexit $FAILS\n`, 0o755);
  }
  execFileSync("git", ["init", "-q", "--bare", join(tmp, "origin")], { env });
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", join(tmp, "origin"));
  if (runner !== null) {
    write(
      repo,
      ".agents/runner.json",
      JSON.stringify({
        runner,
        tools: tools ?? { "@ramon-sg/issue-flow": VERSION },
      }),
    );
  }
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", "one");

  return {
    tmp,
    repo,
    git,
    // Makes `.husky/pre-push` or another hook of the repo, run by git.
    hook(text, path = HUSKY) {
      write(repo, path, text, 0o755);
      git("config", "core.hooksPath", dirname(path));
    },
    run(args = [], cwd = repo) {
      const r = spawnSync(process.execPath, [CLI, "topics", "setup", ...args], {
        cwd,
        env,
        encoding: "utf8",
      });
      return {
        status: r.status,
        out: r.stdout,
        err: r.stderr,
        json: () => JSON.parse(r.stdout),
      };
    },
    // Pushes HEAD to a new branch and gives the status and what the hook ran.
    push(fails = "0") {
      writeFileSync(log, "");
      const r = spawnSync(
        "git",
        ["push", "-q", "-f", "origin", "HEAD:pushed"],
        {
          cwd: repo,
          env: { ...env, FAILS: fails },
          encoding: "utf8",
        },
      );
      return { status: r.status, ran: readFileSync(log, "utf8") };
    },
    status: () => git("status", "--porcelain", "--untracked-files=all"),
  };
}

const HOOK = "#!/bin/sh\necho hi\n";

describe("what it writes", () => {
  test("the README of the topics, with the rules of the one text", (context) => {
    const s = sandbox(context);
    assert.equal(s.run().status, 0);
    const text = read(s.repo, README);

    assert.ok(text.includes(read(ROOT, "skills/topics/rules.md")));
    assert.match(text, /^# /);
    assert.match(text, /issue-flow topics list/);
  });

  test("the skill takes the rules from that text and does not restate them", () => {
    const rules = read(ROOT, "skills/topics/rules.md");
    const numbered = rules.split("\n").filter((line) => /^\d\. /.test(line));

    assert.equal(numbered.length, 9);
    const format = read(ROOT, "skills/topics/format.md");
    assert.match(format, /\]\(rules\.md\)/);
    for (const line of numbered) assert.ok(!format.includes(line), line);
    assert.ok(
      JSON.parse(read(ROOT, "package.json")).files.includes(
        "skills/topics/rules.md",
      ),
    );
  });

  test("the workflow of the README, with Bun", (context) => {
    const s = sandbox(context);
    s.run();
    const example = /```yaml\n(on: pull_request\n[\s\S]*?)```/.exec(
      read(ROOT, "README.md"),
    )[1];

    assert.equal(
      read(s.repo, WORKFLOW),
      example.replace(/issue-flow@[\d.]+/, `issue-flow@${VERSION}`),
    );
  });

  test("with Node, setup-node and npx in the workflow and the hook", (context) => {
    const s = sandbox(context, { runner: "node" });
    s.hook(HOOK);
    s.run();
    const workflow = read(s.repo, WORKFLOW);

    assert.match(workflow, /uses: actions\/setup-node@v4/);
    assert.match(workflow, /run: npx --yes @ramon-sg\/issue-flow@0\.7\.0 /);
    assert.doesNotMatch(workflow, /setup-bun|bunx/);
    assert.equal(
      read(s.repo, HUSKY),
      `${HOOK}[ $? -eq 0 ] || exit 1; ${NPX}\n`,
    );
  });

  test("one line at the end of .husky/pre-push, keeping its mode", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, "npm test", 0o754);
    const result = s.run(["--json"]);

    assert.equal(read(s.repo, HUSKY), `npm test\n${LINE}\n`);
    assert.equal(statSync(join(s.repo, HUSKY)).mode & 0o777, 0o754);
    assert.deepEqual(result.json().kept, []);
    assert.equal(result.json().written, true);
    assert.equal(result.json().changes.length, 3);
  });

  test("the pre-push of core.hooksPath inside the repo, not husky's", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, HOOK);
    s.hook(HOOK, "hooks/pre-push");
    s.run();

    assert.equal(read(s.repo, "hooks/pre-push"), `${HOOK}${LINE}\n`);
    assert.equal(read(s.repo, HUSKY), HOOK);
  });

  test("husky 9: the hook of .husky, not the generated one of .husky/_", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, HOOK);
    write(s.repo, ".husky/_/pre-push", HOOK, 0o755);
    s.git("config", "core.hooksPath", ".husky/_");
    s.run();

    assert.equal(read(s.repo, HUSKY), `${HOOK}${LINE}\n`);
    assert.equal(read(s.repo, ".husky/_/pre-push"), HOOK);
  });

  test("husky 9 without .husky/pre-push: none is created, and kept says so", (context) => {
    const s = sandbox(context);
    write(s.repo, ".husky/_/pre-push", HOOK, 0o755);
    s.git("config", "core.hooksPath", ".husky/_/");
    const { kept } = s.run(["--json"]).json();

    assert.ok(!existsSync(join(s.repo, HUSKY)));
    assert.equal(read(s.repo, ".husky/_/pre-push"), HOOK);
    assert.match(kept.join("\n"), /no pre-push hook \(\.husky\/pre-push\)/);
  });

  test("core.hooksPath outside the repo: .husky/pre-push, and the other is not touched", (context) => {
    const s = sandbox(context);
    write(s.tmp, "global/pre-push", HOOK, 0o755);
    s.git("config", "core.hooksPath", join(s.tmp, "global"));
    write(s.repo, HUSKY, HOOK);
    s.run();

    assert.equal(read(s.tmp, "global/pre-push"), HOOK);
    assert.equal(read(s.repo, HUSKY), `${HOOK}${LINE}\n`);
  });

  test("without a hook none is created, and kept says so", (context) => {
    const s = sandbox(context);
    const result = s.run(["--json"]);

    assert.equal(result.status, 0);
    assert.ok(!existsSync(join(s.repo, HUSKY)));
    assert.match(
      result.json().kept.join("\n"),
      /pre-push.*`pr mark ready`.*CI/,
    );
  });

  test("from a worktree, in that worktree", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, HOOK);
    s.git("add", "-A");
    s.git("commit", "-q", "-m", "hook");
    const other = join(s.tmp, "other");
    s.git("worktree", "add", "-q", "-b", "other", other);

    assert.equal(s.run([], other).status, 0);
    assert.ok(existsSync(join(other, README)));
    assert.ok(existsSync(join(other, WORKFLOW)));
    assert.equal(read(other, HUSKY), `${HOOK}${LINE}\n`);
    assert.equal(s.status(), "");
  });
});

describe("what it leaves as it is", () => {
  test("a README and a workflow of the repo's, both said in kept", (context) => {
    const s = sandbox(context);
    write(s.repo, README, "mine\n");
    write(
      s.repo,
      WORKFLOW,
      `# run: npx @ramon-sg/issue-flow@${VERSION} topics check\non: push\n`,
    );
    const before = read(s.repo, WORKFLOW);
    const { kept, changes } = s.run(["--json"]).json();

    assert.equal(read(s.repo, README), "mine\n");
    assert.equal(read(s.repo, WORKFLOW), before);
    assert.deepEqual(changes, []);
    assert.ok(kept.some((line) => line.startsWith(`${README}:`)));
    assert.ok(kept.some((line) => line.startsWith(`${WORKFLOW}:`)));
  });

  test("a workflow and a hook that already run the check", (context) => {
    const s = sandbox(context);
    const workflow = `- run: bunx @ramon-sg/issue-flow@0.6.0 topics check --strict\n`;
    const hook = `${BUN} -- "$@"\nexit 0\n`;
    write(s.repo, WORKFLOW, workflow);
    write(s.repo, HUSKY, hook);
    const { kept } = s.run(["--json"]).json();

    assert.equal(read(s.repo, WORKFLOW), workflow);
    assert.equal(read(s.repo, HUSKY), hook);
    assert.deepEqual(kept, []);
  });

  for (const [name, text] of [
    ["exit 0", "#!/bin/sh\necho hi\nexit 0\n# end\n"],
    ["exec", '#!/usr/bin/env bash\nexec other \\\n  "$@"\n'],
    ["exit after another command", "#!/bin/sh\necho hi; exit 0\n"],
  ]) {
    test(`a hook that ends with ${name}, with the line to add in kept`, (context) => {
      const s = sandbox(context);
      write(s.repo, HUSKY, text);
      const { kept } = s.run(["--json"]).json();

      assert.equal(read(s.repo, HUSKY), text);
      assert.ok(kept.join("\n").includes(`${BUN} || exit 1`), kept.join("\n"));
    });
  }

  test("a hook whose exit only runs on failure gets the line", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, "npm test || exit 1\n");
    s.run();

    assert.equal(read(s.repo, HUSKY), `npm test || exit 1\n${LINE}\n`);
  });

  test("a hook of another language, with the line to add in kept", (context) => {
    const s = sandbox(context);
    const text = "#!/usr/bin/env node\nprocess.stdout.write('hi');\n";
    write(s.repo, HUSKY, text);
    const { kept } = s.run(["--json"]).json();

    assert.equal(read(s.repo, HUSKY), text);
    assert.ok(kept.join("\n").includes(BUN));
  });
});

describe("how it runs", () => {
  test("without runner.json or its issue-flow, an error that names apply", (context) => {
    for (const options of [{ runner: null }, { tools: {} }]) {
      const s = sandbox(context, options);
      const result = s.run();

      assert.equal(result.status, 1);
      assert.match(result.err, /apply/);
      assert.ok(!existsSync(join(s.repo, "docs")));
    }
  });

  test("--dry-run writes nothing and says what it would", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, HOOK);
    const before = s.status();
    const result = s.run(["--dry-run", "--json"]).json();

    assert.equal(s.status(), before);
    assert.equal(read(s.repo, HUSKY), HOOK);
    assert.equal(result.written, false);
    assert.equal(result.changes.length, 3);
    assert.match(s.run(["--dry-run"]).out, /docs\/topics\/README\.md/);
  });

  test("twice changes nothing and keeps nothing", (context) => {
    const s = sandbox(context);
    write(s.repo, HUSKY, HOOK);
    s.run();
    const files = [README, WORKFLOW, HUSKY];
    const before = files.map((file) => read(s.repo, file));
    const again = s.run(["--json"]).json();

    assert.deepEqual(again, { changes: [], kept: [], written: false });
    assert.deepEqual(
      files.map((file) => read(s.repo, file)),
      before,
    );
  });

  test("outside a checkout it fails", (context) => {
    const s = sandbox(context);

    assert.equal(s.run([], s.tmp).status, 1);
  });

  test("topics list takes no arguments here", (context) => {
    const s = sandbox(context);

    assert.equal(s.run(["extra"]).status, 2);
  });

  for (const path of [
    "docs",
    README,
    ".github/workflows",
    WORKFLOW,
    ".husky",
    HUSKY,
  ]) {
    test(`a symbolic link at ${path} is refused and nothing is written`, (context) => {
      const s = sandbox(context);
      const outside = join(s.tmp, "outside");
      write(outside, "pre-push", HOOK);
      mkdirSync(dirname(join(s.repo, path)), { recursive: true });
      const folder = !/\.(md|yml)$|pre-push$/.test(path);
      symlinkSync(
        folder ? outside : join(outside, "pre-push"),
        join(s.repo, path),
      );
      const result = s.run();

      assert.equal(result.status, 1, result.err);
      assert.ok(result.err.includes(path), result.err);
      assert.equal(read(outside, "pre-push"), HOOK);
      assert.ok(lstatSync(join(s.repo, path)).isSymbolicLink());
      for (const file of [README, WORKFLOW].filter(
        (file) => !file.startsWith(path),
      )) {
        assert.ok(!existsSync(join(s.repo, file)), file);
      }
    });
  }

  test("a core.hooksPath that is a link is refused", (context) => {
    const s = sandbox(context);
    write(join(s.tmp, "outside"), "pre-push", HOOK);
    symlinkSync(join(s.tmp, "outside"), join(s.repo, "hooks"));
    s.git("config", "core.hooksPath", "hooks");

    assert.equal(s.run().status, 1);
    assert.equal(read(s.tmp, "outside/pre-push"), HOOK);
  });
});

test("topicsPinned gives the files that have our line, with their text", (context) => {
  const s = sandbox(context);
  write(s.repo, HUSKY, HOOK);
  assert.deepEqual(topicsPinned(s.repo), []);
  s.run();

  assert.deepEqual(
    topicsPinned(s.repo),
    [WORKFLOW, HUSKY].map((path) => ({ path, text: read(s.repo, path) })),
  );
});

test("topics list and check --strict stay clean with the README and no topics", () => {
  const s = startSandbox();
  s.world.issues = {};
  write(
    s.main,
    ".agents/runner.json",
    JSON.stringify({
      runner: "bun",
      tools: { "@ramon-sg/issue-flow": VERSION },
    }),
  );
  assert.equal(s.cli(["topics", "setup"]).status, 0);
  s.git(s.main, "add", "-A", "docs", ".github", ".agents");
  s.git(s.main, "commit", "-q", "-m", "setup");
  s.git(s.main, "push", "-q", "origin", "main");
  const check = s.cli(["topics", "check", "--strict", "--committed"]);
  const list = s.cli(["topics", "list"]);

  assert.equal(check.status, 0, check.all);
  assert.doesNotMatch(check.all, /docs\/topics\/README\.md/);
  assert.equal(list.status, 0, list.all);
  assert.match(list.out, /No topics in docs\/topics\//);
});

describe("real pushes through the hook", () => {
  test("a failing last command still blocks; a passing one goes on to the check", (context) => {
    const s = sandbox(context);
    s.hook('#!/bin/sh\ntest "$FAILS" = 0\n');
    s.run();

    assert.deepEqual(s.push("1"), { status: 1, ran: "" });
    const ok = s.push();
    assert.equal(ok.status, 0);
    assert.equal(ok.ran, `x --bun ${BUN.slice("bun x --bun ".length)}\n`);
  });

  test("a failing check blocks", (context) => {
    const s = sandbox(context);
    s.hook(HOOK);
    s.run();

    assert.equal(s.push("1").status, 1);
  });

  test("husky 9, which runs the hook with sh -e: it blocks and goes on as before", (context) => {
    const s = sandbox(context);
    const wrapper = '#!/usr/bin/env sh\n. "$(dirname "$0")/h"\n';
    write(s.repo, ".husky/_/pre-push", wrapper, 0o755);
    write(
      s.repo,
      ".husky/_/h",
      'sh -e "$(dirname "$(dirname "$0")")/pre-push" "$@"\nexit $?\n',
    );
    write(s.repo, HUSKY, 'test "$FAILS" = 0\n');
    s.git("config", "core.hooksPath", ".husky/_/");
    s.run();

    assert.equal(read(s.repo, HUSKY), `test "$FAILS" = 0\n${LINE}\n`);
    assert.equal(read(s.repo, ".husky/_/pre-push"), wrapper);
    assert.deepEqual(s.push("1"), { status: 1, ran: "" });
    const ok = s.push();
    assert.equal(ok.status, 0);
    assert.match(ok.ran, /topics check --committed\n$/);
    write(s.repo, HUSKY, `true\n${LINE}\n`);
    assert.equal(s.push("1").status, 1);
  });

  test("a hook that reads stdin still gets the same", (context) => {
    const s = sandbox(context);
    const got = join(s.tmp, "stdin");
    s.hook(`#!/bin/sh\ncat > "${got}"\n`);
    s.push();
    const before = read(got);
    s.git("push", "-q", "origin", "--delete", "pushed");
    s.run();
    const pushed = s.push();

    assert.match(before, /refs\/heads\/pushed/);
    assert.equal(read(got), before);
    assert.match(pushed.ran, /topics check --committed\n$/);
  });
});
