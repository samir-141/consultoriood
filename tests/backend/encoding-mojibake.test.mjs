import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));
const exceptions = [];
const mojibake = /\u00c3.|\u00c2[\u00a0-\u00bf\u00b7]|\u00e2\u20ac|\u0192|\ufffd/gu;

async function sourceFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(file));
    else if (/\.(?:ts|tsx|mjs|md)$/.test(entry.name)) files.push(file);
  }
  return files;
}

test("source and finance contract contain no mojibake or replacement characters", async () => {
  const files = (await Promise.all(["lib", "app", "tests", "docs/decisions"].map(dir => sourceFiles(path.join(root, dir))))).flat();
  const failures = [];
  for (const file of files) {
    const bytes = await readFile(file);
    assert.notDeepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], `UTF-8 BOM found in ${path.relative(root, file)}`);
    const content = bytes.toString("utf8");
    for (const match of content.matchAll(mojibake)) failures.push(`${path.relative(root, file)}:${content.slice(0, match.index).split("\n").length}:${JSON.stringify(match[0])}`);
  }
  assert.deepEqual(failures.filter(file => !exceptions.includes(file)), [], `Mojibake found: ${failures.join(", ")}`);
  assert.deepEqual(exceptions, [], "Keep the mojibake exception list empty.");
});
