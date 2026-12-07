// Every number the README shows comes from results/, which the other tests
// reproduce from the store and the published runs.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BLOCKS, blockContent, readBlock } from "../scripts/readme-sync.ts";

const readme = readFileSync(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");

describe("README", () => {
  for (const name of Object.keys(BLOCKS)) {
    it(`the ${name} table matches results/ (run npm run readme:sync if this fails)`, () => {
      expect(readBlock(readme, name)).toBe(blockContent(name));
    });
  }

  it("gives the three commands exactly as the judge job runs them", () => {
    expect(readme).toContain(
      "git clone https://github.com/Anas-HK/before-send.git\nnpm --prefix before-send ci\nnpm --prefix before-send start",
    );
  });

  it("states the store hash the checker reports", () => {
    const sha = readFileSync(fileURLToPath(new URL("../data/STORE_SHA", import.meta.url)), "utf8").trim();
    expect(readme).toContain(sha.slice(0, 12));
  });
});
