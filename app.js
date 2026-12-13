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
  $("h2").textContent = title;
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
  note("This will remove it from this browser.");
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
function save(now = false) {
  clearTimeout(saveTimer);
  let s = $("#saved span");
  s.textContent = "Saving…";
  function write() {
    saveTimer = null;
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
    pdf?.destroy();
    pdf = doc;
    bytes = r.pdf;
    built = rev;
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
      Math.max(25, Math.min(72, ((m.clientX - 59) * 100) / innerWidth)) + "%",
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
  p = state.projects[index];
  openFile(p.file);
  revision++;
  drawId++;
  pdf?.destroy();
  pdf = bytes = null;
  pages.replaceChildren();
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
  state.projects.push(q);
  switchTo(state.projects.length - 1);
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

function projects() {
  show("Projects");
  for (let [i, q] of state.projects.entries()) {
    let d = row(),
      b = action(q.name, () => switchTo(i), "folder", d);
    if (q === p) b.className = "active";
    button(d, "pencil", "Rename", () =>
      ask("Rename project", q.name, (n) => {
        q.name = n;
        $("#name").textContent = p.name;
        document.title = p.name + " • Folio";
        save();
        projects();
      }),
    );
    button(d, "copy", "Duplicate", () =>
      ask("Duplicate project", q.name + " copy", (n) =>
        create({ ...structuredClone(q), name: n, versions: [] }),
      ),
    );
    if (state.projects.length > 1)
      button(d, "trash-2", "Delete", () =>
        remove("Delete " + q.name + "?", () => {
          state.projects.splice(i, 1);
          switchTo(Math.max(0, state.projects.indexOf(p)));
        }),
      );
  }
  primary("New project", templates);
  action("Import .tex or ZIP project", () => upload(true), "upload");
  action("Export current project as ZIP", exportZip, "archive");
  note(
    "Projects live in this browser. Export a ZIP before switching devices or clearing site data.",
  );
}
function exportZip() {
  const data = Object.fromEntries(
    Object.entries(p.files).map(([k, v]) => [
      k,
      typeof v === "string" ? fflate.strToU8(v) : v,
    ]),
  );
  download(p.name + ".zip", fflate.zipSync(data), "application/zip");
}
function templates() {
  show("New project");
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
    const set = [...input.files];
    if (!set.length) return;
    try {
      let incoming = {},
        total = 0;
      function put(k, v) {
        if (!valid(k) || k in incoming || (!asProject && k in p.files))
          throw Error("Invalid or duplicate path: " + k);
        total += v.length;
        if (total > 30000000) throw Error("Files exceed 30 MB.");
        incoming[k] = /\.(tex|bib|txt|sty|cls|cfg|bst|def|md|clo|ltx)$/i.test(k)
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
        if (!entry) throw Error("No .tex document found.");
        create(project(set[0].name.replace(/\.[^.]+$/, ""), incoming, entry));
      } else {
        Object.assign(p.files, incoming);
        changed();
        files();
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
function review() {
  show("Resume review");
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
  action(
    "Auto-compile " + (state.auto ? "on" : "off"),
    () => {
      state.auto = !state.auto;
      save();
      if (state.auto) compile();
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
  ["files", "Project files", files],
  ["search", "Find and replace", search],
  ["list-tree", "Document outline", outline],
  ["layout-template", "Templates", templates],
  ["braces", "Snippets", snippets],
  ["history", "Version history", historyPanel],
  ["scan-text", "Resume review", review],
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
$("#projects").onclick = $("#brand").onclick = projects;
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
    if (dlg.open || !(e.ctrlKey || e.metaKey)) return;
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
icons();
apply();
layout("split");
switchTo(state.current);
