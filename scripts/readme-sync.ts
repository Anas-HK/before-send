// npm run readme:sync  Copy the result tables into README.md between their
// markers. A test fails when the README's numbers differ from results/.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "../src/paths.ts";

export const BLOCKS: Record<string, string> = {
  "agent-comparison": "results/agent-comparison.md",
  "edge-removal": "results/edge-removal.md",
};

/** The first markdown table in a results file. */
export function firstTable(markdown: string): string {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => l.startsWith("|"));
  if (start < 0) throw new Error("No table found");
  let end = start;
  while (end < lines.length && lines[end]!.startsWith("|")) end++;
  return lines.slice(start, end).join("\n");
}

export function blockContent(name: string): string {
  return firstTable(readFileSync(resolve(ROOT, BLOCKS[name]!), "utf8"));
}

export function readBlock(readme: string, name: string): string | null {
  const m = new RegExp(`<!-- results:${name} -->\\n([\\s\\S]*?)\\n<!-- /results:${name} -->`).exec(readme);
  return m ? m[1]! : null;
}

if (process.argv[1]?.endsWith("readme-sync.ts")) {
  const path = resolve(ROOT, "README.md");
  let readme = readFileSync(path, "utf8");
  for (const name of Object.keys(BLOCKS)) {
    const re = new RegExp(`(<!-- results:${name} -->\\n)[\\s\\S]*?(\\n<!-- /results:${name} -->)`);
    if (!re.test(readme)) throw new Error(`README.md has no <!-- results:${name} --> block`);
    readme = readme.replace(re, `$1${blockContent(name)}$2`);
  }
  writeFileSync(path, readme);
  console.log("README.md result tables updated");
}
