import { fail } from "./contracts";

export const PLAN_FILE = "PLAN.md";

export function checkDeliveryPlan(bytes: Uint8Array) {
  let plan: string;
  try { plan = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`); }
  if (!plan.trim()) return fail(`${PLAN_FILE} must be non-empty UTF-8 text.`);
}
