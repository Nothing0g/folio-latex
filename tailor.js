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
  // Repair legacy profile links missing the opening URL brace.
  for(const x of p.projects)for(const k of ["case","source"])
    x[k]=x[k].replace(/\\hrefhttps:\/\/(?=[^{}\s]+\}\{)/g,"\\href{https://");
  return p;
}

// Rank individual evidence rather than exporting text from job websites.
const clean = s => words(s.replaceAll("\\&","&").replace(/\boptimiza/gi,"optimisa")
  .replace(/\bfinite element (?:analysis|method)\b/gi,"FEA")
  .replace(/\bcomputational fluid dynamics\b/gi,"CFD")

  .replace(/\bgears\b/gi,"gear").replace(/\bassemblies\b/gi,"assembly")
  .replace(/\b(?:powerbi)\b/gi,"power bi"));
const sections = {exp:"\\section*{EXPERIENCE}",project:"\\section*{PROJECTS}",skills:"\\section*{SKILLS}"};
const bodies = head => (head.split(sections.exp)[1]||"").split(/(?=\\resumeSubheading\{)/).filter(x=>x.includes("\\resumeSubheading{"));
const org = b => b.match(/\\resumeSubheading\{([^}]+)/)?.[1];
const bulletLines = s => s.split("\n").filter(l=>l.trim().startsWith("\\item "));
const rows = t => bulletLines(t.tail.split("\\end{itemize}")[0]);
const group = s=>s.match(/\\textbf\{([^}]+)/)?.[1] || s;
const inTrack=(t,pattern)=>pattern.test(t.name);
const esc = s => s.replaceAll("&","\\&").replaceAll("#","\\#");
const mech = /mechanical|plant design|piping|thermal|automotive|cae\b|aerodynamic|manufacturing engineer|maintenance engineer|production engineer|hvac|cad engineer|machine design|tool design|simulation engineer/;
const tech = /\b(industrial ai|ai|ml|machine learning|software|developer|backend|data|analytics|analyst|computer vision|python engineer)\b/;
const known = ["python","sql","excel","vba","power bi","dax","fastapi","langgraph","sqlite","pandas","react","java","aws","numpy","machine learning","autocad","solidworks","siemens nx","fusion 360","ansys","cad","fea","cfd","gd&t","matlab","caesar ii","p&id","bom","mrp","sap","turbine","kinematics","survey","pricing","inventory","risk","retention","procurement","funnel","forecasting","classification","drawing","testing"];
function features(jd) {
  const lines=jd.trim().split(/\n+/);
  const title=clean(lines[0].split(/\s+(?:responsibilities|requirements|overview|we are|job description)\b/i)[0].slice(0,110));
  const all=clean(jd.replace(/^Company — .*\n.*$/gm,""));
  const req=clean(lines.filter(l=>/require|must|responsibilit|skills|qualifications|company role/i.test(l)).join(" "));
  const focus=known.filter(k=>contains(all,k));
  function affinity(s) {
    const val=clean(s);
    return sum(focus.filter(k=>contains(val,k)).map(k=>contains(title,k)?5:contains(req,k)?3:2));
  }
  return {title,all,req,focus,affinity};
}
function experiences(profile,t,ctx,n) {
  const base=bodies(t.head),pool=new Map();
  for(const b of [...base,...profile.tracks.flatMap(t=>bodies(t.head))]){
    const name=org(b);
    if(!name)continue;
    const k=base.findIndex(v=>org(v)===name);
    const score=(k<0?0:7-k)+ctx.affinity(b);
    if(!pool.has(name)||pool.get(name).score<score)pool.set(name,{name,b,score});
  }
  return [...pool.values()].sort((a,b)=>b.score-a.score).slice(0,n);
}
function matchSkills(profile,t,ctx) {
  const base=rows(t),pool=new Map();
  for(const line of [...base,...profile.tracks.flatMap(rows)]){
    const k=base.indexOf(line);
    if(!pool.has(group(line)))pool.set(group(line),{line,score:(k<0?0:4-k*.6)+ctx.affinity(line)});
  }
  const all=[...pool.values()].sort((a,b)=>b.score-a.score);
  const selected=all.slice(0,4).map(x=>x.line);
  // Include requested cross-discipline tools only when supported by profile text.
  const evidence=clean(profile.tracks.map(x=>x.head+" "+x.tail).join(" "));
  const other=ctx.focus.filter(k=>!contains(clean(selected.join(" ")),k)&&contains(evidence,k));
  const tools=other.map(k=>({"python":"Python","sql":"SQL","excel":"Excel","vba":"VBA","power bi":"Power BI","autocad":"AutoCAD","ansys":"ANSYS","caesar ii":"CAESAR II","fastapi":"FastAPI","sqlite":"SQLite","gd&t":"GD&T","p&id":"P&ID","pandas":"pandas"}[k])).filter(Boolean);
  if(tools.length)selected.push("\\item \\textbf{Additional tools:} "+esc(tools.join(", ")));
  return selected;
}
export function rank(profile,jd,override=-1) {
  const ctx=features(jd), {title,all,req}=ctx;
  const ratings=profile.tracks.map(t=>{
    let v=sum(t.terms.map(k=>(contains(title,k)?10:0)+(contains(all,k)?1:0)*(k.includes(" ")?3:1)));
    if (tech.test(title) && !/mechanical (?:design )?engineer/.test(title) && inTrack(t,/mechanical|plant design/i)) v*=.12;
    if (/data analyst|business analyst|analytics|data scien|business intelligence/.test(title) && inTrack(t,/data and business/i))v+=25;
    if (/product analyst|growth analyst/.test(title)&&inTrack(t,/product and growth/i))v+=30;
    if (/industrial ai|predictive maintenance|engineering software/.test(title)&&inTrack(t,/industrial ai/i))v+=30;
    if((!tech.test(title)||/mechanical (?:design )?engineer/.test(title))&&mech.test(title)&&inTrack(t,/mechanical design/i))v+=24;
    if(/mechanical|cae|piping|plant design/.test(title) && inTrack(t,/mechanical design/i) && !tech.test(title))v+=15;
    if(/ai engineer|backend|software engineer|python developer|ml engineer/.test(title)&&inTrack(t,/backend/i))v+=18;
    if(/supply chain|procurement|operations analyst/.test(title)&&inTrack(t,/supply chain/i))v+=30;
    if(!tech.test(title)&&/plant design|piping|mep|hvac|project controls/.test(title)&&inTrack(t,/plant design/i))v+=45;
    return v;
  });
  const max=Math.max(...ratings);
  const t=profile.tracks[override<0?ratings.indexOf(max):override];
  if(!t || override<0&&!max)return null;
  const mechanical=inTrack(t,/mechanical|plant design|piping|cae\b/i) && (!tech.test(title) || /mechanical (?:design )?engineer/.test(title));
  const count=mechanical?2:3;
  const eligible = new Set(t.order);
  if (inTrack(t,/mechanical design/i) && /piping|p&id|plant layout|mep/.test(all))
    profile.tracks.filter(x=>inTrack(x,/plant design/i)).forEach(x=>x.order.forEach(id=>eligible.add(id)));
  const hasPool = eligible.size>=2;
  const tokens=terms(all),frequency=new Map();
  for(const x of ["data","design","business","engineering","graduate","mechanical","required","role","team","project","candidate","job","services","job","responsibilities","company"])tokens.delete(x);
  const projects=profile.projects.map(p=>{
    const bag=terms(clean([p.name,...p.skills,p.tags,p.text].join(" ")));
    for(const w of bag)frequency.set(w,(frequency.get(w)||0)+1);
    return {p,bag};
  });
  const ranked=projects.filter(({p})=>!mechanical||!hasPool||eligible.has(p.id)).map(({p,bag})=>{
    const hits=[...bag].filter(w=>tokens.has(w)).sort((a,b)=>frequency.get(a)-frequency.get(b));
    const pos=t.order.indexOf(p.id);
    const prior=pos<0?0:11-pos;
    const match=sum(hits.slice(0,6).map(w=>(contains(title,w)?1.8:contains(req,w)?1.2:.72)*Math.log(1+projects.length/frequency.get(w))));
    const skill=p.skills.filter(k=>contains(all,k)).length;
    const depth=bulletLines(p.source).length<2?-6:0;
    const domain=pos>=0 ? 2 : -2;
    return {p,hits,score:prior+depth+match+domain+Math.min(6,skill*2)};
  }).sort((a,b)=>b.score-a.score);
  const expTrack=mechanical ? profile.tracks.find(x=>inTrack(x,/mechanical design/i))||t : t;
  const jobs=experiences(profile,expTrack,ctx,5-count);
  if(mechanical){
    for(const job of jobs){
      const original=bodies(expTrack.head).find(b=>org(b)===job.name);
      if(!original)continue;
      const variants=profile.tracks.flatMap(x=>bodies(x.head)).filter(x=>org(x)===job.name);
      const automation=variants.flatMap(bulletLines).find(x=>/VBA/i.test(x));
      job.b=original;
      if(automation && /excel|vba|automation/.test(all) && !original.includes(automation))
        job.b=original.replace("\\end{itemize}",()=>automation+"\n\\end{itemize}");
      job.score=ctx.affinity(job.b)+(/autocad|gd&t|piping|drawing|layout/.test(clean(job.b))?4:0);
    }
    jobs.sort((a,b)=>b.score-a.score);
  }
  let skills=matchSkills(profile,t,ctx);
  if (mechanical && inTrack(t,/mechanical design/i)) {
    const tools=known.filter(k=>["python","excel","vba","sql","power bi"].includes(k) && ctx.focus.includes(k) &&
      contains(clean(profile.tracks.map(x=>x.tail).join(" ")),k));
    skills=rows(t);
    if(tools.length) {
      const names={python:"Python",sql:"SQL",excel:"Excel",vba:"VBA","power bi":"Power BI"};
      skills.push("\\item \\textbf{Analysis and automation:} "+tools.map(k=>names[k]).join(", "));
    }
  }
  const selected=ranked.slice(0,count);
  const covered=clean([...jobs.map(x=>x.b),...skills,...selected.map(x=>x.p.source)].join(" "));
  const missing=ctx.focus.filter(k=>!contains(covered,k));
  return {track:{...t,count,jobs,skills,ctx},ranked,missing};
}

function makeHead(t,grades,selected) {
  let head=(grades?t.head:t.shortHead).split(sections.exp)[0];
  const intro=head.match(/\\section\*\{PROFILE\}\s*([^\n]+)/)?.[1];
  if(intro && t.grounded){
    const lead=intro.split(/(?<=\.)\s/)[0];
    if(t.focusLine && lead!==intro)head=head.replace(intro,()=>lead+" "+t.focusLine);
  }else if(intro){
    const lead=intro.split(/(?<=\.)\s/)[0];
    const topics=selected.map(x=>x.p.name);
    const safe=s=>typeof s==="string" && /^[a-zA-Z0-9 &+#.,()-]+$/.test(s);
    if (lead!==intro && topics.every(safe)) {
      const pair=topics.slice(0,2).map(n=>esc(n.replace(/^[A-Z][a-z]/,x=>x.toLowerCase()))).join(" and ");
      let summary="";
      if(inTrack(t,/mechanical design/i) && !topics.some(n=>/battery.*latch/i.test(n)))
        summary="Design studies include "+pair+".";
      if(inTrack(t,/data and business/i)){
        const kit=["SQL","Python","pandas","SQLite"].filter(x=>selected.slice(0,2).every(y=>y.p.skills.includes(x))).slice(0,2);
        if(kit.length===2 && !topics.some(n=>/lead funnel/i.test(n)))
          summary="Applied "+kit.join(" and ")+" to "+pair+".";
      }
      if (summary && summary.length<180)head=head.replace(intro,()=>lead+" "+summary);
    }
  }
  return head+sections.exp+"\n"+t.jobs.map(x=>x.b.trim()).join("\n")+"\n";
}
export function* candidates(t,selected,grades) {
  const count=t.count;
  selected=selected.slice(0,count);
  if(selected.length!==count||t.jobs.length+count!==5)throw Error("Your profile needs more experience or project entries for this layout.");
  const header=makeHead(t,grades,selected)+sections.project+"\n";
  const blocks=selected.map(({p})=>t.caseStudy?p.case:p.source);
  const tail=t.tail.replace(/\\begin\{itemize\}[\s\S]*?\\end\{itemize\}/,()=>"\\begin{itemize}\n"+t.skills.join("\n")+"\n\\end{itemize}");
  const seen=new Set();
  for (const limit of [count,...Array.from({length:count},(_,i)=>count-i-1)]) {
    const lines=blocks.map((block,i)=>{
      if(i<limit)return block;
      let n=0;
      return block.split("\n").filter(line=>!line.trimStart().startsWith("\\item ")||++n<=2).join("\n");
    });
    const source=header+lines.join("")+tail;
    const actual=(source.split(sections.exp)[1]?.split(sections.project)[0].match(/\\resumeSubheading\{/g)||[]).length;
    if(actual!==5-count || (source.match(/\\resumeProject\{/g)||[]).length!==count)
      throw Error("Unexpected profile layout. No resume saved.");
    if(!seen.has(source)){
      seen.add(source);yield {source,count};
    }
  }
  const compact=[...seen].pop().replace("itemsep=2.6pt","itemsep=1.5pt").replace("topsep=4pt","topsep=2pt").replace("{9pt}{6pt}","{7pt}{4pt}");
  if(!seen.has(compact))yield {source:compact,count};
}


export function fits(pageCount, log) {
  return pageCount === 1 && !/Overfull \\[hv]box|Missing character:/.test(log);
}

