// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2026 WasmTeX contributors
//
// Provenance: original work authored in the WasmTeX repository (see LICENSE).
//   The message protocol is an ORIGINAL design per DESIGN.md §2.4 — it is
//   intentionally shaped differently from prior wrappers (correlated jobId
//   envelopes, discriminated unions, structured fatals). The vendored busytex
//   glue's postMessage contract (journaled in docs/plans/M0-item4-journal.md
//   "6N demo notes") was consulted as a BEHAVIOURAL reference only — what the
//   engine needs to run — never for message shapes; no field names, types, or
//   API shapes were copied from it (busytex is MIT, so this is posture, not
//   obligation). Not derived from any GPL/AGPL source.
//
// ---------------------------------------------------------------------------
// The correlated worker protocol (DESIGN.md §5.1–§5.3).
//
// This module is the pure, zero-dependency, browser-safe core that makes
// cancellation and correlation CORRECTNESS features rather than best-effort
// scheduling. It defines the wire envelopes exchanged between the main-thread
// client (runtime/src) and the classic Worker (runtime/worker), plus the total
// validators that guard the worker→client trust boundary.
//
// Constitutional contract (DESIGN.md §5.2): EVERY message carries a protocol
// version `v` and a `jobId`. A late message from a cancelled or timed-out job
// can NEVER be attributed to a newer job, because the client correlates on the
// exact `jobId` (see `isForJob`) — safety by construction, not by timing.
//
// Cancellation has NO message. Per DESIGN.md §5.2, `cancel()` is worker
// TERMINATION: the client kills the Worker and transparently re-initialises on
// the next job. There is deliberately no `cancel` envelope to race with
// in-flight work — a terminated worker simply stops sending, and any message
// that was already in flight is dropped by the correlation gate once a newer
// job is active. Engine warm-state is a cache, never a correctness dependency.
//
// Browser-safe: no Node types, no DOM types, no imports. The build tsconfig
// pins `lib: ["ES2022"]` with `types: []`; anything referenced here must be a
// core ES global (hence the structural access to `crypto` in `newJobId`).
// ---------------------------------------------------------------------------
/**
 * Wire-format version. Bumped on any breaking change to an envelope shape so a
 * mismatched worker/client pair fails closed at `parseWorkerMessage` rather
 * than misinterpreting bytes. Integer, starts at 1.
 */
export const PROTOCOL_VERSION = 1;
/** Monotonic per-realm sequence. Guarantees uniqueness within one client. */
let jobIdSequence = 0;
/**
 * Mint a fresh, session-unique {@link JobId}.
 *
 * Uniqueness within a session comes from the monotonic counter alone — there is
 * NO dependence on `Date.now` for uniqueness (two calls in the same millisecond
 * still differ). The random suffix is defence-in-depth: it distinguishes ids
 * across realms/reloads (where the counter restarts at 0), so a stale id minted
 * by a previous page load or a terminated worker's realm can never equal a
 * fresh id here. The result is a plain string (structured-clone friendly).
 */
export function newJobId() {
    const seq = (++jobIdSequence).toString(36);
    return `${seq}.${randomToken()}`;
}
/**
 * 32 bits of randomness as base36. Uses Web Crypto when present (browsers,
 * Workers, Node ≥ 19 all expose `globalThis.crypto`); falls back to `Math.random`
 * because the token only needs to distinguish realms — session uniqueness is
 * already guaranteed by the counter, so a non-cryptographic fallback is a safe
 * degradation. Accessed structurally so no DOM/WebWorker lib is required.
 */
function randomToken() {
    const g = globalThis;
    const c = g.crypto;
    if (c && typeof c.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        c.getRandomValues(buf);
        return (buf[0] ?? 0).toString(36);
    }
    return Math.floor(Math.random() * 0x1_0000_0000).toString(36);
}
/**
 * Which bundle provides `packageName`, per the manifest's per-bundle `provides`
 * index (DESIGN.md §5.4 / §7). Returns the bundle NAME, or `undefined` when no
 * bundle lists it (or the manifest carries no `bundles`). The lookup is
 * case-INSENSITIVE — a `\usepackage{xeCJK}` argument resolves against the tlpdb
 * package name `xecjk` — and ALIAS bundles (those with `aliasOf`) are skipped so
 * a package resolves to its canonical tier, never a back-compat copy. Since tiers
 * are disjoint, at most one real bundle provides a given name; iteration follows
 * manifest order for a deterministic result regardless.
 *
 * This is a pure DATA accessor exposing the index M4 items 6–7 (the §5.4 static
 * `\usepackage` scan and the missing-file retry) will consume to select a bundle.
 * It performs NO loading and has no side effects — resolution/mounting is those
 * items' job, kept out of the protocol layer.
 */
export function bundleProvidingPackage(inventory, packageName) {
    const bundles = inventory.bundles;
    if (bundles === undefined || packageName.length === 0)
        return undefined;
    const want = packageName.toLowerCase();
    for (const b of bundles) {
        if (b.aliasOf !== undefined || b.provides === undefined)
            continue;
        for (const p of b.provides) {
            if (p.toLowerCase() === want)
                return b.name;
        }
    }
    return undefined;
}
/**
 * Closed set of fatal categories. Derived-from-array so the runtime validator
 * ({@link parseWorkerMessage}) and the {@link FatalCode} type cannot drift.
 */
const FATAL_CODES = [
    'init-failed', // asset load or engine instantiation failed
    'engine-aborted', // the wasm engine called abort() mid-run
    'unsupported-engine', // requested engine not implemented in v1 (e.g. luatex)
    'protocol', // the worker received a message it could not parse/handle
    'internal', // unexpected worker-side failure
];
// ---------------------------------------------------------------------------
// Worker → client envelope constructors
//
// The worker (`runtime/worker`) builds EVERY outbound envelope through these,
// so the constitutional invariants — a correct `type`, the current protocol
// `v`, and the request's `jobId` — are stamped in exactly one place and can
// never be forgotten at a call site (DESIGN.md §5.2). Each returned literal is
// shaped to pass {@link parseWorkerMessage} unchanged (asserted in the protocol
// tests), so what the worker emits and what the client accepts cannot drift.
// Optional byte/detail fields are included only when defined, honouring
// `exactOptionalPropertyTypes`.
// ---------------------------------------------------------------------------
/** Build an {@link InitializedMessage} for `jobId`. */
export function initializedMessage(jobId) {
    return { type: 'initialized', v: PROTOCOL_VERSION, jobId };
}
/** Build a {@link LogMessage} for one already line-buffered transcript line. */
export function logMessage(jobId, stream, line) {
    return { type: 'log', v: PROTOCOL_VERSION, jobId, stream, line };
}
/** Build a {@link ProgressMessage} for a §5.3 phase. */
export function progressMessage(jobId, phase) {
    return { type: 'progress', v: PROTOCOL_VERSION, jobId, phase };
}
/** Build a terminal {@link ResultMessage}; `pdf`/`synctex` are carried only when present. */
export function resultMessage(jobId, fields) {
    return {
        type: 'result',
        v: PROTOCOL_VERSION,
        jobId,
        ok: fields.ok,
        exitCode: fields.exitCode,
        log: fields.log,
        stats: fields.stats,
        ...(fields.pdf !== undefined ? { pdf: fields.pdf } : {}),
        ...(fields.synctex !== undefined ? { synctex: fields.synctex } : {}),
    };
}
/** Build a structured {@link FatalMessage}; `detail` is carried only when provided. */
export function fatalMessage(jobId, code, message, detail) {
    return {
        type: 'fatal',
        v: PROTOCOL_VERSION,
        jobId,
        code,
        message,
        ...(detail !== undefined ? { detail } : {}),
    };
}
// ---------------------------------------------------------------------------
// The correlation gate (DESIGN.md §5.2, constitutional)
// ---------------------------------------------------------------------------
/**
 * The single correlation gate. Returns true iff `msg` belongs to the job
 * identified by `jobId`.
 *
 * This is the ONE place the runtime decides whether a worker message may act on
 * a job. A late message from a cancelled or timed-out job carries that job's
 * (older) `jobId`; once the client has moved on and gates on a newer id, the
 * stale message compares unequal and is dropped — it can NEVER be attributed to
 * the newer job. Safety is by construction (exact id equality), not by timing
 * or scheduling: even a terminated worker's already-in-flight message is
 * rejected here the instant a newer job is active. `JobId`s are collision-proof
 * within a session ({@link newJobId}), so equality is exact identity, never
 * accidental aliasing.
 */
export function isForJob(msg, jobId) {
    return msg.jobId === jobId;
}
// ---------------------------------------------------------------------------
// Total validators for the worker→client trust boundary
//
// `parseWorkerMessage` is total: it returns `null` for every non-conforming
// input and never throws. It reconstructs each accepted message's ENVELOPE
// and record structure from validated fields into a FRESH object literal, so
// no attacker-controlled extra key or `__proto__` entry flows through at any
// object level. `Uint8Array` byte payloads are referenced, not copied, by
// design (the parser never reads their bytes; over the real structuredClone
// transport subclass identity is stripped anyway).
// ---------------------------------------------------------------------------
/** A non-null, non-array object we can read string keys from. */
function isPlainRecord(x) {
    return typeof x === 'object' && x !== null && !Array.isArray(x);
}
/** A non-empty string usable as a correlation token. Format is opaque here. */
function isJobIdString(x) {
    return typeof x === 'string' && x.length > 0;
}
/** A finite integer (exit codes, pass counts). */
function isInt(x) {
    return typeof x === 'number' && Number.isInteger(x);
}
/** A 1-based ordinal. */
function isPositiveInt(x) {
    return isInt(x) && x >= 1;
}
/** A finite, non-negative number. */
function isNonNegativeNumber(x) {
    return typeof x === 'number' && Number.isFinite(x) && x >= 0;
}
/** An array of strings (validated element-wise). */
function isStringArray(x) {
    return Array.isArray(x) && x.every((e) => typeof e === 'string');
}
function parseInitialized(_fields, jobId) {
    return { type: 'initialized', v: PROTOCOL_VERSION, jobId };
}
function parseLog(fields, jobId) {
    const stream = fields['stream'];
    const line = fields['line'];
    if (stream !== 'stdout' && stream !== 'stderr')
        return null;
    if (typeof line !== 'string')
        return null;
    return { type: 'log', v: PROTOCOL_VERSION, jobId, stream, line };
}
function parseProgressPhase(x) {
    if (!isPlainRecord(x))
        return null;
    switch (x['kind']) {
        case 'engine': {
            const pass = x['pass'];
            return isPositiveInt(pass) ? { kind: 'engine', pass } : null;
        }
        case 'bibtex8':
            return { kind: 'bibtex8' };
        case 'makeindex':
            return { kind: 'makeindex' };
        case 'xdvipdfmx':
            return { kind: 'xdvipdfmx' };
        default:
            return null;
    }
}
function parseProgress(fields, jobId) {
    const phase = parseProgressPhase(fields['phase']);
    if (phase === null)
        return null;
    return { type: 'progress', v: PROTOCOL_VERSION, jobId, phase };
}
function parseStats(x) {
    if (!isPlainRecord(x))
        return null;
    const passes = x['passes'];
    const elapsedMs = x['elapsedMs'];
    const bundlesLoaded = x['bundlesLoaded'];
    if (!isInt(passes) || passes < 0)
        return null;
    if (!isNonNegativeNumber(elapsedMs))
        return null;
    if (!isStringArray(bundlesLoaded))
        return null;
    return { passes, elapsedMs, bundlesLoaded: [...bundlesLoaded] };
}
function parseResult(fields, jobId) {
    const ok = fields['ok'];
    const exitCode = fields['exitCode'];
    const log = fields['log'];
    const pdf = fields['pdf'];
    const synctex = fields['synctex'];
    if (typeof ok !== 'boolean')
        return null;
    if (!isInt(exitCode))
        return null;
    if (typeof log !== 'string')
        return null;
    if (pdf !== undefined && !(pdf instanceof Uint8Array))
        return null;
    if (synctex !== undefined && !(synctex instanceof Uint8Array))
        return null;
    const stats = parseStats(fields['stats']);
    if (stats === null)
        return null;
    return {
        type: 'result',
        v: PROTOCOL_VERSION,
        jobId,
        ok,
        exitCode,
        log,
        stats,
        ...(pdf !== undefined ? { pdf } : {}),
        ...(synctex !== undefined ? { synctex } : {}),
    };
}
function isFatalCode(x) {
    return typeof x === 'string' && FATAL_CODES.includes(x);
}
function parseFatal(fields, jobId) {
    const code = fields['code'];
    const message = fields['message'];
    const detail = fields['detail'];
    if (!isFatalCode(code))
        return null;
    if (typeof message !== 'string')
        return null;
    if (detail !== undefined && typeof detail !== 'string')
        return null;
    return {
        type: 'fatal',
        v: PROTOCOL_VERSION,
        jobId,
        code,
        message,
        ...(detail !== undefined ? { detail } : {}),
    };
}
/**
 * Per-`type` parser table. `satisfies Record<WorkerMessage['type'], …>` locks it
 * to the union: adding a worker message variant without a parser here (or a
 * parser without a variant) fails to typecheck — the switch equivalent could
 * not enforce this because the incoming `type` is `unknown`.
 */
const WORKER_PARSERS = {
    initialized: parseInitialized,
    log: parseLog,
    progress: parseProgress,
    result: parseResult,
    fatal: parseFatal,
};
/**
 * Validate and normalise a value received from the worker.
 *
 * Total: returns `null` for every non-conforming input and never throws. The
 * happy and reject paths use only non-throwing operations, and a top-level
 * backstop guarantees totality even against exotic inputs (e.g. a throwing
 * getter) that could never survive `structuredClone` on the real transport but
 * make the "never throws" contract unconditional. Rejects a wrong or missing
 * `v`, a missing/blank `jobId`, an unknown `type`, and any per-type shape
 * violation; accepted messages are rebuilt as fresh literals (no pass-through of
 * attacker keys or prototypes).
 */
export function parseWorkerMessage(data) {
    try {
        if (!isPlainRecord(data))
            return null;
        if (data['v'] !== PROTOCOL_VERSION)
            return null;
        const jobId = data['jobId'];
        if (!isJobIdString(jobId))
            return null;
        const type = data['type'];
        if (typeof type !== 'string')
            return null;
        // Own-key guard: a plain-object table lookup walks the prototype chain,
        // so a hostile `type` like "constructor" or "toString" would resolve to
        // Object.prototype members — `Object(data, jobId)` even returns the
        // attacker's object BY REFERENCE. Object.hasOwn (ES2022) closes it.
        const parser = Object.hasOwn(WORKER_PARSERS, type)
            ? WORKER_PARSERS[type]
            : undefined;
        return parser ? parser(data, jobId) : null;
    }
    catch {
        return null;
    }
}
// ---------------------------------------------------------------------------
// Total validator for the client→worker trust boundary
//
// `parseClientMessage` mirrors `parseWorkerMessage` in the OTHER direction: the
// worker cannot assume the two `init`/`compile` envelopes it receives are
// well-formed just because our own client mints them (a hostile page in the
// same realm can post to the Worker too — DESIGN.md §5.2/§10 defence in depth).
// It is total (returns `null`, never throws) and rebuilds each accepted message
// as a FRESH literal, so no attacker-controlled extra key or `__proto__` entry
// survives. `Uint8Array` file payloads are referenced, not copied (the parser
// never reads their bytes; structuredClone already stripped subclass identity).
//
// The validated inventory keeps only the fields the WORKER needs to locate
// assets (`path`, plus `bytes`/`sha256`/`role` when validly typed); item 4's
// forward-compat schema extras (M4 provided-package indexes, consumed
// client-side) are intentionally dropped here rather than passed through.
// ---------------------------------------------------------------------------
/** The v1 engine identifiers, as data (keeps {@link isEngineName} and {@link EngineName} from drifting). */
const ENGINE_NAMES = ['xetex', 'pdftex', 'luatex'];
function isEngineName(x) {
    return typeof x === 'string' && ENGINE_NAMES.includes(x);
}
function isAutoOff(x) {
    return x === 'auto' || x === 'off';
}
function isPassPolicy(x) {
    return x === 'auto' || (isInt(x) && x >= 1 && x <= 5);
}
function isProjectFile(x) {
    return typeof x === 'string' || x instanceof Uint8Array;
}
function isNonEmptyString(x) {
    return typeof x === 'string' && x.length > 0;
}
/**
 * A safe project-relative path: non-empty, and every `/`-segment is a plain
 * name — no `..` (directory traversal that would escape the job dir and persist
 * across jobs) and no empty segment (which signals an absolute path, a leading/
 * trailing slash, or a `//`). This is the trust-boundary bar (item 3): staging
 * or `chdir`-ing an unvalidated `../…`/`/…` path could write outside the
 * remounted MEMFS job dir or steer the working directory into `/texlive`.
 */
function isSafeProjectPath(x) {
    if (typeof x !== 'string' || x.length === 0)
        return false;
    for (const segment of x.split('/')) {
        if (segment === '' || segment === '..')
            return false;
    }
    return true;
}
/** Rebuild a validated `path → contents` map; skip `__proto__`, reject unsafe paths. */
function parseProjectFiles(x) {
    if (!isPlainRecord(x))
        return null;
    const out = {};
    for (const key of Object.keys(x)) {
        if (key === '__proto__')
            continue; // never assign through the prototype slot
        if (!isSafeProjectPath(key))
            return null; // reject traversal / absolute / empty-segment keys
        const value = x[key];
        if (!isProjectFile(value))
            return null;
        out[key] = value; // bytes referenced, not copied (by design)
    }
    return out;
}
/** Rebuild one inventory entry: `path` required, known metadata + `url` carried when validly typed, extras dropped. */
function parseAssetEntry(x) {
    if (!isPlainRecord(x))
        return null;
    if (!isNonEmptyString(x['path']))
        return null;
    const bytes = x['bytes'];
    const sha256 = x['sha256'];
    const role = x['role'];
    const url = x['url'];
    return {
        path: x['path'],
        ...(isInt(bytes) && bytes >= 0 ? { bytes } : {}),
        ...(typeof sha256 === 'string' ? { sha256 } : {}),
        ...(typeof role === 'string' ? { role } : {}),
        // The client's locateAsset override (DESIGN.md §5.1). Carried ONLY when a
        // non-empty string — a blank/typed-wrong url is dropped so the worker falls
        // back to baseUrl+path rather than fetching `''`. Not a filesystem key.
        ...(isNonEmptyString(url) ? { url } : {}),
    };
}
/** Rebuild one manifest bundle entry: `name` required; known metadata carried when validly typed, extras dropped. */
function parseBundleManifestEntry(x) {
    if (!isPlainRecord(x))
        return null;
    if (!isNonEmptyString(x['name']))
        return null;
    const files = x['files'];
    const bytes = x['bytes'];
    const provides = x['provides'];
    const aliasOf = x['aliasOf'];
    return {
        name: x['name'],
        ...(isStringArray(files) ? { files: [...files] } : {}),
        ...(isInt(bytes) && bytes >= 0 ? { bytes } : {}),
        ...(isStringArray(provides) ? { provides: [...provides] } : {}),
        ...(isNonEmptyString(aliasOf) ? { aliasOf } : {}),
    };
}
/** Rebuild the manifest's texlive snapshot: a plain record whose known fields are carried when validly typed (may be empty). */
function parseTexliveSnapshot(x) {
    if (!isPlainRecord(x))
        return null;
    const release = x['release'];
    const tlpdbRevision = x['tlpdbRevision'];
    const sourceDateEpoch = x['sourceDateEpoch'];
    const freeze = x['freeze'];
    return {
        ...(isNonEmptyString(release) ? { release } : {}),
        ...(isInt(tlpdbRevision) ? { tlpdbRevision } : {}),
        ...(isInt(sourceDateEpoch) ? { sourceDateEpoch } : {}),
        ...(isNonEmptyString(freeze) ? { freeze } : {}),
    };
}
function parseAssetsInventory(x) {
    if (!isPlainRecord(x))
        return null;
    const rawAssets = x['assets'];
    if (!Array.isArray(rawAssets))
        return null;
    const assets = [];
    for (const raw of rawAssets) {
        const entry = parseAssetEntry(raw);
        if (entry === null)
            return null;
        assets.push(entry);
    }
    const schemaVersion = x['schemaVersion'];
    const generated = x['generated'];
    // schemaVersion-2 (manifest.json) additions. Informational / on-demand data —
    // NOT load-critical (the worker still loads by role from `assets`), so a
    // malformed field is dropped rather than failing the whole inventory: `bundles`
    // keeps only well-formed entries, `engines` is carried only as a string[], and
    // `texliveSnapshot` only as a record. This keeps the trust boundary total while
    // staying forward-compatible with a hand-written or future-schema manifest.
    const engines = x['engines'];
    const rawBundles = x['bundles'];
    const rawSnapshot = x['texliveSnapshot'];
    let bundles;
    if (Array.isArray(rawBundles)) {
        bundles = [];
        for (const raw of rawBundles) {
            const entry = parseBundleManifestEntry(raw);
            if (entry !== null)
                bundles.push(entry);
        }
    }
    const snapshot = parseTexliveSnapshot(rawSnapshot);
    return {
        ...(isInt(schemaVersion) ? { schemaVersion } : {}),
        ...(typeof generated === 'string' ? { generated } : {}),
        ...(snapshot !== null ? { texliveSnapshot: snapshot } : {}),
        ...(isStringArray(engines) ? { engines: [...engines] } : {}),
        ...(bundles !== undefined ? { bundles } : {}),
        assets,
    };
}
function parseBundleSelection(x) {
    if (!isPlainRecord(x))
        return null;
    const preload = x['preload'];
    const onDemand = x['onDemand'];
    if (!isStringArray(preload) || !isStringArray(onDemand))
        return null;
    return { preload: [...preload], onDemand: [...onDemand] };
}
function parseAssetsConfig(x) {
    if (!isPlainRecord(x))
        return null;
    if (!isNonEmptyString(x['baseUrl']))
        return null;
    const inventory = parseAssetsInventory(x['inventory']);
    if (inventory === null)
        return null;
    const bundles = parseBundleSelection(x['bundles']);
    if (bundles === null)
        return null;
    return { baseUrl: x['baseUrl'], inventory, bundles };
}
function parseInit(fields, jobId) {
    const assets = parseAssetsConfig(fields['assets']);
    if (assets === null)
        return null;
    return { type: 'init', v: PROTOCOL_VERSION, jobId, assets };
}
function parseCompile(fields, jobId) {
    const files = parseProjectFiles(fields['files']);
    if (files === null)
        return null;
    const entry = fields['entry'];
    const engine = fields['engine'];
    const passes = fields['passes'];
    const bibliography = fields['bibliography'];
    const index = fields['index'];
    const synctex = fields['synctex'];
    // `entry` steers the engine's chdir + jobname; hold it to the same safe-path
    // bar as the file keys so `../x.tex` / `/etc/x` cannot escape the job dir.
    if (!isSafeProjectPath(entry))
        return null;
    if (!isEngineName(engine))
        return null;
    if (!isPassPolicy(passes))
        return null;
    if (!isAutoOff(bibliography))
        return null;
    if (!isAutoOff(index))
        return null;
    if (typeof synctex !== 'boolean')
        return null;
    return {
        type: 'compile',
        v: PROTOCOL_VERSION,
        jobId,
        files,
        entry,
        engine,
        passes,
        bibliography,
        index,
        synctex,
    };
}
/**
 * Per-`type` client parser table. `satisfies Record<ClientMessage['type'], …>`
 * locks it to the client union — adding a client message variant without a
 * parser (or vice versa) fails to typecheck.
 */
const CLIENT_PARSERS = {
    init: parseInit,
    compile: parseCompile,
};
/**
 * Validate and normalise a value received by the worker from the client.
 *
 * Total (returns `null` for every non-conforming input, never throws) with the
 * same guarantees as {@link parseWorkerMessage}: a wrong/missing `v`, a
 * missing/blank `jobId`, an unknown `type`, a worker→client `type`
 * (`initialized`/`log`/`progress`/`result`/`fatal`), a prototype-inherited
 * `type` (`Object.hasOwn` guard), and any per-type shape violation are all
 * rejected; accepted messages are rebuilt as fresh literals.
 */
export function parseClientMessage(data) {
    try {
        if (!isPlainRecord(data))
            return null;
        if (data['v'] !== PROTOCOL_VERSION)
            return null;
        const jobId = data['jobId'];
        if (!isJobIdString(jobId))
            return null;
        const type = data['type'];
        if (typeof type !== 'string')
            return null;
        const parser = Object.hasOwn(CLIENT_PARSERS, type)
            ? CLIENT_PARSERS[type]
            : undefined;
        return parser ? parser(data, jobId) : null;
    }
    catch {
        return null;
    }
}
// ---------------------------------------------------------------------------
// Transferability
// ---------------------------------------------------------------------------
/**
 * The `ArrayBuffer`s a message may hand to `postMessage(msg, transfer)` to move
 * (zero-copy) instead of clone. Returns the buffers underlying any `Uint8Array`
 * payloads — compile inputs (`files`) and result outputs (`pdf`/`synctex`) —
 * de-duplicated (transferring one buffer twice throws) and excluding any
 * `SharedArrayBuffer` (not transferable; and DESIGN §10 rules SAB out anyway).
 *
 * Every payload is structured-clone safe, so transfer is always OPTIONAL — a
 * caller that omits the transfer list still gets a correct (copied) message.
 *
 * HAZARD a caller must know: transferring the buffer under a subarray view
 * detaches the ENTIRE backing buffer — bytes outside the view and every other
 * view sharing it (e.g. several `files` packed into one large buffer) become
 * unusable on the sending side, silently. Only pass the transfer list when
 * every payload owns its buffer; otherwise clone (omit the list).
 */
export function transferablesOf(msg) {
    const out = [];
    const seen = new Set();
    switch (msg.type) {
        case 'compile':
            for (const file of Object.values(msg.files)) {
                if (file instanceof Uint8Array)
                    collectBuffer(out, seen, file);
            }
            break;
        case 'result':
            if (msg.pdf)
                collectBuffer(out, seen, msg.pdf);
            if (msg.synctex)
                collectBuffer(out, seen, msg.synctex);
            break;
        default:
            break;
    }
    return out;
}
function collectBuffer(out, seen, view) {
    const buffer = view.buffer;
    if (buffer instanceof ArrayBuffer && !seen.has(buffer)) {
        seen.add(buffer);
        out.push(buffer);
    }
}
//# sourceMappingURL=protocol.js.map