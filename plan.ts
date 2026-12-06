import { fail } from "./contracts";

export const PLAN_FILE = "PLAN.md";
export const planStep = "Choose the tools, state and capabilities needed for the requested outcome. A headless tool needs no Web page. For ambiguous or consequential changes, review the scope with the user before building. A short PLAN.md is optional.";
export const reviewStep = "Test the changed user and Agent flows. Summarize changes and preserved behavior in item.intent and report any verification still pending after activation.";

export function checkDeliveryPlan(bytes: Uint8Array) {
  let plan: string;
  try { plan = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`); }
  if (!plan.trim()) return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`);
}
