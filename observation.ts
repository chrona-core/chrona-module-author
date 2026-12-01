import { fail, object, text } from "./contracts";

export const OBSERVATION_DECLARATIONS = "observation-declarations.json";
export const OBSERVATION_INVENTORY = "observation-points.json";

export const observationReviewStep = `After initial functional acceptance, review whether another application needs to verify the outcome of the changed user flows. First reuse a suitable read-only tool. If there is a gap, implement and test a narrow status tool with an explicit caller boundary and a response that distinguishes success, failure and unknown. Return only the data needed to verify the outcome. Record the tool and actual verification result in the delivery notes, or explain briefly why no cross-application check is needed. Review reporting for the user flows changed by this task. Implement and test points with a concrete user impact and a verifiable trigger. Keep reporting independent of the user flow and limit payloads to the structured fields. In ${OBSERVATION_DECLARATIONS}, set schema to 1 and list points with id, operation, trigger, source, symbol, fields, windowMs and maxCount. If no point fits, write {"schema":1,"points":[],"rationale":"Briefly explain which flows you reviewed and why no point fits."}. Select the declaration as source when submitting or staging. Author generates the version inventory from it.`;

// These fields are the shared structured report envelope accepted by Mind.
const requiredFields = ["pointId", "eventId", "count", "firstAt"];
const reportFields = new Set([...requiredFields, "lastAt"]);
const integerBetween = (value: unknown, min: number, max: number) => typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

export function buildObservationInventory(bytes: Buffer, sources: ReadonlySet<string>, requireRationale = false): Buffer {
  let value: unknown;
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); }
  catch (error) {
    console.error(JSON.stringify({ component: "author", event: "observation_declarations_invalid", reason: error instanceof SyntaxError ? "invalid_json" : "invalid_utf8" }));
    return fail(`${OBSERVATION_DECLARATIONS} must be UTF-8 JSON.`);
  }
  const { rationale, ...inventory } = object(value, ["schema", "points", "rationale"], ["schema", "points"]);
  if (inventory.schema !== 1 || !Array.isArray(inventory.points) || inventory.points.length > 32) {
    return fail("Observation declarations require schema 1 and up to 32 points.");
  }
  if (inventory.points.length === 0 && (requireRationale || rationale !== undefined)) {
    if (typeof rationale !== "string" || !rationale.trim() || rationale.length > 500) {
      return fail("An empty observation review requires a brief rationale covering the user flows reviewed.");
    }
    text(rationale, 500);
  } else if (rationale !== undefined) {
    return fail("Use rationale only when the observation review found no suitable point.");
  }
  const ids = new Set<string>();
  for (const declaration of inventory.points) {
    const point = object(declaration, ["id", "source", "symbol", "operation", "trigger", "fields", "windowMs", "maxCount"]);
    if (typeof point.id !== "string" || !/^[a-z][a-z0-9_.-]{1,79}$/.test(point.id) || ids.has(point.id)) {
      return fail("Each observation point requires a unique ID.");
    }
    ids.add(point.id);
    if (typeof point.source !== "string" || point.source.length > 256 || !sources.has(point.source)
      || typeof point.symbol !== "string" || !/^[\w$]+$/.test(point.symbol)) {
      return fail("Each observation point requires a selected source file and symbol.");
    }
    text(point.operation, 200);
    text(point.trigger, 300);
    const fields = point.fields;
    if (!Array.isArray(fields) || new Set(fields).size !== fields.length || !requiredFields.every(field => fields.includes(field))
      || fields.some(field => !reportFields.has(field))) {
      return fail("Observation fields must include pointId, eventId, count and firstAt once each. Include lastAt for summaries.");
    }
    if (!integerBetween(point.windowMs, 1000, 86_400_000) || !integerBetween(point.maxCount, 1, 10_000)) {
      return fail("Observation windowMs must be 1000–86400000 and maxCount must be 1–10000, both integers.");
    }
  }
  return Buffer.from(`${JSON.stringify(inventory, null, 2)}\n`);
}
