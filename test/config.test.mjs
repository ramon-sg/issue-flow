// Tests of .agents/flow.json: defaults, partial sections and errors that name the key.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ConfigError } from "../dist/config-base.js";
import {
  DEFAULT_CONFIG,
  loadConfig,
  parseConfig,
  SESSION_COLORS,
} from "../dist/config.js";
import { sandbox } from "./helpers.mjs";

test("without the file, every default applies", () => {
  const s = sandbox();

  assert.deepEqual(loadConfig(s.repo), DEFAULT_CONFIG);
  assert.deepEqual(loadConfig(s.tmp), DEFAULT_CONFIG);
});

test("a partial section keeps the other defaults, and a type map replaces the default whole", () => {
  const config = parseConfig({
    $schema: "./schema.json",
    repo: "acme/widgets",
    branch: { namer: "title", types: { labels: { tipo: "feat" } } },
    start: { commitMessage: "chore: start #{number}" },
  });

  assert.equal(config.repo, "acme/widgets");
  assert.equal(config.branch.namer, "title");
  assert.equal(config.branch.template, DEFAULT_CONFIG.branch.template);
  assert.deepEqual(config.branch.types.labels, { tipo: "feat" });
  assert.deepEqual(
    config.branch.types.titlePrefixes,
    DEFAULT_CONFIG.branch.types.titlePrefixes,
  );
  assert.equal(config.start.commitMessage, "chore: start #{number}");
  assert.equal(config.start.prBody, DEFAULT_CONFIG.start.prBody);
});

test("plans and colors: a given value replaces the default, and dirs lose a trailing slash", () => {
  const config = parseConfig({
    plans: { dirs: ["notes/plans/"] },
    colors: { "prio:high": "pink" },
  });

  assert.deepEqual(config.plans.dirs, ["notes/plans"]);
  assert.deepEqual(config.colors, { "prio:high": "pink" });
  assert.deepEqual(parseConfig({}).colors, DEFAULT_CONFIG.colors);
});

test("worktrees: steps with their flags, ports on with true or a range, and the defaults off", () => {
  const config = parseConfig({
    worktrees: {
      setup: [
        { name: "deps", run: "npm ci", trusted: true, once: true },
        { name: "env", run: "./env.sh" },
      ],
      teardown: [{ name: "docker", run: "docker compose down" }],
      ports: true,
      dockerProjects: ["acme-dev"],
    },
  });

  assert.deepEqual(config.worktrees.setup, [
    { name: "deps", run: "npm ci", trusted: true, once: true },
    { name: "env", run: "./env.sh", trusted: false, once: false },
  ]);
  assert.deepEqual(config.worktrees.teardown, [
    { name: "docker", run: "docker compose down", trusted: false, once: false },
  ]);
  assert.deepEqual(config.worktrees.ports, {
    start: 20000,
    blockSize: 10,
    blocks: 1000,
  });
  assert.equal(config.worktrees.dir, ".claude/worktrees");
  assert.deepEqual(
    parseConfig({ worktrees: { ports: { start: 30000 } } }).worktrees.ports,
    { start: 30000, blockSize: 10, blocks: 1000 },
  );
  assert.equal(
    parseConfig({ worktrees: { ports: false } }).worktrees.ports,
    null,
  );
  assert.deepEqual(parseConfig({}).worktrees, {
    dir: ".claude/worktrees",
    setup: [],
    teardown: [],
    ports: null,
    dockerProjects: [],
  });
});

test("each invalid value is an error that names its key", () => {
  for (const [raw, message] of [
    [{ branchTemplate: "x" }, /unknown key "branchTemplate"/],
    [{ branch: { namr: "title" } }, /unknown key "branch.namr"/],
    [
      { branch: { template: "{type}/{slug}" } },
      /"branch.template" needs \{number\}/,
    ],
    [
      { branch: { namer: "gpt" } },
      /"branch.namer" must be "claude" or "title"/,
    ],
    [
      { branch: { types: { labels: { bug: "Fix" } } } },
      /"branch.types.labels.bug" must be a lowercase/,
    ],
    [{ repo: "widgets" }, /"repo" must be owner\/repo/],
    [{ worktrees: { dir: "" } }, /"worktrees.dir" must be a non-empty string/],
    [{ worktrees: { setup: {} } }, /"worktrees.setup" must be a list of steps/],
    [
      { worktrees: { setup: [{ name: "Deps", run: "x" }] } },
      /"worktrees.setup\[0\].name" must be lowercase/,
    ],
    [
      { worktrees: { setup: [{ name: "deps" }] } },
      /"worktrees.setup\[0\].run" must be a non-empty string/,
    ],
    [
      {
        worktrees: {
          setup: [
            { name: "a", run: "x" },
            { name: "a", run: "y" },
          ],
        },
      },
      /has two steps named "a"/,
    ],
    [
      { worktrees: { setup: [{ name: "a", run: "x", trusted: "yes" }] } },
      /"worktrees.setup\[0\].trusted" must be true or false/,
    ],
    [
      { worktrees: { teardown: [{ name: "a", run: "x", once: true }] } },
      /unknown key "worktrees.teardown\[0\].once"/,
    ],
    [
      { worktrees: { ports: { blocks: 3 } } },
      /"worktrees.ports.blocks" must be even/,
    ],
    [
      { worktrees: { ports: { start: 80 } } },
      /"worktrees.ports" must stay between 1024/,
    ],
    [
      { worktrees: { ports: { start: 65000, blockSize: 10, blocks: 100 } } },
      /must stay between/,
    ],
    [
      { worktrees: { ports: { blockSize: 1.5 } } },
      /"worktrees.ports.blockSize" must be a positive whole number/,
    ],
    [
      { worktrees: { ports: "yes" } },
      /"worktrees.ports" must be true, false or an object/,
    ],
    [
      { worktrees: { dockerProjects: ["Acme"] } },
      /"worktrees.dockerProjects" must be a list/,
    ],
    [{ start: { prompt: "" } }, /"start.prompt" must be a non-empty string/],
    [{ plans: { dirs: [] } }, /"plans.dirs" must be a non-empty list/],
    [
      { plans: { dirs: ["/abs"] } },
      /"plans.dirs" must be a non-empty list of folders relative/,
    ],
    [{ plans: { folders: ["x"] } }, /unknown key "plans.folders"/],
    [{ colors: { "P1:": "crimson" } }, /"colors.P1:" must be one of red, blue/],
    [{ labels: [] }, /"labels" must be an object/],
    [
      { labels: { "area:api": { color: "#1d76db" } } },
      /"labels.area:api.color" must be six hex digits/,
    ],
    [
      {
        labels: {
          "area:api": { color: "1d76db", description: "x".repeat(101) },
        },
      },
      /"labels.area:api.description" must be a string of up to 100/,
    ],
    [
      { labels: { "area:api": { color: "1d76db", colour: "x" } } },
      /unknown key "labels.area:api.colour"/,
    ],
    [
      { labels: { "area:api": "1d76db" } },
      /"labels.area:api" must be an object or null/,
    ],
    [
      { labels: { ["x".repeat(51)]: { color: "1d76db" } } },
      /needs a name of 1 to 50/,
    ],
    [
      { labels: { "bug ": { color: "1d76db" } } },
      /"labels.bug " needs a name .* without spaces at the ends/,
    ],
    [
      {
        labels: {
          "area:API": { color: "111111" },
          "area:api": { color: "222222" },
        },
      },
      /"labels" has "area:api" twice/,
    ],
    [[], /must be a JSON object/],
  ]) {
    assert.throws(
      () => parseConfig(raw),
      (error) => error instanceof ConfigError && message.test(error.message),
      JSON.stringify(raw),
    );
  }
});

test("labels merge over the default: a name replaces its default ignoring case, and null drops it", () => {
  const labels = parseConfig({
    labels: {
      spike: null,
      Bug: { color: "ff0000" },
      "area:api": { color: "1d76db", description: "API" },
    },
  }).labels;

  assert.deepEqual(Object.keys(labels), [
    "enhancement",
    "documentation",
    "P1: urgent",
    "P2: important",
    "P3: minor",
    "P4: low",
    "topic",
    "autopilot",
    "needs-human",
    "Bug",
    "area:api",
  ]);
  assert.deepEqual(labels.Bug, { color: "ff0000", description: "" });
  assert.deepEqual(labels["area:api"], { color: "1d76db", description: "API" });
  assert.deepEqual(parseConfig({}).labels, DEFAULT_CONFIG.labels);
  assert.deepEqual(
    parseConfig(JSON.parse('{"labels": {"__proto__": {"color": "ffffff"}}}'))
      .labels.__proto__,
    { color: "ffffff", description: "" },
  );
});

test("art is a boolean that defaults to true", () => {
  const s = sandbox();

  assert.equal(loadConfig(s.repo).art, true);
  s.config(JSON.stringify({ art: false }));
  assert.equal(loadConfig(s.repo).art, false);
  assert.throws(
    () => parseConfig({ art: "no" }),
    (error) =>
      error instanceof ConfigError &&
      /"art" must be true or false/.test(error.message),
  );
});

test("a file that is not JSON is a ConfigError", () => {
  const s = sandbox();
  s.config("{ nope");

  assert.throws(() => loadConfig(s.repo), /flow.json is not valid JSON/);
});

test("schema.json has the same keys and defaults as the code", async () => {
  const { readFileSync } = await import("node:fs");
  const schema = JSON.parse(
    readFileSync(new URL("../schema.json", import.meta.url), "utf8"),
  );
  const props = schema.properties;

  assert.deepEqual(
    Object.keys(props).filter((key) => key !== "$schema"),
    Object.keys(DEFAULT_CONFIG),
  );
  for (const section of ["branch", "worktrees", "start"]) {
    assert.deepEqual(
      Object.keys(props[section].properties),
      Object.keys(DEFAULT_CONFIG[section]),
      section,
    );
    for (const [key, value] of Object.entries(DEFAULT_CONFIG[section])) {
      if (typeof value === "string")
        assert.equal(
          props[section].properties[key].default,
          value,
          `${section}.${key}`,
        );
    }
  }
  assert.deepEqual(props.branch.properties.namer.enum, ["claude", "title"]);
  assert.deepEqual(
    props.plans.properties.dirs.default,
    DEFAULT_CONFIG.plans.dirs,
  );
  assert.deepEqual(props.colors.default, DEFAULT_CONFIG.colors);
  assert.deepEqual(
    props.topics.properties.decisionPaths.default,
    DEFAULT_CONFIG.topics.decisionPaths,
  );
  assert.deepEqual(props.colors.additionalProperties.enum, SESSION_COLORS);
  assert.deepEqual(props.labels.default, DEFAULT_CONFIG.labels);
});

test("start.prTitle and start.prLanguage: off by default, any non-empty text when given", () => {
  assert.equal(DEFAULT_CONFIG.start.prTitle, null);
  assert.equal(DEFAULT_CONFIG.start.prLanguage, null);

  const config = parseConfig({
    start: { prTitle: "[#{number}] {title}", prLanguage: "English" },
  });

  assert.equal(config.start.prTitle, "[#{number}] {title}");
  assert.equal(config.start.prLanguage, "English");
  assert.equal(config.start.prBody, DEFAULT_CONFIG.start.prBody);
  assert.throws(
    () => parseConfig({ start: { prLanguage: "" } }),
    /start\.prLanguage/,
  );
  assert.throws(() => parseConfig({ start: { prTitle: 4 } }), /start\.prTitle/);
  assert.throws(
    () => parseConfig({ start: { prTitel: "x" } }),
    /start\.prTitel/,
  );
});

test("topics.decisionPaths: migrations and CI workflows by default, a list of relative patterns", () => {
  assert.deepEqual(DEFAULT_CONFIG.topics.decisionPaths, [
    "**/migrations/**",
    ".github/workflows/**",
  ]);
  assert.deepEqual(parseConfig({ topics: {} }).topics, DEFAULT_CONFIG.topics);
  assert.deepEqual(
    parseConfig({ topics: { decisionPaths: [] } }).topics.decisionPaths,
    [],
  );
  for (const decisionPaths of ["a", [1], [""], ["/a"], ["../a"]])
    assert.throws(
      () => parseConfig({ topics: { decisionPaths } }),
      /topics\.decisionPaths/,
    );
  assert.throws(() => parseConfig({ topics: { paths: [] } }), /topics\.paths/);
  assert.throws(() => parseConfig({ topics: [] }), /topics/);
});

test("every default prompt sends the session to the start-issue skill", () => {
  const { start } = DEFAULT_CONFIG;

  for (const name of [
    "prompt",
    "resumePrompt",
    "summaryPrompt",
    "summaryPlanPrompt",
    "cloudPrompt",
  ]) {
    assert.match(start[name], /start-issue/, name);
  }
});
