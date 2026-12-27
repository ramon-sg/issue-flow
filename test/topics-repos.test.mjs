// Tests of the topics of several repos: each one is read over REST where its topic is
// worked, with a bare origin for the main repo and the other repos of the fake GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { rawIssue, startSandbox } from "./start-helpers.mjs";

const at = (name) => `docs/topics/${name}.md`;
const done = { state: "closed", state_reason: "completed" };

const topic = (id, { waitsFor = "nada", repo = null } = {}) => `# Topic ${id}

- En simple: it does ${id}
- Fase: Server
- Espera a: ${waitsFor}
- Inventa: nada
- Hecho cuando: it can be seen
${repo === null ? "" : `- Repo: ${repo}\n`}
Description.
`;

const concession = (title, revisit, { topicId }) => `---
topic: ${topicId}
issue: 5
pr: 6
status: open
code: none
---

# ${title}

- Hoy: little
- Completo: all
- Mientras tanto: it costs the user a click
- Se retoma: ${revisit}
`;

function sandbox(files, repos = {}) {
  const s = startSandbox();
  s.world.issues = {};
  s.world.repos = repos;
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(s.main, path)), { recursive: true });
    writeFileSync(join(s.main, path), text);
  }
  s.git(s.main, "add", "--all", ...Object.keys(files));
  s.git(s.main, "commit", "-q", "-m", "topics");
  s.git(s.main, "push", "-q", "origin", "main");
  return s;
}

const issue = (number, line, extra = {}) =>
  rawIssue(number, {
    labels: [{ name: "topic" }],
    body: `Text.\n\nTema: \`${line}\``,
    html_url: `https://github.com/acme/api/issues/${number}`,
    ...extra,
  });

// `server` is worked in acme/api and `screen`, of the main repo, waits for it.
const PAIR = {
  [at("server")]: topic("server", { repo: "acme/api" }),
  [at("screen")]: topic("screen", { waitsFor: "server" }),
};

const topics = (s, args) => s.cli(["topics", ...args]);
const data = (s, command = "list", ...args) =>
  JSON.parse(topics(s, [command, ...args, "--json"]).out);
const states = (json) =>
  Object.fromEntries(json.topics.map(({ id, state }) => [id, state]));
const block = (text, id) =>
  text.split("\n\n").find((part) => part.startsWith(`${id} · `)) ?? "";
const paths = (s) => s.ghCalls().map(({ path }) => path);

test("each topic has the state of its repo, and a wait crosses repos", () => {
  const s = sandbox(PAIR, {
    "acme/api": {
      issues: { 7: issue(7, "acme/widgets:server") },
      pulls: [{ number: 8, branch: "feat/7-x", body: "Closes acme/api#7" }],
    },
  });

  const r = topics(s, ["list"]);
  const json = data(s);

  assert.equal(r.status, 0, r.all);
  assert.equal(r.err, "");
  assert.match(
    block(r.out, "server"),
    /\n {2}in progress · Server · acme\/api\n[\s\S]*Issue #7 · PR #8/,
  );
  assert.match(block(r.out, "screen"), /blocked[\s\S]*Waits for: server/);
  assert.doesNotMatch(block(r.out, "screen"), /acme/);
  assert.equal(json.dataVersion, 2);
  assert.deepEqual(
    json.topics.map(({ id, repo }) => [id, repo]),
    [
      ["screen", "acme/widgets"],
      ["server", "acme/api"],
    ],
  );
  assert.equal(json.topics[1].prs[0].number, 8);

  s.world.repos["acme/api"].issues[7] = issue(7, "acme/widgets:server", done);
  assert.deepEqual(states(data(s)), { screen: "free", server: "done" });
  assert.equal(topics(s, ["creatable", "screen"]).status, 0);
  const far = topics(s, ["creatable", "server"]);
  assert.equal(far.status, 1, far.all);
  assert.match(far.err, /acme\/api.*groups of several repos/);
  assert.equal(topics(s, ["start", "server"]).status, 1);
  assert.deepEqual(s.writes(), []);
});

test("in another repo only the issue that names this main repo is ours", () => {
  const s = sandbox(PAIR, {
    "acme/api": {
      issues: {
        1: issue(1, "server"),
        2: issue(2, "acme/gadgets:server", done),
        3: issue(3, "ACME/Widgets:server`\n\nTema: `server"),
      },
    },
  });

  const r = topics(s, ["list"]);

  assert.equal(r.err, "");
  assert.equal(data(s).topics[1].issue, null);
  assert.deepEqual(states(data(s)), { screen: "blocked", server: "free" });

  s.world.repos["acme/api"].issues[4] = issue(4, "Acme/Widgets:server");
  assert.equal(data(s).topics[1].issue.number, 4);
});

test("repo names compare without case, and each repo is read once", () => {
  const s = sandbox(
    {
      ...PAIR,
      [at("other")]: topic("other", { repo: "ACME/Api" }),
      [at("near")]: topic("near", { repo: "ACME/widgets" }),
    },
    { "acme/api": { issues: { 7: issue(7, "acme/widgets:other") } } },
  );

  const json = data(s);

  assert.deepEqual(states(json), {
    near: "free",
    other: "with-issue",
    screen: "blocked",
    server: "free",
  });
  assert.equal(json.topics[0].repo, "acme/widgets");
  const far = paths(s).filter((path) => /acme\/api/i.test(path));
  assert.equal(far.length, 3, far.join("\n"));
});

test("a repo that cannot be read leaves its topics unread, with the reason", () => {
  const s = sandbox(PAIR, { "acme/api": { fails: true } });

  const r = topics(s, ["list"]);
  const json = data(s);

  assert.equal(r.status, 0, r.all);
  assert.match(block(r.out, "server"), /unread · Server · acme\/api/);
  assert.match(r.err, /could not read acme\/api.*server.*Service Unavailable/);
  assert.match(r.out, /2 in all: 0 free, 0 done\./);
  assert.deepEqual(states(json), { screen: "blocked", server: "unread" });
  assert.match(json.warnings.join(), /acme\/api/);
  assert.equal(topics(s, ["creatable", "screen"]).status, 1);
  assert.equal(topics(s, ["concessions"]).status, 0);
});

test("concessions of a repo that fail warn, and the states are still read", () => {
  const s = sandbox(PAIR, {
    "acme/api": {
      issues: { 7: issue(7, "acme/widgets:server", done) },
      filesFail: true,
    },
  });

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.err, /concessions of acme\/api.*Service Unavailable/);
  assert.match(block(r.out, "server"), /done/);
  assert.match(block(r.out, "screen"), /free/);
});

test("the main repo failing still fails", () => {
  const s = sandbox(PAIR, { "acme/api": {} });
  s.world.issuesFail = true;

  const r = topics(s, ["list"]);

  assert.equal(r.status, 1);
  assert.equal(r.out, "");
});

test("a list cut short in another repo is a warning that names it", () => {
  const issues = Object.fromEntries(
    Array.from({ length: 101 }, (_, index) => [
      index + 1,
      issue(index + 1, "acme/widgets:server", done),
    ]),
  );
  const s = sandbox(PAIR, { "acme/api": { issues, issuesPageFails: true } });

  assert.match(topics(s, ["list"]).err, /incomplete list for acme\/api/);
  assert.equal(topics(s, ["creatable", "screen"]).status, 0);
});

test("warns about orphan and repeated issues of another repo", () => {
  const s = sandbox(PAIR, {
    "acme/api": {
      issues: {
        1: issue(1, "acme/widgets:server"),
        2: issue(2, "acme/widgets:server"),
        3: issue(3, "acme/widgets:ghost"),
        4: issue(4, "ghost"),
      },
    },
  });

  const { err } = topics(s, ["list"]);

  assert.match(err, /server.*acme\/api#2, acme\/api#1/);
  assert.match(err, /acme\/api#3/);
  assert.doesNotMatch(err, /#4/);
});

test("concessions --due takes one of another repo that waited for a main topic", () => {
  const s = sandbox(
    {
      ...PAIR,
      [at("concessions/late")]: concession("Late", "tema Acme/Widgets:screen", {
        topicId: "acme/widgets:screen",
      }),
    },
    {
      "acme/api": {
        files: {
          [at("concessions/far")]: concession(
            "Far",
            "tema acme/widgets:screen",
            { topicId: "ACME/widgets:server" },
          ),
          [at("concessions/theirs")]: concession("Theirs", "fecha 2020-01-01", {
            topicId: "server",
          }),
          [at("concessions/alien")]: concession("Alien", "fecha 2020-01-01", {
            topicId: "acme/gadgets:server",
          }),
          [at("concessions/own-wait")]: concession("Own", "tema screen", {
            topicId: "acme/widgets:server",
          }),
          [at("concessions/README")]: "# Concessions\n",
          [at("concessions/broken")]: "# Broken\n",
        },
      },
    },
  );
  assert.equal(
    topics(s, ["concessions", "--due"]).out,
    "No concession is due.\n",
  );
  s.issue(12, { ...issue(12, "screen", done) });

  const r = topics(s, ["concessions", "--due"]);
  const all = data(s, "concessions");

  assert.equal(r.status, 0, r.all);
  assert.equal(r.err, "");
  assert.match(
    r.out,
    /far · Far\n {2}topic server · issue #5 · PR #6 · acme\/api · due/,
  );
  assert.match(r.out, /late · Late\n {2}topic screen · issue #5 · PR #6 · due/);
  assert.doesNotMatch(r.out, /theirs|alien|own-wait|broken/);
  assert.equal(all.dataVersion, 2);
  assert.deepEqual(
    all.concessions.map(({ slug, repo, topic: of, due }) => [
      slug,
      repo,
      of,
      due,
    ]),
    [
      ["late", "acme/widgets", "screen", true],
      ["far", "acme/api", "server", true],
      ["own-wait", "acme/api", "server", false],
    ],
  );
  assert.deepEqual(all.problems, []);
  assert.match(topics(s, ["list"]).out, /far · Far · acme\/api/);
  assert.equal(data(s).concessions.length, 3);
});

test("a group of one repo makes the same calls as before", () => {
  const s = sandbox({
    [at("list")]: topic("list"),
    [at("near")]: topic("near", { repo: "ACME/widgets" }),
  });

  topics(s, ["list"]);

  assert.deepEqual(paths(s).sort(), [
    "repos/acme/widgets/issues?state=all&labels=topic&per_page=100&page=1",
    "repos/acme/widgets/pulls?state=all&per_page=100&page=1",
  ]);
});

test("readGroupRepos reads each other repo once, all at once", async () => {
  const { readGroupRepos } = await import("../dist/topics/repos.js");
  const asked = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const state = {
    issues: [],
    prs: [],
    concessions: new Map(),
    concessionsUnread: null,
    issuesCut: false,
    prsCut: false,
  };
  const all = readGroupRepos(
    ["acme/api", null, "ACME/Api", "acme/web", "Acme/Widgets"].map((repo) => ({
      repo,
    })),
    "acme/widgets",
    async (repo) => {
      asked.push(repo);
      await gate;
      return state;
    },
  );

  assert.deepEqual(asked, ["acme/api", "acme/web"]);
  release();
  assert.deepEqual([...(await all).keys()], ["acme/api", "acme/web"]);
});

test("a topic whose issue may be on the missing page of its repo is unread", () => {
  // 100 issues of that repo's own come first; ours is on the page that fails.
  const issues = Object.fromEntries(
    Array.from({ length: 101 }, (_, index) => [
      index + 1,
      issue(index + 1, index === 0 ? "acme/widgets:server" : "server"),
    ]),
  );
  const s = sandbox(PAIR, { "acme/api": { issues, issuesPageFails: true } });

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(block(r.out, "server"), /unread · Server · acme\/api/);
  assert.match(r.out, /2 in all: 0 free, 0 done\./);
  assert.match(r.err, /incomplete list for acme\/api.*unread/);
  assert.deepEqual(states(data(s)), { screen: "blocked", server: "unread" });
  assert.equal(topics(s, ["creatable", "screen"]).status, 1);
});

test("only missing issues, or a repo not given, leave a foreign topic unread", async () => {
  const { topicStatuses } = await import("../dist/topics/status.js");
  const list = [{ id: "server", repo: "acme/api", waitsFor: [] }];
  const read = {
    issues: [],
    prs: [],
    concessions: new Map(),
    concessionsUnread: null,
    issuesCut: false,
    prsCut: true,
  };
  const stateWith = (others) =>
    topicStatuses(list, [], [], "acme/widgets", others).get("server").state;

  assert.equal(stateWith(new Map([["acme/api", read]])), "free");
  assert.equal(
    stateWith(new Map([["acme/api", { ...read, issuesCut: true }]])),
    "unread",
  );
  assert.equal(stateWith(new Map()), "unread");
  assert.equal(stateWith(undefined), "free");
});

test("a plain line in the main repo for a topic of another one is warned", () => {
  const s = sandbox(PAIR, { "acme/api": {} });
  s.issue(12, { ...issue(12, "server") });
  s.issue(13, { ...issue(13, "server", done) });

  const r = topics(s, ["list"]);

  assert.equal(r.status, 0, r.all);
  assert.match(r.err, /issue #12 .*server.*acme\/api/);
  assert.doesNotMatch(r.err, /#13/);
  assert.equal(states(data(s)).server, "free");
});

test("control characters of the text of another repo are not printed", () => {
  const dirty = concession("Fa\u001b[31mr\u009b2J", "señal: a\u0007b", {
    topicId: "acme/widgets:server",
  }).replace("little", "lit\u001btle\u007f");
  const s = sandbox(PAIR, {
    "acme/api": {
      issues: { 7: issue(7, "acme/widgets:server", done) },
      files: {
        [at("concessions/far")]: dirty.replace(
          "señal: a\u0007b",
          "tema acme/widgets:server",
        ),
        [at("concessions/sig")]: dirty,
      },
    },
  });
  const controls = /(?!\n)\p{Cc}/u;

  const all = topics(s, ["concessions"]).out;
  const list = topics(s, ["list"]).out;

  assert.match(all, /far · Fa\[31mr2J/);
  assert.match(all, /Hoy: lit/);
  assert.match(all, /señal: ab/);
  assert.match(list, /far · Fa\[31mr2J · acme\/api/);
  assert.doesNotMatch(all, controls);
  assert.doesNotMatch(list, controls);
});
