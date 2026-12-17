# Author: ordinary material authoring and local distribution

Author is an ordinary SDK application. It owns requirements, prompts, bounded source and artifact workspaces, trusted-local binary transport, local package staging and declared provenance. The kernel owns admission, actual caller identity, immutable materials, idempotent submission receipts, installation checks, approval and activation. Application development, business tests and relevant downstream typechecks belong to the current Agent and Author. Author requests `modules.admit`, `modules.source`, `modules.submit` and `modules.receipt`. Admission is bound to the actual inbound owner and the approved Author. Owner-admitted import/export explicitly copy selected material between a trusted-local task workspace and Author private content; they grant no caller or Run authority.

`module.json` declares Author's tool contracts and output schemas. `template` returns a deterministic starter for a tool or Web page. The kernel checks the calling application's `uses` and retains its identity for Agent-selected tools. Coordinators call `submit-admitted` directly with an existing admission. Other authoring tools can be selected individually. Public arguments never select a caller, Run or authorized cwd. Workspace transfers accept an explicit absolute directory and enforce the same local path checks.

## Deterministic starter template

Call `author.template` with `{name,description,to:"/absolute/new-workspace"}`. Use lowercase application names such as `read-later` (`[a-z][a-z0-9-]{1,40}`). With `to`, Author writes the starter and returns file paths and next steps. Omit `to` for inline source. Replace the starter's tool contract and implementation with the requested behavior. Leave `additionalProperties` out of each tool's top-level `parameters` object.

Set `variant:"page"` for a Web application. Use `web.catalog` for the current Web SDK, install dependencies with `bun install --frozen-lockfile`, then run `bun run build` and `bun test.ts`. Include `dist/page.js` as a submission artifact. `preview.ts` and browser screenshots are optional local debugging tools. For a tool-only module, run `bun test.ts` after implementing it.

Declare routed application and system tool calls in `uses` with `<module>.<tool>`, `<module>.*` or `*`. Prefer exact targets. Include `secrets.get` for `chrona.secret()` and `secrets.token` for `chrona.token()`. When a matched tool performs kernel governance, enable `admin: true` and obtain activation approval. Set `agentCallable: false` on tools that must be excluded from Agent Runs and tool delegation. Keep OAuth `scopes` inside credential declarations.

## Current-conversation Git workflow

For an active application, call `author.checkout({moduleId,hash,to:"git"})` with its ID and `activeHash` from `modules.list`. Open the returned `repository` with ordinary Git tools and use the returned `sourceCommit` to identify the requested baseline. Inspect the current branch and working tree before editing. For an existing material installation, Chrona can initialize that repository from retained source. To seed matching history instead, call `author.source({input:{format:"git",moduleId,hash,name,requestKey,seed:{dir,commit}}})` before opening the local baseline. Use your local Git checkout or bare repository for `seed.dir`. An existing exact `admissionId` can replace `name` and `requestKey`. If retained source is missing, the kernel reports the missing source. The owner can open an approved historical version with `modules.source({format:"git",moduleId,hash})`.

Build and test in the app repository or your own development checkout. For a commit already in the app repository, use a content-relative `item.dir` such as `sources/read-later`. For a first import or a commit in your own checkout, use its absolute directory as `item.dir`. The same import route accepts a bare repository. Submit with `author.submit({item:{name,dir,commit,intent},requestKey?,wait?})`. Use the complete lowercase SHA-1 or SHA-256 commit ID. Leave out `material`. Author transfers an external commit through temporary storage and the kernel resolves the candidate from the selected commit. Dirty files, branch names and later branch changes have no effect on the candidate. For build outputs, follow the SDK contract for the committed `chrona-material.json` and recipe. Existing `template` and material exports can prepare a local SDK-enabled development directory.

Use a stable `requestKey` to recover an uncertain outcome with `author.receipt`. If you omit it, Author derives the Git key from the target, commit and directory. The receipt's `member.sourceCommit` and detailed `modules.list` history identify the Git commit. The application remains pinned by `member.hash` and `activeHash`. Use `modules.rollback({moduleId,commit,reason},{key})` to select an installed historical commit. If a verified `upstream` is returned, use `git fetch upstream` and inspect divergence before choosing a fast-forward or merge and submitting the resulting commit. Installation and rollback follow the kernel's checks and approval rules. [SDK build contract](../Chrona/packages/app-sdk/build-contract.md)

## Current-conversation material workflow

After building and testing, call `author.submit({item,material,requestKey?,wait?})`. Give `item` the module `name`, a `dir` such as `sources/read-later`, and `intent` with `changes` and `preserves`. Give `material` the absolute workspace `from`, the selected `source` files including `module.json`, optional `artifacts`, and `build` notes.

Author resolves the target and active baseline, checks the selected bytes before publishing, and sends the fixed material digest to the kernel. The workspace SDK and snapshot typecheck use call declarations selected from the candidate's `uses` and `admin`. A failed local check leaves the destination available for a corrected retry. An identical snapshot can be reused at the same `dir`. A different saved snapshot still conflicts. When `requestKey` is omitted, Author derives it from the target and material digest. Supply a key if you need to look up an uncertain outcome with `author.receipt` even when the submit reply is lost. Set `wait: 30` to follow the same receipt for up to 30 seconds after submission. The optional `wait` accepts 0–60 whole seconds. Omit it or pass `0` for an immediate receipt. Author returns early when the candidate is approved, rejected, or waiting for manual approval. If the wait expires or the tool call deadline is close, Author returns the latest receipt it has. Report the returned receipt and current state.

When local checks reject selected files, `author.submit` and `author.submit-admitted` return `status: "validation_failed"`, the failed `checks`, the material digest, and a page of TypeScript diagnostics. Author has not published the material or submitted a candidate. If `diagnostics.nextOffset` is set, call `author.validate` with `path: item.dir`, `name: item.name`, the same `material`, the returned `materialDigest`, and `diagnosticOffset: diagnostics.nextOffset`. This rechecks the same selected bytes without publishing them.

Use `item.intent` for the change summary and preserved behavior. You can select a short `PLAN.md` as source. It only needs nonempty UTF-8 text and can include work pending after activation. To export the exact active version of an existing app, set `author.checkout`’s `to` to a new Chrona source path such as `sources/mail-review`. To also copy it to the host, supply `workspace` as a new absolute path such as `/home/dev/work/mail-review`. A coordinator can freeze a review package with `author.stage` and submit it with `author.submit-admitted({admissionId,requestKey,item})`.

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

When declaring points, select `observation-declarations.json` in `material.source` for `author.submit`, `author.submit-admitted` or `author.stage`. Author generates `observation-points.json` inside the imported snapshot and records it as an artifact with its SHA-256. You can also select a build-produced inventory as an artifact, in which case Author checks its bytes against the declarations. The rationale stays in the source declaration. Submit already staged material with an exact admission and the staged directory and digest. Local validation checks the deliverable's structure and bytes. Record the Agent's implementation and test results separately. The active inventory lookup used by Mind still serves the QQ pilot.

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

Export takes `{path:"sources/work",to:"/absolute/new-directory"}` or a staged `packages/<stage>/source` path and returns `{path,to,files,bytes,materialDigest}`. Its real parent must already exist. Destinations must be new by default; pass `overwrite:true` explicitly to replace an existing real directory during import/export. Replacement discards the prior tree, so retain a separate baseline when needed. It copies every recorded file, including binaries and the record. No files are transcribed through the model. For trusted Web pages, call `web.page-set` in the application's own `activated` handler with `javascript`, optional `css`/`props`, and its declared tools. Default-export `mount(element, host)` returning cleanup; React pages import the shared runtime from `/pages.js`. Preserve routed callback contracts and include browser bundles and source/build inputs in version materials. Pages execute directly in the browser without a security sandbox.

To test the activation handler against the Web registration and page validators, use the portable helper from a Chrona checkout matching the target Web version.

```sh
cd /absolute/Chrona-checkout
bun run /absolute/chrona-module-web/build.ts --registration-test-only /absolute/app-workspace/test-support
cd /absolute/app-workspace
bun --no-install test ./web-registration.bun.test.ts
```

The app workspace's `web-registration.bun.test.ts` imports `createRegistrationTest` from `./test-support/registration-test.mjs`, creates `h = await createRegistrationTest(absoluteAppEntry)`, awaits `h.activate()`, asserts `h.pages.get(actualAppName, actualPageId)` including its caller identity, hash, revision and executable source, and always awaits `h.close()` in `finally`. The manifest defaults to `module.json` beside the real entry; pass `{manifest: absoluteManifestPath}` for a nested entry or bundle. See [Web registration testing](../../../../../../../docs/zh/web-executable-components.md).

Helper generation is limited to the existing Chrona checkout: it bundles the real Web page, manifest, tool argument/output and callback contract validators into `registration-test.mjs`. Copying that single file lets an exported app/source workspace run the test with Bun alone, without monorepo imports, SDK preload, `DATABASE_URL` or dependencies belonging to the helper. The app's own imports must be locally available; the command disables automatic dependency installation. Plain `bun run build.ts` in exported Web source still builds only its browser artifacts; `--registration-test-only` does not change those artifacts or the material record. Select the helper explicitly if retaining it in exported application test materials. This is an application-owned test utility, not a new SDK/kernel API or automatic candidate-check gate.

The helper supports `on('register')` (or legacy `on('activated')`), `on('tool')`, `chrona.paths`, synchronous `chrona.call` to `web.*`, and `ModelError`. When testing Web tool contracts in this harness, call `harness.callTool(name, args)` and assert the returned business value. The harness runs the actual handler with the kernel input and output validators using isolated test data. Record browser loading and user interactions separately in the installed application. A fake DOM unit test verifies neither registration nor page loading. Verify package declarations and lockfiles against the candidate's frozen-install policy, respecting the configured offline policy. Keep missing lockfile, lockfile mismatch, offline cache miss and other install errors separate; do not remove frozen checks or enable downloads to make a candidate pass.

After submission, retain the original receipt and exact candidate hash, check matching-version activation, and provide the page entry. Browser functionality needs its own checks: for an audio player, select a file, confirm advancing playback and pause, and check cleanup. Record what ran and what remains unverified. If browser tools are unavailable, say so. Reserve time before the current Run deadline to hand over these identifiers and results. Run termination, candidate approval, activation and browser acceptance remain separate facts; no automatic continuation follows a timeout.

## Local validation and staging

`author.validate` takes `{path:"sources/work",runTests:true}`; `packages/<stage>/source` is also accepted. `stage` runs the same pure structural checks on the snapshot it publishes, so a separate structural-only validation call is optional. Both operations are local to Author. Kernel installation, activation and product acceptance have their own results. The kernel does not run application business tests or upstream/downstream typechecks. Reuse external workspace test evidence for the same material version by using `runTests:false` locally when appropriate.

Local structural checks catch common rejected authoring shapes: obsolete `run`/manifest `pages`, invalid or reserved names, missing entries, malformed native/interpreter entries, duplicate tools, missing tool descriptions/output contracts, invalid parameter envelopes/visibility, and invalid declared test files. `effects` must be `[]` or `["network"]`; an app needs a tool or `keepAlive:true`. Any `package.json` requires `bun.lock`, even with no dependencies; `pyproject.toml` requires `uv.lock`. Local checks cover selected contract fields only. The kernel remains authoritative for complete manifest and recursive schema validation, frozen locks, runtime availability and controlled installation.

With `runTests:true` (the default), local validation runs declared root `.ts`, `.py` and `.sh` scripts in order using Bun, `python3` and `sh`, then explicit Bun suites (`.test`, `_test`, `.spec`, `_spec` with JS/TS/JSX/TSX extensions). Bun uses `--no-install`. Tests execute in a disposable copy of the checked material, preserving selected relative imports, artifact bytes and executable modes; test outputs cannot rewrite source workspaces, staged records or provenance. The total execution budget is 30 seconds with 8 KiB combined output. Author installs locked Bun and Python dependencies inside the snapshot when the corresponding package manifest is present. It disables Bun install scripts, uses the host SDK when available, and creates fresh app data. Installation failure is reported as `test-environment` with `reason:"dependency_install_failed"`. Keep downstream typechecks and dedicated host checks in the application-owned harness. Select tests and their local helpers explicitly during import, as with other source files.

`validate` also returns the checked snapshot's `materialDigest`, or `null` when no safe snapshot was read. Save that digest with actual check results; importing or editing a later version does not validate it. `tests` always reports `ran`, nullable `ok`/`exitCode`, bounded `output` and nullable `reason`. Successful execution has `ran:true,ok:true,exitCode:0`; absent tests return `ran:false,ok:null,exitCode:null,reason:"no_tests"`. Explicit skips use `not_requested`, failed structural prerequisites use `checks_failed`, and execution failures identify `failed`, `timeout` or `runner_error`. Material with absent/empty tests is locally valid. The kernel does not require an application test script as an installation gate. Local `ok:true` means the checks actually performed passed; it never means missing tests ran or a user flow was verified.

## Optional local desktop applications

Use an ordinary SDK application and the existing native/interpreter entry format. The app owns a persistent toolkit child through `child_process` or `Bun.spawn`; bounded `chrona.exec` is unsuitable for a long-lived window. Keep module readiness separate from toolkit map evidence, present/reuse a single window on repeated open, and keep the SDK module ready after the user closes its window. Missing desktop session or backend must fail explicitly. Declare host toolkit prerequisites and carry the entry, helper, build scripts, tests and runtime artifacts through explicit source/artifact selections.

The [desktop demo](../../../../../../../examples/desktop-demo/README.md) provides build/import instructions and a temporary-data `startModule` harness. Its offline fixture proves lifecycle contracts and existing supervisor descendant cleanup, not a real window. Run the separate desktop check to establish toolkit mapping, inspect visibility/focus, close/reopen, and confirm cleanup through the actual stop/disable/update lifecycle. A kill request alone does not establish descendant-empty stop. No desktop module type or additional kernel API is needed.

## File boundary and limits

Public writes are confined to `sources/<workspace>/...`; public reads/lists also cover staged `packages/<stage>/...`. For `list`, `path: ""` and `path: "."` select the public root and return canonical `path: ""`, revealing only existing real `sources` and `packages` directories. An empty installation returns `entries: []` without creating directories. Missing paths return `not_found`. Root aliases apply only to listing. Workspaces/stages use a letter followed by up to 63 lowercase letters, digits or hyphens. Paths reject absolute forms, backslashes, control characters, empty/dot/traversal segments and Git internals. Explicit material selections allow hidden build configuration such as `.cargo/config.toml`; installed root dependency directories remain excluded. Material paths are limited to 1,024 characters.

The implementation targets Chrona's Linux runtime. It opens its SDK content root without following symlinks, walks directories with `O_DIRECTORY|O_NOFOLLOW`, and anchors each descendant operation through its own directory descriptor under `/proc/self/fd`. Material transfers and external Git imports use explicit workspace inputs. Author obtains its private paths from the SDK. Inputs must be normalized absolute paths with real parents, without symlink components; overlapping Author content/data/module roots and their ancestors or descendants are rejected. This trusted-local interface is not malicious-code isolation or a global filesystem sandbox: OS permissions still apply, and other applications must expose their own routed tools for private data. The SDK supplies Author's content/data/module roots, not a global inventory of other applications' private roots; private-root exclusion covers those supplied roots only. Reads reject symlinks, special files and multiply linked files, and bound reads even when a file grows. Public writes use exclusive temporary files and replace the destination entry atomically, preserving the old inode if another process acquires a hard link. OS errors are reduced to safe application errors without host paths. At the SDK boundary, local `unsafe_source` becomes `invalid` and local `source_io` becomes `failed`; these application-only codes must not be sent as wire error codes. Other Author codes and upstream SDK errors keep their meanings.

Text writes and reads support source files up to 2 MiB. Reads return at most 2,000 UTF-16 code units with `nextOffset` and `eof`; tool file results stay within 16 KiB JSON. Unrecorded editing workspaces accept at most 200 files, 400 total entries and 2 MiB of source bytes. Recorded material permits up to 1,000 artifacts at 64 MiB each, 256 MiB of artifacts plus 2 MiB of sources/record and 1,200 files including the automatic record, with 4,000 total entries. At most 199 source files plus the record share the kernel’s 2 MiB source budget; selected source paths retain the 400-entry cap. The record itself is bounded to 2 MiB and counts toward source and material bytes. Executable flags must match the actual workspace files; copied modes normalize to private `0700` executable or `0600` non-executable. Lists fail above 200 entries or the output budget. Oversized inputs fail explicitly; material is never silently truncated. Imports, exports and stages publish a whole staged sibling directory with Linux `renameat2(RENAME_NOREPLACE)`. Existing destinations conflict by default. Import/export accept explicit `overwrite:true` for real directory replacement after new material is prepared; replacement removes the old tree before publication and is not a reader-atomic exchange. Stages never replace existing destinations. Files and symlinks cannot be replaced by directory overwrite. Failure removes only the temporary directory inode created by that operation. Generated temporary names are hidden from public lists. The Linux implementation uses Bun FFI and glibc/musl libc names; missing `/proc` or atomic no-replace support fails closed. Material transport invokes no shell or compiler. `validate` can explicitly execute local tests. Publication is atomic for concurrent readers, not a promise of crash durability. File bytes, modes, link count, inode and timestamps are checked during reads and again before publication; directory identities are anchored by open handles.

## Runtime boundary and integration

The current Agent uses the existing conversation Run; Author never invokes `agent.run` or other model tools. If the current Run lacks a required tool, report that blocker. Do not introduce another queue or relax routing, owner admission, budgets or activation checks.

Author forwards the existing camelCase interfaces:

```ts
modules.source({ admissionId, moduleId, hash, to })
modules.source({ admissionId, moduleId, hash, format: "git", seed }) // optional seed
modules.admit({ submitter, target }, { key: requestKey }) // submitter comes from chrona.self
modules.submit({ target, item: { name, dir, intent, materialDigest } }, { key: requestKey })
modules.submit({ admissionId, item: { name, dir, intent, commit } }, { key: requestKey })
modules.receipt({ receiptId } | { admissionId, key: requestKey })
```

Author declares `admin: true` and `modules.*` to request admissions, select source and submit candidates. An admission binds the actual Author version and the exact application baseline. `author.submit` returns a durable receipt after freezing the candidate. Chrona checks it asynchronously, auto-activates eligible updates, and requests approval for first activation, capability expansion, or an upgrade of the application data schema. The original Agent Run can finish after submission. SDK fakes test the app contract, not kernel authorization or activation. Distribution stages explicit local source/artifact snapshots or kernel source exports. The current Agent uses its existing Git, file and shell tools in the application's returned Git workspace or its chosen development workspace. Inspect status and retain the results of relevant checks. For Git delivery, the kernel owns the persistent application repository and installed commit references. For material delivery, import/export copy explicit selections and return their directories and digests.

Run the offline SDK author harness with:

```sh
bun test ./author.bun.test.ts ./material.bun.test.ts
```

The wrapper runs `test.ts` through the existing `createScriptSandbox().runModule` and `chrona/testing` fake SDK in temporary directories, with a 60-second deadline, 2 GiB memory cap and `network:false`. Trusted-local mode does not itself isolate the network; tests contain no network/model/live-database calls. The wrapper also validates actual successful examples for the declared output schemas. Filesystem tests cover escapes, symlinked roots/parents/files, hard links, oversize reads/writes/material, immutable staging, manifest mismatch, binary mode/digest/membership checks, 64 MiB artifacts, concurrent destination publication, race detection and atomic text replacement. Protocol tests cover template guidance, catalog visibility, exact forwarding, unknown/error receipt preservation and replay after local source removal.
