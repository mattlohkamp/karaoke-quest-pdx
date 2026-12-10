import assert from "node:assert/strict";
import { test } from "node:test";

// web/batch.js touches the page when imported; parseLines is pure, so load just its source text.
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../web/batch.js", import.meta.url), "utf8");
const body = /export function parseLines\(text\) \{[\s\S]*?\n\}\n/.exec(src)?.[0];
assert.ok(body, "parseLines not found in web/batch.js");
// oxlint-disable-next-line typescript/no-implied-eval, typescript/no-unsafe-type-assertion -- our own source, a browser module's pure function
const parseLines = new Function(`${body.replace("export ", "")}; return parseLines;`)() as (t: string) => string[];

test("parseLines: drops numbers, bullets, blanks and repeats", () => {
  const text =
    "1. Jolene Dolly Parton\r\n2) Twin Cinema\n\n- Dancing in the Dark\n• Hey Ya\n* jolene dolly parton\n  Stand By Me  \n";
  assert.deepEqual(parseLines(text), [
    "Jolene Dolly Parton",
    "Twin Cinema",
    "Dancing in the Dark",
    "Hey Ya",
    "Stand By Me",
  ]);
});

test("parseLines: keeps titles that start with a number", () => {
  assert.deepEqual(parseLines("99 Luftballons\n1999 Prince\n7 Seconds"), [
    "99 Luftballons",
    "1999 Prince",
    "7 Seconds",
  ]);
});
