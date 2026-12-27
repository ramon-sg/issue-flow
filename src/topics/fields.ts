/**
 * @file Reads the Markdown of topics, groups, decisions and concessions: `- Name: value`
 * fields, the title, `##` sections and the frontmatter. CRLF and a byte order mark are
 * accepted everywhere.
 */

/**
 * A field of a list: `- Fuera: the cloud`. A list item with a link or with the colon of a
 * URL is text.
 */
const FIELD = /^- ([^:[]+):(?!\/\/)\s*(.*)$/u;

/** An indented line: it goes on with the value of the field above. */
const CONTINUATION = /^\s+\S/u;

/** The title of a document. */
const TITLE = /^# (\S.*)$/u;

/** The line that opens or closes a code block, with its marks. */
const CODE_FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})(.*)$/u;

/** A heading that ends a `##` section. */
const SECTION_END = /^##? /u;

/** The line that opens and closes a frontmatter. */
const FENCE = "---";

/** A `key: value` line of a frontmatter. */
const ENTRY = /^([^\s:][^:]*):(.*)$/u;

/** The fields of a block and the lines that are part of none. */
export interface MarkdownFields {
  fields: Map<string, string>;
  rest: string[];
}

/**
 * The lines of a text.
 * @param text - The content of a file.
 * @returns Its lines, without line ends nor byte order mark.
 * @example toLines("a\r\nb") // ["a", "b"]
 */
export function toLines(text: string): string[] {
  return text.replace(/^\uFEFF/u, "").split(/\r?\n/u);
}

/**
 * The lines with the code blocks blanked, so what is inside them is not read as a title,
 * a heading or a field. Each line keeps its position.
 * @param lines - The lines of a text.
 * @returns As many lines, empty from each opening fence to its closing one.
 * @example withoutFences(["```", "# no", "```"]) // ["", "", ""]
 */
export function withoutFences(lines: string[]): string[] {
  let open = "";

  return lines.map((line) => {
    const [, marks, after] = CODE_FENCE.exec(line) ?? [];

    if (open === "") {
      open = marks ?? "";

      return open === "" ? line : "";
    }

    if (marks?.startsWith(open) && after?.trim() === "") open = "";

    return "";
  });
}

/**
 * Where the title is.
 * @param lines - The lines of a text.
 * @returns The position of the first `# ` heading outside code blocks; -1 without one.
 * @example titleIndex(["", "# Agents"]) // 1
 */
export function titleIndex(lines: string[]): number {
  return withoutFences(lines).findIndex((line) => TITLE.test(line));
}

/**
 * Where the block of fields that starts at a line ends: it holds field lines, their
 * indented continuations and blank lines, and any other line ends it.
 * @param lines - The lines of a text.
 * @param start - The first line of the block.
 * @returns The position of the first line after it.
 * @example fieldBlockEnd(["- Orden: a", "", "Prose."], 0) // 2
 */
export function fieldBlockEnd(lines: string[], start: number): number {
  let open = false;
  let end = start;

  for (const line of lines.slice(start)) {
    if (FIELD.test(line)) open = true;
    else if (line.trim() === "") open = false;
    else if (!open || !CONTINUATION.test(line)) break;

    end += 1;
  }

  return end;
}

/**
 * Separates the fields of a block from the rest of its text. A field written twice keeps
 * its last value.
 * @param lines - The lines of the block.
 * @returns Each field with its value in one line, and the other lines.
 * @example readFields(["- Orden: the server", "  first"]).fields.get("Orden")
 */
export function readFields(lines: string[]): MarkdownFields {
  const fields = new Map<string, string>();
  const rest: string[] = [];
  let last: string | null = null;

  for (const raw of lines) {
    const line = raw.replace(/\r$/u, "");
    const [, name, value] = FIELD.exec(line) ?? [];

    if (name !== undefined && value !== undefined) {
      last = name.trim();
      fields.set(last, value.trim());
    } else if (last !== null && CONTINUATION.test(line)) {
      fields.set(last, `${fields.get(last) ?? ""} ${line.trim()}`.trim());
    } else {
      last = null;
      rest.push(line);
    }
  }

  return { fields, rest };
}

/**
 * The first `# ` heading.
 * @param text - The content of a file.
 * @returns The title; empty if it has none.
 * @example titleOf("# Agents") // "Agents"
 */
export function titleOf(text: string): string {
  const lines = toLines(text);
  const line = lines[titleIndex(lines)] ?? "";

  return TITLE.exec(line)?.[1]?.trim() ?? "";
}

/**
 * The lines under a `## <title>` heading, up to the next `#` or `##` one.
 * @param text - The content of a file.
 * @param title - The heading, without the `##`.
 * @returns The lines; null if there is no such section.
 * @example sectionLines(text, "Ante la duda")
 */
export function sectionLines(text: string, title: string): string[] | null {
  const lines = toLines(text);
  const visible = withoutFences(lines);
  const start = visible.findIndex((line) => line.trimEnd() === `## ${title}`);

  if (start === -1) return null;

  const body = lines.slice(start + 1);
  const end = visible
    .slice(start + 1)
    .findIndex((line) => SECTION_END.test(line));

  return end === -1 ? body : body.slice(0, end);
}

/**
 * Separates the frontmatter of a file from the rest.
 * @param text - The content of a file.
 * @returns The lines between its two `---`, and the ones after them; without a closed
 * frontmatter, none and all of them.
 * @example splitFrontmatter("---\npr: 1\n---\n# Key").head // ["pr: 1"]
 */
export function splitFrontmatter(text: string): {
  head: string[];
  body: string[];
} {
  const lines = toLines(text);
  const [first, ...others] = lines;
  const end = others.findIndex((line) => line.trimEnd() === FENCE);

  return first?.trimEnd() !== FENCE || end === -1
    ? { head: [], body: lines }
    : { head: others.slice(0, end), body: others.slice(end + 1) };
}

/**
 * The `key: value` lines between the `---` that opens a file and the next one.
 * @param text - The content of a file.
 * @returns Each key with its value as written; empty without a closed frontmatter.
 * @example frontmatter("---\ntopic: connect-mac\n---").get("topic")
 */
export function frontmatter(text: string): Map<string, string> {
  return new Map(
    splitFrontmatter(text).head.flatMap((line): Array<[string, string]> => {
      const [, key, value] = ENTRY.exec(line) ?? [];

      return key === undefined || value === undefined
        ? []
        : [[key.trim(), value.trim()]];
    }),
  );
}
