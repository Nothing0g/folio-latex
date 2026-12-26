// The sync client holds the active token in memory. The UI manages opt-in persistence.
const repo = "Nothing0g/folio-resumes";
const api = "https://api.github.com/repos/" + repo;
const utf8 = new TextEncoder();
const data = (value) =>
  typeof value === "string" ? utf8.encode(value) : value;
const hex = (buffer) =>
  Array.from(new Uint8Array(buffer), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
async function hash(bytes) {
  const b = data(bytes);
  const input = await new Blob(["blob " + b.length + "\0", b]).arrayBuffer();
  return hex(await crypto.subtle.digest("SHA-1", input));
}
function base64(bytes) {
  let raw = "";
  for (let offset = 0; offset < bytes.length; offset += 16384)
    raw += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return btoa(raw);
}
function keyFor(q) {
  return (
    (q.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 46)
      .replace(/-$/, "") || "resume") +
    "-" +
    crypto.randomUUID().slice(0, 10)
  );
}
const metadata = ".folio.json";
function checkPath(k) {
  if (
    !k ||
    k === metadata ||
    k.length > 250 ||
    k
      .split("/")
      .some(
        (x) =>
          !x ||
          x === "." ||
          x === ".." ||
          x in Object.prototype ||
          /^(?:\.git|\.github)$/i.test(x) ||
          /[\\:\x00-\x1f]/.test(x),
      )
  )
    throw Error("Unsupported project file path. Rename it before syncing.");
}
async function describe(q) {
  const files = {};
  const binary = [];
  for (let [k, v] of Object.entries(q.files)) {
    checkPath(k);
    files[k] = await hash(v);
    if (typeof v !== "string") binary.push(k);
  }
  const info = {
    format: 1,
    name: q.name,
    entry: q.entry,
    engine: q.engine,
    binary: binary.sort(),
  };
  const content = await hash(
    JSON.stringify([
      info,
      Object.entries(files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ]),
  );
  return { info, files, content };
}
function stamp(dir, id) {
  const prefix = "latex/" + id + "/";
  return JSON.stringify(
    dir
      .filter(
        (f) =>
          f.type === "blob" &&
          (f.path.startsWith(prefix) || f.path === "pdf/" + id + ".pdf"),
      )
      .map((f) => [f.path, f.sha])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}
export function githubSync(host) {
  let session = null,
    running = false,
    again = false,
    timer,
    lastHead,
    dirty = true;
  const set = host.status;
  function disconnect() {
    session?.controller.abort();
    session = null;
    clearTimeout(timer);
    lastHead = null;
    dirty = true;
    set("Disconnected", "local");
  }
  function schedule() {
    dirty = true;
    if (!session) return;
    clearTimeout(timer);
    set("Changes pending", "pending");
    timer = setTimeout(() => run(), 4200);
  }
  async function connect(token) {
    disconnect();
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(token))
      throw Error("Use a fine-grained GitHub token.");
    const controller = new AbortController();
    async function request(path, body, method = body ? "POST" : "GET") {
      const r = await fetch(api + path, {
        method,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(90000),
        ]),
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!r.ok) {
        if (r.status === 401) {
          const error = Error("Token expired or revoked. Reconnect GitHub.");
          error.expired = true;
          if (session === s && s.ready) {
            disconnect();
            host.expired(error.message);
          }
          throw error;
        }
        if (r.status === 404 || r.status === 403)
          throw Error(
            "Check private repository access, Contents read/write permission and API limits.",
          );
        if (r.status === 422 || r.status === 409)
          throw Error(
            "GitHub rejected this update. Your local copy is safe. Retry sync.",
          );
        throw Error("GitHub returned " + r.status + ". Retry sync.");
      }
      return r.json();
    }
    const s = { controller, request };
    session = s;
    set("Checking access…", "pending");
    try {
      const r = await request("");
      if (session !== s) return false;
      if (
        !r.private ||
        r.full_name.toLowerCase() !== repo.toLowerCase() ||
        !r.permissions?.push
      )
        throw Error("Sync needs write access to the private repository.");
      s.ready = true;
    } catch (e) {
      if (session === s) disconnect();
      throw e;
    }
    await run(true);
    return session === s && s.ready;
  }
  async function run(force = false) {
    const s = session;
    if (!s?.ready) return;
    if (running) {
      again = true;
      return;
    }
    if (!navigator.onLine) {
      set("Offline · saved locally", "pending");
      return;
    }
    running = true;
    clearTimeout(timer);
    const get = s.request;
    try {
      if (dirty || force) set("Syncing…", "pending");
      // Fail closed if the destination has been made public.
      const repoInfo = await get("");
      if (
        !repoInfo.private ||
        repoInfo.full_name.toLowerCase() !== repo.toLowerCase()
      )
        throw Error("Sync paused. The repository must be private.");
      const ref = await get("/git/ref/heads/main");
      const head = ref.object.sha;
      if (!dirty && !force && head === lastHead) {
        set("Synced · " + new Date().toLocaleTimeString(), "ok");
        return;
      }
      dirty = false;
      const base = (await get("/git/commits/" + head)).tree.sha;
      const listing = await get("/git/trees/" + base + "?recursive=1");
      if (listing.truncated)
        throw Error("Repository file list incomplete. Sync paused.");
      const dir = listing.tree,
        index = new Map(dir.map((f) => [f.path, f]));
      const ids = dir
        .map((f) => f.path.match(/^latex\/([a-z0-9-]+)\/\.folio\.json$/)?.[1])
        .filter(Boolean);
      const changes = [],
        updates = [];
      const projects = host.projects().slice();
      const ensure = () => {
        if (session !== s || s.controller.signal.aborted)
          throw Error("Disconnected");
      };
      async function blob(path) {
        const file = index.get(path);
        if (!file || file.size > 32000000 || file.mode !== "100644")
          throw Error("Unsupported GitHub file.");
        let r = await get("/git/blobs/" + file.sha);
        if (r.encoding !== "base64") throw Error("Cannot decode GitHub file.");
        return Uint8Array.from(atob(r.content), (c) => c.charCodeAt(0));
      }
      async function read(id) {
        const prefix = "latex/" + id + "/";
        let info = JSON.parse(
          new TextDecoder().decode(await blob(prefix + metadata)),
        );
        if (
          info.format !== 1 ||
          typeof info.name !== "string" ||
          !Array.isArray(info.binary) ||
          !["pdftex", "xetex"].includes(info.engine)
        )
          throw Error("Invalid Folio metadata.");
        const files = {};
        for (let f of dir) {
          if (
            !f.path.startsWith(prefix) ||
            f.type !== "blob" ||
            f.path === prefix + metadata
          )
            continue;
          let k = f.path.slice(prefix.length);
          checkPath(k);
          let b = await blob(f.path);
          files[k] = info.binary.includes(k) ? b : new TextDecoder().decode(b);
        }
        if (typeof files[info.entry] !== "string")
          throw Error("Missing main document on GitHub.");
        const q = {
          name: info.name,
          entry: info.entry,
          engine: info.engine,
          file: info.entry,
          files,
          versions: [],
        };
        q.cloud = {
          id,
          stamp: stamp(dir, id),
          content: (await describe(q)).content,
          pdf: info.pdf,
        };
        return q;
      }
      for (let id of ids) {
        let q = projects.find((v) => v.cloud?.id === id);
        if (q?.cloud?.stamp === stamp(dir, id)) continue;
        const remote = await read(id);
        ensure();
        if (!q) {
          if (!host.ignored(id)) host.add(remote);
          continue;
        }
        if (!host.projects().includes(q)) continue;
        const local = await describe(structuredClone(q));
        ensure();
        if (dirty) {
          again = true;
          return;
        }
        if (local.content === remote.cloud.content) {
          q.cloud = remote.cloud;
          host.persist();
          continue;
        }
        if (local.content !== q.cloud.content) {
          host.conflict(q);
          q.cloud = null;
          host.add(remote);
        } else host.replace(q, remote);
      }
      async function put(path, v, sha) {
        if (index.get(path)?.sha === sha) return;
        const item = { path, mode: "100644", type: "blob" };
        if (typeof v === "string" && v.length < 250000) item.content = v;
        else
          item.sha = (
            await get("/git/blobs", {
              content: base64(data(v)),
              encoding: "base64",
            })
          ).sha;
        changes.push(item);
      }
      for (let q of projects) {
        if (!host.projects().includes(q) || (host.isDemo(q) && !q.cloud))
          continue;
        const snap = structuredClone(q);
        const id = snap.cloud?.id || keyFor(q);
        if (snap.cloud && !ids.includes(id))
          throw Error(
            "A project was removed from GitHub. Duplicate your local copy to restore it.",
          );
        const pdf = host.pdf(q);
        const { info, files, content } = await describe(snap);
        ensure();
        if (
          snap.cloud?.content === content &&
          (!pdf || snap.cloud.pdf === content)
        )
          continue;
        const prefix = "latex/" + id + "/";
        if (!snap.cloud && dir.some((f) => f.path.startsWith(prefix)))
          throw Error("Folder name collision. Retry sync.");
        for (let [k, v] of Object.entries(snap.files))
          await put(prefix + k, v, files[k]);
        for (let f of dir)
          if (
            f.type === "blob" &&
            f.path.startsWith(prefix) &&
            f.path !== prefix + metadata &&
            !Object.hasOwn(files, f.path.slice(prefix.length))
          )
            changes.push({
              path: f.path,
              type: "blob",
              mode: "100644",
              sha: null,
            });
        info.pdf = pdf ? content : snap.cloud?.pdf || null;
        const meta = JSON.stringify(info, null, 2) + "\n";
        await put(prefix + metadata, meta, await hash(meta));
        if (pdf) await put("pdf/" + id + ".pdf", pdf, await hash(pdf));
        updates.push({ q, id, content, pdf: info.pdf });
      }
      ensure();
      if (changes.length) {
        const tree = await get("/git/trees", {
          base_tree: base,
          tree: changes,
        });
        const commit = await get("/git/commits", {
          message: "Sync Folio projects",
          tree: tree.sha,
          parents: [head],
        });
        // A concurrent push invalidates this commit. Never force an update.
        await get(
          "/git/refs/heads/main",
          { sha: commit.sha, force: false },
          "PATCH",
        );
        lastHead = commit.sha;
        for (let item of changes) {
          if (item.sha === null) index.delete(item.path);
          else
            index.set(item.path, {
              ...item,
              sha: item.sha || (await hash(item.content)),
            });
        }
      } else lastHead = head;
      ensure();
      for (let { q, id, content, pdf } of updates)
        q.cloud = { id, content, pdf, stamp: stamp([...index.values()], id) };
      host.persist();
      if (dirty) again = true;
      else set("Synced · " + new Date().toLocaleTimeString(), "ok");
    } catch (e) {
      dirty = true;
      if (s === session)
        set(
          e.message === "Failed to fetch"
            ? "Network unavailable · will retry"
            : e.message,
          "error",
        );
    } finally {
      running = false;
      if (again) {
        again = false;
        clearTimeout(timer);
        timer = setTimeout(() => run(true), 1000);
      }
    }
  }
  window.addEventListener("online", () => run(true));
  window.addEventListener("offline", () => {
    if (session) set("Offline · saved locally", "pending");
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) run();
  });
  setInterval(() => {
    if (!document.hidden) run();
  }, 45000);
  return {
    async savedPdf(q) {
      const s=session, cloud=q.cloud;
      if(!s?.ready || !cloud?.pdf || cloud.content!==cloud.pdf || !/^[a-z0-9-]+$/.test(cloud.id))return;
      const path="pdf/"+cloud.id+".pdf";
      const sha=JSON.parse(cloud.stamp).find(([k])=>k===path)?.[1];
      if(!/^[a-f0-9]{40}$/.test(sha)|| (await describe(q)).content!==cloud.content)return;
      const file=await s.request("/git/blobs/"+sha);
      if(file.encoding!=="base64"||file.size>32000000)throw Error("Unable to copy a GitHub PDF.");
      if(q.cloud===cloud&&session===s&&(await describe(q)).content===cloud.content)
        return Uint8Array.from(atob(file.content),c=>c.charCodeAt(0));
    },
    busy:()=>running,
    connect,
    disconnect,
    schedule,
    run,
    connected: () => !!session?.ready,
  };
}
