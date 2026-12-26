// Assemble a static site. Node 22+, curl and tar are needed only at build time.
const fs = require("node:fs"),
  crypto = require("node:crypto");
const run = require("node:child_process").execFileSync;
const site = "dist/",
  vendor = site + "vendor/",
  tex = site + "tex/";
for (let dir of [vendor + "src", tex, ".build"])
  fs.mkdirSync(dir, { recursive: true });
for (let f of [
  "CNAME",
  "app.js",
  "assistant.js",
  "writing.js",
  "model-worker.js",
  "job-link.js",
  "tailor.js",
  "local-ai.js",
  "outreach.js",
  "people.js",
  "workmail.js",
  "outreach.css",
  "messages.js",
  "engine.js",
  "sync.js",
  "drive.js",
  "index.html",
  "style.css",
  "resume.tex",
  "mark.svg",
])
  fs.copyFileSync(f, site + f);
function copy(pkg, paths) {
  const dir = "node_modules/" + pkg + "/";
  fs.copyFileSync(
    dir + "LICENSE",
    vendor + pkg.split("/").pop() + "-LICENSE.txt",
  );
  for (let file of paths.split(" "))
    fs.copyFileSync(dir + file, vendor + file.split("/").pop());
}
copy(
  "codemirror",
  "lib/codemirror.js lib/codemirror.css mode/stex/stex.js addon/selection/active-line.js addon/edit/closebrackets.js addon/search/searchcursor.js addon/hint/show-hint.js addon/hint/show-hint.css addon/comment/comment.js",
);
copy("fflate", "umd/index.js");
copy("pdfjs-dist", "build/pdf.min.mjs build/pdf.worker.min.mjs");
copy("lucide", "dist/umd/lucide.min.js");
copy("wasmtex", "dist/worker.js");
for (let file of fs.readdirSync("node_modules/wasmtex/dist/src"))
  if (file.endsWith(".js"))
    fs.copyFileSync(
      "node_modules/wasmtex/dist/src/" + file,
      vendor + "src/" + file,
    );
for (let font of ["inter", "jetbrains-mono"])
  copy(
    "@fontsource-variable/" + font,
    "files/" + font + "-latin-wght-normal.woff2",
  );
const archive = ".build/assets.tgz";
if (!fs.existsSync(archive))
  run("curl", [
    "--retry",
    "3",
    "-fsSL",
    "https://github.com/bofeizhu/wasmtex/releases/download/assets-v0.1.1/wasmtex-assets-0.1.1.tar.gz",
    "-o",
    archive,
  ]);
if (
  crypto.createHash("sha256").update(fs.readFileSync(archive)).digest("hex") !==
  "235d81a7427d3c550b551b1fc03cb9e6b055fa199cb506c8e8a1e2492860e150"
)
  throw Error("Unexpected WasmTeX archive checksum");
run("tar", ["-xf", archive, "-C", ".build"]);
for (let file of [
  "core.js",
  "core.data",
  "busytex.js",
  "busytex.wasm",
  "assets.json",
  "licenses.json",
  "manifest.json",
  "formats",
])
  fs.cpSync(".build/" + file, tex + file, { recursive: true });
// Extract selected extra TeX files from the academic bundle's 2 KiB LZ4 blocks.
require("./packages.cjs");
