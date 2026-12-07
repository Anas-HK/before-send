import { describe, it, expect } from "vitest";
import { fileURLToPath } from "node:url";
import { readSource } from "../src/graph/seed.ts";
import { validateStory } from "../src/graph/validate-story.ts";

const story = fileURLToPath(new URL("../data/story", import.meta.url));

describe("the story data", () => {
  it("passes every consistency check", () => {
    const { messages, facts } = readSource(story);
    expect(validateStory(messages, facts, { messageCount: [80, 120] })).toEqual([]);
  });

  it("the validator catches a name used before it came into use", () => {
    const { messages, facts } = readSource(story);
    const early = { ...messages[0]!, text: messages[0]!.text + " Also, the new dashboard." };
    const problems = validateStory([early, ...messages.slice(1)], facts);
    expect(problems.some((p) => p.includes('"new dashboard" before it came into use'))).toBe(true);
  });

  it("the validator catches a duplicated quote", () => {
    const { messages, facts } = readSource(story);
    const dup = { ...messages[1]!, text: "Once it's live, tweaks to the final design are on us" };
    const problems = validateStory([messages[0]!, dup, ...messages.slice(2)], facts);
    expect(problems.some((p) => p.includes("C-DASH-FREE"))).toBe(true);
  });
});
