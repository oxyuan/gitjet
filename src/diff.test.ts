import { describe, expect, it } from "bun:test";
import type { FileDiff } from "./mygo";
import type { AlignedRow } from "./diff";
import { buildDiffRows, changeBlockIndex, changeBlockRows, changeBlockSelections, charDiff, foldRanges, lineWidth, revealWhitespace, textLines, visibleRows, wordDiff } from "./diff";

describe("textLines", () => {
  it("drops the empty tail after a final newline", () => {
    expect(textLines("a\nb\n")).toEqual(["a", "b"]);
    expect(textLines("")).toEqual([]);
    expect(textLines("a\r\nb")).toEqual(["a", "b"]);
  });
});

describe("wordDiff", () => {
  it("marks only the words that changed", () => {
    const [left, right] = wordDiff("const a = 1;", "const b = 1;");
    expect(left.some((s) => s.changed && s.text.includes("a"))).toBe(true);
    expect(right.some((s) => s.changed && s.text.includes("b"))).toBe(true);
    expect(left.filter((s) => !s.changed).map((s) => s.text).join("")).toContain("const ");
  });
});

describe("charDiff", () => {
  it("marks only the characters that changed", () => {
    const [left, right] = charDiff("abcd", "abXd");
    expect(left.some((s) => s.changed && s.text === "c")).toBe(true);
    expect(right.some((s) => s.changed && s.text === "X")).toBe(true);
    expect(left.filter((s) => !s.changed).map((s) => s.text).join("")).toBe("abd");
  });

  it("keeps the equal run IDEA's engine keeps when a character repeats", () => {
    // Both sides contain spaces; IntelliJ's ByCharRt.compare aligns the text
    // with a plain Myers pass, which keeps the space at the start, not the
    // one further right that a suffix-LCS table would pick.
    const [left, right] = charDiff("  bar. 1 ,->foo", "] ");
    expect(changedRuns(left)).toEqual([
      [0, 1],
      [2, 15],
    ]);
    expect(changedRuns(right)).toEqual([[0, 1]]);
  });

  it("keeps inner fragments on a line far above the old element cap", () => {
    // The IDE limits a char diff by Myers' difference threshold, not by the
    // line length: a 12k-character line with one changed char keeps its mark.
    const left = "a".repeat(12000);
    const right = `${"a".repeat(6000)}b${"a".repeat(5999)}`;
    expect(changedRuns(charDiff(left, right)[0])).toEqual([[6000, 6001]]);
    expect(changedRuns(charDiff(left, right)[1])).toEqual([[6000, 6001]]);
  });

  it("keeps surrogate pairs whole", () => {
    const [left, right] = charDiff("😀a", "😁a");
    expect(changedRuns(left)).toEqual([[0, 2]]);
    expect(changedRuns(right)).toEqual([[0, 2]]);
    expect(left.map((s) => s.text).join("")).toBe("😀a");
    expect(right.map((s) => s.text).join("")).toBe("😁a");
  });
});

/** The changed runs of a segment list, in UTF-16 offsets. */
function changedRuns(segments: { text: string; changed: boolean }[]): number[][] {
  const out: number[][] = [];
  let offset = 0;
  for (const segment of segments) {
    if (segment.changed) {
      const last = out[out.length - 1];
      if (last && last[1] === offset) last[1] = offset + segment.text.length;
      else out.push([offset, offset + segment.text.length]);
    }
    offset += segment.text.length;
  }
  return out;
}

describe("buildDiffRows", () => {
  const file: FileDiff = {
    path: "a.txt",
    oldPath: "a.txt",
    status: "modified",
    binary: false,
    additions: 1,
    deletions: 1,
    hunks: [
      {
        header: "@@ -1,3 +1,3 @@",
        oldStart: 1,
        oldLines: 3,
        newStart: 1,
        newLines: 3,
        lines: [
          { kind: "context", oldNo: 1, newNo: 1, text: "one" },
          { kind: "del", oldNo: 2, newNo: 0, text: "two" },
          { kind: "add", oldNo: 0, newNo: 2, text: "TWO" },
          { kind: "context", oldNo: 3, newNo: 3, text: "three" },
        ],
      },
    ],
    oldText: "one\ntwo\nthree\n",
    newText: "one\nTWO\nthree\n",
    oldLabel: "HEAD",
    newLabel: "Working Tree",
    truncated: false,
    patch: "",
    hasChanges: true,
    wholeFile: false,
  };

  it("pairs a removed and an added line into one change row", () => {
    const rows = buildDiffRows(file);
    const changed = rows.filter((r) => r.kind === "change");
    expect(changed).toHaveLength(1);
    const row = changed[0]!;
    expect(row.left?.text).toBe("two");
    expect(row.right?.text).toBe("TWO");
    expect(row.left?.segments?.some((s) => s.changed)).toBe(true);
  });

  it("keeps unchanged context rows around the change", () => {
    const rows = buildDiffRows(file);
    expect(rows.filter((r) => r.kind === "context")).toHaveLength(2);
  });

  it("keeps every unchanged line so a fold can be reopened", () => {
    const long = {
      ...file,
      wholeFile: true,
      oldText: longText(30),
      newText: longText(30).replace("line 15", "LINE 15"),
    };
    const rows = buildDiffRows(long);
    expect(rows.filter((r) => r.kind === "context")).toHaveLength(29);
  });
});

describe("buildDiffRows alignment", () => {
  const fileWith = (lines: FileDiff["hunks"][number]["lines"], oldText: string, newText: string): FileDiff => ({
    path: "a.txt",
    oldPath: "a.txt",
    status: "modified",
    binary: false,
    additions: lines.filter((line) => line.kind === "add").length,
    deletions: lines.filter((line) => line.kind === "del").length,
    hunks: [
      {
        header: "",
        oldStart: 1,
        oldLines: oldText.split("\n").length - 1,
        newStart: 1,
        newLines: newText.split("\n").length - 1,
        lines,
      },
    ],
    oldText,
    newText,
    oldLabel: "HEAD",
    newLabel: "Working Tree",
    truncated: false,
    patch: "",
    hasChanges: true,
    wholeFile: true,
  });

  it("pairs a changed line with the line it actually resembles", () => {
    const diff = fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: "foo(a, b);" },
        { kind: "del", oldNo: 2, newNo: 0, text: "result = compute(x);" },
        { kind: "add", oldNo: 0, newNo: 1, text: "foo(a, X);" },
        { kind: "add", oldNo: 0, newNo: 2, text: 'log("inserted");' },
        { kind: "add", oldNo: 0, newNo: 3, text: "result = compute(x) + 1;" },
      ],
      'foo(a, b);\nresult = compute(x);\n',
      'foo(a, X);\nlog("inserted");\nresult = compute(x) + 1;\n',
    );
    const rows = buildDiffRows(diff);
    expect(rows.map((row) => [row.kind, row.left?.no, row.right?.no])).toEqual([
      ["change", 1, 1],
      ["add", undefined, 2],
      ["change", 2, 3],
    ]);
    const last = rows[2]!;
    expect(last.kind).toBe("change");
    expect(changedText(last.right?.segments)).toBe(" + 1");
    expect(changedText(last.left?.segments)).toBe("");
  });

  it("marks the changed word, not the punctuation around it", () => {
    const diff = fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: "foo(a, b)" },
        { kind: "add", oldNo: 0, newNo: 1, text: "foo(a, c)" },
      ],
      "foo(a, b)\n",
      "foo(a, c)\n",
    );
    const row = buildDiffRows(diff)[0]!;
    expect(changedText(row.left?.segments)).toBe("b");
    expect(changedText(row.right?.segments)).toBe("c");
  });

  it("leaves a whitespace-only change without word marks on the old side", () => {
    const diff = fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: "x = 1" },
        { kind: "add", oldNo: 0, newNo: 1, text: "x  =  1" },
      ],
      "x = 1\n",
      "x  =  1\n",
    );
    const row = buildDiffRows(diff)[0]!;
    expect(changedText(row.left?.segments)).toBe("");
    expect(changedText(row.right?.segments)).toBe("  ");
  });

  it("keeps an added empty last line, which ends the joined block text", () => {
    // Joining "c" and "" leaves "c\n"; reading that back as lines drops the
    // blank line, and with it the row for the file's new line 3.
    const diff = fileWith(
      [
        { kind: "context", oldNo: 1, newNo: 1, text: "a" },
        { kind: "del", oldNo: 2, newNo: 0, text: "b" },
        { kind: "add", oldNo: 0, newNo: 2, text: "c" },
        { kind: "add", oldNo: 0, newNo: 3, text: "" },
      ],
      "a\nb\n",
      "a\nc\n\n",
    );
    const rows = buildDiffRows(diff);
    expect(rows.map((row) => [row.kind, row.left?.text, row.right?.text])).toEqual([
      ["context", "a", "a"],
      ["change", "b", "c"],
      ["add", undefined, ""],
    ]);
  });

  it("shows a line once even when the word diff breaks inside it", () => {
    // compareAndSplit can end a block in the middle of a line, so a line may
    // touch two blocks; claiming it twice renders the same text twice.
    const diff = fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: "const x = 1;" },
        { kind: "del", oldNo: 2, newNo: 0, text: "a\tb" },
        { kind: "del", oldNo: 3, newNo: 0, text: "const x = 1;" },
        { kind: "add", oldNo: 0, newNo: 1, text: "foo(a, b)" },
        { kind: "add", oldNo: 0, newNo: 2, text: "" },
      ],
      "const x = 1;\na\tb\nconst x = 1;\n",
      "foo(a, b)\n",
    );
    const rows = buildDiffRows(diff);
    expect(rows.filter((row) => row.left).map((row) => row.left!.text)).toEqual([
      "const x = 1;",
      "a\tb",
      "const x = 1;",
    ]);
    expect(rows.filter((row) => row.right).map((row) => row.right!.text)).toEqual(["foo(a, b)", ""]);
  });

  it("pairs a single empty line on each side as one change", () => {
    // One empty line joins to the empty string on both sides, which the word
    // diff reads as no text at all; the line count is all there is to pair by.
    const diff = fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: "" },
        { kind: "add", oldNo: 0, newNo: 1, text: "" },
      ],
      "",
      "",
    );
    const rows = buildDiffRows(diff);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe("change");
    expect(rows[0]!.left?.text).toBe("");
    expect(rows[0]!.right?.text).toBe("");
  });
});

describe("Highlighting Differences", () => {
  const fileWith = (lines: FileDiff["hunks"][number]["lines"], oldText: string, newText: string): FileDiff => ({
    path: "a.txt",
    status: "modified",
    binary: false,
    additions: lines.filter((line) => line.kind === "add").length,
    deletions: lines.filter((line) => line.kind === "del").length,
    hunks: [
      {
        header: "",
        oldStart: 1,
        oldLines: oldText.split("\n").length - 1,
        newStart: 1,
        newLines: newText.split("\n").length - 1,
        lines,
      },
    ],
    oldText,
    newText,
    oldLabel: "",
    newLabel: "",
    truncated: false,
    patch: "",
    hasChanges: true,
    wholeFile: true,
  });
  const pair = (oldLine: string, newLine: string) =>
    fileWith(
      [
        { kind: "del", oldNo: 1, newNo: 0, text: oldLine },
        { kind: "add", oldNo: 0, newNo: 1, text: newLine },
      ],
      oldLine + "\n",
      newLine + "\n",
    );

  it("keeps the line bands but no inner marks under the lines policy", () => {
    const rows = buildDiffRows(pair("foo(a, b)", "foo(a, c)"), "lines");
    expect(rows[0]!.kind).toBe("change");
    expect(rows[0]!.left?.segments).toBeUndefined();
    expect(rows[0]!.right?.segments).toBeUndefined();
  });

  it("turns inner marks off entirely under the none policy", () => {
    const rows = buildDiffRows(pair("foo(a, b)", "foo(a, c)"), "none");
    expect(rows[0]!.left?.segments).toBeUndefined();
    expect(rows[0]!.right?.segments).toBeUndefined();
  });

  it("marks characters instead of words under the chars policy", () => {
    const rows = buildDiffRows(pair("abcd", "abXd"), "chars");
    expect(changedText(rows[0]!.left?.segments)).toBe("c");
    expect(changedText(rows[0]!.right?.segments)).toBe("X");
  });

  it("names a moved run as a modification", () => {
    const rows = buildDiffRows(pair("foo(a, b)", "foo(a, c)"), "words");
    expect(rows[0]!.left!.segments!.find((segment) => segment.changed)?.kind).toBe("modified");
    expect(rows[0]!.right!.segments!.find((segment) => segment.changed)?.kind).toBe("modified");
  });

  it("names a run only the old side holds as a deletion", () => {
    const rows = buildDiffRows(pair("total = a + b;", "total = a;"), "words");
    const changed = rows[0]!.left!.segments!.filter((segment) => segment.changed);
    expect(changed.map((segment) => segment.kind)).toEqual(["deleted"]);
  });
});

describe("revealWhitespace", () => {
  it("draws spaces as dots and tabs as arrows reaching the next stop", () => {
    const pieces = revealWhitespace([{ text: "a \t b", cls: "" }]);
    expect(pieces.map((piece) => piece.text).join("")).toBe("a·→     ·b");
    expect(pieces.find((piece) => piece.text.includes("→"))?.cls).toBe("ws");
  });

  it("counts wide characters before a tab", () => {
    const pieces = revealWhitespace([{ text: "代\tx", cls: "tok-variable" }]);
    expect(pieces.map((piece) => piece.text).join("")).toBe("代→     x");
  });

  it("keeps a changed space's mark", () => {
    const pieces = revealWhitespace([{ text: " ", cls: "word-changed kind-modified" }]);
    expect(pieces[0]!.cls).toBe("word-changed kind-modified ws");
    expect(pieces[0]!.text).toBe("·");
  });
});

function changedText(segments: { text: string; changed: boolean }[] | undefined): string {
  return (segments ?? [])
    .filter((segment) => segment.changed)
    .map((segment) => segment.text)
    .join("");
}

describe("changeBlockRows", () => {
  const base: FileDiff = {
    path: "a.txt",
    oldPath: "a.txt",
    status: "modified",
    binary: false,
    additions: 0,
    deletions: 0,
    hunks: [],
    oldText: "",
    newText: "",
    oldLabel: "",
    newLabel: "",
    truncated: false,
    patch: "",
    hasChanges: true,
    wholeFile: false,
  };
  const fileWith = (lines: FileDiff["hunks"][number]["lines"], oldText: string, newText: string): FileDiff => ({
    ...base,
    hunks: [{ header: "", oldStart: 1, oldLines: oldText.split("\n").length - 1, newStart: 1, newLines: newText.split("\n").length - 1, lines }],
    oldText,
    newText,
  });

  it("counts consecutive changed lines as one block", () => {
    const rows = buildDiffRows(
      fileWith(
        [
          { kind: "del", oldNo: 1, newNo: 0, text: "a" },
          { kind: "del", oldNo: 2, newNo: 0, text: "b" },
          { kind: "del", oldNo: 3, newNo: 0, text: "c" },
          { kind: "add", oldNo: 0, newNo: 1, text: "A" },
          { kind: "add", oldNo: 0, newNo: 2, text: "B" },
          { kind: "add", oldNo: 0, newNo: 3, text: "C" },
        ],
        "a\nb\nc\n",
        "A\nB\nC\n",
      ),
    );
    expect(changeBlockRows(rows)).toHaveLength(1);
  });

  it("splits blocks at unchanged lines inside one hunk", () => {
    const rows = buildDiffRows(
      fileWith(
        [
          { kind: "context", oldNo: 1, newNo: 1, text: "a" },
          { kind: "del", oldNo: 2, newNo: 0, text: "b" },
          { kind: "add", oldNo: 0, newNo: 2, text: "B" },
          { kind: "context", oldNo: 3, newNo: 3, text: "c" },
          { kind: "del", oldNo: 4, newNo: 0, text: "d" },
          { kind: "add", oldNo: 0, newNo: 4, text: "D" },
          { kind: "context", oldNo: 5, newNo: 5, text: "e" },
        ],
        "a\nb\nc\nd\ne\n",
        "a\nB\nc\nD\ne\n",
      ),
    );
    expect(changeBlockRows(rows)).toEqual([1, 3]);
  });

  it("names the block of every changed row, not only the first", () => {
    const rows = buildDiffRows(
      fileWith(
        [
          { kind: "context", oldNo: 1, newNo: 1, text: "a" },
          { kind: "del", oldNo: 2, newNo: 0, text: "b" },
          { kind: "add", oldNo: 0, newNo: 2, text: "B" },
          { kind: "del", oldNo: 3, newNo: 0, text: "c" },
          { kind: "add", oldNo: 0, newNo: 3, text: "C" },
          { kind: "context", oldNo: 4, newNo: 4, text: "d" },
          { kind: "del", oldNo: 5, newNo: 0, text: "e" },
          { kind: "add", oldNo: 0, newNo: 5, text: "E" },
        ],
        "a\nb\nc\nd\ne\n",
        "a\nB\nC\nd\nE\n",
      ),
    );
    expect(changeBlockIndex(rows)).toEqual([-1, 0, 0, -1, 1]);
  });
});

function longText(n: number): string {
  return Array.from({ length: n }, (_, i) => `line ${i + 1}`).join("\n") + "\n";
}

describe("changeBlockSelections", () => {
  it("groups each run of changed rows with signed line numbers", () => {
    const diff = {
      path: "a.txt",
      status: "modified",
      binary: false,
      additions: 1,
      deletions: 1,
      hunks: [
        {
          header: "@@ -1,3 +1,3 @@",
          oldStart: 1,
          oldLines: 3,
          newStart: 1,
          newLines: 3,
          lines: [
            { kind: "context", oldNo: 1, newNo: 1, text: "one", noNewline: false },
            { kind: "del", oldNo: 2, newNo: 0, text: "two", noNewline: false },
            { kind: "add", oldNo: 0, newNo: 2, text: "TWO", noNewline: false },
            { kind: "context", oldNo: 3, newNo: 3, text: "three", noNewline: false },
            { kind: "del", oldNo: 4, newNo: 0, text: "four", noNewline: false },
            { kind: "add", oldNo: 0, newNo: 4, text: "FOUR", noNewline: false },
          ],
        },
      ],
      oldText: "one\ntwo\nthree\nfour\n",
      newText: "one\nTWO\nthree\nFOUR\n",
      oldLabel: "a",
      newLabel: "b",
      truncated: false,
      patch: "",
      hasChanges: true,
    } as const;
    const rows = buildDiffRows(diff as never);
    const blocks = changeBlockSelections(rows);
    expect([...blocks.values()]).toEqual([
      [-2, 2],
      [-4, 4],
    ]);
    expect([...blocks.keys()]).toEqual([1, 3]);
  });
});

describe("foldRanges", () => {
  const changed = (n: number, lines: number[]): AlignedRow[] => {
    const oldText = longText(n);
    let newText = oldText;
    for (const line of lines) newText = newText.replace(`line ${line}\n`, `LINE ${line}\n`);
    const rows = buildDiffRows({
      path: "a.txt",
      oldPath: "a.txt",
      status: "modified",
      binary: false,
      additions: lines.length,
      deletions: lines.length,
      hunks: [
        {
          header: "",
          oldStart: 1,
          oldLines: n,
          newStart: 1,
          newLines: n,
          lines: Array.from({ length: n }, (_, i) => {
            const no = i + 1;
            if (!lines.includes(no)) return { kind: "context", oldNo: no, newNo: no, text: `line ${no}` };
            return [
              { kind: "del", oldNo: no, newNo: 0, text: `line ${no}` },
              { kind: "add", oldNo: 0, newNo: no, text: `LINE ${no}` },
            ];
          }).flat(),
        },
      ],
      oldText,
      newText,
      oldLabel: "HEAD",
      newLabel: "Working Tree",
      truncated: false,
      patch: "",
      hasChanges: true,
      wholeFile: true,
    });
    return rows;
  };

  it("folds the file edges without inventing context there", () => {
    const rows = changed(30, [15]);
    expect(foldRanges(rows)).toEqual([
      { start: 0, end: 11, count: 11 },
      { start: 18, end: 30, count: 12 },
    ]);
  });

  it("keeps the configured context on both sides of a middle run", () => {
    const folds = foldRanges(changed(30, [5, 25]));
    expect(folds).toEqual([{ start: 8, end: 21, count: 13 }]);
  });

  it("does not fold a run shorter than the context it keeps", () => {
    expect(foldRanges(changed(12, [6]))).toEqual([]);
  });
});

describe("visibleRows", () => {
  const rows = buildDiffRows({
    path: "a.txt",
    oldPath: "a.txt",
    status: "modified",
    binary: false,
    additions: 1,
    deletions: 1,
    hunks: [
      {
        header: "",
        oldStart: 1,
        oldLines: 20,
        newStart: 1,
        newLines: 20,
        lines: Array.from({ length: 20 }, (_, i) => {
          const no = i + 1;
          if (no !== 10) return { kind: "context", oldNo: no, newNo: no, text: `line ${no}` };
          return [
            { kind: "del", oldNo: no, newNo: 0, text: `line ${no}` },
            { kind: "add", oldNo: 0, newNo: no, text: "LINE 10" },
          ];
        }).flat(),
      },
    ],
    oldText: longText(20),
    newText: longText(20).replace("line 10", "LINE 10"),
    oldLabel: "",
    newLabel: "",
    truncated: false,
    patch: "",
    hasChanges: true,
    wholeFile: true,
  });
  const folds = foldRanges(rows);

  it("replaces a closed fold with one marker and keeps row indices", () => {
    const visible = visibleRows(rows, folds, new Set());
    expect(visible[0]).toEqual({ kind: "fold", fold: { start: 0, end: 6, count: 6 } });
    const indexed = visible.filter((item) => item.kind === "row");
    expect(indexed.map((item) => item.index)).toEqual([...indexed.map((item) => item.index)]);
    expect(indexed[0]).toMatchObject({ index: 6 });
  });

  it("draws the hidden rows once the fold is open", () => {
    const visible = visibleRows(rows, folds, new Set([0, 13]));
    expect(visible).toHaveLength(rows.length);
    expect(visible.every((item) => item.kind === "row")).toBe(true);
  });
});

describe("lineWidth", () => {
  it("counts tabs to the next stop and wide characters as two cells", () => {
    expect(lineWidth("abc")).toBe(3);
    expect(lineWidth("a\tb")).toBe(9);
    expect(lineWidth("代码")).toBe(4);
  });
});

describe("buildDiffRows property", () => {
  it("draws every line of a hunk exactly once, whatever the word diff does", () => {
    // A fixed seed keeps this deterministic; the shapes it walks are the ones
    // that broke the row model before: a change block ending in an empty line,
    // a line the word diff splits in two, lines that repeat word for word.
    let seed = 11;
    const next = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (items: readonly string[]): string => items[Math.floor(next() * items.length)]!;
    const texts = ["a", "b", "const x = 1;", "  indent", "", "foo(a, b)", "你好", "a\tb"];
    for (let caseNo = 0; caseNo < 300; caseNo++) {
      const lines: FileDiff["hunks"][number]["lines"] = [];
      let oldNo = 1;
      let newNo = 1;
      for (let i = Math.floor(next() * 3); i > 0; i--) lines.push({ kind: "context", oldNo: oldNo++, newNo: newNo++, text: pick(texts) });
      const dels = Math.floor(next() * 4);
      const adds = Math.floor(next() * 4);
      for (let i = 0; i < dels; i++) lines.push({ kind: "del", oldNo: oldNo++, newNo: 0, text: pick(texts) });
      for (let i = 0; i < adds; i++) lines.push({ kind: "add", oldNo: 0, newNo: newNo++, text: pick(texts) });
      for (let i = Math.floor(next() * 3); i > 0; i--) lines.push({ kind: "context", oldNo: oldNo++, newNo: newNo++, text: pick(texts) });
      const side = (kind: "add" | "del") => {
        const kept = lines.filter((line) => line.kind !== kind).map((line) => line.text);
        return kept.length === 0 ? "" : `${kept.join("\n")}\n`;
      };
      const oldText = side("add");
      const newText = side("del");
      const diff: FileDiff = {
        path: "f.txt",
        oldPath: "f.txt",
        status: "modified",
        binary: false,
        additions: adds,
        deletions: dels,
        hunks: [{ header: "", oldStart: 1, oldLines: oldNo - 1, newStart: 1, newLines: newNo - 1, lines }],
        oldText,
        newText,
        oldLabel: "HEAD",
        newLabel: "Working Tree",
        truncated: false,
        patch: "",
        hasChanges: true,
        wholeFile: true,
      };
      for (const mode of ["words", "chars", "lines", "none"] as const) {
        const rows = buildDiffRows(diff, mode);
        const left: string[] = [];
        const right: string[] = [];
        for (const row of rows) {
          if (row.left) left.push(row.left.text);
          if (row.right) right.push(row.right.text);
          for (const side of [row.left, row.right]) {
            if (!side?.segments) continue;
            expect(side.segments.map((segment) => segment.text).join("")).toBe(side.text);
          }
        }
        expect(left).toEqual(lines.filter((line) => line.kind !== "add").map((line) => line.text));
        expect(right).toEqual(lines.filter((line) => line.kind !== "del").map((line) => line.text));
      }
    }
  });
});
