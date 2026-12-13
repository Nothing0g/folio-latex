const fs = require("fs"),
  a = fs.readFileSync(".build/academic.js", "utf8"),
  c = JSON.parse(a.match(/var compressedData = (.*?})/)[1]),
  b = fs.readFileSync(".build/academic.data"),
  lz = require("lz4js");
let files = JSON.parse(
    a.slice(a.indexOf('{"files"'), a.lastIndexOf("});") + 1),
  ).files,
  out = {};
for (let { filename, start, end } of files) {
  if (
    !/\/tex\/latex\/(enumitem|titlesec|xcolor|parskip|ragged2e|setspace|tabulary|multirow|lastpage|changepage|needspace|ulem|xstring|fontaxes|marvosym|dashrule|ifoddpage|adjustbox|collectbox|currfile|contour|eso-pic|substr|preprint|textpos|etaremune|soul|cmap|relsize|extsizes|fullpage|framed|float|wrapfig|xkeyval|footmisc|titling|xifthen|ifmtarg|microtype|hanging|csquotes|sectsty|fontspec|unicode-math|polyglossia|supertabular|makecell|mdwtools)\//.test(
      filename,
    ) &&
    !/\/(fullpage|glyphtounicode|xstring|ulem|soul|soulutf8)\.(sty|tex)$/.test(
      filename,
    )
  )
    continue;
  let first = Math.floor(start / 2048),
    buf = Buffer.alloc(Math.ceil(end / 2048) * 2048 - first * 2048);
  for (let i = first; i * 2048 < end; i++) {
    let dst = buf.subarray((i - first) * 2048, (i - first + 1) * 2048);
    if (c.successes[i]) lz.decompressBlock(b, dst, c.offsets[i], c.sizes[i], 0);
    else b.copy(dst, 0, c.offsets[i], c.offsets[i] + c.sizes[i]);
  }
  out[filename.split("/").pop()] = buf
    .subarray(start - first * 2048)
    .toString("base64");
}
console.log(
  Object.keys(out).length,
  Buffer.from(out["enumitem.sty"], "base64").toString().slice(0, 120),
);
fs.writeFileSync("dist/tex/extras.json", JSON.stringify(out));
