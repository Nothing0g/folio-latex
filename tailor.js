// Browser-only ranking and assembly. Job text is never interpolated into TeX.
const words = (text) => text.toLowerCase().replace(/[^a-z0-9+#&]+/g, " ").trim();
const skip = new Set("work team skills experience role candidate required preferred using with from able project projects that this have engineer analyst".split(" "));
const terms = (s) => new Set(words(s).split(" ").filter(x => x.length >= 3 && !skip.has(x)));
const contains = (s, phrase) => (" " + s + " ").includes(" " + words(phrase) + " ");
const sum = a => a.reduce((n,x) => n+x,0);
export function parseProfile(text) {
  const p = JSON.parse(text);
  const str = x => typeof x === "string" && x.trim();
  const strings = a => Array.isArray(a) && a.length && a.every(str);
  if (p?.format !== "folio-resume-1" || !str(p.name) ||
      !Array.isArray(p.projects) || p.projects.length < 3 ||
      p.projects.some(x => !str(x.id) || !str(x.name) || !strings(x.skills) ||
        !str(x.text) || !str(x.source) || !str(x.case)) ||
      new Set(p.projects.map(x=>x.id)).size !== p.projects.length ||
      !Array.isArray(p.tracks) || !p.tracks.length ||
      p.tracks.some(t => !str(t.name) || !strings(t.terms) || !strings(t.order) ||
        !str(t.head) || !str(t.shortHead) || !str(t.tail))) {
    throw Error("Choose your Folio profile JSON. A plain résumé or project ZIP cannot be used here.");
  }
  return p;
}

export function rank(profile, jd, override = -1) {
  const text = words(jd);
  const first = words(jd.trim().split(/\n/)[0].slice(0,90));
  const ratings = profile.tracks.map(t => sum(t.terms.map(k =>
    (contains(first,k) ? 4 : 0) + (contains(text,k) ? 1 : 0) * (k.includes(" ") ? 3 : 1))));
  const max = Math.max(...ratings);
  const track = profile.tracks[override < 0 ? ratings.indexOf(max) : override];
  if (!track || (override < 0 && !max)) return null;
  const tokens = terms(jd);
  const frequency = new Map();
  const projects = profile.projects.map(p => {
    const bag = terms([p.name,...p.skills,p.tags,p.text].join(" "));
    for (const w of bag) frequency.set(w, (frequency.get(w)||0)+1);
    return {p,bag};
  });
  const ranked = projects.map(({p,bag})=>{
    const hits = [...bag].filter(w => tokens.has(w)).sort((a,b)=>frequency.get(a)-frequency.get(b));
    const position = track.order.indexOf(p.id);
    const prior = position < 0 ? 0 : 9-position;
    const depth = (p.source.match(/\\item /g)||[]).length < 2 ? -5 : 0;
    const match = sum(hits.slice(0,6).map(w => (contains(first,w)?1.5:1) *
      Math.log(1+profile.projects.length/frequency.get(w))));
    const skill = p.skills.filter(x => contains(text,x)).length;
    return {p, hits, score:prior + depth + match + Math.min(4,skill*1.25)};
  }).sort((a,b)=>b.score-a.score);
  return {track, ranked};
}

export function* candidates(track, selected, grades) {
  // Keep the template, contact details and education intact. Trim only complete items.
  const header = (grades ? track.head : track.shortHead) + "\\section*{PROJECTS}\n";
  const blocks = selected.map(({p}) => track.caseStudy ? p.case : p.source);
  const seen = new Set();
  for (const count of [blocks.length, 2]) {
    for (let rich=count;rich>=0;rich--) {
      const lines = blocks.slice(0,count).map((block,i) => {
        if (i < rich) return block;
        let n=0;
        return block.split("\n").filter(line=>!line.trimStart().startsWith("\\item ") || ++n<=2).join("\n");
      });
      const source = header + lines.join("") + track.tail;
      if (!seen.has(source)) {
        seen.add(source);
        yield {source,count};
      }
    }
  }
}

export function fits(pageCount, log) {
  return pageCount === 1 && !/Overfull \\[hv]box|Missing character:/.test(log);
}

