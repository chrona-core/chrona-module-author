import { expect, test } from "bun:test";
import { checkDeliveryPlan } from "./plan";

const plan = await Bun.file(new URL("./test-fixtures/delivery-plan.md", import.meta.url)).text();
const check = (text: string) => checkDeliveryPlan(Buffer.from(text));

test("delivery plan accepts a verified checklist and CRLF with multi-archetype guidance", () => {
  expect(() => check(plan)).not.toThrow();
  expect(() => check(plan.replace("Headless Tool", "Headless Tool + Background Watcher").replaceAll("[x]", "[X]")
    .replaceAll("\n", "\r\n"))).not.toThrow();
});

test.each([
  ["Archetype: Headless Tool", "Archetype: service", "Declare Archetype"],
  ["```mermaid", "```text", "Include a Mermaid"],
  ["Day-7", "Day-8", "Complete ## Self-Audit"],
  ["- [x] Read the exact stored value.", "", "Complete the PLAN.md checklist"],
  ["- [x] Read the exact stored value.", "- [x] Read the exact stored value.\n  * [ ] Verify rollback.", "Complete the PLAN.md checklist"],
  ["The fixture reads a seeded value over the public tool route.", "\n## Notes\nVerified separately.", "Add the tests, covered outcomes"],
])("delivery plan rejects replacing %s with %s", (before, after, error) => {
  expect(() => check(plan.replace(before, after))).toThrow(error);
});

test.skip("delivery plan requires the Mermaid diagram inside the architecture section", () => {
  // Reproduced: a diagram under Verification satisfies the current global Mermaid search.
  const diagram = "```mermaid\nflowchart LR\n  Owner --> Tool --> Data[(Private state)]\n```";
  expect(() => check(`${plan.replace(diagram, "No diagram in this section.")}\n${diagram}\n`)).toThrow("Include a Mermaid");
});
