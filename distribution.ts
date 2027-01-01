import { AuthorError, fail, name, relative, type Stage } from "./contracts";
import { type MaterialFile, type SourceFiles } from "./files";
import { digest, validateMaterial, materialSummary } from "./material";
import { checkMaterial } from "./validate";

/** Pure material preparation for later CLI reuse. Metadata is a local claim, never admission evidence. */
export function packageMaterial(expectedName: string, material: MaterialFile[], provenance: Stage["provenance"]) {
  name(expectedName);
  const { bytes, record } = validateMaterial(material);
  const files = material.map(file => ({ path: relative(file.path), bytes: Buffer.from(file.bytes), executable: Boolean(file.executable) })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  const { checks } = checkMaterial(files, expectedName);
  const failures = checks.filter(check => !check.ok);
  if (failures.length) return fail(failures.map(check => `${check.name}: ${check.detail}`).join("\n"));
  if (!record) return fail("Import explicit source/artifact selections with chrona-material.json before staging.");
  const index = files.map(file => ({ path: file.path, bytes: file.bytes.length, sha256: digest(file.bytes), executable: file.executable }));
  const materialDigest = materialSummary(files).materialDigest;
  const metadata = { schema: 1, name: expectedName, provenanceAuthority: "caller-declared", provenance, materialDigest, bytes, files: index };
  const metadataText = `${JSON.stringify(metadata, null, 2)}\n`;
  return { files, metadata, metadataText, checks };
}
export async function stagePackage(files: SourceFiles, issuer: { moduleId: string; hash: string }, input: Stage, expectedDigest?: string, project?: MaterialFile[], check?: (input: import('./submission').Submission) => Promise<void>) {
  const material = packageMaterial(input.name, await files.snapshot(input.from), input.provenance);
  if (expectedDigest !== undefined && material.metadata.materialDigest !== expectedDigest) throw new AuthorError("conflict", "Imported material changed before staging.");
  const projectDigest = project && materialSummary(project).materialDigest;
  const metadata = project ? JSON.stringify({ ...material.metadata, projectDigest }) : material.metadataText;
  await check?.({operation:'stage', name:input.name, files:material.files, materialDigest:material.metadata.materialDigest, project, projectDigest});
  await files.stage(input.to, material.files, metadata, issuer, project);
  return { name: input.name, dir: `${input.to}/source`, metadata: `${input.to}/provenance.json`, files: material.files.length, bytes: material.metadata.bytes, materialDigest: material.metadata.materialDigest, checks: material.checks };
}
