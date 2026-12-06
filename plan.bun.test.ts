import { expect, test } from "bun:test";
import { checkDeliveryPlan } from "./plan";

test("[AUTHOR-010] delivery plans accept short notes and unfinished lifecycle checks", () => {
  expect(() => checkDeliveryPlan(Buffer.from("Rank directories by disk usage."))).not.toThrow();
  expect(() => checkDeliveryPlan(Buffer.from([
    "## Self-Audit (Day-1, Day-7, and Anti-Bloat)",
    "Day 1: Return ranked sizes.",
    "- [ ] Verify the tool after activation.",
  ].join("\r\n")))).not.toThrow();
});

test("[AUTHOR-010] delivery plans reject blank or invalid UTF-8 content", () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from(" \r\n\t"), Buffer.from([0xff])]) {
    expect(() => checkDeliveryPlan(bytes)).toThrow("PLAN.md must be non-empty UTF-8 text.");
  }
});
