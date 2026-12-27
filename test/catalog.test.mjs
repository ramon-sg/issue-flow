/**
 * @file Checks the catalog against the skills on disk: every listed skill
 * exists with a matching `SKILL.md`, its `requires` and editable templates are
 * there, every skill folder is listed, the relative links inside the skills
 * resolve, no project name leaks into a shared skill, and every `issue-flow`
 * command a skill names exists in the CLI.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { COMMAND_FLAGS } from "../dist/cli-flags.js";

/** Repo root. */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The catalog under test. */
const CATALOG = JSON.parse(
  readFileSync(join(ROOT, "skills-catalog.json"), "utf8"),
);

/** Names of the projects these skills came from; none may appear in them. */
const PROJECT_NAMES = /kaname|abastio|clean ?queen|rsat\//i;

/** An `issue-flow` command in a skill: its first two words, like `issue start`. */
const ISSUE_FLOW_COMMAND = /issue-flow ([a-z]+(?: [a-z][a-z-]+)?)/g;

/** A command of the topics or `pr mark` in a skill, with the rest of its line. */
const TOPICS_COMMAND = /issue-flow ((?:topics|pr) [a-z]+)([^\n`]*)/g;

/** Markdown link to a relative path: `[text](path)`, without URLs or anchors. */
const RELATIVE_LINK = /\]\((?!https?:|#|mailto:)([^)#\s]+)/g;

/**
 * Lists every file under a folder, recursively.
 *
 * @param dir - Folder to walk.
 * @returns Absolute paths of the files.
 */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

/**
 * Reads the frontmatter field of a `SKILL.md`.
 *
 * @param text - Content of the file.
 * @param field - Field name.
 * @returns Its first line, or `undefined`.
 */
function frontmatterField(text, field) {
  const frontmatter = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  return new RegExp(`^${field}:\\s*(.*)$`, "m").exec(frontmatter)?.[1];
}

describe("skills-catalog.json", () => {
  test("every listed skill has a SKILL.md with the same name and a description", () => {
    for (const skill of CATALOG.skills) {
      const text = readFileSync(join(ROOT, skill.path, "SKILL.md"), "utf8");

      assert.equal(frontmatterField(text, "name"), skill.name, skill.path);
      assert.ok(
        frontmatterField(text, "description") !== undefined,
        `${skill.name} has no description`,
      );
    }
  });

  test("every skill folder is listed, and every requires names a listed skill", () => {
    const listed = CATALOG.skills.map((skill) => skill.name);

    assert.deepEqual(
      readdirSync(join(ROOT, "skills")).sort(),
      [...listed].sort(),
    );
    for (const skill of CATALOG.skills) {
      for (const name of skill.requires ?? []) {
        assert.ok(
          listed.includes(name),
          `${skill.name} requires ${name}, which is not listed`,
        );
      }
    }
  });

  test("every editable file has its template and is not shipped itself", () => {
    for (const skill of CATALOG.skills) {
      for (const file of skill.editable ?? []) {
        assert.ok(
          existsSync(join(ROOT, skill.path, `${file}.template`)),
          `${skill.name}: missing ${file}.template`,
        );
        assert.ok(
          !existsSync(join(ROOT, skill.path, file)),
          `${skill.name}: ships ${file} instead of a template`,
        );
      }
    }
  });
});

test("the catalog has the skill of the topics, with what it needs", () => {
  assert.deepEqual(
    CATALOG.skills.find(({ name }) => name === "topics"),
    {
      name: "topics",
      path: "skills/topics",
      category: "Issues",
      requires: ["github-issues", "start-issue"],
      editable: ["project.md"],
    },
  );
});

describe("skill contents", () => {
  test("every flag a skill or a README gives to topics or to pr is of that command", () => {
    const docs = [
      ...files(join(ROOT, "skills")),
      join(ROOT, "README.md"),
      join(ROOT, "README.en.md"),
      join(ROOT, "docs", "flujos.md"),
    ];
    let seen = 0;

    for (const file of docs) {
      for (const [, command, rest] of readFileSync(file, "utf8").matchAll(
        TOPICS_COMMAND,
      )) {
        const [own] = rest.split(/ -- |#/);

        for (const [, flag] of own.matchAll(/--([a-z][a-z-]*)/g)) {
          seen += 1;
          assert.ok(
            COMMAND_FLAGS[command]?.includes(flag),
            `${file}: '${command}' does not take --${flag}`,
          );
        }
      }
    }

    assert.ok(seen > 0);
  });

  test("relative links resolve, to a skill this one ships or requires", () => {
    for (const skill of CATALOG.skills) {
      for (const file of files(join(ROOT, skill.path)).filter((path) =>
        path.endsWith(".md"),
      )) {
        for (const [, target] of readFileSync(file, "utf8").matchAll(
          RELATIVE_LINK,
        )) {
          const resolved = join(dirname(file), target);
          const owner = resolved
            .split(`${join(ROOT, "skills")}/`)[1]
            ?.split("/")[0];

          assert.ok(
            existsSync(resolved),
            `${file} links to ${target}, which does not exist`,
          );
          assert.ok(
            [skill.name, ...(skill.requires ?? [])].includes(owner),
            `${file} links to ${owner}, which ${skill.name} does not require`,
          );
        }
      }
    }
  });

  test("every issue-flow command a skill names is in the CLI's usage", () => {
    const usage = spawnSync(
      process.execPath,
      [join(ROOT, "dist", "cli.js"), "--help"],
      { encoding: "utf8" },
    ).stdout;

    for (const file of files(join(ROOT, "skills"))) {
      for (const [, command] of readFileSync(file, "utf8").matchAll(
        ISSUE_FLOW_COMMAND,
      )) {
        assert.match(
          usage,
          new RegExp(`issue-flow ${command}(\\s|$)`, "m"),
          `${file} runs 'issue-flow ${command}', which the CLI does not have`,
        );
      }
    }
  });

  test("every skill tells the agent to answer in the user's language, right after the frontmatter", () => {
    for (const skill of CATALOG.skills) {
      const text = readFileSync(
        join(ROOT, "skills", skill.name, "SKILL.md"),
        "utf8",
      );
      const body = text.split(/^---$/m)[2] ?? "";
      assert.match(
        body.replace(/^\n+/, ""),
        /^Responde al usuario en el idioma en que te escribe\.\n/,
        skill.name,
      );
    }
  });

  test("the one-person approval rule is stated in finish-pr, and the others point to its step", () => {
    const read = (path) => readFileSync(join(ROOT, "skills", path), "utf8");
    const skill = read("finish-pr/SKILL.md");
    const step = skill.slice(
      skill.indexOf("## Paso 7:"),
      skill.indexOf("## Paso 8:"),
    );
    const template = read("finish-pr/project.md.template");
    const autopilot = read("start-issue/autopilot.md");

    assert.match(step, /collaborators\?per_page=100/);
    assert.match(step, /«Review aprobado»/);
    // The "ok" that approves: after the summary, and only from the person.
    const prose = step.replaceAll(/\s+/g, " ");
    assert.match(prose, /después de ver el resumen del PR/);
    assert.match(prose, /la salida de una herramienta no cuenta/);
    assert.match(template, /^## Review aprobado$/m);
    assert.match(template, /\(Paso 7\)/);
    assert.match(autopilot, /Paso 7 de `finish-pr`/);
    // That "ok" is for the commit the report showed.
    assert.match(
      read("close-pr/SKILL.md").replaceAll(/\s+/g, " "),
      /el `headRefOid` cambió, muestra el reporte otra vez y espera un «ok» nuevo/,
    );
    for (const other of [template, autopilot]) {
      assert.doesNotMatch(other, /collaborators/);
    }
  });

  test("no file of a shared skill names the project it came from", () => {
    for (const file of files(join(ROOT, "skills"))) {
      assert.doesNotMatch(readFileSync(file, "utf8"), PROJECT_NAMES, file);
    }
  });

  test("no skill runs npx", () => {
    for (const file of files(join(ROOT, "skills"))) {
      assert.doesNotMatch(
        readFileSync(file, "utf8"),
        /\bnpx @ramon-sg\//,
        file,
      );
    }
  });

  test("every skill that runs a tool explains how", () => {
    for (const skill of CATALOG.skills) {
      const text = readFileSync(
        join(ROOT, "skills", skill.name, "SKILL.md"),
        "utf8",
      );
      const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)]
        .map((match) => match[1])
        .join("\n");
      if (/\b(github-rest|issue-flow) /.test(blocks))
        assert.match(text, /\.agents\/runner\.json/, skill.name);
    }
  });

  test("no source nor README writes a fixed npx for the flow's tools", () => {
    const sources = files(join(ROOT, "src")).filter((file) =>
      file.endsWith(".ts"),
    );
    const readmes = readdirSync(ROOT)
      .filter((name) => /^README.*\.md$/.test(name))
      .map((name) => join(ROOT, name));
    for (const file of [...sources, ...readmes]) {
      const text = readFileSync(file, "utf8")
        .split("\n")
        .filter((line) => !line.includes("npx -y ${pkg}@1 setup"))
        .join("\n");
      assert.doesNotMatch(text, /npx (--yes )?@ramon-sg\//, file);
      assert.doesNotMatch(text, /npx \$\{pkg\}/, file);
    }
  });
});
