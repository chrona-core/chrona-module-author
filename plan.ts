import { fail } from "./contracts";

export const PLAN_FILE = "PLAN.md";
export const planStep = `Before coding, write ${PLAN_FILE} in the build workspace with: (1) Goal and \`Archetype: Headless Tool | Background Watcher | User-Facing App\` (combine when needed; state whether a Web page is needed—pure Agent/module tools need no main page); (2) \`## Architecture & Capability Map\` with a compact Mermaid diagram connecting callers, declared tools, private state, and external dependencies; (3) \`## Self-Audit\` covering Day-1 (first use, empty/missing-config path, and immediate setup check), Day-7 (routine edits, pause/resume/cancel, bounded listing/filtering, and dual-surface parity for User-Facing Apps; inspect/correct/idempotent tools and actionable errors for Headless Tools; lifecycle + check-now + deduped notify keys for Watchers), and Anti-Bloat (unnecessary scope explicitly excluded); (4) an \`## Outcomes Checklist\` of observable outcomes. If the goal has directional ambiguity or external billing/account/irreversible effects, present the diagram and checklist for user review before coding; otherwise summarize your rationale briefly and build directly. For Web pages, follow the active Web catalog and browser checks.`;
export const reviewStep = `Before delivery, compare the original request, your ${PLAN_FILE} archetype/self-audit, and the exact proposed version. Ensure everyday completeness for the chosen archetype without unrequested bloat. Run focused tests of the critical user and Agent paths, using fixtures for external accounts or services. Check off each verified outcome and use a \`## Verification\` section to record the tests, covered outcomes, and any unverified real-world behavior. Keep unmet required items open and fix them before delivery. Select ${PLAN_FILE} in material.source.`;

const hasSection = (plan: string, heading: string) =>
  new RegExp(`^## ${heading}[ \\t]*\\r?\\n(?:[ \\t]*\\r?\\n)*[ \\t]*[^#\\s]`, "m").test(plan);

export function checkDeliveryPlan(bytes: Uint8Array) {
  const plan = Buffer.from(bytes).toString("utf8");
  if (!/(?:^|\n)[ \t]*(?:[-*+][ \t]+)?\*{0,2}Archetype\*{0,2}[ \t]*:[ \t]*`?(?:Headless Tool|Background Watcher|User-Facing App)\b/i.test(plan)) {
    fail(`Declare Archetype: Headless Tool | Background Watcher | User-Facing App in ${PLAN_FILE}.`);
  }
  if (!hasSection(plan, "Architecture(?: & Capability Map)?") || !/```mermaid[\s\S]+?```/.test(plan)) {
    fail(`Include a Mermaid capability/architecture diagram under ## Architecture & Capability Map in ${PLAN_FILE}.`);
  }
  if (!hasSection(plan, "Self-Audit") || !/\bDay-1\b/i.test(plan) || !/\bDay-7\b/i.test(plan) || !/\bAnti-Bloat\b/i.test(plan)) {
    fail(`Complete ## Self-Audit (Day-1, Day-7, and Anti-Bloat) in ${PLAN_FILE}.`);
  }
  const items = [...plan.matchAll(/^[ \t]*[-*+] \[([ xX])\][ \t]+\S[^\r\n]*/gm)];
  if (!items.length || items.some(item => item[1] === " ")) {
    fail(`Complete the ${PLAN_FILE} checklist before delivery. Keep required outcomes open until verified.`);
  }
  if (!hasSection(plan, "Verification")) {
    fail(`Add the tests, covered outcomes, and any remaining verification gaps under ## Verification in ${PLAN_FILE}.`);
  }
}
