# Author: ordinary material authoring and local distribution

Author is an ordinary SDK application. It provides templates, bounded source and artifact workspaces, trusted-local binary transport, local package staging and declared provenance. It builds exact Git commits for Store. Author does not install applications. It requests `modules.admit` and `modules.source` for existing versions and `modules.receipt` for historical results.

`module.config.ts` declares Author's tool contracts and output schemas. `template` returns a deterministic starter for a tool or Web page. The kernel checks the calling application's `uses` and retains its identity for Agent-selected tools. Public arguments never select a caller, Run or authorized cwd. Workspace transfers accept an explicit absolute directory and enforce the same local path checks.

## Deterministic starter template

Call `author.template` with `{name,description,to:"/absolute/new-workspace"}`. Use lowercase application names such as `read-later` (`[a-z][a-z0-9-]{1,40}`). With `to`, Author writes the starter and returns file paths and next steps. Omit `to` for inline source. Replace the starter's tool contract and implementation with the requested behavior. In `module.config.ts`, use `export default defineModule(...)` and declare each named tool’s `input` and `output` with `zod`. In `index.ts`, use `import type config from './module.config'` and return the declared output directly from `defineHandlers<typeof config>(...)`.

The starter uses `module.config.ts` for all declarations. The standard build uses `index.ts` by default and builds the scripts listed in `build.tests`. Set `variant:"page"` for a Web application with a `checklist` KV resource in `data.storage` and a `page` entry at `src/App.tsx`. Run `chrona package prepare . --cache ../cache` and `chrona package build . ../release --cache ../cache --web-sdk .chrona/web-ui/build-page.js` in the generated workspace. For a tool, omit `--web-sdk`. Run the tests in the independent output directory with the Chrona SDK.

Declare routed application and system tool calls in dependency `uses` or `permissions.uses` with `<module>.<tool>`, `<module>.*` or `*`. Prefer exact targets. Include `secrets.get` for `chrona.secret()` and `secrets.token` for `chrona.token()`. When a matched tool performs kernel governance, enable `permissions.admin: true` and obtain activation approval. Set `agent: "never"` on tools that must be excluded from Agent Runs and tool delegation. Keep OAuth `scopes` inside credential declarations.

## Current-conversation Git workflow

For an active application, call `author.checkout({moduleId,hash,to:"git"})` with its ID and `activeHash` from `modules.list`. Open the returned `repository` with ordinary Git tools and use the returned `sourceCommit` to identify the requested baseline. Inspect the current branch and working tree before editing. Installations without a Git origin support runtime package export only. The owner can open an approved historical version with `modules.source({format:"git",moduleId,hash})`.

Build and test in the app repository or your own development checkout. Commit `module.config.ts` and its inputs. Store can call `author.build` to build a clean copy of an exact commit with the standard package CLI. [SDK build contract](../Chrona/packages/app-sdk/build-contract.md)

Use `author.receipt` with a historical `receiptId` or the original `requestKey` and optional `admissionId` to look up the recorded outcome.

## Current-conversation material workflow

After building and testing, call `author.validate({path,name,material})`. Use a `path` such as `sources/read-later` and the application `name`. Give `material` the absolute runtime package directory `from`, the selected `source` files including `module.json`, optional `artifacts`, and `build` notes.

Both validation modes run tests by default without publishing. Use `runTests:false` for checks only. If `tests.reportId` or `diagnostics.reportId` is present, read `author.validation-report({id,offset})` as the original caller. Start at byte 0 and append `content` using byte `nextOffset` until `null`. The result is test output or a JSON array of full diagnostics. This read does not reinstall dependencies, rerun tests or require unchanged files. A `reportError` indicates missing evidence. Legacy `diagnosticOffset` requests perform a fresh check; use the same `materialDigest` to reject drift. Positive offsets skip tests.

You can select a short `PLAN.md` as source. It only needs nonempty UTF-8 text and can include work pending after activation. To export the exact active version of an existing app, set `author.checkout`’s `to` to a new Chrona source path such as `sources/mail-review`. To also copy it to the host, supply `workspace` as a new absolute path such as `/home/dev/work/mail-review`. An authorized coordinator can freeze a review package with `author.stage` for Mind. Keep its `receipt` (`name`, relative `dir`, `materialDigest`) together with `moduleConfig` and `next`. Show the user the digest and the proposed `modules[name]` entry, `{ source: { package: "/absolute/path/to/staged/runtime" } }`. Use the returned absolute path on this host, not the working tree. Preserve existing settings when merging. Only the user runs `chrona apply` after review. This material receipt is not an approval, installation or activation result.

### Reporting review

After initial functional acceptance, review the user flows added or changed in the version. Implement and test reporting points with a concrete user impact and a verifiable trigger. In `observation-declarations.json`, use `schema: 1` and a `points` array with this shape:

```json
{
  "schema": 1,
  "points": [
    {
      "id": "expenses.save_failed",
      "operation": "Save expense",
      "trigger": "The save is confirmed to have failed and the user sees an error",
      "source": "index.ts",
      "symbol": "saveExpense",
      "fields": ["pointId", "eventId", "count", "firstAt", "lastAt"],
      "windowMs": 60000,
      "maxCount": 1000
    }
  ]
}
```

Use the structured report fields above. A point that sends only individual reports may omit `lastAt` from its declaration and payload. Summaries require it. Pick a window and count limit that bound repeated reports for this flow. Avoid payloads with user content or raw errors. Omit `observation-declarations.json` when there are no points. An explicitly empty declaration may include a short `rationale`.

When declaring points, select `observation-declarations.json` in `material.source` for `author.validate` or `author.stage`. Author generates `observation-points.json` inside the imported snapshot and records it as an artifact with its SHA-256. You can also select a build-produced inventory as an artifact, in which case Author checks its bytes against the declarations. The rationale stays in the source declaration. Local validation checks the deliverable's structure and bytes. Record the Agent's implementation and test results separately. The active inventory lookup used by Mind still serves the QQ pilot.

## Explicit binary transport and shared record

`author.import`, `author.export`, `author.stage` and `author.source` take `{input: value}`. Example import value:

```json
{
  "from": "/absolute/task-workspace",
  "to": "sources/work",
  "source": ["module.json", "src/main.c", "build.sh", ".gitignore"],
  "artifacts": [{ "path": "bin/fixture", "executable": true }],
  "build": { "commands": ["./build.sh", "./test.sh"], "toolchain": "existing host tools", "target": "host" }
}
```

Selections name files, not directories or globs. Include source, dependency locks and build scripts deliberately. `.gitignore` is source documentation; it is neither a sole release filter nor a security rule. Unselected files are not read or copied. Source/artifact paths must be disjoint, and cannot overlap their ancestors. The generated root record is automatically added and must not appear in `source` or `artifacts`. Caller-supplied digests, principal, Run and cwd fields are rejected. The result is `{path,record,files,bytes,materialDigest}`.

The generated `chrona-material.json` has exactly this shared shape:

```ts
{ schema: 1, source: string[],
  artifacts: { path: string, sha256: string, executable?: boolean }[],
  build: { commands: string[], toolchain: string, target: string } }
```

Digests come from the actual copied bytes. Build notes describe the current Agent's work; they are not independently verified reproducibility evidence. Subsequent snapshots and staging verify the complete recorded membership, actual artifact digests and executable flags. A changed artifact or extra/missing file requires a fresh import/record. Legacy text workspaces remain supported without a record. Object entries such as `{path:"bin/fixture",args:[]}` or `{path:"dist/app.jar",runtime:"java",args:["-jar"]}` are retained. Local checks cover the entry path, literal args/runtime shape and executable mode for native entries. Runtime availability and controlled startup remain kernel installation checks. Application tests run in the application workspace or application-owned harness.

Export takes `{path:"sources/work",to:"/absolute/new-directory"}` or a staged `packages/<stage>/source` path and returns `{path,to,files,bytes,materialDigest}`. Its real parent must already exist. Destinations must be new by default; pass `overwrite:true` explicitly to replace an existing real directory during import/export. Replacement discards the prior tree, so retain a separate baseline when needed. It copies every recorded file, including binaries and the record. No files are transcribed through the model. For trusted Web pages, call `web.page-set` in the repeatable `register` handler with the compiled JavaScript, optional styles and props, and declared tools. Export a default React component and use `@chrona/web-ui`. See the [Web page guide](../chrona-module-web/UI-DEVELOPMENT.md).

To test the registration handler, use the Web checkout matching the target version and its built package in `../release/web`.

```sh
cd /absolute/chrona-module-web
bun registration-test-build.ts /absolute/app-workspace/test-support
cd /absolute/app-workspace
bun --no-install test ./web-registration.bun.test.ts
```

In `web-registration.bun.test.ts`, import `createRegistrationTest` from `./test-support/registration-test.mjs`. Pass the absolute entry from the built application package, await `h.activate()`, assert `h.pages.get(actualAppName, actualPageId)` including caller identity, hash, revision and executable source, and await `h.close()` in `finally`. The manifest defaults to `module.json` beside the entry. Pass `{manifest: absoluteManifestPath}` for a nested entry. The portable helper bundles the Web registration and tool validators. Select it explicitly if retaining it in exported test materials.

The helper supports `on('register')` (or legacy `on('activated')`), `on('tool')`, `chrona.paths`, synchronous `chrona.call` to `web.*`, and `ModelError`. When testing Web tool contracts in this harness, call `harness.callTool(name, args)` and assert the returned business value. The harness runs the actual handler with the kernel input and output validators using isolated test data. Record browser loading and user interactions separately in the installed application. A fake DOM unit test verifies neither registration nor page loading. Verify package declarations and lockfiles against the candidate's frozen-install policy, respecting the configured offline policy. Keep missing lockfile, lockfile mismatch, offline cache miss and other install errors separate; do not remove frozen checks or enable downloads to make a candidate pass.

Browser functionality needs its own checks: for an audio player, select a file, confirm advancing playback and pause, and check cleanup. Record what ran and what remains unverified. If browser tools are unavailable, say so. Reserve time before the current Run deadline to hand over the results. Run termination, candidate approval, activation and browser acceptance remain separate facts; no automatic continuation follows a timeout.

## Local validation and staging

`author.validate` takes `{path:"sources/work",runTests:true}`; `packages/<stage>/source` is also accepted. `stage` runs the same pure structural checks on the snapshot it publishes, so a separate structural-only validation call is optional. Both operations are local to Author. Kernel installation, activation and product acceptance have their own results. The kernel does not run application business tests or upstream/downstream typechecks. `stage` reports `tested:false,activated:false`. Check-only validation does not certify tests from another environment.

Local structural checks catch common rejected authoring shapes: obsolete `run`/manifest `pages`, invalid or reserved names, missing entries, malformed native/interpreter entries, duplicate tools, missing tool descriptions/output contracts, invalid parameter envelopes/visibility, and invalid declared test files. `effects` must be `[]` or `["network"]`; an app needs a tool or `keepAlive:true`. Any `package.json` requires `bun.lock`, even with no dependencies; `pyproject.toml` requires `uv.lock`. Local checks cover selected contract fields only. The kernel remains authoritative for complete manifest and recursive schema validation, frozen locks, runtime availability and controlled installation.

With `runTests:true` (the default), local validation runs declared root `.ts`, `.py` and `.sh` scripts in order using Bun, `python3` and `sh`, then explicit Bun suites (`.test`, `_test`, `.spec`, `_spec` with JS/TS/JSX/TSX extensions). Bun uses `--no-install`. Tests execute in a disposable copy of the checked material, preserving selected relative imports, artifact bytes and executable modes; test outputs cannot rewrite source workspaces, staged records or provenance. Each test command has a 30-second deadline. `tests.output` previews the final 8 KiB; `outputBytes`, `outputTruncated` and `failedStep` identify coverage and failures. Author installs locked Bun and Python dependencies inside the snapshot when the corresponding package manifest is present. It disables Bun install scripts, uses the host SDK when available, and creates fresh app data. Each frozen install has a 120-second deadline. Installation errors appear under `test-environment` as `dependency_install_failed` or `dependency_install_timeout`. Unresolved TypeScript dependencies, missing declarations and compiler unavailability fail the typecheck. Keep downstream typechecks and dedicated host checks in the application-owned harness. Select tests and their local helpers explicitly during import, as with other source files.

`validate` also returns the checked snapshot's `materialDigest`, or `null` when no safe snapshot was read. Save that digest with actual check results; importing or editing a later version does not validate it. `tests` always reports `ran`, nullable `ok`/`exitCode`, bounded `output` and nullable `reason`. Successful execution has `ran:true,ok:true,exitCode:0`; absent tests return `ran:false,ok:null,exitCode:null,reason:"no_tests"`. Explicit skips use `not_requested`, failed structural prerequisites use `checks_failed`, and execution failures identify `failed`, `timeout` or `runner_error`. Only passing checks and actual passing tests give `ok:true`. No tests or skipped tests leave `ok:false`; they do not prevent structural staging. Validation is not activation or user acceptance.

## Optional local desktop applications

Use an ordinary SDK application and the existing native/interpreter entry format. The app owns a persistent toolkit child through `child_process` or `Bun.spawn`; bounded `chrona.exec` is unsuitable for a long-lived window. Keep module readiness separate from toolkit map evidence, present/reuse a single window on repeated open, and keep the SDK module ready after the user closes its window. Missing desktop session or backend must fail explicitly. Declare host toolkit prerequisites and carry the entry, helper, build scripts, tests and runtime artifacts through explicit source/artifact selections.

The [desktop demo](../../../../../../../examples/desktop-demo/README.md) provides build/import instructions and a temporary-data `startModule` harness. Its offline fixture proves lifecycle contracts and existing supervisor descendant cleanup, not a real window. Run the separate desktop check to establish toolkit mapping, inspect visibility/focus, close/reopen, and confirm cleanup through the actual stop/disable/update lifecycle. A kill request alone does not establish descendant-empty stop. No desktop module type or additional kernel API is needed.

## File boundary and limits

Public writes are confined to `sources/<workspace>/...`; public reads/lists also cover staged `packages/<stage>/...`. For `list`, `path: ""` and `path: "."` select the public root and return canonical `path: ""`, revealing only existing real `sources` and `packages` directories. An empty installation returns `entries: []` without creating directories. Missing paths return `not_found`. Root aliases apply only to listing. Workspaces/stages use a letter followed by up to 63 lowercase letters, digits or hyphens. Paths reject absolute forms, backslashes, control characters, empty/dot/traversal segments and Git internals. Explicit material selections allow hidden build configuration such as `.cargo/config.toml`; installed root dependency directories remain excluded. Material paths are limited to 1,024 characters.

The implementation targets Chrona's Linux runtime. It opens its SDK content root without following symlinks, walks directories with `O_DIRECTORY|O_NOFOLLOW`, and anchors each descendant operation through its own directory descriptor under `/proc/self/fd`. Material transfers use explicit workspace inputs. Author obtains its private paths from the SDK. Inputs must be normalized absolute paths with real parents, without symlink components; overlapping Author content/data/module roots and their ancestors or descendants are rejected. This trusted-local interface is not malicious-code isolation or a global filesystem sandbox: OS permissions still apply, and other applications must expose their own routed tools for private data. The SDK supplies Author's content/data/module roots, not a global inventory of other applications' private roots; private-root exclusion covers those supplied roots only. Reads reject symlinks, special files and multiply linked files, and bound reads even when a file grows. Public writes use exclusive temporary files and replace the destination entry atomically, preserving the old inode if another process acquires a hard link. OS errors are reduced to safe application errors without host paths. At the SDK boundary, local `unsafe_source` becomes `invalid` and local `source_io` becomes `failed`; these application-only codes must not be sent as wire error codes. Other Author codes and upstream SDK errors keep their meanings.

Text writes and reads support source files up to 2 MiB. `size` is bytes; `offset`, `limit` and `nextOffset` are UTF-16 units. Reads default to 2,000 units without splitting a surrogate pair (a one-unit request can return one complete pair). Follow `nextOffset` to `eof`. Lists use sorted entry offsets and an optional positive `limit`; follow `nextOffset` to `null` for all `total` entries in an unchanged directory. File tool pages fit 16 KiB JSON. Snapshot budgets, not directory listing or editing limits: unrecorded source snapshots allow 200 files and 2 MiB; recorded material allows 199 sources plus `chrona-material.json` sharing 2 MiB, and 1,000 artifacts at 64 MiB each, 256 MiB combined. Directories do not count as files. Executable flags must match the actual workspace files; copied modes normalize to private `0700` executable or `0600` non-executable. Oversized inputs fail explicitly; material is never silently truncated. Imports, exports and stages publish a whole staged sibling directory with Linux `renameat2(RENAME_NOREPLACE)`. Existing destinations conflict by default. Import/export accept explicit `overwrite:true` for real directory replacement after new material is prepared; replacement removes the old tree before publication and is not a reader-atomic exchange. Stages never replace existing destinations. Files and symlinks cannot be replaced by directory overwrite. Failure removes only the temporary directory inode created by that operation. Generated temporary names are hidden from public lists. The Linux implementation uses Bun FFI and glibc/musl libc names; missing `/proc` or atomic no-replace support fails closed. Material transport invokes no shell or compiler. `validate` can explicitly execute local tests. Publication is atomic for concurrent readers, not a promise of crash durability. File bytes, modes, link count, inode and timestamps are checked during reads and again before publication; directory identities are anchored by open handles.

## Runtime boundary and integration

The current Agent uses the existing conversation Run; Author never invokes `agent.run` or other model tools. If the current Run lacks a required tool, report that blocker. Do not introduce another queue or relax routing, owner admission, budgets or activation checks.

Author forwards the existing camelCase interfaces:

```ts
modules.source({ admissionId, moduleId, hash, to })
modules.source({ admissionId, moduleId, hash, format: "git" })
modules.admit({ submitter, target }, { key: requestKey }) // submitter comes from chrona.self
modules.receipt({ receiptId } | { requestKey } | { admissionId, key: requestKey })
```

Author declares `admin: true` and `modules.*` for source access, compatibility checks and historical receipt queries. An admission binds the actual Author version and the exact application baseline. Distribution stages explicit local source/artifact snapshots or kernel source exports. Import/export copy explicit selections and return their directories and digests.

Run the offline SDK author harness with:

```sh
bun test ./author.bun.test.ts ./material.bun.test.ts
```

The wrapper runs `test.ts` through the existing `createScriptSandbox().runModule` and `chrona/testing` fake SDK in temporary directories, with a 60-second deadline, 2 GiB memory cap and `network:false`. Trusted-local mode does not itself isolate the network; tests contain no network/model/live-database calls. The wrapper also validates actual successful examples for the declared output schemas. Filesystem tests cover escapes, symlinked roots/parents/files, hard links, oversize reads/writes/material, immutable staging, manifest mismatch, binary mode/digest/membership checks, 64 MiB artifacts, concurrent destination publication, race detection and atomic text replacement. Protocol tests cover template guidance, catalog visibility, exact forwarding, and unknown/error receipt preservation.
