import { createTypesetter } from "./vendor/src/index.js";
let ready;
async function init() {
  const [tex, packages] = await Promise.all([
    createTypesetter({
      assetsBaseUrl: new URL("tex/", location.href).href,
      workerUrl: "vendor/worker.js",
      bundles: { preload: ["core"], onDemand: [] },
    }),
    fetch("tex/extras.json").then((r) => r.json()),
  ]);
  const extras = Object.fromEntries(
    Object.entries(packages).map(([k, v]) => [
      k,
      Uint8Array.from(atob(v), (c) => c.charCodeAt(0)),
    ]),
  );
  return { tex, extras };
}
export async function typeset(files, entry, engine) {
  try {
    const { tex, extras } = await (ready ??= init());
    const input = Object.fromEntries(
      Object.entries({ ...extras, ...files }).map(([k, v]) => [
        k,
        typeof v === "string" ? v : v.slice(),
      ]),
    );
    const job = tex.typeset({ engine, entry, files: input });
    const timer = setTimeout(() => job.cancel(), 45000);
    try {
      return await job.done;
    } finally {
      clearTimeout(timer);
    }
  } catch (e) {
    ready?.then(
      (x) => x.tex.dispose(),
      () => {},
    );
    ready = null;
    throw e;
  }
}
