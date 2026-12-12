import { describe, expect, it } from "vitest";
import { assembleAcceptedLyrics, buildLineDiff, diffWords } from "../engine/diffEngine";

describe("diffEngine", () => {
  it("computes word-level added and removed spans", () => {
    const tokens = diffWords(
      "Walking beneath the neon lights tonight",
      "Walking beneath the buzzing diner signs tonight"
    );
    expect(tokens.some((t) => t.type === "removed" && t.value.includes("neon"))).toBe(true);
    expect(tokens.some((t) => t.type === "added" && t.value.includes("diner"))).toBe(true);
    expect(tokens.some((t) => t.type === "equal" && t.value.includes("Walking"))).toBe(true);
  });

  it("supports selective per-line accept and reject assembly", () => {
    const orig = "[Verse 1]\nNeon lights glow\nShadows dance slow";
    const next = "[Verse 1]\nPorch lamps glow\nCurtains drift slow";
    const rows = buildLineDiff(orig, next);
    expect(rows).toHaveLength(3);
    expect(rows[0].status).toBe("unchanged");
    expect(rows[1].status).toBe("modified");

    // Accept line 1 rewrite, reject line 2 rewrite
    rows[1].accepted = true;
    rows[2].accepted = false;
    expect(assembleAcceptedLyrics(rows)).toBe("[Verse 1]\nPorch lamps glow\nShadows dance slow");
  });
});
