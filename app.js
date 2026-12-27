import { parseProfile, rank, candidates, fits } from "./tailor.js?v=4";
import { decision, refine } from "./local-ai.js?v=1";
import { cover, edit, lookupOptions } from "./assistant.js?v=7";
import { jobLookup } from "./job-link.js";
import { openOutreach, remember, badge } from "./outreach.js?v=5";
import { githubSync } from "./sync.js?v=drive1";
import { googleWorkspace, extras, snapshot as driveSnapshot } from "./drive.js?v=4";
import {sessionStore} from "./drive-session.js?v=2";
import {renewalService} from "./drive-renewal.js?v=1";
const googleRenewal=renewalService();
import { typeset } from "./engine.js";
import * as pdfjs from "./vendor/pdf.min.mjs";
pdfjs.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.mjs";
const $ = (s) => document.querySelector(s),
  el = (t) => document.createElement(t);
const dlg = $("dialog"),
  box = $("#body"),
  paper = $("#paper"),
  pages = $("#pages"),
  status = $("#status");
const icons = () => lucide.createIcons();
function button(parent, icon, title, fn, label = "") {
  let b = el("button");
  b.title = title;
  b.setAttribute("aria-label", title);
  if (icon) {
    let i = el("i");
    i.dataset.lucide = icon;
    b.append(i);
  }
  b.append(label);
  b.onclick = fn;
  parent.append(b);
  return b;
}
function show(title) {
  box.replaceChildren();
  $("dialog h2").textContent = title;
  if (!dlg.open) dlg.showModal();
  queueMicrotask(icons);
}
function action(label, fn, icon, parent = box) {
  return button(parent, icon, label, fn, label);
}
function primary(label, fn) {
  action(label, fn).className = "primary";
}
function note(t) {
  let n = el("small");
  n.textContent = t;
  box.append(n);
}
function row() {
  let d = el("div");
  d.className = "row";
  box.append(d);
  return d;
}
function ask(title, value, fn) {
  show(title);
  let field = el("input");
  field.value = value;
  field.maxLength = 120;
  box.append(field);
  const go = () => {
    if (field.value.trim()) fn(field.value.trim());
  };
  primary("Save", go);
  field.onkeydown = (e) => {
    if (e.key === "Enter") go();
  };
  field.select();
}
function remove(title, fn) {
  show(title);
  note("This removes it from your workspace and any connected Google copy.");
  primary("Delete", () => {
    dlg.close();
    fn();
  });
  action("Cancel", () => dlg.close());
}
$("#close").onclick = () => dlg.close();
dlg.onclick = (e) => {
  if (
    (e.target === dlg && e.clientX < dlg.getBoundingClientRect().left) ||
    (e.target === dlg && e.clientX > dlg.getBoundingClientRect().right)
  )
    dlg.close();
};
let toastTimer;
function toast(t) {
  let d = $("#toast");
  d.textContent = t;
  d.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (d.hidden = true), 3000);
}
function download(name, data, type) {
  let a = el("a");
  a.download = name;
  a.href = URL.createObjectURL(new Blob([data], { type }));
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
let db, saveTimer;
const key = "folio:" + location.pathname.replace(/index\.html$/, "");
async function load() {
  return new Promise((resolve, reject) => {
    let req = indexedDB.open(key, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("studio");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      db = req.result;
      let q = db.transaction("studio").objectStore("studio").get("state");
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    };
  });
}
let state = await load().catch(() => null);
const demo = await fetch("resume.tex").then((r) => r.text());
function project(name, files, entry = "main.tex") {
  return { name, files, entry, file: entry, engine: "pdftex", versions: [] };
}
state ??= {
  projects: [project("My Resume", { "main.tex": demo })],
  current: 0,
  auto: true,
  size: 14,
  snippets: [],
};
let p = state.projects[state.current];
const latestPdf = new WeakMap();
let sync,drive;
for(const q of state.projects)if(q.savedPdf)latestPdf.set(q,q.savedPdf);
function save(now = false, localOnly = false) {
  if (!localOnly) sync?.schedule();
  clearTimeout(saveTimer);
  let s = $("#saved span");
  s.textContent = "Saving…";
  function write() {
    saveTimer = null;
    drive?.schedule();
    try {
      let tx = db.transaction("studio", "readwrite");
      tx.objectStore("studio").put(state, "state");
      tx.oncomplete = () => (s.textContent = "Saved");
      tx.onabort = failed;
    } catch {
      failed();
    }
  }
  function failed() {
    s.textContent = "Unsaved";
    toast("Storage unavailable. Export a ZIP to keep your work.");
  }
  if (now) write();
  else saveTimer = setTimeout(write, 220);
}
window.addEventListener("pagehide", () => {
  if (saveTimer) save(true);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && saveTimer) save(true);
});
let extracted = "",
  jobText = "";
let revision = 0,
  built = -1,
  busy = false,
  queued = false,
  timer,
  log = "",
  pdf,
  bytes,
  zoom = 1,
  drawId = 0;
function report(t, c = "") {
  status.textContent = t;
  status.className = c;
}
function changed() {
  p.modified = Date.now();
  queueExplorer();
  latestPdf.delete(p);
  delete p.savedPdf;
  revision++;
  save();
  $("#download").disabled = true;
  report("Changes pending");
  clearTimeout(timer);
  if (state.auto) timer = setTimeout(compile, 850);
}
async function compile() {
  clearTimeout(timer);
  if (busy) {
    queued = true;
    return;
  }
  busy = true;
  document.body.classList.add("busy");
  const rev = revision,
    start = performance.now();
  report("Compiling…");
  $("#loading").textContent = "Compiling your document…";
  try {
    const r = await typeset(p.files, p.entry, p.engine);
    if (rev !== revision) return;
    log = Array.isArray(r.log) ? r.log.join("\n") : String(r.log);
    if (!r.ok || !r.pdf)
      throw Error(
        r.diagnostics?.find((d) => d.severity === "error")?.message ||
          "Compilation failed",
      );
    const doc = await pdfjs.getDocument({
      data: r.pdf.slice(),
      isEvalSupported: false,
    }).promise;
    if (rev !== revision) {
      doc.destroy();
      return;
    }
    if ((p.onePage || String(p.files[p.entry]).startsWith("% Folio: one-page resume")) && !fits(doc.numPages,log)) {
      await doc.destroy();
      $("#download").disabled = true;
      latestPdf.delete(p);
      delete p.savedPdf;
      throw Error("Tailored resumes must fit one page without overflow. Shorten the source before downloading.");
    }
    pdf?.destroy();
    pdf = doc;
    bytes = r.pdf;
    built = rev;
    latestPdf.set(p, bytes);
    p.savedPdf=bytes;
    save(false,true);
    sync?.schedule();
    $("#download").disabled = false;
    $("#loading").hidden = true;
    const words = (await doc.getPage(1).then((page) => page.getTextContent()))
      .items;
    if (rev !== revision) return;
    let text = words.map((x) => x.str).join(" ");
    let count = words
      .map((x) => x.str)
      .join(" ")
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    for (let i = 2; i <= doc.numPages; i++) {
      let data = await (await doc.getPage(i)).getTextContent();
      text += "\n" + data.items.map((x) => x.str).join(" ");
      count += data.items
        .map((x) => x.str)
        .join(" ")
        .split(/\s+/)
        .filter(Boolean).length;
    }
    if (rev !== revision) return;
    extracted = text;
    $("#words").textContent = count + " words";
    $("#page").textContent =
      doc.numPages + (doc.numPages === 1 ? " page" : " pages");
    report(
      "Compiled in " + ((performance.now() - start) / 1000).toFixed(2) + "s",
      "ok",
    );
    await draw();
  } catch (e) {
    if (rev !== revision) return;
    log = e.message + "\n\n" + log;
    report("Error · View log", "error");
    $("#loading").textContent = "Open the log for details";
    if (pdf) toast("Showing the last successful PDF");
  } finally {
    busy = false;
    document.body.classList.remove("busy");
    if (queued) {
      queued = false;
      compile();
    }
  }
}
async function draw() {
  const id = ++drawId,
    doc = pdf;
  if (!doc || !paper.clientWidth) return;
  const width =
    Math.min(890, paper.clientWidth - (mobile.matches ? 16 : 64)) * zoom;
  const group = document.createDocumentFragment();
  for (let i = 1; i <= doc.numPages; i++) {
    if (id !== drawId) return;
    let page = await doc.getPage(i),
      c = el("canvas");
    let viewport = page.getViewport({
      scale: Math.min(width * 2.3, 2600) / page.getViewport({ scale: 1 }).width,
    });
    c.width = viewport.width;
    c.height = viewport.height;
    c.style.width = width + "px";
    await page.render({ canvasContext: c.getContext("2d"), viewport }).promise;
    group.append(c);
  }
  if (id === drawId) {
    if (!pages.childElementCount) pages.classList.add("enter");
    pages.replaceChildren(group);
    updatePageNumber();
  }
}
let resize;
new ResizeObserver(() => {
  clearTimeout(resize);
  resize = setTimeout(() => {
    cm.refresh();
    draw();
  }, 100);
}).observe($("main"));
function setZoom(n) {
  zoom = Math.min(2.5, Math.max(0.4, n));
  percent.textContent = Math.round(zoom * 100) + "%";
  draw();
}
function sep(parent) {
  let s = el("div");
  s.className = "sep";
  parent.append(s);
}
const paging = $("#paging");
let activePage = 1;
function updatePageNumber() {
  const nodes = pages.children;
  paging.hidden = nodes.length < 2;
  if (paging.hidden) return;
  const middle = paper.scrollTop + paper.clientHeight / 2;
  activePage = 1;
  for (let i = 1; i < nodes.length; i++)
    if (nodes[i].offsetTop <= middle) activePage = i + 1;
  $("#pageNumber").textContent = activePage + " / " + nodes.length;
  paging.firstElementChild.disabled = activePage === 1;
  paging.lastElementChild.disabled = activePage === nodes.length;
}
function goPage(n) {
  const c = pages.children[n - 1];
  if (c)
    paper.scrollTo({
      top: c.offsetTop - 12,
      behavior: matchMedia("(prefers-reduced-motion:reduce)").matches
        ? "instant"
        : "smooth",
    });
}
button(paging, "chevron-up", "Previous page", () => goPage(activePage - 1));
button(paging, null, "Go to page", () =>
  ask("Go to page", String(activePage), (v) => {
    let n = Number(v);
    if (Number.isInteger(n) && n >= 1 && n <= pages.children.length) {
      dlg.close();
      goPage(n);
    } else note("Enter a page number from 1 to " + pages.children.length);
  }),
).id = "pageNumber";
button(paging, "chevron-down", "Next page", () => goPage(activePage + 1));
paper.addEventListener("scroll", updatePageNumber, { passive: true });
const z = $("#zoom");
button(z, "minus", "Zoom out", () => setZoom(zoom - 0.1));
const percent = button(z, null, "Reset zoom", () => setZoom(1), "100%");
button(z, "plus", "Zoom in", () => setZoom(zoom + 0.1));
sep(z);
button(z, "maximize", "Fit page", async () => {
  if (!pdf) return;
  let v = (await pdf.getPage(1)).getViewport({ scale: 1 });
  setZoom(
    Math.min(
      1,
      ((paper.clientHeight - 54) * v.width) /
        v.height /
        Math.min(890, paper.clientWidth - (mobile.matches ? 16 : 64)),
    ),
  );
});
button(z, "expand", "Toggle full preview", () =>
  layout($("main").className === "preview" ? "split" : "preview"),
);
const mobile = matchMedia("(max-width:800px)");
function layout(view) {
  if (view === "split" && mobile.matches) view = "source";
  $("main").className = view;
  for (let b of $("#views").children)
    b.classList.toggle("selected", b.dataset.view === view);
  requestAnimationFrame(() => {
    cm.refresh();
    draw();
  });
}
for (let [view, icon, title] of [
  ["source", "code-xml", "Editor"],
  ["split", "columns-2", "Split view"],
  ["preview", "file-text", "Preview"],
]) {
  button($("#views"), icon, title, () => layout(view)).dataset.view = view;
}
mobile.onchange = () => layout("split");
$("#divider").onpointerdown = (e) => {
  let target = e.currentTarget;
  target.setPointerCapture(e.pointerId);
  target.onpointermove = (m) =>
    document.body.style.setProperty(
      "--split",
      Math.max(
        25,
        Math.min(
          72,
          ((m.clientX - $("#editor").getBoundingClientRect().left) * 100) /
            innerWidth,
        ),
      ) + "%",
    );
  target.onlostpointercapture = () => {
    target.onpointermove = null;
    cm.refresh();
    draw();
  };
};
CodeMirror.defineMode("stex", () => ({
  lineComment: "%",
  startState: () => ({ arg: false }),
  token(s, state) {
    if (s.sol()) state.arg = false;
    if (s.match(/^%.*/)) return "comment";
    if (s.match(/^\\([A-Za-z@]+\*?|.)/)) {
      state.arg =
        /^\\(begin|end|usepackage|documentclass|pagestyle|definecolor|color|href|input|include|setlist)/.test(
          s.current(),
        );
      return "keyword";
    }
    if (s.match(/^\[[^\]]*\]/)) return "number";
    if (s.match(/^[{}]/)) {
      if (s.current() === "}") state.arg = false;
      return "bracket";
    }
    if (s.match(/^\d+(\.\d+)?(pt|em|in|cm)?/)) return "number";
    if (!s.match(/^[^\\%{}\[\]\d]+/)) s.next();
    return state.arg ? "string" : null;
  },
}));
const cm = CodeMirror($("#code"), {
  mode: "stex",
  lineNumbers: true,
  lineWrapping: true,
  autoCloseBrackets: true,
  styleActiveLine: true,
  tabSize: 2,
  indentUnit: 2,
  extraKeys: {
    "Ctrl-Space": suggest,
    "Ctrl-/": "toggleComment",
    "Cmd-/": "toggleComment",
    Tab: "insertSoftTab",
  },
});
const cmds =
  "begin end documentclass usepackage textbf textit emph textsc underline href url item section subsection subsubsection includegraphics input include label ref cite hfill hspace vspace newcommand renewcommand setlength definecolor textcolor color pagestyle titleformat setlist noindent small large Large Huge normalsize maketitle title author date newpage pagebreak linewidth textwidth rule centering raggedright par medskip smallskip bigskip footnote multicolumn".split(
    " ",
  );
function suggest() {
  cm.showHint({
    completeSingle: false,
    hint: (ed) => {
      let to = ed.getCursor(),
        q = ed
          .getLine(to.line)
          .slice(0, to.ch)
          .match(/\\[a-zA-Z]*$/)?.[0];
      if (!q) return;
      return {
        from: { line: to.line, ch: to.ch - q.length },
        to,
        list: cmds
          .map((x) => "\\" + x)
          .filter((x) => x.startsWith(q) && x !== q),
      };
    },
  });
}
cm.on("inputRead", () => {
  let pos = cm.getCursor();
  if (/\\[a-zA-Z]{2}$/.test(cm.getLine(pos.line).slice(0, pos.ch))) suggest();
});
cm.on("cursorActivity", () => {
  let c = cm.getCursor();
  $("#cursor").textContent = "Ln " + (c.line + 1) + ", Col " + (c.ch + 1);
});
cm.on("change", () => {
  p.files[p.file] = cm.getValue();
  changed();
});
function openFile(name) {
  dlg.close();
  p.file = name;
  queueExplorer();
  cm.swapDoc(new CodeMirror.Doc(p.files[name], "stex"));
  $("#cursor").textContent = "Ln 1, Col 1";
  $("#tab span").textContent = name;
  $("#name").textContent = p.name;
  document.title = p.name + " • Folio";
  $("#compiler").textContent = p.engine === "pdftex" ? "pdfLaTeX" : "XeLaTeX";
  save();
  cm.refresh();
}
function switchTo(index) {
  state.current = index;
  clearTimeout(timer);
  p = state.projects[index];
  openFile(p.file);
  revision++;
  drawId++;
  pdf?.destroy();
  pdf = bytes = null;
  pages.replaceChildren();
  paging.hidden = true;
  pages.classList.remove("enter");
  $("#page").textContent = $("#words").textContent = log = "";
  $("#download").disabled = true;
  $("#loading").hidden = false;
  paper.scrollTop = 0;
  zoom = 1;
  percent.textContent = "100%";
  compile();
}
function create(q) {
  delete q.cloud;
  q.uid = crypto.randomUUID();
  identify(q);
  q.modified = Date.now();
  q.folder = "";
  q.favorite = false;
  state.projects.push(q);
  enterProject(q);
}
function insert(t) {
  dlg.close();
  if ($("main").className === "preview") layout("source");
  cm.focus();
  cm.replaceSelection(t, "end");
}
function wrap(cmd) {
  insert("\\" + cmd + "{" + (cm.getSelection() || "text") + "}");
}
const f = $("#format");
button(f, "undo-2", "Undo", () => cm.undo());
button(f, "redo-2", "Redo", () => cm.redo());
sep(f);
button(f, "bold", "Bold", () => wrap("textbf"));
button(f, "italic", "Italic", () => wrap("textit"));
button(f, "list", "Bulleted list", () =>
  insert(
    "\\begin{itemize}\n  \\item " +
      (cm.getSelection() || "Achievement") +
      "\n\\end{itemize}",
  ),
);
button(f, "link", "Insert link", () =>
  ask("Link URL", "https://", (url) => {
    dlg.close();
    insert("\\href{" + url + "}{" + (cm.getSelection() || url) + "}");
  }),
);
function search() {
  if ($("main").className === "preview") layout("source");
  $("#find").hidden = false;
  $("#find input").focus();
  $("#find input").select();
  cm.refresh();
}
$("#closeFind").onclick = () => {
  $("#find").hidden = true;
  cm.refresh();
  cm.focus();
};
$("#next").onclick = () => {
  const q = $("#find input").value;
  if (!q) return;
  let c = cm.getSearchCursor(q, cm.getCursor("to"), true);
  if (!c.findNext()) {
    c = cm.getSearchCursor(q, null, true);
    if (!c.findNext()) return toast("No matches");
  }
  cm.setSelection(c.from(), c.to());
  cm.scrollIntoView(c.from(), 90);
};
$("#find").onkeydown = (e) => {
  if (e.key === "Enter") $("#next").click();
  if (e.key === "Escape") $("#closeFind").click();
};
$("#all").onclick = () => {
  let q = $("#find input").value;
  if (!q) return;
  let c = cm.getSearchCursor(q, null, true),
    n = 0;
  cm.operation(() => {
    while (c.findNext()) {
      c.replace($("#find input+input").value);
      n++;
    }
  });
  toast(n + " replacements");
};

function exportZip(target = p) {
  if (!target.files) target = p;
  const data = Object.fromEntries(
    Object.entries(target.files).map(([k, v]) => [
      k,
      typeof v === "string" ? fflate.strToU8(v) : v,
    ]),
  );
  download(target.name + ".zip", fflate.zipSync(data), "application/zip");
}
function templates(preselect) {
  const items = [
    ["Modern resume", demo],
    [
      "Classic resume",
      demo
        .replace("493DA1", "171717")
        .replace("\\Huge", "\\LARGE")
        .replace("\\begin{center}", "\\noindent")
        .replace("\\end{center}", "")
        .replace("\\large\\bfseries", "\\Large\\scshape"),
    ],
    [
      "Cover letter",
      "\\documentclass[11pt]{letter}\n\\usepackage[margin=1in]{geometry}\n\\signature{Your Name}\n\\address{Your Name \\\\ City, Country \\\\ you@example.com}\n\\begin{document}\n\\begin{letter}{Hiring Manager \\\\ Company Name}\n\\opening{Dear Hiring Manager,}\nI am applying for the position of ...\n\nThank you for your consideration.\n\\closing{Sincerely,}\n\\end{letter}\n\\end{document}",
    ],
    [
      "Blank document",
      "\\documentclass{article}\n\n\\begin{document}\nHello, world!\n\\end{document}",
    ],
  ];
  if (typeof preselect === "number") {
    const [name, src] = items[preselect];
    return ask("Project name", name, (n) =>
      create(project(n, { "main.tex": src })),
    );
  }
  show("New project");
  action("Tailor resume", tailor, "sparkles");
  for (let [name, src] of items)
    action(
      name,
      () =>
        ask("Project name", name, (n) =>
          create(project(n, { "main.tex": src })),
        ),
      "file-plus-2",
    );
  action("Import from device", () => upload(true), "upload");
}
function valid(k) {
  return (
    k.length < 250 &&
    k
      .split("/")
      .every(
        (x) =>
          x &&
          x !== "." &&
          x !== ".." &&
          !(x in Object.prototype) &&
          !/[\\:\0]/.test(x),
      )
  );
}
function add() {
  show("Add a file");
  action(
    "Create text file",
    () =>
      ask("File name", "section.tex", (n) => {
        if (!valid(n) || n in p.files)
          return note("Choose a valid, unused file name.");
        p.files[n] = "";
        openFile(n);
        changed();
      }),
    "file-plus",
  );
  action("Upload files or ZIP", () => upload(false), "upload");
  note(
    "Add images, styles or extra sections. Use \\input{section.tex} in your main document to include a file.",
  );
}
function upload(asProject) {
  const input = $("#upload");
  input.value = "";
  input.onchange = async () => {
    const picked = [...input.files];
    if (!picked.length) return;
    const batch =
      asProject &&
      picked.length > 1 &&
      picked.every((f) => /\.zip$/i.test(f.name));
    const groups = batch ? picked.map((f) => [f]) : [picked];
    const imported = [];
    try {
      for (const set of groups) {
        let incoming = {},
          total = 0;
        function put(k, v) {
          if (!valid(k) || k in incoming || (!asProject && k in p.files))
            throw Error("Invalid or duplicate path: " + k);
          total += v.length;
          if (total > 30000000) throw Error("Files exceed 30 MB.");
          incoming[k] = /\.(tex|bib|txt|sty|cls|cfg|bst|def|md|clo|ltx)$/i.test(
            k,
          )
            ? fflate.strFromU8(v)
            : v;
        }
        for (let file of set) {
          if (file.size > 30000000) throw Error("File exceeds 30 MB.");
          let data = new Uint8Array(await file.arrayBuffer());
          if (/\.zip$/i.test(file.name)) {
            let size = 0;
            const unpacked = fflate.unzipSync(data, {
              filter: (f) => {
                if (f.name.endsWith("/") || f.name.startsWith("__MACOSX/"))
                  return false;
                size += f.originalSize;
                if (size > 30000000) throw Error("ZIP exceeds 30 MB.");
                return true;
              },
            });
            for (let [k, v] of Object.entries(unpacked)) put(k, v);
          } else put(file.name, data);
        }
        if (asProject) {
          let entry = Object.keys(incoming)
            .filter((k) => /\.tex$/i.test(k))
            .sort(
              (a, b) =>
                Number(/main\.tex$/i.test(b)) - Number(/main\.tex$/i.test(a)) ||
                Number(incoming[b].includes("\\documentclass")) -
                  Number(incoming[a].includes("\\documentclass")),
            )[0];
          if (!entry) throw Error("No .tex document found in " + set[0].name);
          const q = project(
            set[0].name.replace(/\.[^.]+$/, ""),
            incoming,
            entry,
          );
          if (batch) {
            identify(q);
            q.modified = Date.now();
            imported.push(q);
          } else create(q);
        } else {
          Object.assign(p.files, incoming);
          changed();
          files();
        }
      }
      if (batch) {
        state.projects.push(...imported);
        save(true);
        dlg.close();
        goHome();
        choose("all");
        toast(imported.length + " projects imported");
      }
    } catch (e) {
      show("Import failed");
      note(e.message);
    }
  };
  input.click();
}
function files() {
  show("Project files");
  note("The starred file compiles as the main document.");
  for (let k of Object.keys(p.files)) {
    let d = row(),
      text = typeof p.files[k] === "string";
    let b = action(
      k,
      () => {
        if (text) {
          openFile(k);
          if ($("main").className === "preview") layout("source");
        } else download(k, p.files[k]);
      },
      k === p.entry ? "star" : text ? "file-text" : "image",
      d,
    );
    if (k === p.file) b.className = "active";
    if (k !== p.entry && /\.tex$/i.test(k))
      button(d, "star", "Set main document", () => {
        p.entry = k;
        changed();
        files();
      });
    button(d, "pencil", "Rename", () =>
      ask("Rename file", k, (n) => {
        if (n === k) return files();
        if (!valid(n) || n in p.files)
          return note("Choose a valid, unused file name.");
        p.files[n] = p.files[k];
        delete p.files[k];
        if (k === p.entry) p.entry = n;
        if (k === p.file) openFile(n);
        changed();
        files();
      }),
    );
    button(d, "download", "Save file", () => download(k, p.files[k]));
    if (k !== p.entry)
      button(d, "trash-2", "Delete", () =>
        remove("Delete " + k + "?", () => {
          delete p.files[k];
          if (k === p.file) openFile(p.entry);
          changed();
          files();
        }),
      );
  }
  primary("Add file", add);
  action("Export project ZIP", exportZip, "archive");
}
function jump(k, line) {
  dlg.close();
  if (k !== p.file) openFile(k);
  if ($("main").className === "preview") layout("source");
  cm.focus();
  cm.setCursor(line, 0);
  cm.scrollIntoView({ line, ch: 0 }, 120);
}
function outline() {
  show("Document outline");
  for (let [k, v] of Object.entries(p.files)) {
    if (typeof v !== "string" || !k.endsWith(".tex")) continue;
    note(k);
    v.split("\n").forEach((line, i) => {
      let m = line.match(
        /^\s*\\((?:sub)*section|chapter|part)\*?(?:\[.*?\])?\{(.+?)\}/,
      );
      if (m) action(m[2], () => jump(k, i), "list-tree");
    });
  }
  if (!box.querySelector("button"))
    note("Add a section with \\section{Title} to see it here.");
}
function snapshot(label) {
  p.versions.unshift({
    label,
    time: Date.now(),
    files: structuredClone(p.files),
    entry: p.entry,
    engine: p.engine,
  });
  save(true);
}
function historyPanel() {
  show("Version history");
  primary("Save named version", () =>
    ask("Version name", "Application " + (p.versions.length + 1), (n) => {
      snapshot(n);
      historyPanel();
    }),
  );
  note(
    "Opening a version creates a separate project and keeps your current edits.",
  );
  for (let v of p.versions) {
    note(new Date(v.time).toLocaleString());
    let d = row();
    action(
      v.label,
      () =>
        create({
          ...project(
            p.name + " — " + v.label,
            structuredClone(v.files),
            v.entry,
          ),
          engine: v.engine,
        }),
      "history",
      d,
    );
    button(d, "trash-2", "Delete", () =>
      remove("Delete version?", () => {
        p.versions.splice(p.versions.indexOf(v), 1);
        save();
        historyPanel();
      }),
    );
  }
}
function snippets() {
  show("Snippets");
  primary("Create snippet", () => {
    show("Save a snippet");
    let n = el("input"),
      v = el("textarea");
    n.placeholder = "Snippet name";
    v.placeholder = "LaTeX";
    v.value = cm.getSelection();
    box.append(n, v);
    primary("Save", () => {
      if (n.value && v.value) {
        state.snippets.push([n.value, v.value]);
        save();
        snippets();
      }
    });
  });
  note("Select a snippet to insert it at the cursor.");
  for (let [i, [name, code]] of [
    ...state.snippets,
    [
      "Experience",
      "\\textbf{Job title} \\hfill 2024 -- Present\\\\\n\\textit{Company} \\hfill City\n\\begin{itemize}\n  \\item Your achievement\n\\end{itemize}\n",
    ],
    ["Section", "\\section*{Title}\n"],
    ["Link", "\\href{https://example.com}{Portfolio}"],
    ["Image", "\\includegraphics[width=0.2\\linewidth]{photo.png}"],
  ].entries()) {
    let d = row();
    action(name, () => insert(code), "braces", d);
    if (i < state.snippets.length)
      button(d, "trash-2", "Delete", () =>
        remove("Delete snippet?", () => {
          state.snippets.splice(i, 1);
          save();
          snippets();
        }),
      );
  }
}
const profileKey = key + ":resume-profile";
function assistantContext(initial){
  return {show,box,dlg,download,projects:state.projects.filter(q=>!isDemo(q)),initial,profileKey,key,position:cm.indexFromPos(cm.getCursor()),
    async verify(files,entry,engine,onePage){
      if(busy)throw Error("Wait for the current compile to finish and retry.");
      const result=await typeset(files,entry,engine);
      if(!result.ok||!result.pdf){
        const detail=result.diagnostics?.find(d=>d.severity==="error")?.message||String(result.log||"").match(/! ([^\n]{1,150})/)?.[1];
        throw Error("The draft did not compile. "+(detail?String(detail).slice(0,180):"Check the source or retry after reloading Folio."));
      }
      const doc=await pdfjs.getDocument({data:result.pdf.slice(),isEvalSupported:false}).promise;
      const valid=!onePage||fits(doc.numPages,String(result.log));
      await doc.destroy();
      if(!valid)throw Error("This draft overflows one page. Shorten it before saving.");
      return result.pdf;
    },
    create(title,source){
      let name=title,n=2;
      while(state.projects.some(x=>x.name===name))name=title+" ("+(n++)+")";
      create({...project(name,{"main.tex":source}),onePage:true});
    },
    apply(q,file,raw,c){
      if(q!==p||file!==p.file||raw!==cm.getValue())throw Error("The file has changed. Preview again.");
      snapshot("Before Tailor · "+new Date().toLocaleString());
      dlg.close();
      cm.replaceRange(c.after,cm.posFromIndex(c.start),cm.posFromIndex(c.end),"tailor");
      toast("Applied · Undo or restore from version history");
    }
  };
}
$("#coverTop").onclick=()=>cover(assistantContext(null));
$("#projectTailor").onclick=()=>edit(assistantContext(p));
function outreach(){
  const project=onHome()?null:p;
  openOutreach({key,show,box,profileKey,project,download,icons,
    pdf:project && built===revision && !$("#download").disabled ? latestPdf.get(project):null});
}
window.addEventListener("storage",()=>badge(key));
window.addEventListener("focus",()=>badge(key));
let jobSources=[],jobSourceText="",jobSourceNote="";
let lastTarget=null;
function tailor() {
  show("Tailor resume");
  let profile;
  try {
    const stored = localStorage.getItem(profileKey);
    if (stored) profile = parseProfile(stored);
  } catch {}
  const picker = el("input");
  picker.type = "file";
  picker.accept = ".json";
  picker.hidden = true;
  box.append(picker);
  const controls = row();
  action(profile ? profile.name + " · Replace profile" : "Load Folio profile", () => picker.click(), "file-up", controls);
  const message = el("small");
  message.setAttribute("role", "status");
  box.append(message);
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    try {
      if (file.size > 1500000) throw Error("Profile exceeds 1.5 MB.");
      const raw = await file.text();
      parseProfile(raw);
      localStorage.setItem(profileKey, raw);
      drive?.schedule();
      tailor();
    } catch {
      message.textContent = "Could not save that file. Choose your Folio_Profile.json and allow site storage.";
    }
  };
  if (!profile) {
    note("Your profile includes LaTeX and contact details. Google workspace sync includes it when enabled. GitHub sync excludes it.");
    return;
  }
  action("Forget", () => {
    localStorage.removeItem(profileKey);
    drive?.schedule();
    tailor();
  }, "", controls);
  const modes=el("div");
  modes.className="tailorModes";
  const field=el("textarea");
  field.placeholder="Paste the job description or a public posting link…";
  field.setAttribute("aria-label","Job description");
  field.value=jobText;
  field.maxLength=25000;
  function input(hint,max) {
    const x=el("input");
    x.placeholder=hint;x.setAttribute("aria-label",hint);
    x.maxLength=max;x.autocomplete="off";
    return x;
  }
  const link=input("https://… public job posting",4096);
  const title=input("Job title",120), company=input("Company",90);
  const track=el("select");
  track.setAttribute("aria-label","Career track");
  track.add(new Option("Match automatically","-1"));
  profile.tracks.forEach((t,i)=>track.add(new Option(t.name,i)));
  const grades=el("input"), label=el("label");
  grades.type="checkbox";
  label.append(grades," Include CGPA and school marks");
  const lookupNote=el("small");
  const lookupPrefs=lookupOptions();
  lookupNote.textContent="Public links open directly where supported. Windows helper adds company research through public search engines.";
  const summary=el("div"),sources=el("details");
  sources.className="jobSources";
  sources.hidden=true;
  summary.className="matchSummary";
  const name=input("Project name (optional)",100);
  let mode=0, sourceText="", working=false;
  const tabs=["Paste JD","Job link","Title + company"].map((s,i)=>action(s,()=>switchMode(i),"",modes));
  box.append(modes,link,title,company,lookupNote,lookupPrefs.desktop.label,lookupPrefs.reader.label,field,sources,track,summary,label,name);
  const aiLabel=el("label"), ai=el("input"),info=el("small"),skipAI=el("button");
  ai.type="checkbox"; ai.checked=lookupPrefs.desktop.box.checked;
  lookupPrefs.desktop.box.onchange=()=>{ai.checked=lookupPrefs.desktop.box.checked;refresh()};
  aiLabel.className="remember";
  aiLabel.append(ai," Tailor with local Qwen 4B + 9B");
  info.textContent="Uses Ollama through Folio Web Lookup. Only job text and selected evidence go to localhost. Standard matching takes over if unavailable.";
  skipAI.textContent="Skip AI and use standard matching";
  skipAI.hidden=true;
  box.insertBefore(aiLabel,name);box.insertBefore(info,name);
  const go=action("Create one-page resume",buildDraft,"sparkles");
  go.className="primary";
  box.append(skipAI,message);
  note("Creates a new project. Only the generated resume follows your project sync settings.");
  function switchMode(i) {
    mode=i;
    tabs.forEach((b,j)=>b.setAttribute("aria-pressed",String(i===j)));
    link.hidden=i!==1;
    title.hidden=company.hidden=i!==2;
    lookupNote.hidden=i===0;
    lookupPrefs.desktop.label.hidden=i===0;
    lookupPrefs.reader.label.hidden=i!==1;
    field.hidden=i!==0;
    sources.hidden=i!==0||!sources.childNodes.length;
    refresh();
    [field,link,title][i].focus();
  }
  function refresh() {
    if(working)return;
    message.textContent="";
    summary.replaceChildren();
    if(!mode&&/^https:\/\/[^\s]+$/i.test(field.value.trim())) {
      link.value=field.value.trim();field.value=jobText="";
      switchMode(1);return;
    }
    if(mode){
      go.textContent=mode===1?"Extract & create resume":lookupPrefs.desktop.box.checked?"Research & create resume":"Match title & create resume";
      go.disabled=mode===1?!/^https:\/\/\S+$/i.test(link.value.trim()):!(title.value.trim()&&company.value.trim());
      summary.textContent=mode===1?"Use a single job posting. Sign-in pages and job directories may need a pasted JD.":lookupPrefs.desktop.box.checked?"Checks company context and related roles. Falls back to the supplied title and company.":"Matches the supplied title and company directly without web research.";
      return;
    }
    go.textContent="Create one-page resume";
    jobText=field.value;
    if(jobText!==sourceText)sources.hidden=true;
    const result=rank(profile,jobText,+track.value);
    go.disabled=!result||!jobText.trim();
    if(go.disabled){
      summary.textContent=jobText.trim()?"Choose a career track to guide the match.":"Paste a role to see your strongest projects.";
      return;
    }
    const t=result.track;
    const heading=el("b");
    heading.textContent=t.name+" · "+t.jobs.length+" experiences / "+t.count+" projects";
    summary.append(heading);
    const orgs=el("div");
    orgs.textContent=t.jobs.map(x=>x.name.split(/,| -- /)[0]).join(" · ");
    summary.append(orgs);
    for(const {p,hits} of result.ranked.slice(0,t.count)){
      const line=el("div");
      line.textContent=p.name;
      line.title=hits.length?"Matches: "+hits.join(", "):"Track default";
      summary.append(line);
    }
    if(result.missing.length){
      const gaps=el("small");
      gaps.textContent="Check coverage: "+result.missing.slice(0,6).join(", ");
      summary.append(gaps);
    }
    if(jobText.trim().split(/\s+/).length<10)message.textContent="Title-only match. Use Title + company for research.";
  }
  for(const x of [field,company,title,link])x.oninput=refresh;
  track.onchange=refresh;
  switchMode(0);
  const active=()=>dlg.open&&box.contains(go);
  async function lookup() {
    const payload=mode===1?{url:link.value.trim()}:{title:title.value.trim(),company:company.value.trim()};
    const data=await jobLookup(payload,lookupPrefs.options());
    if(!active())return;
    if(!data.text||!Array.isArray(data.sources))throw Error(data.error||"Could not extract this job. Paste the JD instead.");
    field.value=sourceText=data.text;
    sources.replaceChildren();
    const head=el("summary");
    head.textContent="Sources ("+data.sources.length+") · "+data.note;
    sources.append(head);
    for(const x of data.sources){
      if(!/^https:\/\//i.test(x.url))continue;
      const a=el("a");a.href=x.url;a.target="_blank";a.rel="noopener noreferrer";
      a.textContent=x.stage+" · "+x.title;sources.append(a);
    }
    if(!name.value.trim())name.value=[data.company,data.title].filter(Boolean).join(" — ").slice(0,100);
    jobText=data.text;
    lastTarget={company:data.company||"",role:data.title||"",
      url:mode===1?data.sources[0]?.url||link.value.trim():""};
    jobSources=Array.from(data.sources,x=>({title:x.title,stage:x.stage,url:x.url}));
    jobSourceText=jobText;jobSourceNote=data.note;
    working=false;switchMode(0);working=true;
    go.disabled=true;
  }
  async function buildDraft(){
    if(working)return;
    const inputs=box.querySelectorAll("button,textarea,select,input");
    inputs.forEach(x=>x.disabled=true);
    working=true;
    let error="";
    try{
      if(mode){
        message.textContent=mode===1?"Reading job posting…":"Researching company, role and similar positions…";
        await lookup();
        if(!active())return;
      }
      const match=rank(profile,field.value,+track.value);
      if(!match)throw Error("Choose a track, then create the resume.");
      let enhanced=null;
      if(ai.checked){
        const controller=new AbortController();
        const stop=()=>controller.abort();
        dlg.addEventListener("close",stop,{once:true});
        skipAI.disabled=false;skipAI.hidden=false;skipAI.onclick=stop;
        try{
          enhanced=await refine(match,field.value,(stage,data)=>decision(stage,data,controller.signal),
            text=>{message.textContent=text;message.scrollIntoView({block:"nearest"});});
        }catch{enhanced=null;}
        finally{
          dlg.removeEventListener("close",stop);skipAI.hidden=true;skipAI.onclick=null;
        }
        if(!active())return;
      }
      for(const plan of enhanced?[enhanced,match]:[match]){
      const {track:t,ranked}=plan;
      const method=plan===enhanced?"Qwen 4B + 9B":ai.checked?"Standard fallback":"Standard";
      try{
      let attempt=0, spaced=false;
      const layouts=candidates(t,ranked.slice(0,3),grades.checked);
      let roomier,verified;
      while(true){
        const draft=roomier || layouts.next().value;
        if(!draft)break;
        roomier=null;
        if (!active()) return;
        message.textContent=method+" · "+(attempt++ ? "Fitting complete bullets to one page…" : "Checking the PDF in Folio…");
        const r=await typeset({"main.tex":draft.source},"main.tex","pdftex");
        if (!r.ok || !r.pdf) throw Error("The profile could not compile. Check the template or reload Folio.");
        const doc=await pdfjs.getDocument({data:r.pdf.slice(),isEvalSupported:false}).promise;
        const ok=fits(doc.numPages,String(r.log));
        if(ok && !spaced) {
          const sheet=await doc.getPage(1);
          const {items}=await sheet.getTextContent();
          const bottom=items.filter(x=>x.str.trim()).reduce((m,x)=>Math.min(m,x.transform[5]),Infinity);
          if(Number.isFinite(bottom) && bottom>78 && draft.source.includes("itemsep=2.6pt")){
            spaced=true;
            verified=draft.source;
            roomier={...draft,source:draft.source.replace("itemsep=2.6pt","itemsep=3.6pt")
              .replace("topsep=4pt","topsep=5pt").replace("{9pt}{6pt}","{10pt}{7pt}")};
          }
        }
        await doc.destroy();
        if(roomier)continue;
        if(!ok && !verified)continue;
        if(!ok)draft.source=verified;
        if (!active()) return;
        const base=name.value.trim().slice(0,100) || t.name+" resume";
        let title=base, n=2;
        while (state.projects.some(x=>x.name===title)) title=base+" ("+(n++)+")";
        const source="% Folio: one-page resume\n% Tailoring: "+method+"\n"+draft.source;
        create({...project(title,{"main.tex":source}), onePage:true});
        const first=field.value.trim().split(/\n/)[0].trim();
        const target=jobText===jobSourceText && lastTarget ? lastTarget :
          {role:first.length<=85 ? first.replace(/^(?:job title|role|position)\s*:\s*/i,""):""};
        remember(key,p.uid,{...target,proof:ranked[0].p.id});
        toast(method+" · One page · "+t.jobs.length+" experiences · "+draft.count+" projects");
        return;
      }
      }catch(e){if(plan===match)throw e;}
      }
      throw Error("No safe one-page fit. Try omitting marks or changing the track. Nothing was saved.");
    } catch(e) {
      error=e.message;
    } finally {
      working=false;
      inputs.forEach(x=>x.disabled=false);
      if(active()){
        refresh();
        if(error){message.textContent=error;message.scrollIntoView({block:"nearest"});}
      }
    }
  }
}


function review() {
  show("Resume review");
  const method=String(p.files[p.entry]||"").match(/^% Tailoring: (Qwen 4B \+ 9B|Standard fallback|Standard)$/m);
  if(method)note("Tailoring method · "+method[1]);
  action("Draft outreach",outreach,"mail");
  if(jobSources.length && jobText === jobSourceText){
    note(jobSourceNote);
    const links=el("details"),heading=el("summary");
    links.className="jobSources";
    heading.textContent="Research sources ("+jobSources.length+")";
    links.append(heading);
    for(const x of jobSources){
      if(!/^https:\/\//i.test(x.url))continue;
      const a=el("a");a.href=x.url;a.target="_blank";a.rel="noopener noreferrer";
      a.textContent=x.stage+" · "+x.title;links.append(a);
    }
    box.append(links);
  }
  if (!pdf || built !== revision) {
    note("Compile your changes first.");
    return;
  }
  note(
    $("#page").textContent +
      " · " +
      $("#words").textContent +
      " · " +
      (pdf.numPages > 1
        ? "Check for overflow on the last page."
        : "Fits on one page."),
  );
  note(
    "Paste a job description to compare recurring terms with your PDF. This text stays in the current tab.",
  );
  let field = el("textarea");
  field.value = jobText;
  field.placeholder = "Paste job description…";
  box.append(field);
  field.oninput = () => (jobText = field.value);
  const results = el("div");
  action("Tailor resume from this description",tailor,"sparkles");
  primary("Compare keywords", () => {
    const tokens = (s) =>
      s
        .toLowerCase()
        .match(/[a-z][a-z0-9+#.-]{1,}/g)
        ?.map((x) => x.replace(/\.$/, "")) || [];
    let words = tokens(jobText).filter(
      (x) =>
        !"the and to we is our on from in you your this that an are be or have has at of for by with as who all will work can about into more than their they such other but us must role looking team it how what a experience"
          .split(" ")
          .includes(x),
    );
    const terms = [...new Set(words)]
        .sort(
          (a, b) =>
            words.filter((w) => w === b).length -
            words.filter((w) => w === a).length,
        )
        .slice(0, 25),
      found = new Set(tokens(extracted));
    results.replaceChildren();
    for (let [title, test] of [
      ["Found", (x) => found.has(x)],
      ["Missing", (x) => !found.has(x)],
    ]) {
      let h = el("h4"),
        d = el("small");
      h.textContent = title;
      d.textContent = terms.filter(test).join(", ") || "None";
      results.append(h, d);
    }
  });
  box.append(results);
  action(
    "Read extracted PDF text",
    () => {
      show("PDF text");
      let pre = el("pre");
      pre.textContent = extracted;
      box.append(pre);
    },
    "file-text",
  );
}
function settings() {
  show("Settings");
  action("Private GitHub sync", syncPanel, "cloud");
  if (!onHome()) {
    note("Compiler");
    for (let [engine, title] of [
      ["pdftex", "pdfLaTeX"],
      ["xetex", "XeLaTeX"],
    ]) {
      let b = action(
        title,
        () => {
          p.engine = engine;
          $("#compiler").textContent = title;
          changed();
          settings();
        },
        engine === p.engine ? "circle-check" : "circle",
      );
      if (engine === p.engine) b.className = "active";
    }
  } else
    note(
      "Google sync includes stars, tags, Archive and Trash. You can import multiple ZIP projects at once.",
    );
  action(
    "Auto-compile " + (state.auto ? "on" : "off"),
    () => {
      state.auto = !state.auto;
      save();
      if (state.auto && !onHome()) compile();
      else clearTimeout(timer);
      settings();
    },
    state.auto ? "toggle-right" : "toggle-left",
  );
  action(
    state.dark ? "Light theme" : "Dark theme",
    () => {
      state.dark = !state.dark;
      apply();
      save();
      settings();
    },
    state.dark ? "sun" : "moon",
  );
  let d = row();
  action(
    "Editor size · " + state.size + " px",
    () => {
      state.size = 14;
      apply();
      save();
      settings();
    },
    "type",
    d,
  );
  for (let i of [-1, 1])
    button(d, i < 0 ? "minus" : "plus", i < 0 ? "Smaller" : "Larger", () => {
      state.size = Math.min(24, Math.max(11, state.size + i));
      apply();
      save();
      settings();
    });
  note(
    "Ctrl + Enter compiles. Ctrl + S saves locally. Ctrl + F finds text. Ctrl + / toggles comments. Ctrl + Space completes commands.",
  );
}
function apply() {
  $("#appearance").innerHTML = state.dark
    ? '<i data-lucide="sun"></i>'
    : '<i data-lucide="moon"></i>';
  icons();
  document.body.classList.toggle("dark", !!state.dark);
  document.body.style.setProperty("--size", state.size + "px");
  cm.refresh();
}
function logs() {
  show("Compiler log");
  note(status.textContent);
  let m = log.match(/(?:^|\n)l\.(\d+)/m) || log.match(/\.tex:(\d+):/);
  if (m)
    action(
      "Go to line " + m[1] + " in " + p.entry,
      () => jump(p.entry, Number(m[1]) - 1),
      "arrow-right",
    );
  let pre = el("pre");
  pre.textContent = log || "No output yet.";
  box.append(pre);
}
for (let [icon, title, fn] of [
  ["house", "All projects", goHome],
  ["files", "Files and outline", toggleExplorer],
  ["search", "Find and replace", search],
  ["list-tree", "Document outline", outline],
  ["layout-template", "Templates", templates],
  ["braces", "Snippets", snippets],
  ["history", "Version history", historyPanel],
  ["sparkles", "Tailor resume", tailor],
  ["scan-text", "Resume review", review],
  ["mail", "Outreach", outreach],
  ["cloud", "Private GitHub sync", syncPanel],
  ["", "", ""],
  [
    "moon",
    "Toggle theme",
    () => {
      state.dark = !state.dark;
      apply();
      save();
    },
  ],
  ["settings", "Settings", settings],
]) {
  if (icon) button($("#rail"), icon, title, fn);
  else {
    let gap = el("div");
    gap.className = "space";
    $("#rail").append(gap);
  }
}
$("#brand").onclick = goHome;
$("#projects").onclick = () => manageProject(p, true);
$("#tab").onclick = files;
$("#add").onclick = add;
$("#compiler").onclick = $("#options").onclick = settings;
$("#logs").onclick = status.onclick = logs;
$("#run").onclick = compile;
$("#download").onclick = () => {
  if (built === revision && bytes)
    download(p.name + ".pdf", bytes, "application/pdf");
};
window.addEventListener(
  "keydown",
  (e) => {
    if (dlg.open) return;
    if (onHome()) {
      if (
        (e.key === "/" && e.target.tagName !== "INPUT") ||
        ((e.ctrlKey || e.metaKey) && e.key === "f")
      ) {
        e.preventDefault();
        $("#query input").focus();
      }
      if (e.key === "Escape") $("#home").classList.remove("drawer");
      return;
    }
    if (!(e.ctrlKey || e.metaKey)) return;
    let fn = {
      Enter: compile,
      s: () => save(true),
      f: search,
      b: () => wrap("textbf"),
      i: () => wrap("textit"),
    }[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  },
  true,
);
const cloudButton = $('#rail [title="Private GitHub sync"]');
let syncMessage = "Local only",
  syncKind = "local";
function syncStatus(message, kind) {
  syncMessage = message;
  syncKind = kind;
  cloudButton.dataset.kind = kind;
  $("#deskSync").dataset.kind = kind;
  $("#deskSync span").textContent =
    kind === "ok"
      ? "Synced"
      : kind === "error"
        ? "Sync issue"
        : kind === "local"
          ? "Local only"
          : "Syncing";
  $("#deskSync").title = message;
  cloudButton.title = "GitHub · " + message;
  const current = $("#connection");
  if (current) current.textContent = message;
}
function isDemo(q) {
  return (
    q.name === "My Resume" &&
    q.engine === "pdftex" &&
    !q.versions.length &&
    Object.keys(q.files).length === 1 &&
    q.files["main.tex"] === demo
  );
}
sync = githubSync({
  expired: (message) => forgetDevice(message),
  projects: () => state.projects,
  status: syncStatus,
  isDemo,
  ignored: (id) => state.ignored?.includes(id),
  pdf: (q) => latestPdf.get(q),
  persist: () => {
    save(true, true);
    if (onHome()) renderHome();
  },
  add(q) {
    identify(q);
    q.modified = Date.now();
    if (state.projects.length === 1 && isDemo(p) && !p.cloud && !p.folder) {
      state.projects[0] = q;
      if (onHome()) {
        p = q;
        state.current = 0;
        save(true, true);
        renderHome();
      } else enterProject(q, true);
    } else {
      state.projects.push(q);
      save(true, true);
      if (onHome()) renderHome();
      toast("Downloaded " + q.name);
    }
  },
  replace(q, remote) {
    latestPdf.delete(q);
    delete q.savedPdf;
    const open = q.file;
    Object.assign(q, remote, { versions: q.versions });
    if (typeof q.files[open] === "string") q.file = open;
    q.modified = Date.now();
    if (onHome()) renderHome();
    else if (p === q) switchTo(state.current);
    save(true, true);
    toast("Updated " + q.name + " from GitHub");
  },
  conflict(q) {
    q.name += " (local conflict copy)";
    if (q === p) $("#name").textContent = q.name;
    toast("Both devices edited this project. Kept both copies.");
  },
});
// Local workspace preferences stay separate from the files synced to GitHub.
const onHome = () => document.body.classList.contains("at-home");
const selected = new Set();
let folder = "all",
  tag = "",
  outlineTimer;
const folders = [
  ["all", "All projects", "layers"],
  ["starred", "Starred", "star"],
  ["archive", "Archive", "archive"],
  ["trash", "Trash", "trash-2"],
];
const palette = ["#8564ee", "#219676", "#d37c42", "#508ae6", "#d65387"];
function identify(q) {
  q.uid ??= crypto.randomUUID();
  q.tags ??= [];
}
function textNode(parent, type, text, cls) {
  const d = el(type);
  d.textContent = text;
  if (cls) d.className = cls;
  parent.append(d);
  return d;
}
function workspaceSave() {
  save(true, true);
  if (onHome()) renderHome();
}
function enterProject(q, replace = false) {
  if (!q || q.folder === "trash") return goHome();
  identify(q);
  dlg.close();
  const link = "#project/" + q.uid;
  if (location.hash !== link)
    history[replace ? "replaceState" : "pushState"](null, "", link);
  document.body.classList.remove("at-home");
  $("#home").classList.remove("drawer");
  $("#find").hidden = true;
  $("#explorer").hidden =
    mobile.matches || !(state.sidebar ?? innerWidth >= 1200);
  layout("split");
  switchTo(state.projects.indexOf(q));
  renderExplorer();
  cm.refresh();
}
function goHome() {
  dlg.close();
  if (location.hash)
    history.pushState(null, "", location.pathname + location.search);
  document.body.classList.add("at-home");
  document.title = "Projects • Folio";
  selected.clear();
  renderHome();
}
function route() {
  const q = state.projects.find((q) => location.hash === "#project/" + q.uid);
  if (q && q.folder !== "trash") enterProject(q, true);
  else goHome();
}
function initWorkspace() {
  state.projects.forEach(identify);
  state.tags ??= [];
  const logo = $("#brand svg").cloneNode(true);
  logo.querySelector("linearGradient").id = "homeGradient";
  logo.querySelector("path").setAttribute("fill", "url(#homeGradient)");
  $("#homeBrand img").replaceWith(logo);
  $("#order").value = state.sort || "recent";
  $("#order").onchange = (e) => {
    state.sort = e.target.value;
    workspaceSave();
  };
  $("#tailorTop").onclick = tailor;
  $("#outreachTop").onclick = outreach;
  badge(key);
  $("#newProject").onclick = $("#mobileNew").onclick = templates;
  $("#importProject").onclick = $("#importTop").onclick = () => upload(true);
  $("#homeSettings").onclick = settings;
  $("#deskSync").onclick = syncPanel;
  $("#appearance").onclick = () => {
    state.dark = !state.dark;
    apply();
    workspaceSave();
  };
  $("#newTag").onclick = () => newTag([]);
  $("#query input").oninput = () => {
    selected.clear();
    renderRows();
  };
  $("#drawer").onclick = () => $("#home").classList.toggle("drawer");
  $("#desk").addEventListener("click", (e) => {
    if (!e.target.closest("#drawer")) $("#home").classList.remove("drawer");
  });
  $("#plusFile").onclick = add;
  $("#manage").onclick = files;
  $("#hideTree").onclick = toggleExplorer;
  for (let [i, name] of [
    [3, "Blank document"],
    [0, "Modern resume"],
    [1, "Classic resume"],
    [2, "Cover letter"],
  ]) {
    const b = button($("#starterCards"), null, name, () => templates(i));
    b.className = "starter sample" + i;
    const art = textNode(b, "div", "", "sheetArt");
    if (i === 3) art.innerHTML = '<i data-lucide="plus"></i>';
    else {
      const sheet = textNode(art, "div", "", "mini");
      for (let j = 0; j < 19; j++) sheet.append(el("i"));
    }
    textNode(b, "span", name);
  }
  window.addEventListener("popstate", route);
  save(true, true);
  route();
}
function choose(f, t = "") {
  folder = f;
  tag = t;
  selected.clear();
  $("#query input").value = "";
  $("#home").classList.remove("drawer");
  renderHome();
}
function inFolder(q) {
  if (folder === "archive" || folder === "trash") return q.folder === folder;
  return (
    !q.folder &&
    (folder === "all" ||
      (folder === "starred" && q.favorite) ||
      (folder === "tag" && q.tags.includes(tag)))
  );
}
function renderHome() {
  if (!onHome()) return;
  state.projects.forEach(identify);
  $("#folders").replaceChildren();
  $("#tags").replaceChildren();
  for (let [id, title, icon] of folders) {
    const b = button($("#folders"), icon, title, () => choose(id), title);
    if (folder === id) b.className = "active";
    const n = state.projects.filter((q) =>
      id === "all"
        ? !q.folder
        : id === "starred"
          ? !q.folder && q.favorite
          : q.folder === id,
    ).length;
    if (n) textNode(b, "small", n);
  }
  if (!state.tags.length)
    button($("#tags"), null, "Create tag", () => newTag([]), "Create a tag");
  state.tags.forEach((t, i) => {
    const row = textNode($("#tags"), "div", "", "tagRow");
    const b = button(row, null, t, () => choose("tag", t));
    const dot = textNode(b, "i", "", "tagDot");
    dot.style.background = palette[i % palette.length];
    textNode(b, "span", t);
    if (tag === t) b.className = "active";
    button(row, "ellipsis", "Manage " + t, () => tagOptions(t));
  });
  $("#start").hidden = folder !== "all";
  $("#listTitle h1").textContent =
    tag || folders.find((x) => x[0] === folder)?.[1] || "Projects";
  renderRows();
}
function ago(time) {
  if (!time) return "Earlier";
  const seconds = Math.max(0, (Date.now() - time) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return Math.floor(seconds / 60) + " min ago";
  if (seconds < 86400) return Math.floor(seconds / 3600) + " hr ago";
  return new Date(time).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
function check(parent, label, checked, fn) {
  const c = el("input");
  c.type = "checkbox";
  c.checked = checked;
  c.setAttribute("aria-label", label);
  c.onchange = () => {
    fn(c.checked);
    renderRows();
  };
  parent.append(c);
  return c;
}
function renderRows() {
  const root = $("#projectRows"),
    query = $("#query input").value.toLowerCase().trim();
  const list = state.projects.filter(
    (q) =>
      inFolder(q) &&
      [q.name, ...q.tags].join(" ").toLowerCase().includes(query),
  );
  const order = $("#order").value;
  list.sort((a, b) =>
    order === "name"
      ? a.name.localeCompare(b.name, undefined, { numeric: true })
      : ((b.modified || 0) - (a.modified || 0)) * (order === "oldest" ? -1 : 1),
  );
  root.replaceChildren();
  $("#count").textContent = list.length;
  const group = list.filter((q) => selected.has(q.uid));
  const bulk = $("#bulk");
  bulk.replaceChildren();
  bulk.hidden = !group.length;
  if (group.length) {
    textNode(bulk, "strong", group.length + " selected");
    if (folder !== "trash")
      button(bulk, "tags", "Tag selected", () => editTags(group), "Tags");
    if (folder === "all" || folder === "starred" || folder === "tag")
      button(
        bulk,
        "archive",
        "Archive selected",
        () => moveProjects(group, "archive"),
        "Archive",
      );
    else
      button(
        bulk,
        "rotate-ccw",
        "Restore selected",
        () => moveProjects(group, ""),
        "Restore",
      );
    if (folder !== "trash")
      button(bulk, "trash-2", "Trash selected", () =>
        moveProjects(group, "trash"),
      );
    button(bulk, "x", "Clear selection", () => {
      selected.clear();
      renderRows();
    });
  }
  if (!list.length) {
    const d = textNode(root, "div", "", "emptyProjects");
    textNode(
      d,
      "h3",
      query
        ? "No matching projects"
        : folder === "trash"
          ? "Trash is empty"
          : folder === "starred"
            ? "No starred projects"
            : folder === "archive"
              ? "No archived projects"
              : tag
                ? "No projects tagged " + tag
                : "No projects yet",
    );
    if (query)
      button(
        d,
        null,
        "Clear search",
        () => {
          $("#query input").value = "";
          renderRows();
        },
        "Clear search",
      );
    else if (folder === "tag")
      button(d, "plus", "Add projects", () => assignTag(tag), "Add projects");
    else if (folder !== "all")
      button(
        d,
        null,
        "Show all projects",
        () => choose("all"),
        "Show all projects",
      );
    else button(d, "plus", "New project", templates, "New project");
  } else {
    const head = textNode(root, "div", "", "projectRow headings");
    const master = check(
      head,
      "Select all visible projects",
      group.length === list.length,
      (v) => {
        for (const q of list) v ? selected.add(q.uid) : selected.delete(q.uid);
      },
    );
    master.indeterminate = group.length > 0 && group.length < list.length;
    for (let label of ["Project", "Tags", "Last modified", ""])
      textNode(head, "span", label);
  }
  for (const q of list) {
    const d = textNode(
      root,
      "div",
      "",
      "projectRow" + (selected.has(q.uid) ? " marked" : ""),
    );
    check(d, "Select " + q.name, selected.has(q.uid), (v) =>
      v ? selected.add(q.uid) : selected.delete(q.uid),
    );
    const name = button(d, "file-text", q.name, () =>
      q.folder === "trash" ? manageProject(q) : enterProject(q),
    );
    name.className = "projectName";
    textNode(name, "span", q.name);
    const tags = textNode(d, "div", "", "chipList");
    for (const t of q.tags.slice(0, 2)) {
      const chip = button(tags, null, t, () => choose("tag", t), t);
      chip.style.setProperty(
        "--chip",
        palette[state.tags.indexOf(t) % palette.length],
      );
    }
    if (q.tags.length > 2) textNode(tags, "small", "+" + (q.tags.length - 2));
    if (!q.tags.length) textNode(tags, "small", "—");
    const date = textNode(d, "span", ago(q.modified), "modified");
    if (q.modified) date.title = new Date(q.modified).toLocaleString();
    const tools = textNode(d, "div", "", "projectTools");
    if (q.folder === "trash")
      button(tools, "rotate-ccw", "Restore", () => moveProjects([q], ""));
    else
      button(tools, "star", q.favorite ? "Unstar" : "Star", () => {
        q.favorite = !q.favorite;
        workspaceSave();
      }).className = q.favorite ? "gold" : "";
    button(tools, "ellipsis", "Options for " + q.name, () => manageProject(q));
  }
  icons();
}
function moveProjects(group, to) {
  for (let q of group) q.folder = to;
  selected.clear();
  dlg.close();
  if (!onHome()) goHome();
  workspaceSave();
  toast(
    to === "trash"
      ? "Moved to Trash"
      : to
        ? "Archived"
        : "Restored to All projects",
  );
}
function newTag(group) {
  ask("New tag", "", (n) => {
    if (!state.tags.includes(n)) state.tags.push(n);
    for (let q of group) if (!q.tags.includes(n)) q.tags.push(n);
    dlg.close();
    workspaceSave();
    if (!group.length) choose("tag", n);
  });
}
function tagOptions(t) {
  show(t);
  action("Add projects", () => assignTag(t), "plus");
  action(
    "Rename tag",
    () =>
      ask("Rename tag", t, (n) => {
        if (n !== t && state.tags.includes(n))
          return note("That tag already exists.");
        state.tags = state.tags.map((s) => (s === t ? n : s));
        for (const q of state.projects)
          q.tags = q.tags.map((s) => (s === t ? n : s));
        if (tag === t) tag = n;
        dlg.close();
        workspaceSave();
      }),
    "pencil",
  );
  action(
    "Remove tag",
    () =>
      remove("Remove tag?", () => {
        state.tags = state.tags.filter((s) => s !== t);
        for (let q of state.projects) q.tags = q.tags.filter((s) => s !== t);
        if (tag === t) choose("all");
        workspaceSave();
      }),
    "trash-2",
  );
}
function assignTag(t) {
  show("Projects tagged " + t);
  for (const q of state.projects.filter((q) => !q.folder))
    action(
      q.name,
      () => {
        q.tags = q.tags.includes(t)
          ? q.tags.filter((x) => x !== t)
          : [...q.tags, t];
        workspaceSave();
        assignTag(t);
      },
      q.tags.includes(t) ? "circle-check" : "circle",
    );
  primary("Done", () => dlg.close());
}
function editTags(group) {
  show("Project tags");
  for (const t of state.tags) {
    const all = group.every((q) => q.tags.includes(t));
    action(
      t,
      () => {
        for (const q of group)
          q.tags = all
            ? q.tags.filter((x) => x !== t)
            : [...new Set([...q.tags, t])];
        workspaceSave();
        editTags(group);
      },
      all ? "circle-check" : "circle",
    );
  }
  action("New tag", () => newTag(group), "plus");
  primary("Done", () => dlg.close());
}
function manageProject(q, inEditor = false) {
  show(q.name);
  if (inEditor) action("All projects", goHome, "house");
  if (q.folder === "trash") {
    primary("Restore project", () => moveProjects([q], ""));
    action("Download source ZIP", () => exportZip(q), "download");
    if (state.projects.length > 1)
      action(
        "Delete from workspace",
        () =>
          remove("Delete local project?", () => {
            if (q.cloud) (state.ignored ??= []).push(q.cloud.id);
            state.projects.splice(state.projects.indexOf(q), 1);
            try { localStorage.removeItem(key+":target:"+q.uid); } catch {}
            if (p === q) p = state.projects[0];
            state.current = state.projects.indexOf(p);
            workspaceSave();
          }),
        "trash-2",
      );
    note(
      "Google sync includes Trash. Copies in your private GitHub repository are kept.",
    );
    return;
  }
  if (!inEditor) action("Open project", () => enterProject(q), "folder-open");
  action(
    "Rename",
    () =>
      ask("Rename project", q.name, (n) => {
        q.name = n;
        q.modified = Date.now();
        if (p === q) {
          $("#name").textContent = n;
          if (inEditor) document.title = n + " • Folio";
        }
        dlg.close();
        save(true);
        renderHome();
      }),
    "pencil",
  );
  action(
    "Duplicate",
    () =>
      ask("Duplicate project", q.name + " copy", (n) =>
        create({ ...structuredClone(q), name: n, versions: [] }),
      ),
    "copy",
  );
  action("Edit tags", () => editTags([q]), "tags");
  action("Download source ZIP", () => exportZip(q), "download");
  if (latestPdf.has(q))
    action(
      "Download PDF",
      () => download(q.name + ".pdf", latestPdf.get(q), "application/pdf"),
      "file-down",
    );
  action(
    q.folder === "archive" ? "Restore to All projects" : "Archive",
    () => moveProjects([q], q.folder ? "" : "archive"),
    "archive",
  );
  action("Move to Trash", () => moveProjects([q], "trash"), "trash-2");
}
function queueExplorer() {
  clearTimeout(outlineTimer);
  outlineTimer = setTimeout(renderExplorer, 240);
}
function toggleExplorer() {
  const side = $("#explorer");
  if (mobile.matches) return files();
  if ($("main").className === "preview") layout("split");
  side.hidden = !side.hidden;
  state.sidebar = !side.hidden;
  save(false, true);
  renderExplorer();
  cm.refresh();
  draw();
}
function renderExplorer() {
  $('#rail [title="Files and outline"]').classList.toggle(
    "selected",
    !$("#explorer").hidden,
  );
  if (onHome() || $("#explorer").hidden) return;
  const tree = $("#tree"),
    heads = $("#heads");
  tree.replaceChildren();
  heads.replaceChildren();
  for (const [k, v] of Object.entries(p.files)) {
    const isText = typeof v === "string";
    const b = button(
      tree,
      k === p.entry ? "file-code-2" : isText ? "file-text" : "image",
      k,
      () => {
        if (isText) {
          openFile(k);
          if ($("main").className === "preview") layout("source");
          renderExplorer();
        } else download(k, v);
      },
    );
    textNode(b, "span", k);
    if (k === p.file) b.className = "active";
  }
  for (const [k, v] of Object.entries(p.files)) {
    if (typeof v !== "string" || !k.endsWith(".tex")) continue;
    v.split("\n").forEach((line, i) => {
      const match = line.match(
        /^\s*\\((?:sub)*section|chapter|part)\*?(?:\[.*?\])?\{(.+?)\}/,
      );
      if (!match) return;
      const b = button(heads, null, match[2], () => jump(k, i));
      textNode(b, "span", match[2]);
      b.style.paddingLeft =
        12 + (match[1].match(/sub/g) || []).length * 10 + "px";
    });
  }
  if (!heads.children.length)
    textNode(heads, "small", "Sections will appear here.");
  icons();
}

function syncLink(url, text) {
  const a = el("a");
  a.href = url;
  a.textContent = text;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  box.append(a);
}
// Credentials are isolated from project data and never serialized in exports.
let remembered = false,
  restoring = false,
  generation = 0,
  restoreTimer;
const channel =
  typeof BroadcastChannel === "function"
    ? new BroadcastChannel(key + "-auth")
    : null;
function credentialStore(mode, change) {
  return new Promise((resolve, reject) => {
    if (!db) return reject(Error("Storage unavailable"));
    const tx = db.transaction("studio", mode);
    const request = change(tx.objectStore("studio"));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
const credentialKey = "github:folio-resumes:v1";
const additionalData = new TextEncoder().encode(key + credentialKey);
async function rememberToken(token, attempt) {
  const secret = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData },
    secret,
    new TextEncoder().encode(token),
  );
  if (attempt !== generation || !sync.connected()) return;
  await credentialStore("readwrite", (s) =>
    s.put({ secret, iv, cipher }, credentialKey),
  );
  if (attempt === generation) remembered = true;
}
function refreshPanel() {
  if (dlg.open && $("#connection")) syncPanel();
}
function resetSession() {
  generation++;
  clearTimeout(restoreTimer);
  restoring = false;
  remembered = false;
  sync.disconnect();
}
if (channel)
  channel.onmessage = (e) => {
    if (e.data === "forget") {
      resetSession();
      refreshPanel();
    }
  };
async function forgetDevice(message = "Disconnected · device forgotten") {
  resetSession();
  try {
    await credentialStore("readwrite", (s) => s.delete(credentialKey));
    channel?.postMessage("forget");
    syncStatus(message, message.includes("expired") ? "error" : "local");
  } catch {
    remembered = true;
    syncStatus(
      "Unable to remove the saved connection. Retry or revoke the token on GitHub.",
      "error",
    );
  }
  refreshPanel();
}
async function restoreConnection() {
  if (!db || sync.connected() || restoring) return;
  const attempt = ++generation;
  restoring = true;
  clearTimeout(restoreTimer);
  try {
    const record = await credentialStore("readonly", (s) =>
      s.get(credentialKey),
    );
    if (attempt !== generation || !record) return;
    remembered = true;
    if (!navigator.onLine) {
      syncStatus("Offline · reconnecting when online", "pending");
      return;
    }
    syncStatus("Reconnecting…", "pending");
    const raw = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: record.iv, additionalData },
      record.secret,
      record.cipher,
    );
    if (attempt === generation)
      await sync.connect(new TextDecoder().decode(raw));
  } catch (e) {
    if (attempt !== generation) return;
    if (e.expired) {
      await forgetDevice(e.message);
      return;
    }
    if (e.name === "OperationError") {
      await forgetDevice("Saved connection unavailable. Reconnect GitHub.");
      return;
    }
    syncStatus(
      "Could not reconnect. Check your network and repository access.",
      "error",
    );
    if (remembered) restoreTimer = setTimeout(restoreConnection, 60000);
  } finally {
    if (attempt === generation) {
      restoring = false;
      refreshPanel();
    }
  }
}
window.addEventListener("online", () => {
  if (remembered && !sync.connected()) restoreConnection();
});
function syncPanel() {
  show("Private GitHub sync");
  if(onHome())action("Google workspace",googlePanel,"cloud");
  const msg = el("strong");
  msg.id = "connection";
  msg.textContent = syncMessage;
  box.append(msg);
  syncLink(
    "https://github.com/Nothing0g/folio-resumes",
    "Nothing0g / folio-resumes ↗",
  );
  note(
    "GitHub stores source files in latex/ and compiled PDFs in pdf/. Google sync also includes versions, snippets, your profile and outreach.",
  );
  if (sync.connected()) {
    primary("Sync now", () => sync.run(true));
    if (p.cloud && !onHome()) {
      syncLink(
        "https://github.com/Nothing0g/folio-resumes/tree/main/latex/" +
          p.cloud.id,
        "Open current project ↗",
      );
      note(
        p.cloud.pdf === p.cloud.content && revision === built
          ? "PDF matches the last synced source."
          : "Compile to refresh the PDF. The last successful copy stays on GitHub.",
      );
    }
    if (state.ignored?.length)
      action(
        "Restore locally removed projects",
        () => {
          state.ignored = [];
          save(true);
          sync.run(true);
          syncPanel();
        },
        "rotate-ccw",
      );
    note(
      remembered
        ? "Remembered in this browser. Folio reconnects automatically."
        : "This connection lasts until the tab reloads.",
    );
    action(
      remembered ? "Disconnect and forget device" : "Disconnect this tab",
      () => {
        if (remembered) forgetDevice();
        else {
          resetSession();
          syncPanel();
        }
      },
      "log-out",
    );
  } else if (remembered || restoring) {
    if (!restoring) primary("Retry connection", restoreConnection);
    action("Forget device", () => forgetDevice(), "log-out");
  } else {
    syncLink(
      "https://github.com/settings/personal-access-tokens/new?name=Folio%20sync&contents=write",
      "Create a fine-grained token ↗",
    );
    note(
      "Choose Only select repositories → folio-resumes. Set Contents to Read and write. Enter the token here once per trusted browser.",
    );
    const field = el("input");
    field.type = "password";
    field.autocomplete = "off";
    field.placeholder = "github_pat_…";
    field.setAttribute("aria-label", "Private repository token");
    box.append(field);
    const label = el("label"),
      remember = el("input");
    remember.type = "checkbox";
    remember.checked = !!db;
    remember.disabled = !db;
    label.className = "remember";
    label.append(remember, "Remember this device");
    box.append(label);
    note(
      "Use only on a personal device. Anyone using this browser profile can access your synced projects. Uncheck for a temporary session.",
    );
    const b = action("Connect and sync all projects", async () => {
      const attempt = ++generation,
        keep = remember.checked;
      const token = field.value.trim();
      field.value = "";
      b.disabled = true;
      try {
        if ((await sync.connect(token)) && attempt === generation && keep) {
          try {
            await rememberToken(token, attempt);
          } catch {
            toast("Connected for this tab only. Could not save sign-in.");
          }
        }
        if (attempt === generation) refreshPanel();
      } catch (e) {
        syncStatus(e.message, "error");
      } finally {
        b.disabled = false;
      }
    });
    b.className = "primary";
  }
  note(
    "Sync checks for updates every 45 seconds and when you return. Use one tab per device. Wait for Synced before closing the tab.",
  );
}
dlg.addEventListener("close", () => {
  const f = box.querySelector("input[type=password]");
  if (f) f.value = "";
});
$("#saved").onclick = syncPanel;
icons();
apply();
layout("split");
function googlePanel(){
  show("Google workspace");
  const msg=el("strong");
  msg.id="driveStatus";msg.setAttribute("role","status");msg.textContent=googleMessage;
  box.append(msg);
  note("Sync project files, PDFs, versions, master profile, saved job details and outreach history in Folio’s private Google Drive app folder. Tokens and Hunter keys stay off Drive.");
  note("First time? Use the browser with your profile and wait for GitHub to finish syncing. On other devices, sign in with the same Google account. Only a GitHub-connected device updates GitHub.");
  note("Use a trusted browser. Disconnecting stops sync and leaves local copies here. Wait for Google synced before switching devices.");
  note("Folio remembers the encrypted Google grant on this device until it expires. Disconnect Google to remove it.");
  if(googleRenewal)note("Automatic renewal stores an encrypted Google refresh token in the Folio Cloudflare Worker for up to 90 days. Files go directly to Drive. Google may require earlier sign-in.");
  if(drive.connected()){
    const conflict=drive.conflict();
    if(conflict){
      note("This device ("+conflict.here.length+"): "+conflict.here.slice(0,5).join(", "));
      note("Google Drive ("+conflict.there.length+"): "+conflict.there.slice(0,5).join(", "));
      note("Choose the complete workspace to keep, including profile and outreach. Download both copies for an independent backup.");
      action("Download this device’s backup",()=>download("Folio-local.json",conflict.localCopy,"application/json"));
      action("Download Google backup",()=>download("Folio-drive.json",conflict.googleCopy,"application/json"));
      for(const [side,label] of [["google","Use Google copy"],["local","Use this device’s copy"]]){
        action(label,()=>{
          if(confirm(label+" for your entire workspace? Folio will archive both versions on this device before replacing the other copy."))drive.run(side);
        });
      }
    }else primary("Sync now",()=>drive.run());
    if(drive.automatic())note("Automatic renewal is on.");
    else if(googleRenewal&&!conflict){drive.prepare();action("Enable automatic renewal",()=>drive.login(true,true))}
    action("Disconnect Google",()=>{drive.disconnect();googlePanel()});
  }else{
    drive.prepare();
    primary(localStorage.getItem(key+":google-state-v1")?"Reconnect Google":"Sign in with Google",()=>drive.login());
    action("Choose Google account",()=>drive.login(true));
    if(googleRenewal)action("Sign in once without renewal",()=>drive.login(true,false));
  }
}
let googleMessage="Connect Google to restore your workspace.";
const googleButton=$("#googleSync");
googleButton.onclick=googlePanel;
const prefix=key+":";
drive=googleWorkspace({
  key,renewal:googleRenewal,notice:toast,session:sessionStore(credentialStore,key),
  status(message,kind){
    googleMessage=message;
    googleButton.title=message;googleButton.dataset.kind=kind;
    $("#googleSync span").textContent=kind==="renew"?"Reconnect Google":kind==="conflict"?"Google · Review copies":kind==="error"?"Google · Retry":kind==="pending"?"Google · Syncing":kind==="ok"?"Google synced":"Sign in with Google";
    if($("#driveStatus")){
      $("#driveStatus").textContent=message;
      if(kind!=="pending"&&dlg.open)googlePanel();
    }
    if(kind==="error"&&!dlg.open)toast(message);
  },
  safe:()=>onHome()&&(!dlg.open||!!$("#driveStatus"))&&!sync.busy()&&!restoring,
  read:()=>driveSnapshot(state,extras(prefix,localStorage)),
  empty:()=>state.projects.length===1&&isDemo(p)&&!p.cloud&&!state.snippets.length&&!state.tags.length&&!Object.keys(extras(prefix,localStorage)).length,
  confirm:()=>confirm("Start private Google Drive sync for "+state.projects.length+" projects, your saved profile, job details and outreach tracker? Future edits and deletions will sync while connected."),
  async prepare(){
    if(restoring||sync.busy()||(sync.connected()&&syncKind!=="ok"))
      throw Error("Wait for GitHub to say Synced, then sign in again.");
    for(const q of state.projects){
      if(!q.cloud?.pdf||q.savedPdf)continue;
      const bytes=await sync.savedPdf(q);
      if(bytes){q.savedPdf=bytes;latestPdf.set(q,bytes)}
    }
    save(true,true);
  },
  async restore(data){
    if(!db)throw Error("Allow browser storage before restoring.");
    if(data.local["resume-profile"])parseProfile(data.local["resume-profile"]);
    const before=extras(prefix,localStorage);
    const next={...state,projects:data.projects,tags:data.tags,snippets:data.snippets,ignored:data.ignored,current:0};
    for(const q of next.projects)q.file=q.entry;
    function replace(values){
      for(const k of Object.keys(extras(prefix,localStorage)))localStorage.removeItem(prefix+k);
      for(const [k,v] of Object.entries(values))localStorage.setItem(prefix+k,v);
    }
    clearTimeout(saveTimer);saveTimer=null;
    try{
      replace(data.local);
      await new Promise((resolve,reject)=>{
        const tx=db.transaction("studio","readwrite");
        tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);
        tx.objectStore("studio").put(next,"state");
      });
    }catch(e){replace(before);throw e}
    state=next;p=state.projects[0];
    for(const q of state.projects)if(q.savedPdf)latestPdf.set(q,q.savedPdf);
    selected.clear();badge(key);renderHome();sync.schedule();
    toast("Restored "+state.projects.length+" projects from Google Drive");
  }
});
initWorkspace();
restoreConnection().finally(()=>drive.resume());
