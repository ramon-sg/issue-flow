// The examples of the topics guide and of both READMEs go through the real parsers, so what
// they teach cannot drift from what the code reads. A file of an example is a code block
// after a line with only its path in backticks.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shortcutOf } from "@ramon-sg/eslint-plugin/shortcuts";
import { suggestedSlug } from "../dist/branch-name.js";
import { messages } from "../dist/messages/index.js";
import { hasMark } from "../dist/pr-marks.js";
import { parseConcessions } from "../dist/topics/concessions.js";
import {
  decisionProblems,
  referenceProblems,
} from "../dist/topics/decisions.js";
import { markProblems, readStubs } from "../dist/topics/marks.js";
import { parseTopics } from "../dist/topics/parse.js";
import { topicOfIssue } from "../dist/topics/status.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const GUIDE = "skills/topics/format.md";
const READMES = ["README.md", "README.en.md"];
const t = messages("es").topics;

// Built in parts, so this file carries no mark.
const MARK = new RegExp("CONCES" + String.raw`SION\(([^()]*)\)`, "g");

const FILE_BLOCK = /^`([\w./-]+\/[\w.-]+)`:?\n\n(`{3,})\w*\n([\s\S]*?)\n\2$/gm;

const read = (path) => readFileSync(join(ROOT, path), "utf8");

const examplesOf = (path) =>
  new Map(
    [...read(path).matchAll(FILE_BLOCK)].map(([, file, , text]) => [
      file,
      `${text}\n`,
    ]),
  );

const inFolder = (files, folder) =>
  new Map([...files].filter(([path]) => path.startsWith(`${folder}/`)));

// Everything wrong in a set of example files, as `topics check` reads them.
function problemsOf(files) {
  const topics = parseTopics(inFolder(files, "docs/topics"), t);
  const ids = new Set(topics.topics.map(({ id }) => id));
  const { concessions, problems } = parseConcessions(files, ids, t);
  const stubs = readStubs(
    new Map([...files].filter(([path]) => /\.stub\.[^./]+$/.test(path))),
    ids,
    t,
  );
  const marks = [...files]
    .filter(([path]) => !path.endsWith(".md"))
    .flatMap(([path, text]) =>
      [...text.matchAll(MARK)].map(([, slug]) => ({ path, line: 1, slug })),
    );
  const decisions = [...inFolder(files, "docs/topics/decisions")];

  return {
    ids,
    groups: topics.groups,
    concessions,
    stubs: stubs.stubs,
    marks,
    decisions,
    problems: [
      ...topics.problems,
      ...problems,
      ...stubs.problems,
      ...markProblems(marks, concessions, new Set(files.keys()), t),
      ...decisions.flatMap(([path, text]) =>
        decisionProblems(path.split("/").at(-1).slice(0, -3), text, ids, t),
      ),
    ],
  };
}

describe("the format guide", () => {
  test("has an example of each kind of file, and the parsers find nothing wrong", () => {
    const found = problemsOf(examplesOf(GUIDE));

    assert.deepEqual(found.problems, []);
    assert.equal(found.groups.length, 1);
    assert.ok(found.ids.size >= 2);
    assert.equal(found.concessions.length, 1);
    assert.equal(found.stubs.length, 1);
    assert.equal(found.marks.length, 1);
    assert.equal(found.decisions.length, 2);
  });

  test("its records name the same issue and PR as the concession", () => {
    const files = examplesOf(GUIDE);
    const { concessions } = problemsOf(files);
    const [{ topic, issue, pr }] = concessions;
    const text = files.get(`docs/topics/decisions/${topic}.md`);

    assert.deepEqual(referenceProblems(topic, text, issue, pr, t), []);
  });

  test("names every field, source and way to take a concession up", () => {
    const text = read(GUIDE);

    for (const word of [
      ...["En simple", "Espera a", "Inventa", "Hecho cuando", "Repo", "Fase"],
      ...["Objetivo", "Fuera", "Orden", "Priorizar", "Fuentes"],
      ...["No se concede", "Parar y preguntar", "Riesgo", "Se descartó"],
      ...["pedido", "issue", "grupo", "decidido", "plan", "diseño", "código"],
      ...["propia", "tema <id>", "fecha AAAA-MM-DD", "señal: "],
      ...["code: none", "status: paid"],
    ]) {
      assert.ok(text.includes(word), word);
    }
  });

  test("lists every state as the command prints it", () => {
    for (const state of Object.values(t.list.state)) {
      assert.match(read(GUIDE), new RegExp(`^\\| ${state} \\|`, "m"));
    }
  });
});

test("the issue in the skill gives its topic and its slug", () => {
  const [, body = ""] =
    /```markdown\n(\*\*Slug de rama\*\*[\s\S]*?)\n```/.exec(
      read("skills/topics/SKILL.md"),
    ) ?? [];

  assert.equal(topicOfIssue(body), "list-screen");
  assert.equal(suggestedSlug(body), "list-screen");
});

test("no skill writes a mark of a PR that would count", () => {
  for (const file of ["autopilot.md", "SKILL.md"]) {
    assert.ok(hasMark(read(`skills/start-issue/${file}`), null, ""));
  }
});

test("the new guides are not themselves shortcuts for `topics check`", () => {
  const guides = [
    ...readdirSync(join(ROOT, "skills/topics")).map(
      (name) => `skills/topics/${name}`,
    ),
    "skills/start-issue/autopilot.md",
    "test/topics-docs.test.mjs",
  ];

  for (const guide of guides) {
    const found = read(guide)
      .split("\n")
      .filter((line) => shortcutOf(line) !== null);

    assert.deepEqual(found, [], guide);
    if (!guide.endsWith(".md")) assert.doesNotMatch(read(guide), MARK, guide);
  }
});

describe("the READMEs", () => {
  test("their example group is read without problems, the same in both", () => {
    const [es, en] = READMES.map((path) => problemsOf(examplesOf(path)));

    for (const found of [es, en]) {
      assert.deepEqual(found.problems, []);
      assert.equal(found.groups.length, 1);
      assert.ok(found.ids.size >= 2);
    }
    assert.deepEqual([...es.ids], [...en.ids]);
  });

  test("both have the same sections, commands and settings", () => {
    const [es, en] = READMES.map((path) => {
      const text = read(path);

      return {
        headings: text.match(/^#+ /gm).length,
        rows: text.match(/^\| `[^`]+`/gm),
        yaml: [...text.matchAll(/```yaml\n[\s\S]*?```/g)].length,
      };
    });

    assert.deepEqual(es, en);
  });

  test("the CI step checks the PR without its branch, on the whole history", () => {
    for (const path of READMES) {
      const text = read(path);

      assert.match(text, /fetch-depth: 0/);
      assert.match(
        text,
        /topics check --committed --strict --pull-request "\$PR_NUMBER"$/m,
      );
    }
  });
});

test("the pre-push hook of the READMEs checks the local branches it pushes", (context) => {
  const [hook, other] = READMES.map(
    (path) => /```sh\n(#!\/bin\/sh\n[\s\S]*?)```/.exec(read(path))?.[1],
  );
  const code = (text) => text.replaceAll(/^#(?!!).*\n/gm, "");
  assert.ok(hook);
  assert.equal(code(hook), code(other));

  const base = mkdtempSync(join(tmpdir(), "issue-flow-hook-"));
  context.after(() => rmSync(base, { recursive: true, force: true }));
  const [bin, work, log] = ["bin", "work", "log"].map((name) =>
    join(base, name),
  );
  const env = { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}` };
  const git = (...args) =>
    execFileSync("git", args, { cwd: work, env, stdio: "pipe" });
  const script = (path, text) => {
    writeFileSync(path, text);
    chmodSync(path, 0o755);
  };

  // Pushes and gives what the hook ran.
  const push = (...args) => {
    writeFileSync(log, "");
    const { status } = spawnSync("git", ["push", "-q", ...args], {
      cwd: work,
      env,
    });
    return { status, ran: readFileSync(log, "utf8") };
  };

  mkdirSync(bin);
  mkdirSync(work);
  script(join(bin, "bun"), `#!/bin/sh\necho "$*" >> "${log}"\nexit $FAILS\n`);
  env.FAILS = "0";
  execFileSync("git", ["init", "-q", "--bare", join(base, "origin")]);
  git("init", "-q");
  git("checkout", "-q", "-b", "feat/214-x");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  git("config", "core.hooksPath", join(work, ".git", "hooks"));
  git("remote", "add", "origin", join(base, "origin"));
  git("commit", "-q", "--allow-empty", "-m", "one");
  mkdirSync(join(work, ".git", "hooks"), { recursive: true });
  script(join(work, ".git", "hooks", "pre-push"), hook);

  const checked = (branches) =>
    new RegExp(`topics check --committed -- ${branches}\\n$`);

  assert.match(push("origin", "feat/214-x:other").ran, checked("feat/214-x"));
  assert.match(push("origin", "HEAD").ran, checked("feat/214-x"));
  assert.deepEqual(push("origin", "--delete", "other"), { status: 0, ran: "" });

  git("commit", "-q", "--allow-empty", "-m", "two");
  env.FAILS = "1";
  assert.equal(push("origin", "HEAD").status, 1);
});
