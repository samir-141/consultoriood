import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("every FinanceOperationsSection CSS-module reference has a selector", async () => {
  const component = await readFile(new URL("../../app/panel/finanzas/FinanceOperationsSection.tsx", import.meta.url), "utf8");
  const cssText = await readFile(new URL("../../app/panel/finanzas/operations.module.css", import.meta.url), "utf8");
  const references = new Set([...component.matchAll(/\bstyles\.([A-Za-z_][\w]*)/g)].map((match) => match[1]));
  const selectors = new Set([...cssText.matchAll(/\.([A-Za-z_][\w-]*)/g)].map((match) => match[1]));
  assert.deepEqual([...references].filter((name) => !selectors.has(name)).sort(), []);
});
