import { expect, test } from "bun:test";
import fc from "fast-check";
import { parsePrepare, parseReceipt, parseStage, parseSubmit, relative, structuredInput } from "./contracts";

const requestKey = fc.stringMatching(/^[a-z0-9-]{1,64}$/);
const name = requestKey.map(suffix => `a-${suffix.slice(0, 39)}`);
const hash = fc.stringMatching(/^[a-f0-9]{64}$/);
const id = requestKey;
const intent = fc.record({ changes: fc.array(requestKey, { minLength: 1, maxLength: 20 }), preserves: fc.array(requestKey, { maxLength: 20 }) });
const dir = fc.oneof(name.map(value => `sources/${value}`), name.map(value => `packages/${value}/source`));
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

test("prepare and submit contracts preserve exact baselines, intents and optional digests through JSON", () => {
  const baseline = fc.oneof(fc.constant({ moduleId: null, expectedActiveHash: null }),
    fc.record({ moduleId: id, expectedActiveHash: fc.option(hash) }));
  const prepare = fc.record({ requestKey, submitter: fc.record({ moduleId: id, hash }),
    target: fc.tuple(name, baseline).map(([name, baseline]) => ({ name, ...baseline })), goal: requestKey, intent });
  const submit = fc.record({ admissionId: id, requestKey, item: fc.record({ name, dir, intent, materialDigest: hash },
    { requiredKeys: ["name", "dir", "intent"] }) });
  fc.assert(fc.property(prepare, submit, (draft, submission) => {
    expect(parsePrepare(json(draft))).toEqual(draft);
    expect(parseSubmit(json(submission))).toEqual(submission);
    expect(() => parsePrepare(json({ ...draft, target: { ...draft.target, moduleId: null, expectedActiveHash: draft.submitter.hash } })))
      .toThrow(expect.objectContaining({ code: "invalid" }));
    expect(() => parseSubmit(json({ ...submission, item: { ...submission.item, materialDigest: `${draft.submitter.hash}0` } })))
      .toThrow(expect.objectContaining({ code: "invalid" }));
  }));
});

test("receipt and provenance selectors survive JSON and reject mixed forms", () => {
  const receipt = fc.oneof(fc.record({ receiptId: id }), fc.record({ requestKey }), fc.record({ admissionId: id, requestKey }));
  const provenance = fc.oneof(fc.record({ kind: fc.constant("local"), label: requestKey }),
    fc.record({ kind: fc.constant("kernel-source"), moduleId: id, hash, materialDigest: hash }));
  const stage = fc.record({ name, from: dir, to: name.map(value => `packages/${value}`), provenance });
  fc.assert(fc.property(receipt, stage, id, (selector, draft, otherId) => {
    expect(parseReceipt(json(selector))).toEqual(selector);
    expect(parseStage(json(draft))).toEqual(draft);
    const mixedSelector = "receiptId" in selector ? { ...selector, requestKey: otherId } : { ...selector, receiptId: otherId };
    expect(() => parseReceipt(json(mixedSelector))).toThrow(expect.objectContaining({ code: "invalid" }));
    expect(() => parseStage(json({ ...draft, provenance: { ...draft.provenance, kind: "unknown" } })))
      .toThrow(expect.objectContaining({ code: "invalid" }));
  }));
});

test("relative paths preserve legal segments and refuse injected invalid segments", () => {
  const segment = fc.oneof(requestKey, fc.constantFrom(".cargo", "spaced file.ts", "目录", "🔒"));
  const segments = fc.array(segment, { minLength: 1, maxLength: 5 });
  const invalid = fc.constantFrom("", ".", "..", ".git", "drive:", "back\\slash", "nul\0", "tab\t", "line\n", "del\x7f");
  fc.assert(fc.property(segments, invalid, (parts, badSegment) => {
    const path = parts.join("/");
    expect(relative(path)).toBe(path);
    expect(() => relative(`${path}/${badSegment}/file`)).toThrow(expect.objectContaining({ code: "invalid" }));
  }));
});

test("structured input uses the exact UTF-8 JSON byte budget and submit intent normalizes omitted preserves", () => {
  const input = { description: "中文🔒" };
  const bytes = Buffer.byteLength(JSON.stringify(input));
  expect(structuredInput({ input }, bytes)).toBe(input);
  expect(() => structuredInput({ input }, bytes - 1)).toThrow("Input exceeds its byte budget");
  expect(parseSubmit({ admissionId: "admit", requestKey: "submit", item: { name: "sample", dir: "sources/work", intent: { changes: ["  Save item\r\n"] } } }).item.intent)
    .toEqual({ changes: ["Save item"], preserves: [] });
});
