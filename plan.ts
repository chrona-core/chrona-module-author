import { fail } from "./contracts";

export const PLAN_FILE = "PLAN.md";
export const planStep = "Start from the user's latest request and corrections, not the sample. Map each required action to an example input and observable result. Note explicit exclusions and what must stay unchanged. Ask only if an unresolved choice materially changes the outcome, data or external effects. Otherwise proceed. A short PLAN.md is optional.";
export const reviewStep = "Before submitting, compare actual results with those examples. Test the main flow and a relevant edge case; assert returned values or saved state, not just absence of errors. Check exclusions and preserve prior data on upgrades. Fix discrepancies. Report what passed and what still needs activation or user verification.";

export function checkDeliveryPlan(bytes: Uint8Array) {
  let plan: string;
  try { plan = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`); }
  if (!plan.trim()) return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`);
}
