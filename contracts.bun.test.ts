import { expect, test } from "bun:test";
import fc from "fast-check";
import { parseStage, relative, structuredInput } from "./contracts";

const requestKey = fc.stringMatching(/^[a-z0-9-]{1,64}$/);
const name = requestKey.map(suffix => `a-${suffix.slice(0, 39)}`);
const hash = fc.stringMatching(/^[a-f0-9]{64}$/);
const id = requestKey;
const dir = fc.oneof(name.map(value => `sources/${value}`), name.map(value => `packages/${value}/source`));
const json = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

test("provenance selectors survive JSON and reject mixed forms", () => {
  const provenance = fc.oneof(fc.record({ kind: fc.constant("local"), label: requestKey }),
    fc.record({ kind: fc.constant("kernel-source"), moduleId: id, hash, materialDigest: hash }));
  const stage = fc.record({ name, from: dir, to: name.map(value => `packages/${value}`), provenance });
  fc.assert(fc.property(stage, draft => {
    expect(parseStage(json(draft))).toEqual(draft);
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
