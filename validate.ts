import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { dirname, join, relative as relativePath, sep } from "node:path";
import { AuthorError, name as moduleName, slug, relative, materialDir, type Validate } from "./contracts";
import type { MaterialFile, SourceFiles } from "./files";
import { digest, MATERIAL_RECORD, materialSummary, parseMaterialRecord, validateMaterial } from "./material";
import { buildObservationInventory, OBSERVATION_DECLARATIONS, OBSERVATION_INVENTORY } from "./observation";
import { defaultRuntimeImports, workspaceCompilerOptions, writeWorkspaceShims } from "./workspace-sdk";

export type Check = { name: string; ok: boolean; detail?: string; guidance?: string };
export function explainValidation(name: string, detail: string): string {
  if (name === "module.json") {
    if (detail.includes("Protobuf")) {
      return "Rebuild the module from proto/ with the matching Chrona SDK. Check the generated method names, descriptor, schemas and digest together.";
    }
  }
  if (name === "typecheck" && /TS2558: Expected 0 type arguments/.test(detail)) {
    return "Remove explicit type arguments from the calls flagged by TS2558. Check the workspace SDK declarations for their signatures, then run validate again.";
  }
  const rules: Array<[string, string]> = [
    ["Missing module.json", "Select the generated module.json as source from the built package. For module.config.ts run chrona package prepare and chrona package build first; do not hand-write the manifest."],
    ["Top-level scopes", 'Declare routed targets in uses and set admin: true only for required kernel governance. Keep OAuth scopes in the credential declaration.'],
    ["uses must", 'List each target once using "<module>.<tool>", "<module>.*" or "*".'],
    ["Module entry must be a file", "Set entry to an existing source file inside the material."],
    ["String entry must be", "Use a root .ts, .py or .sh entry, or declare an object entry with a runtime."],
    ["Package manifest name does not match", "Check the target name against module.config.ts and rebuild if the declaration changed."],
    ["data.migrate", "Include the root data.migrate script and its dependencies. Test it on a copy of the previous data."],
    ["Missing tests", "Declare a root script in build.tests and rebuild. Use runTests:false only if you ran the application checks separately."],
    ["package.json requires bun.lock", "Include bun.lock with package.json before importing the material."],
    ["pyproject.toml requires uv.lock", "Include uv.lock with pyproject.toml before importing the material."],
    ["Tool", "Give each tool a unique name and bind a generated unary method. Define request and response fields in proto/."],
    ["tests must name", "Check build.tests and include each declared root .ts, .py or .sh script in the package."],
    ["tests failed", "Read tests.output, fix the reported application error, then run validate again."],
    ["TypeScript", "Fix the reported TypeScript type or contract mismatch in the module source, then run validate again."],
    ["Build and include dist/page.js", "Build with chrona package build and the matching --web-sdk, then select dist/page.js in artifacts from the output directory."],
  ];
  return rules.find(([prefix]) => detail.startsWith(prefix))?.[1] ?? `Inspect the ${name} check, correct the material named in the error, then run validate again.`;
}
type Tests = { ran: boolean; ok?: boolean; exitCode?: number; output: string; reason?: string;
  outputBytes?: number; outputTruncated?: boolean; reportId?: string; reportError?: string; failedStep?: string };
type Reports = { files: SourceFiles; owner: string };
export type TypeScriptDiagnostic = {
  file?: string; line?: number; column?: number; code: number; message: string; messageTruncated?: true;
};
type Typecheck = { check: Check; diagnostics: TypeScriptDiagnostic[] };

function diagnosticPage(diagnostics: TypeScriptDiagnostic[], offset: number) {
  const items: TypeScriptDiagnostic[] = [];
  let bytes = 0;
  // Keep each page below the provider's text limit even when messages contain escapes.
  for (const entry of diagnostics.slice(offset, offset + 8)) {
    const diagnostic = entry.message.length > 1024
      ? { ...entry, message: entry.message.slice(0, 1024).replace(/[\uD800-\uDBFF]$/, ""), messageTruncated: true as const } : entry;
    bytes += Buffer.byteLength(JSON.stringify(diagnostic)) + 1;
    if (items.length && bytes > 12 * 1024) break;
    items.push(diagnostic);
  }
  const next = offset + items.length;
  return { total: diagnostics.length, shown: items.length, omitted: diagnostics.length - items.length,
    offset, nextOffset: next < diagnostics.length ? next : undefined, items };
}

type ValidationResult<Digest extends string | undefined = string> = {
  ok: boolean; path: string; materialDigest: Digest; checks: Check[]; tests: Tests;
  diagnostics: ReturnType<typeof diagnosticPage> & { reportId?: string; reportError?: string };
};
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const message = (error: unknown) => error instanceof AggregateError ? `${error.message}: ${error.errors.map(item => String(item)).join('; ')}` : error instanceof Error ? error.message : String(error);
const script = /^[A-Za-z0-9_-]+\.(ts|py|sh)$/;
function validUse(target: unknown): boolean {
  if (typeof target !== "string") return false;
  if (target === "*") return true;
  const [module, tool, extra] = target.split(".");
  return extra === undefined && slug.test(module) && tool !== undefined && (tool === "*" || slug.test(tool));
}
const suite = /(?:^|\/)[^/]+(?:\.test|_test|\.spec|_spec)\.[jt]sx?$/;
const skipped = (reason: string): Tests => ({ ran: false, output: "", reason });

const pageImports = new Set([...Object.keys(defaultRuntimeImports), "react/jsx-dev-runtime"]);
const inlineReactPattern = /__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE|reconcilerVersion/;

const pageArtifacts = [
  ["dist/page.js", "dist/page.css"],
  ["dist/ui.js", "dist/ui.css"],
  ["dist/workspace.js", "dist/workspace.css"],
  ["page-bundle.js", null],
] as const;
const vendorJavascriptPath = /^dist\/vendor-(?:0|[1-9]\d*)\.js$/;
export const hasPageDependencies = (material: MaterialFile[]) => material.some(file => file.path === 'dist/page.vendor.css' || vendorJavascriptPath.test(file.path));
function preflightProtobuf(manifest: Record<string, unknown>, material: MaterialFile[]) {
  const ref = manifest.protobuf;
  if (!isObject(ref) || !isObject(ref.methods) || typeof ref.id !== "string" || ref.id.includes("/") ||
      Object.keys(ref).some(key => !["id", "sha256", "methods", "formatVersion"].includes(key))) {
    throw new Error("Expected a compact Protobuf reference and method map.");
  }
  const prefix = `contracts/protobuf/${relative(ref.id)}/`;
  const { record } = validateMaterial(material);
  if (!record) throw new Error(`Missing ${MATERIAL_RECORD}.`);
  const artifacts = new Set(record.artifacts.map(item => item.path));
  const files = new Map<string, Uint8Array>();
  for (const file of material) {
    if (!file.path.startsWith("contracts/protobuf/")) continue;
    const name = file.path.slice(prefix.length);
    if (!file.path.startsWith(prefix) || !artifacts.has(file.path) ||
        (name !== "descriptor.bin" && !/^schema\/[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*\.jsonschema\.strict\.bundle\.json$/.test(name))) {
      throw new Error(`Unexpected Protobuf material ${file.path}.`);
    }
    files.set(file.path, file.bytes);
  }
  if (!files.has(prefix + "descriptor.bin")) throw new Error(`Missing ${prefix}descriptor.bin.`);
  const { parseModuleManifest } = require("chrona/protobuf");
  const packageFiles = {
    id: ref.id,
    entries: () => [...files.keys()],
    read: (path: string) => {
      const bytes = files.get(path);
      if (!bytes) throw Error(`Missing Protobuf material entry: ${path}`);
      return new Uint8Array(bytes);
    },
  };
  const { contracts } = parseModuleManifest(manifest, packageFiles);
  if (!contracts) throw new Error("Missing contracts.");
  for (const method of Object.values(ref.methods)) contracts.method(method);
  return ref.methods;
}

/** Verify the captured release before publishing it, without running user code. */
export function verifyBindings(material: MaterialFile[]) {
  const file = material.find(f => f.path === "module.json");
  try {
    if (!file) throw Error("Missing module.json");
    const manifest = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(file.bytes));
    if (!isObject(manifest)) throw Error("Invalid manifest");
    const name = moduleName(manifest.name);
    verifyMethods(manifest, material);
    return { name };
  } catch (error) {
    throw new AuthorError("invalid", `Cannot verify module bindings: ${message(error)}`);
  }
}

function verifyMethods(manifest: Record<string, unknown>, material: MaterialFile[]) {
  const tools = manifest.tools ?? [];
  if (!Array.isArray(tools)) throw Error("Expected tools array");
  if (manifest.manifestVersion === 1 && !tools.length && !("protobuf" in manifest) &&
      !material.some(f => f.path.startsWith("contracts/protobuf/"))) return;
  if (manifest.manifestVersion !== 2) throw Error("Public tools require manifest v2 Protobuf methods");
  const methods = preflightProtobuf(manifest, material);
  if (Object.keys(methods).length !== tools.length || tools.some(tool => !isObject(tool) || typeof tool.name !== "string" ||
      typeof tool.method !== "string" || !Object.hasOwn(methods, tool.name) || methods[tool.name] !== tool.method ||
      "parameters" in tool || "input" in tool || "output" in tool)) throw Error("Expected only matching Protobuf methods");
}

export function checkMaterial(
  material: MaterialFile[],
  expectedName?: string,
  allowedRuntimeImports: ReadonlySet<string> = pageImports,
) {
  const checks: Check[] = [], indexed = new Map(material.map(file => [file.path, file]));
  let tsEntry: string | undefined;
  const check = (name: string, action: () => void) => {
    try { action(); checks.push({ name, ok: true }); }
    catch (error) { const detail = message(error); checks.push({ name, ok: false, detail, guidance: explainValidation(name, detail) }); }
  };
  function json(file: string): Record<string, unknown> {
    const item = indexed.get(file);
    if (!item) throw new Error(`Missing ${file}.`);
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(item.bytes));
    if (!isObject(value)) throw new Error(`${file} must be a JSON object.`);
    return value;
  }
  // Without either file, this version declares zero observation points.
  if (indexed.has(OBSERVATION_DECLARATIONS) || indexed.has(OBSERVATION_INVENTORY)) check("observation-points", () => {
    const declaration = indexed.get(OBSERVATION_DECLARATIONS);
    const recordFile = indexed.get(MATERIAL_RECORD);
    if (!declaration || !recordFile) throw new Error(`Include ${OBSERVATION_DECLARATIONS} and ${MATERIAL_RECORD}.`);
    const record = parseMaterialRecord(recordFile.bytes);
    const artifact = record.artifacts.find(item => item.path === OBSERVATION_INVENTORY);
    if (!record.source.includes(OBSERVATION_DECLARATIONS) || !artifact) {
      throw new Error("Include the declaration as source and the generated observation inventory as an artifact.");
    }
    const sources = new Set(record.source.filter(path => indexed.has(path)));
    const expected = buildObservationInventory(declaration.bytes, sources);
    if (!indexed.get(OBSERVATION_INVENTORY)?.bytes.equals(expected)) throw new Error(`Rebuild ${OBSERVATION_INVENTORY} from the declarations.`);
    if (artifact.sha256 !== digest(expected)) throw new Error(`Update the SHA-256 of ${OBSERVATION_INVENTORY} in ${MATERIAL_RECORD}.`);
  });
  let manifest: Record<string, unknown> | undefined;
  let declaredTests: string[] = [];
  check("module.json", () => {
    manifest = json("module.json");
    moduleName(manifest.name);
    if (manifest.description !== undefined && (typeof manifest.description !== "string" || !manifest.description.length)) throw new Error("Module description must be a non-empty string.");
    if (expectedName !== undefined && manifest.name !== expectedName) throw new Error("Package manifest name does not match the selected target.");
    if ("run" in manifest || "pages" in manifest) throw new Error("Use entry instead of run; register pages through web.page-set in the register handler.");
    if ("scopes" in manifest) throw new Error("Top-level scopes is obsolete.");
    if (manifest.admin !== undefined && typeof manifest.admin !== "boolean") throw new Error("admin must be a boolean.");
    const { uses } = manifest;
    if (uses !== undefined && (!Array.isArray(uses) ||
      uses.some(target => !validUse(target)) || new Set(uses).size !== uses.length)) {
      throw new Error("uses must be an array of unique routed targets.");
    }
    if (isObject(manifest.data) && manifest.data.migrate !== undefined) {
      const migration = manifest.data.migrate;
      if (typeof migration !== "string" || !script.test(migration) || !indexed.has(migration)) {
        throw new Error("data.migrate must name an existing root .ts/.py/.sh script in the selected material.");
      }
      if (migration.endsWith(".ts")) tsEntry = migration;
    }
    const declared = manifest.entry;
    const entry = relative(isObject(declared) ? declared.path : declared);
    const file = indexed.get(entry);
    if (!file) throw new Error("Module entry must be a file inside the workspace.");
    if (typeof declared === "string") {
      if (!script.test(declared)) throw new Error("String entry must be a root .ts/.py/.sh script; use {path,runtime?,args?} for other entries.");
      if (declared.endsWith(".ts")) tsEntry = declared;
    } else if (isObject(declared)) {
      if (Object.keys(declared).some(key => !["path", "args", "runtime"].includes(key)) || /\p{Cc}/u.test(entry) || entry.split("/").some(part => part.toLowerCase() === ".git")) throw new Error("Invalid entry object.");
      if (declared.args !== undefined && (!Array.isArray(declared.args) || declared.args.some(arg => typeof arg !== "string" || arg.includes("\0")))) throw new Error("Entry args must be an array of literal strings without NUL.");
      if (declared.runtime !== undefined && (typeof declared.runtime !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._+-]*$/.test(declared.runtime))) throw new Error("Invalid entry runtime. Use a program name without paths, spaces or arguments.");
      if (declared.runtime && /\.tsx?$/.test(entry)) tsEntry = entry;
      if (declared.runtime === undefined && !file.executable) throw new Error("Native entry must be executable; import it as an executable artifact or declare a runtime.");
    }
    if (manifest.effects !== undefined && (!Array.isArray(manifest.effects) || manifest.effects.some(effect => effect !== "network") || new Set(manifest.effects).size !== manifest.effects.length)) {
      throw new Error("effects must be an array of unique supported effects (network), or [].");
    }
    const tools = manifest.tools === undefined ? [] : manifest.tools;
    if (!Array.isArray(tools)) throw new Error("tools must be an array.");
    if (!tools.length && !manifest.keepAlive && !manifest.activated && !manifest.register) throw new Error("A module needs a tool or lifecycle handler.");
    // Verify the complete release before interpreting any method, including for offline staging.
    verifyMethods(manifest, material);
    const seen = new Set<string>();
    for (const tool of tools) {
      if (!isObject(tool) || typeof tool.name !== "string" || !slug.test(tool.name) || seen.has(tool.name)) throw new Error("Tools require unique valid names.");
      seen.add(tool.name);
      if (typeof tool.description !== "string" || !tool.description.length) {
        throw new Error(`Tool ${tool.name} needs a non-empty description.`);
      }
      if (tool.agentCallable !== undefined && typeof tool.agentCallable !== "boolean") throw new Error(`agentCallable for ${tool.name} must be a boolean.`);
      if (tool.visibility !== undefined && (!Array.isArray(tool.visibility) || !tool.visibility.length || new Set(tool.visibility).size !== tool.visibility.length || tool.visibility.some(value => !["owner", "modules", "kernel"].includes(value)))) throw new Error(`Tool ${tool.name} has invalid visibility.`);
    }
    if (manifest.tests !== undefined) {
      if (!Array.isArray(manifest.tests) || manifest.tests.some(test => typeof test !== "string" || !script.test(test) || !indexed.has(test))) throw new Error("tests must name existing root .ts/.py/.sh scripts.");
      declaredTests = manifest.tests as string[];
    }
  });
  const vendorJavascript = material.filter(file => vendorJavascriptPath.test(file.path));
  const pages = pageArtifacts.filter(([javascript, css]) => indexed.has(javascript) || (css && indexed.has(css)));
  const vendor = indexed.get("dist/page.vendor.css");
  if (vendorJavascript.length || pages.length || vendor) check("page-artifacts", () => {
    if ((vendorJavascript.length || vendor) && !indexed.has("dist/page.js")) throw new Error("Build and include dist/page.js when registering a Web page.");
    const pageSources = pages.map(([path, cssPath]) => {
      const file = indexed.get(path);
      if (!file) throw new Error(`Build and include ${path} when registering a Web page.`);
      const javascript = file.bytes.toString("utf8");
      if (path !== "page-bundle.js") return { javascript, css: cssPath ? indexed.get(cssPath)?.bytes.toString("utf8") ?? "" : "" };
      // Files and Remind store their browser sources as two literal exports for the Bun entry.
      const literals = /^export const javascript = (.*?);\nexport const css = (.*?);\n$/s.exec(javascript);
      if (!literals) throw new Error("Build page-bundle.js with literal javascript and css exports.");
      const page: unknown = JSON.parse(literals[1]!);
      const css: unknown = JSON.parse(literals[2]!);
      if (typeof page !== "string" || typeof css !== "string") throw new Error("Build page-bundle.js with literal javascript and css exports.");
      return { javascript: page, css };
    });
    if (vendor) {
      if (/@(?:import|scope)\b/i.test(vendor.bytes.toString("utf8"))) throw new Error("Bundle vendor CSS before Web applies its scope.");
      if (!indexed.has("package.json") || !indexed.has("bun.lock")) throw new Error("Vendor CSS requires package.json and bun.lock.");
      const pkg = json("package.json");
      const styles = pkg.chronaPageVendorStyles;
      if (!Array.isArray(styles) || !styles.length || styles.some(specifier => {
        if (typeof specifier !== "string" || !/^(?:@[\w.-]+\/)?[\w-][\w.-]*\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.css$/.test(specifier)) return true;
        const name = specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
        return ![pkg.dependencies, pkg.devDependencies].some(dependencies => isObject(dependencies) && Object.hasOwn(dependencies, name));
      })) throw new Error("Declare vendor stylesheet exports from direct dependencies in package.json chronaPageVendorStyles.");
    }
    if (vendorJavascript.length) {
      if (!indexed.has("package.json") || !indexed.has("bun.lock")) throw new Error("Vendor JavaScript requires package.json and bun.lock.");
      const imports = json("package.json").chronaPageVendorJavascript;
      if (!isObject(imports) || !Object.keys(imports).length) throw new Error("Declare dependency exports in package.json chronaPageVendorJavascript.");
    }
    const allowedImports = new Set([...allowedRuntimeImports, ...vendorJavascript.map(file => `./${file.path.slice('dist/'.length)}`)]);
    const transpiler = new Bun.Transpiler({ loader: "js" });
    const checkJavascript = (javascript: string, page: boolean) => {
      if (inlineReactPattern.test(javascript)) throw new Error("Page must not inline React or ReactDOM; use the shared Web runtime.");
      const source = transpiler.scan(javascript);
      if ((page && !source.exports.includes("default")) || source.imports.some(item => !allowedImports.has(item.path))) {
        throw new Error("Build a default React page against the shared Web import map and its declared dependency files.");
      }
    };
    for (const { javascript, css } of pageSources) {
      if (Buffer.byteLength(javascript) > 256 * 1024) throw new Error("Page JavaScript exceeds the Web 256 KiB limit.");
      checkJavascript(javascript, true);
      if (Buffer.byteLength(css) > 64 * 1024) throw new Error("Custom page CSS exceeds 64 KiB; compose @chrona/web-ui slot components instead.");
      // Keep real at-rules out of scoped CSS, not examples in comments or quoted content.
      const rules = css.replace(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g, " ");
      if (/@(?:import|scope)\b/i.test(rules)) throw new Error("Bundle page CSS before Web applies its scope.");
    }
    for (const { bytes } of vendorJavascript) checkJavascript(bytes.toString("utf8"), false);
  });
  check("dependencies", () => {
    if (indexed.has("package.json")) {
      const pkg = json("package.json");
      for (const key of ["dependencies", "devDependencies"]) if (pkg[key] !== undefined && !isObject(pkg[key])) throw new Error(`${key} must be an object.`);
      if (!indexed.has("bun.lock")) throw new Error("package.json requires bun.lock in the workspace (including empty packages).");
    }
    if (indexed.has("pyproject.toml") && !indexed.has("uv.lock")) throw new Error("pyproject.toml requires uv.lock in the workspace.");
  });
  return { checks, declaredTests, tsEntry, manifest };
}

async function typecheckSnapshot(
  workspace: string, material: MaterialFile[], tsEntry: string, migration: unknown,
  hasNodeModules: boolean, shims: { hasChrona: boolean; hasWebUi: boolean },
): Promise<Typecheck> {
  let tsModule: typeof import("typescript");
  try {
    const loaded = await import("typescript");
    tsModule = ((loaded as unknown as { default?: typeof import("typescript") }).default ?? loaded);
  } catch (error) {
    console.error(JSON.stringify({ component: "author", event: "compiler_unavailable", error: message(error) }));
    return { check: { name: "typecheck", ok: false, detail: "TypeScript compiler unavailable; type checking is incomplete.", guidance: "Restore the Author TypeScript compiler before validating again." }, diagnostics: [] };
  }
  const roots = [
    join(workspace, tsEntry),
    ...(typeof migration === "string" && migration !== tsEntry && migration.endsWith(".ts") ? [join(workspace, migration)] : []),
    ...material
      .filter(file => file.path.startsWith("src/") && (file.path.endsWith(".ts") || file.path.endsWith(".tsx")) && !suite.test(file.path))
      .map(file => join(workspace, file.path)),
    join(workspace, ".chrona/globals.d.ts"),
  ];
  const { options, errors } = tsModule.parseJsonConfigFileContent({
    compilerOptions: { ...workspaceCompilerOptions(shims), noErrorTruncation: true, noUncheckedSideEffectImports: true }, files: roots,
  }, tsModule.sys, workspace);
  if (errors.length) throw new Error(tsModule.flattenDiagnosticMessageText(errors[0]!.messageText, " "));
  const host = tsModule.createCompilerHost(options);
  // The bundled compiler's build directory does not exist in the installed package.
  if (await Bun.file(join(import.meta.dir, "lib.esnext.d.ts")).exists()) host.getDefaultLibLocation = () => import.meta.dir;
  // A parent checkout's node_modules must not satisfy an undeclared snapshot import.
  const { fileExists, directoryExists } = host;
  const inside = (path: string) => path === workspace || path.startsWith(workspace + sep);
  host.fileExists = path => inside(path) && fileExists(path);
  if (directoryExists) host.directoryExists = path => inside(path) && directoryExists(path);
  const program = tsModule.createProgram(roots, options, host);
  const checker = program.getTypeChecker();
  const own = (file: import("typescript").SourceFile) =>
    file.fileName.startsWith(workspace + sep)
    && !file.fileName.includes(`${sep}node_modules${sep}`)
    && !file.fileName.includes(`${sep}.chrona${sep}`);
  const diagnostics: TypeScriptDiagnostic[] = [];
  function addDiagnostic(code: number, text: string, file?: import("typescript").SourceFile, start?: number) {
    const pos = file && start !== undefined ? file.getLineAndCharacterOfPosition(start) : undefined;
    const message = text.replaceAll(workspace + sep, "");
    diagnostics.push({ ...(file ? { file: relativePath(workspace, file.fileName) } : {}),
      ...(pos ? { line: pos.line + 1, column: pos.character + 1 } : {}), code, message });
  }
  for (const diagnostic of tsModule.getPreEmitDiagnostics(program)) {
    const flat = tsModule.flattenDiagnosticMessageText(diagnostic.messageText, " ");
    addDiagnostic(diagnostic.code, flat, diagnostic.file, diagnostic.start);
  }
  if (shims.hasChrona) {
    const callsFile = program.getSourceFile(join(workspace, ".chrona/chrona/calls.d.ts"));
    const contracts = new Set<string>();
    const declared = callsFile && checker.getSymbolAtLocation(callsFile)?.exports?.get(tsModule.escapeLeadingUnderscores("ChronaCalls"));
    for (const property of declared ? checker.getDeclaredTypeOfSymbol(declared).getProperties() : []) {
      const output = checker.getTypeOfSymbolAtLocation(property, callsFile!).getProperty("output");
      if (output && !(checker.getTypeOfSymbolAtLocation(output, callsFile!).flags & tsModule.TypeFlags.Unknown)) contracts.add(property.name);
    }
    const visit = (node: import("typescript").Node, file: import("typescript").SourceFile) => {
      if (tsModule.isCallExpression(node) && node.typeArguments?.length && tsModule.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === "call" && tsModule.isIdentifier(node.expression.expression) && node.expression.expression.text === "chrona") {
        const [target] = node.arguments;
        if (target && tsModule.isStringLiteralLike(target) && contracts.has(target.text)) {
          addDiagnostic(90001, `${target.text} has a declared contract; remove the explicit type argument.`, file, node.getStart(file));
        }
      }
      tsModule.forEachChild(node, child => visit(child, file));
    };
    for (const file of program.getSourceFiles()) if (own(file)) visit(file, file);
  }
  if (!diagnostics.length) return { check: { name: "typecheck", ok: true }, diagnostics };
  const missingTypes = diagnostics.some(item => item.code === 7016 || item.code === 2307 || item.code === 2688);
  const detail = missingTypes
    ? `TypeScript check incomplete: unresolved imports or missing declarations (${diagnostics.length} diagnostics).${hasNodeModules ? "" : " Dependencies were not installed."}`
    : `TypeScript errors (${diagnostics.length}). See diagnostics.items for TS codes and locations.`;
  const typeArguments = diagnostics.find(diagnostic => diagnostic.code === 2558);
  const guidance = missingTypes ? "Check import names and include locked dependencies and their types. See diagnostics.items."
    : explainValidation("typecheck", typeArguments ? `TS2558: ${typeArguments.message}` : detail);
  return { check: { name: "typecheck", ok: false, detail, guidance }, diagnostics };
}

async function runSnapshotChecks(
  material: MaterialFile[],
  options: { manifest: Record<string, unknown>; tsEntry?: string; commands: string[][]; runTests: boolean; installTypecheckDependencies?: boolean; call?: (target: string, args: Record<string, unknown>) => Promise<unknown> },
  save?: (bytes: Buffer) => string,
): Promise<{ typecheck?: Typecheck; tests: Tests }> {
  let output = Buffer.alloc(0), started = false, outputBytes = 0;
  let workspace: string | undefined, reportId: string | undefined, stepName: string | undefined;
  let writeFailed = false;
  // Keep a UTF-8 tail in memory. Spill the complete stream only when it exceeds the preview.
  const previewBytes = 8192;
  const append = (value: string) => {
    const bytes = Buffer.from(value);
    outputBytes += bytes.length;
    if (save && !writeFailed && outputBytes > previewBytes) {
      try { reportId = save(reportId ? bytes : Buffer.concat([output, bytes])); }
      catch { writeFailed = true; reportId = undefined; }
    }
    output = Buffer.concat([output, bytes]).subarray(-previewBytes);
  };
  const evidence = () => {
    let start = 0;
    while ((output[start] & 0xc0) === 0x80) start++;
    const outputTruncated = outputBytes > output.length;
    return { output: output.toString("utf8", start), outputBytes, outputTruncated,
      ...(reportId ? { reportId } : {}), ...(outputTruncated && !reportId ? { reportError: "Complete output could not be stored." } : {}) };
  };
  const skipTests = (reason: Parameters<typeof skipped>[0]) => ({ ...skipped(reason), ...evidence() });
  const vendorFailure = (cause: unknown): { tests: Tests } => {
    append(message(cause));
    return { tests: { ran: false, ok: false, ...evidence(), reason: "vendor_artifact_mismatch" } };
  };
  try {
    // Execute the checked bytes without letting test outputs rewrite source or staged provenance.
    workspace = await mkdtemp(join(tmpdir(), "author-tests-"));
    for (const file of material) {
      const target = join(workspace, file.path);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, file.bytes, { mode: file.executable ? 0o700 : 0o600 });
    }
    const { uses = [], admin = false, data: moduleData, storage } = options.manifest;
    const shims = await writeWorkspaceShims(workspace, { uses: uses as string[], admin: admin as boolean, call: options.call, writeProjectConfigs: false });
    const { CHRONA_SDK, CHRONA_SDK_LOADER, CHRONA_PROCESS_HELPER, ...host } = process.env;
    const env = Object.fromEntries(Object.entries(host).filter(([key]) => !key.startsWith("CHRONA_")));
    const data = await mkdtemp(join(workspace, ".test-data-"));
    env.CHRONA_DATA = data;
    env.CHRONA_RESOURCES = JSON.stringify(storage ?? {});
    env.CHRONA_CONTENT = join(data, "content");
    await mkdir(env.CHRONA_CONTENT);
    if (CHRONA_SDK && CHRONA_SDK_LOADER) Object.assign(env, { CHRONA_SDK, CHRONA_SDK_LOADER });
    if (CHRONA_PROCESS_HELPER) env.CHRONA_PROCESS_HELPER = CHRONA_PROCESS_HELPER;
    const hasPython = material.some(file => file.path === "pyproject.toml");
    const hasNode = material.some(file => file.path === "package.json");
    const vendor = material.find(file => file.path === 'dist/page.vendor.css');
    const vendorJavascript = material.filter(file => vendorJavascriptPath.test(file.path));
    const shouldPrepare = Boolean(vendor) || vendorJavascript.length > 0 || options.runTests && options.commands.length > 0;
    const installNode = hasNode && (shouldPrepare || Boolean(options.tsEntry && options.installTypecheckDependencies));
    const preparation: string[][] = [];
    if (installNode) preparation.push([process.execPath, "install", "--frozen-lockfile", "--ignore-scripts", "--no-progress", "--backend=copyfile"]);
    if (shouldPrepare && hasPython) preparation.push(["uv", "sync", "--frozen", "--no-install-project", "--no-python-downloads"]);

    const runStep = async (command: string[], preparing: boolean): Promise<{ ok: true } | { ok: false; result: Tests }> => {
      const [program, ...args] = command;
      stepName = preparing ? (program === process.execPath ? "bun install" : "uv sync") : args[1] === "test" ? "bun test" : args.at(-1)!;
      const deadlineMs = preparing ? 120_000 : 30_000;
      const preload = join(workspace!, ".chrona/preload.ts");
      const argv = !preparing && program === process.execPath
        ? [...args.slice(0, 2), "--preload", CHRONA_SDK && CHRONA_SDK_LOADER && !shims.hasWebUi ? CHRONA_SDK_LOADER : preload, ...args.slice(2)]
        : args;
      const executable = hasPython && program === "python3" ? join(workspace!, ".venv", "bin", "python") : program!;
      const child = spawn(executable, argv, { cwd: workspace, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
      started ||= !preparing && child.pid !== undefined;
      const state = { timedOut: false };
      const stop = () => {
        if (child.pid === undefined) return;
        try { process.kill(-child.pid, "SIGKILL"); }
        catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ESRCH") console.error(JSON.stringify({ component: "author", event: "test-stop-failed", error: message(error) }));
        }
      };
      const timer = setTimeout(() => {
        state.timedOut = true;
        stop();
        // Even a descendant that starts its own session cannot retain these pipes past the deadline.
        child.stdout.destroy(); child.stderr.destroy();
      }, deadlineMs);
      child.stdout.setEncoding("utf8").on("data", append);
      child.stderr.setEncoding("utf8").on("data", append);
      const exited = new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", (code: number | null) => resolve(code));
      });
      const drained = Promise.all([child.stdout, child.stderr].map(stream => new Promise<void>(resolve => stream.once("close", resolve))));
      try {
        const [exitCode] = await Promise.all([exited, drained]);
        if (state.timedOut || exitCode !== 0) {
          if (state.timedOut) append(`\n${preparing ? "Dependency installation" : "Snapshot test"} deadline exceeded (${deadlineMs / 1000}s).\n`);
          return { ok: false, result: {
            ran: started, ok: false, ...(exitCode === null ? {} : { exitCode }), ...evidence(), failedStep: stepName,
            reason: preparing ? (state.timedOut ? "dependency_install_timeout" : "dependency_install_failed") : state.timedOut ? "timeout" : "failed",
          } };
        }
        if (preparing && !reportId && !writeFailed) { output = Buffer.alloc(0); outputBytes = 0; }
        stepName = undefined;
        return { ok: true };
      } catch (error) {
        if (!preparing) throw error;
        append(message(error));
        return { ok: false, result: { ran: false, ok: false, ...evidence(), failedStep: stepName, reason: "dependency_install_failed" } };
      } finally { clearTimeout(timer); stop(); }
    };

    for (const command of preparation) {
      const step = await runStep(command, true);
      if (!step.ok) return { tests: step.result };
    }

    if (vendorJavascript.length) {
      try {
        if (!shims.hasWebUi) throw Error("A Web SDK with vendor JavaScript support is required");
        const sdk = await import(pathToFileURL(join(workspace, '.chrona/web-ui/build-page.js')).href);
        if (typeof sdk.buildChronaVendorJavascript !== 'function') throw Error("A Web SDK with vendor JavaScript support is required");
        const pkg = await Bun.file(join(workspace, 'package.json')).json();
        const rebuilt = await sdk.buildChronaVendorJavascript(workspace, pkg.chronaPageVendorJavascript) as Record<string, string>;
        if (Object.keys(rebuilt).length !== vendorJavascript.length) throw Error("Vendor JavaScript files differ from the locked dependency build");
        for (const file of vendorJavascript) {
          const name = file.path.slice('dist/'.length);
          if (!Object.hasOwn(rebuilt, name) || !file.bytes.equals(Buffer.from(rebuilt[name]!))) {
            throw Error(`Vendor JavaScript differs from the locked dependency build: ${file.path}`);
          }
        }
      } catch (cause) {
        return vendorFailure(cause);
      }
    }
    if (vendor) {
      try {
        const manifest = material.find(file => file.path === 'package.json')!;
        const styles = JSON.parse(manifest.bytes.toString('utf8')).chronaPageVendorStyles as string[];
        const chunks = await Promise.all(styles.map(async specifier => {
          const path = Bun.resolveSync(specifier, workspace!);
          if (!path.includes('/node_modules/') || !path.endsWith('.css')) throw Error('Invalid dependency stylesheet');
          const output = await Bun.build({ entrypoints: [path], target: 'browser', minify: true });
          if (!output.success || output.outputs.length !== 1 || output.outputs[0]?.loader !== 'css') throw Error('Invalid stylesheet build');
          return output.outputs[0].text();
        }));
        if (!vendor.bytes.equals(Buffer.from(chunks.join('\n').trim()))) throw Error('Vendor CSS differs from the locked dependency stylesheets');
      } catch (cause) {
        return vendorFailure(cause);
      }
    }
    const typecheck = options.tsEntry
      ? await typecheckSnapshot(workspace, material, options.tsEntry, isObject(moduleData) ? moduleData.migrate : undefined, installNode, shims)
      : undefined;
    if (typecheck && !typecheck.check.ok) {
      return {
        typecheck,
        tests: skipTests(options.runTests ? "checks_failed" : "not_requested"),
      };
    }

    if (!options.runTests) return { typecheck, tests: skipTests("not_requested") };
    if (!options.commands.length) return { typecheck, tests: skipTests("no_tests") };

    for (const command of options.commands) {
      const step = await runStep(command, false);
      if (!step.ok) return { typecheck, tests: step.result };
    }
    return { typecheck, tests: { ran: true, ok: true, exitCode: 0, ...evidence() } };
  } catch (error) {
    append(message(error));
    return { tests: { ran: started, ok: false, ...evidence(), failedStep: stepName, reason: "runner_error" } };
  } finally {
    if (workspace !== undefined) await rm(workspace, { recursive: true, force: true });
  }
}

export async function validateWorkspace(
  files: SourceFiles,
  input: Validate,
  options: { call?: (target: string, args: Record<string, unknown>) => Promise<unknown>; owner?: string; expectedMaterialDigest?: string } = {},
): Promise<ValidationResult<string | undefined>> {
  const path = materialDir(input.path);
  let material: MaterialFile[];
  try {
    material = await files.snapshot(path);
  } catch (error) {
    const detail = message(error);
    return { ok: false, path, materialDigest: undefined, checks: [{ name: "workspace", ok: false, detail, guidance: explainValidation("workspace", detail) }],
      tests: skipped("checks_failed"), diagnostics: diagnosticPage([], input.diagnosticOffset ?? 0) };
  }
  const validation = await validateSnapshot(material, { ...input, path }, { ...options, reports: { files, owner: options.owner ?? "owner" } });
  validation.checks.unshift({ name: "workspace", ok: true });
  return validation;
}

export async function validateSnapshot(
  material: MaterialFile[],
  { path, runTests: requested, diagnosticOffset = 0 }: Validate,
  options: { expectedName?: string; expectedMaterialDigest?: string; installTypecheckDependencies?: boolean; reports?: Reports; call?: (target: string, args: Record<string, unknown>) => Promise<unknown> } = {},
): Promise<ValidationResult> {
  const { materialDigest } = materialSummary(material);
  if (options.expectedMaterialDigest !== undefined && options.expectedMaterialDigest !== materialDigest) {
    throw new AuthorError("conflict", "Selected material changed during preparation.");
  }
  const { checks, declaredTests, tsEntry, manifest } = checkMaterial(material, options.expectedName);
  if (options.call && manifest && checks.every(check => check.ok)) {
    const page = material.find(file => file.path === "dist/page.js")?.bytes.toString("utf8");
    const protobuf = manifest.protobuf;
    const protobufMaterial = isObject(protobuf) ? {
      id: protobuf.id,
      files: Object.fromEntries(material.filter(file => file.path.startsWith("contracts/protobuf/"))
        .map(file => [file.path, file.bytes.toString("base64")])),
    } : undefined;
    const result = await options.call("modules.compatibility", {
      manifest, ...(page ? { page } : { offline: true }), ...(protobufMaterial && { protobufMaterial }),
    }) as { blockers: string[] };
    for (const detail of result.blockers) checks.push({ name: "module.json", ok: false, detail, guidance: explainValidation("module.json", detail) });
  }
  if (!manifest || checks.some(check => !check.ok)) {
    return { ok: false, path, materialDigest, checks, tests: requested === false ? skipped("not_requested") : skipped("checks_failed"),
      diagnostics: diagnosticPage([], diagnosticOffset) };
  }
  // Explicit Bun suite paths avoid discovery from unrelated or unselected workspace files.
  const suites = material.filter(file => suite.test(file.path) && !declaredTests.includes(file.path)).map(file => `./${file.path}`);
  const commands = declaredTests.map(path => path.endsWith(".ts") ? [process.execPath, "--no-install", "run", `./${path}`] : [path.endsWith(".py") ? "python3" : "sh", `./${path}`]);
  if (suites.length) commands.push([process.execPath, "--no-install", "test", ...suites]);
  // A legacy diagnostic continuation may recheck source, but must never rerun application tests.
  const runTests = requested !== false && diagnosticOffset === 0;
  if (!tsEntry && (!runTests || !commands.length) && !hasPageDependencies(material)) {
    return {
      ok: false,
      path,
      materialDigest,
      checks,
      tests: !runTests ? skipped("not_requested") : skipped("no_tests"),
      diagnostics: diagnosticPage([], diagnosticOffset),
    };
  }
  const { reports } = options;
  const run = (save?: (bytes: Buffer) => string) => runSnapshotChecks(material, { manifest, tsEntry, commands, runTests, installTypecheckDependencies: options.installTypecheckDependencies, call: options.call }, save);
  const { typecheck, tests } = reports ? await reports.files.withReport(reports.owner, run) : await run();
  if (typecheck) checks.push(typecheck.check);
  if (tests.ok === false) {
    const preparationFailed = tests.reason?.startsWith("dependency_install_");
    checks.push({ name: preparationFailed ? "test-environment" : "tests", ok: false,
      detail: tests.reason === "dependency_install_timeout" ? "Frozen dependency installation timed out; see tests.output."
        : preparationFailed ? "Frozen dependency installation failed; see tests.output." : tests.reason === 'vendor_artifact_mismatch' ? tests.output : "Local snapshot tests failed; see tests.output." });
  }
  const all = typecheck?.diagnostics ?? [];
  const diagnostics: ValidationResult["diagnostics"] = diagnosticPage(all, diagnosticOffset);
  if (diagnostics.omitted || diagnostics.items.some(item => item.messageTruncated)) {
    if (!reports) diagnostics.reportError = "Complete diagnostics storage is unavailable.";
    else {
      try { diagnostics.reportId = await reports.files.withReport(reports.owner, async save => save(Buffer.from(JSON.stringify(all))), "diagnostics"); }
      catch { diagnostics.reportError = "Complete diagnostics could not be stored."; }
    }
  }
  return { ok: checks.every(check => check.ok) && tests.ran && tests.ok === true, path, materialDigest, checks, tests, diagnostics };
}
