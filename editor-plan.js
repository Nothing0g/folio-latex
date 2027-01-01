// Interpret instructions as selections and permutations. Model output never enters TeX.
import {lists,plain,editList} from "./writing.js?v=5";
import {rank,candidates} from "./tailor.js?v=4";
import {targetRole,retarget,evidenceOrder,focusSkills,relevance} from "./retarget.js?v=2";

const fail=msg=>{throw Error(msg)};
const norm=s=>plain(s).toLowerCase().replace(/[^a-z0-9+#]+/g," ").trim();
const words=s=>new Set(norm(s).split(" ").filter(w=>w.length>=2&&!/^(the|of|and|for|in|at|my|project|projects|experience|internship|to|from|on|by|with|this|an|list|bullet|bullets|first|last|top|about|section)$/.test(w)));
const hit=(s,w)=>(" "+norm(s)+" ").includes(" "+w+" ");
const splice=(s,a,b,x)=>s.slice(0,a)+x+s.slice(b);
function identify(options,query,strict=false){
  const terms=words(query);
  const ranks=options.map(o=>{
    const name=words(o.label);
    const score=[...terms].filter(w=>name.has(w)).length;
    return {o,score};
  }).sort((a,b)=>b.score-a.score);
  if(!ranks[0]?.score||ranks[0].score===ranks[1]?.score||strict&&ranks[0].score!==terms.size)
    fail("I couldn’t identify a unique entry. Use its full name or select a specific list.");
  return ranks[0].o;
}
function blocks(raw){
  return lists(raw).flatMap(g=>{
    const pre=raw.slice(0,g.start);
    const m=pre.match(/\\begin\{itemize\}(?:\[[^\]]*\])?\s*$/);
    const tail=raw.slice(g.end).match(/^\s*\\end\{itemize\}/);
    if(!m||!tail)return [];
    const prefix=pre.slice(0,m.index).trimEnd();
    const header=prefix.match(/(?:^|\n)([ \t]*\\resume(?:Project|Subheading)\{[^\n]*(?:\n[ \t]*\{[^\n]*)*)$/)?.[1]
      ||prefix.match(/(?:^|\n)([ \t]*\\textbf\{[^\n]*(?:\n[ \t]*\\textit\{[^\n]*)?)$/)?.[1];
    if(!header)return [];
    const section=[...prefix.matchAll(/\\section\*?\{([^{}]*)\}/g)].at(-1)?.[1]||"";
    const type=/\\resumeProject\{|project/i.test(header.split("{")[0]+" "+section)?"project":
      /\\resumeSubheading\{|experience|employment|internship/i.test(header.split("{")[0]+" "+section)?"experience":null;
    if(!type||/education/i.test(section))return [];
    const start=prefix.length-header.length,end=g.end+tail[0].length;
    return [{...g,start,end,text:raw.slice(start,end),type}];
  });
}
function swapOrder(raw,entries,ordered){
  return entries.reduceRight((s,e,i)=>splice(s,e.start,e.end,ordered[i].text),raw);
}
const concise=[
  ["in order to","to"],["utilized","used"],["utilised","used"],["made use of","used"],
  ["a total of ",""],["on a daily basis","daily"],["on a monthly basis","monthly"],
  ["on a weekly basis","weekly"],["as well as","and"],["for the purpose of","for"],
  ["conducted an analysis of","analysed"],["carried out an analysis of","analysed"],
  ["was responsible for developing","developed"],["performed an analysis of","analysed"],
  ["in collaboration with","with"]
];
function tighten(text){
  // Preserve command names, links and identifiers.
  return text.replace(/\\(?:href|url)\{[^{}]*\}|\\[A-Za-z]+|[^\\{}%]+/g,s=>{
    if(s.startsWith("\\"))return s;
    for(const [a,b] of concise)s=s.replace(new RegExp("\\b"+a+"\\b","gi"),v=>/^[A-Z]/.test(v)&&b?b[0].toUpperCase()+b.slice(1):b);
    return s;
  });
}
function shift(items,from,to){
  const next=items.slice();next.splice(to,0,...next.splice(from,1));return next;
}
function amount(s){
  return s.replace(/\b(one|two|three|four|five|six|seven|eight|nine)\b/gi,x=>"zero one two three four five six seven eight nine".split(" ").indexOf(x.toLowerCase()));
}
async function prioritize(items,topic,model,k){
  if(model&&k===items.length)return evidenceOrder(topic,items.map(plain),model);
  const tokens=words(topic);
  const scored=items.map((s,i)=>({i,n:[...tokens].filter(w=>hit(s,w)).length}));
  const direct=(k===items.length&&model?[]:scored).filter(x=>x.n>0).sort((a,b)=>b.n-a.n).map(x=>x.i);
  let ids=direct;
  if(model&&items.length<=9&&!(k===1&&direct.length===1)){
    let ranked;
    try{ranked=await model(topic,items.map(x=>plain(x).slice(0,240)),items.length)}
    catch(e){if(!/Browser AI unavailable/.test(e.message))throw e;return prioritize(items,topic,null,k)}
    const order=ranked.split(",").map(x=>Number(x)-1);
    if(order.length!==items.length||new Set(order).size!==items.length||order.some(i=>!Number.isInteger(i)||!items[i]))fail("Invalid model selection. No changes made.");
    ids=[...order.filter(i=>direct.includes(i)),...order.filter(i=>!direct.includes(i))];
  }
  if(!model&&k===items.length&&direct.length&&k>1)ids=scored.sort((a,b)=>b.n-a.n).map(x=>x.i);
  if(ids.length<k)fail("I couldn’t match enough bullets. Name a topic already in the list or enable Browser AI.");
  return ids.slice(0,k);
}
function entryFor(groups,cmd,selected){
  if(selected)return groups.filter(g=>g.label===selected).length===1&&groups.find(g=>g.label===selected)||fail("That list changed. Select it again.");
  if(groups.length===1&&/^(?:remove|delete|move|keep|reduce|cut|shorten) (?:the )?(?:bullet|first|second|third|last|to|only|\d)/i.test(cmd))return groups[0];
  return identify(groups,cmd);
}
// Resolve every named slot together so that moving one entry cannot undo another.
function namedOrder(raw,entries,s,ctx){
  if(/\b(bullets?|items?|points?)\b/.test(s))return;
  const scope=s.match(/^(?:(?:in|under|for|within) (?:the |my )?)?(?:work )?(experience|internships?|projects?)(?: section)?\s*[:,]?\s+/);
  const type=scope?scope[1].startsWith("project")?"project":"experience":null;
  const request=s.slice(scope?.[0].length||0).replace(/^(?:please |can you )+/,"");
  if(!/^(?:put|place|move|position|list|set|arrange|order|keep)\s/.test(request)&&!scope)return;
  const parts=request.replace(/^(?:arrange|order|list)(?: as)?\s*:?\s*/,"").split(/\s+(?:and|then|followed by)\s+|,\s+(?=(?:\w+\s+){1,4}(?:first|second|third|last|at |in |to ))/);
  const slots=parts.map(x=>x.replace(/^(?:put|place|move|position|list|set|keep)\s+/,"").match(/^(.+?)\s+(?:(?:at|in|to|as|on)\s+)?(?:the\s+)?(?:position\s+)?(first|second|third|last|top|bottom|1st|2nd|3rd|[123])(?: place| position| spot)?$/));
  if(!slots.every(Boolean))return;
  const current=entries.filter(x=>!type||x.type===type);
  const pending=slots.map(([,query,slot])=>{
    let entry;
    try{entry=identify(current,query,true)}catch{
      if(type==="project")fail("Choose a project in the resume or use Replace to import one.");
      const saved=ctx.profile?.();
      const choices=new Map();
      for(const track of saved?.tracks||[]){
        for(const x of blocks(track.head)){
          if(x.type==="experience"&&!choices.has(norm(x.label)))choices.set(norm(x.label),x);
        }
      }
      try{entry=identify([...choices.values()],query,true)}
      catch{fail("Couldn’t match “"+query+"” in the resume or saved profile. Check the name and profile.")}
    }
    return {entry,slot};
  });
  const same=entries.filter(x=>x.type===pending[0].entry.type);
  if(!same.length||pending.some(x=>x.entry.type!==same[0].type))fail("Choose entries from one existing section.");
  const result=Array(same.length).fill(null);
  for(const {entry,slot} of pending){
    const i=/last|bottom/.test(slot)?same.length-1:/second|2/.test(slot)?1:/third|3/.test(slot)?2:0;
    if(i>=same.length||result[i]||result.includes(entry))fail("Use one distinct entry per available position.");
    result[i]=entry;
  }
  const missing=result.filter(x=>x&&!same.includes(x));
  if(missing.length&&result.includes(null))fail("Name all positions to replace an existing experience with a saved one.");
  const rest=same.filter(x=>!result.includes(x));
  const ordered=result.map(x=>x||rest.shift());
  if(missing.length)ctx.notice?.("From profile: "+missing.map(x=>x.label).join(", ")+". Replaces: "+same.filter(x=>!ordered.includes(x)).map(x=>x.label).join(", ")+".");
  if(ordered.every((x,i)=>x===same[i]))fail("These entries are already in the requested order.");
  return swapOrder(raw,same,ordered);
}
async function step(raw,cmd,ctx){
  const {profile,model,verify,selected}=ctx;
  const groups=lists(raw),entries=blocks(raw);
  const projects=entries.filter(x=>x.type==="project");
  const saved=()=>profile()||fail("Import your master profile in Tailor resume first.");
  const clean=cmd.replace(/^(?:(?:can|could|would) you |please |just )+/i,"").replace(/[.?!]+$/,"").trim();
  let s=amount(clean.toLowerCase().replaceAll("’","'")).replace(/\b(bullet points?|pointers?)\b/g,x=>x.endsWith("s")?"bullets":"bullet")
    .replace(/^(?:changing|converting|tailoring|rewriting) (?:my |the |this )?((?:entire |whole )?(?:resume|cv) )/,"change $1")
    .replace(/^(?:i want (?:you to )?|i'd like (?:you to )?|let's |could we )/,"")
    .replace(/\b(?:points?|pointers?)\b/g,x=>x.endsWith("s")?"bullets":"bullet")
    .replace(/\b(?:1st|2nd|3rd)\b/g,x=>({ "1st":"first","2nd":"second","3rd":"third" })[x])
    .replace(/^(?:switch|swap|exchange) (.+?) (?:and|with) (.+?)(?: around)?$/,"swap $1 and $2")
    .replace(/^(?:in|under|for) (?:the )?(?!experience\b|projects\b|internships\b)(.+?)(?: project)?[, ]+ *(reduce|cut|trim|keep|remove|delete|move|put|drop|limit) (.+)$/,"$2 $3 in $1")
    .replace(/^(?:make|leave|give) (.+?) (?:have |with )?(?:only |just )?(\d+) bullets$/,"reduce $1 to $2 bullets")
    .replace(/^(?:reduce|trim|limit|cut|shorten|lessen) (?:the )?(?:number of )?bullets (?:for|of|under|in|from) (.+?) (?:from \d+ )?(?:down )?to (?:just |only )?(\d+)$/,"reduce $1 to $2 bullets")
    .replace(/\b(?:down )?to (?:just|only) (\d+)/g,"to $1")
    .replace(/^(?:bump|push) /,"move ").replace(/^get rid of /,"remove ")
    .replace(/^bring (.+) down to /,"reduce $1 to ").replace(/^make (.+?) (?:stand out|more prominent)$/,"prioritize $1")
    .replace(/^(.+?) should (?:come|be) (first|last)$/,"put $1 $2")
    .replace(/^(?:just )?(\d+) bullets (?:for|per) (?:each |every )?project$/,"limit every project to $1 bullets")
    .replace(/^(.+?) (?:should have|needs|down to) (?:only )?(\d+) bullets$/,"reduce $1 to $2 bullets")
    .replace(/^(?:only )?(\d+) bullets (?:for|in|under) (.+)$/,"reduce $2 to $1 bullets")
    .replace(/\b(?:while |and )?(?:keeping|preserving|without changing) (?:my |the )?(?:same |current |existing )?(?:format|formatting|layout|template|style).*$/,"").trim();
  if(!s||/\b(?:raise|increase|inflate|exaggerate|falsify|pretend|fictitious|lie|add|create|insert|claim)\b/.test(s))fail("I can only reuse evidence. Add verified new details to your master profile first.");
  if(/\b(?:don't|never|do not|except|unless|instead of|fake|invent|pretend|fabricate|make up)\b/.test(s))fail("Describe only the change you want. I won’t guess exclusions or invent details.");
  const exchange=s.match(/^swap (.+?) and (.+)$/);
  if(exchange){
    let pair;
    try{pair=exchange.slice(1).map(q=>identify(entries,q,true))}catch{
      if(!/\b(?:with|for)\b/i.test(clean))fail("Name both entries to swap.");
    }
    if(pair){
      const [a,b]=pair;
      if(a===b||a.type!==b.type)fail("Choose two different entries in the same section.");
      return swapOrder(raw,entries,entries.map(x=>x===a?b:x===b?a:x));
    }
  }
  const ordered=namedOrder(raw,entries,s,ctx);
  if(ordered)return ordered;
  let m;
  if((m=clean.match(/^replace\s+["“]([^"”]+)["”]\s+with\s+["“]([^"”]+)["”]$/i))){
    const [,a,b]=m,start=raw.indexOf(a);
    if(!groups.some(g=>g.start<=start&&start+a.length<=g.end)||start!==raw.lastIndexOf(a)||a===b||
      !/^[a-zA-Z ,.-]+$/.test(a+b)||!(tighten(a)===b||a.toLowerCase()===b.toLowerCase()))
      fail("Only unique, factual wording changes are supported here. Make new factual corrections in the editor or update your profile.");
    if(/[\\{]/.test(raw[start-1]||"")||/\w/.test(raw[start-1]||"")||/\w/.test(raw[start+a.length]||"")||/\\(?:href|url)\{[^{}]*$/.test(raw.slice(0,start)))fail("Only whole words outside LaTeX commands can be edited.");
    return raw.replace(a,b);
  }
  if((m=clean.match(/^(?:replace|swap|substitute|switch)\s+(.+?)\s+(?:with|for|to)\s+(.+)$/i))){
    const old=identify(projects,m[1],true);
    const pool=saved().projects.map(p=>({p,label:p.name+" "+lists(p.source)[0]?.label+" "+lists(p.case)[0]?.label}));
    const {p}=identify(pool,m[2],true);
    const text=(old.text.includes("[Case study]")?p.case:p.source).trim();
    const b=blocks(text);
    if(b.length!==1||b[0].text!==text||b[0].type!=="project"||projects.some(x=>x!==old&&[p.source,p.case].some(t=>lists(t)[0]?.label===x.label)))
      fail("That project is already present or has an incompatible structure.");
    return splice(raw,old.start,old.end,text);
  }
  if((m=s.match(/^(?:hide|remove|omit|show|restore|include|bring back)\s+(?:my |the )?(cgpa|grades|school marks|cgpa and school marks|marks and cgpa|education marks|marks)$/))){
    const show=/^(show|restore|include|bring)/.test(s);
    const a=raw.indexOf("\\section*{EDUCATION}"),b=raw.indexOf("\\section*{EXPERIENCE}");
    if(a<0||b<=a)fail("I couldn’t find Folio’s education section.");
    let ed=raw.slice(a,b);
    const ref=show?saved().tracks[0].head.split("\\section*{EDUCATION}")[1]?.split("\\section*{EXPERIENCE}")[0]||"":"";
    const gpa=/ --- CGPA: [\d.]+\/10/,marks=/^\{\\small Class XII:[^\n]+\}$/m;
    if(!/^(school marks|marks)$/.test(m[1])){
      if(!show)ed=ed.replace(gpa,"");
      else if(!gpa.test(ed)&&gpa.test(ref))ed=ed.replace(/(\\resumeSubheading\{[^{}]*\}\{[^{}]*\}\{[^{}]*)\}/,(_,x)=>x+ref.match(gpa)[0]+"}");
    }
    if(m[1]!=="cgpa"){
      if(!show)ed=ed.replace(marks,"");
      else if(!marks.test(ed)&&marks.test(ref))ed=ed.trimEnd()+"\n\n"+ref.match(marks)[0]+"\n";
    }
    return splice(raw,a,b,ed);
  }
  if((m=s.match(/^(?:move|put|bring|place|promote|lead with|start with)\s+(.+?)(?:\s+(?:to |at )?(?:the )?(top|first|last|bottom)(?: of (?:my |the )?(?:projects|experience))?|\s+(before|after|above|below)\s+(.+))?$/))&&!/\b(?:bullet|point|item)s?\b/.test(s)){
    if(!m[2]&&!m[3]&&!/^(lead|start)/.test(s))fail("Specify first, last, before or after.");
    const old=identify(entries,m[1],true);
    const same=entries.filter(x=>x.type===old.type);
    const rest=same.filter(x=>x!==old);
    const to=m[3]?rest.indexOf(identify(rest,m[4],true))+Number(/after|below/.test(m[3])):/bottom|last/.test(m[2])?rest.length:0;
    rest.splice(to,0,old);
    return swapOrder(raw,same,rest);
  }
  if((m=s.match(/(?:each|every|all(?: the)?)\s+(project|experience|internship)s?\b/))&&/\b(?:limit|reduce|trim|keep|shorten|cut|cap|give|make|use)\b/.test(s)){
    const k=Number(s.match(/\b(\d+)\s*(?:bullets?|points?)\b/)?.[1]||s.match(/(?:to|at)\s+(\d+)$/)?.[1]);
    if(!k||k>9)fail("Specify a limit such as two bullets per project.");
    const targets=entries.filter(e=>e.type===(m[1]==="project"?"project":"experience"));
    return targets.reduceRight((v,e)=>{const g=groups.find(x=>x.start>=e.start&&x.end<=e.end);
      return g.items.length>k?splice(v,g.start,g.end,g.items.slice(0,k).join("\n")):v},raw);
  }
  if(/^(?:tighten|shorten|condense|simplify|make .*?(?:concise|shorter|less wordy)|cut filler)/.test(s)&&!/\d/.test(s)){
    if(/\b(profile|summary)\b/.test(s)){
      return raw.replace(/(\\section\*\{PROFILE\}\s*)([^\\\n]+)(?=\s*\\section)/,(_,h,x)=>h+tighten(x));
    }
    const targets=/^(?:tighten|shorten|simplify|condense|make) (?:my |the )?(?:entire |whole |all )?(?:resume|cv|bullets)(?: more concise| shorter| less wordy)?$/.test(s)?groups:[entryFor(groups,s,selected)];
    return targets.reduceRight((v,g)=>splice(v,g.start,g.end,tighten(v.slice(g.start,g.end))),raw);
  }
  if((m=s.match(/^(?:highlight|emphasi[sz]e|focus on|prioriti[sz]e|bring out|stress|put more focus on|give more weight to)\s+(.+)$/))){
    const split=m[1].split(/\s+(?:in|for|within|across)\s+(?:the |my )?/),topic=split[0];
    if(!words(topic).size)fail("Name a skill or topic.");
    if(selected||split[1]&&!/^(?:resume|cv|projects|whole resume|entire resume)$/.test(split[1])){
      const g=entryFor(groups,split[1]||"",selected);
      const [i]=await prioritize(g.items,topic,model,1);
      return splice(raw,g.start,g.end,shift(g.items,i,0).join("\n"));
    }
    if(!projects.length)fail("Choose a bullet list to focus on.");
    const [i]=await prioritize(projects.map(p=>p.label+" "+p.items.join(" ")),topic,model,1);
    let out=swapOrder(raw,projects,shift(projects,i,0));
    for(const p of blocks(out).reverse()){
      if(p.type!=="project")continue;
      const g=lists(out).find(x=>x.start>=p.start&&x.end<=p.end);
      const scores=g.items.map(x=>[...words(topic)].filter(t=>hit(x,t)).length);
      const first=scores.indexOf(Math.max(...scores));
      if(first>0)out=splice(out,g.start,g.end,shift(g.items,first,0).join("\n"));
    }
    return out;
  }
  const pair=s.match(/^(?:update|rewrite|change|tailor|adapt|align|retarget|optimi[sz]e|rework) (?:only |just )?(?:my |the )?((?:summary|profile|skills) (?:and|&) (?:my |the )?(?:summary|profile|skills))(?: sections?)? (?:for|to|towards?) (.+?)(?:[, .]+(?:keeping|keep|leaving|leave) (?:my |the )?(?:experience and projects|projects and experience|rest|everything else) (?:exactly as they are|unchanged|intact|as is))?$/);
  if(pair&&pair[1].includes("skills")&&/summary|profile/.test(pair[1])){
    if(/\b(?:keep|keeping|leaving|leave|remove|delete|and then|swap|replace)\b/.test(pair[2]))fail("Name only the target role and sections to change.");
    const plan=rank(saved(),pair[2]);
    if(!plan)fail("No matching career track in your profile.");
    await focusSkills(plan.track,pair[2],model);
    const draft=candidates(plan.track,plan.ranked,false).next().value.source;
    let next=raw;
    for(const key of ["PROFILE","SKILLS"]){
      const section=new RegExp("(\\\\section\\*\\{"+key+"\\})([\\s\\S]*?)(?=\\\\(?:section\\*?\\{|end\\{document\\}))","g");
      const src=[...draft.matchAll(section)],dest=[...next.matchAll(section)];
      if(src.length!==1||dest.length!==1)fail("Expected a single "+key+" section.");
      next=next.replace(section,(_,heading)=>heading+src[0][2]);
    }
    return next;
  }
  const strongest=s.match(/^(?:keep|retain|select|choose) (?:the )?(\d+) (?:best|strongest|most relevant|most useful) bullets (?:from|in|under|of) (.+?) (?:for|about|related to|focused on|on) (.+)$/);
  if(strongest){
    const g=entryFor(groups,strongest[2],selected),k=+strongest[1],topic=strongest[3];
    if(!k||k>=g.items.length)fail("Choose fewer bullets than the list currently contains.");
    if(!model&&!g.items.some(x=>relevance(topic,plain(x))))fail("Name a matching topic or enable Browser AI.");
    const order=await evidenceOrder(topic,g.items.map(plain),model);
    const chosen=new Set(order.slice(0,k));
    const qualifier=g.items.findIndex(line=>/\b(?:simulated|synthetic|sample|prototype|mock|estimated)\b/i.test(line));
    if(qualifier>=0&&!chosen.has(qualifier)){
      chosen.delete(order[k-1]);chosen.add(qualifier);
    }
    return splice(raw,g.start,g.end,g.items.filter((_,i)=>chosen.has(i)).join("\n"));
  }
  if((m=s.match(/^(?:update|tailor|rewrite|change|adapt|customize|retarget|rework|adjust|align|optimize)\s+(?:only )?(?:my |the )?(profile|summary|skills|projects|experience)(?: section)?\s+(?:for|to|toward|towards|with)\s+(.+)$/))){
    const key=m[1]==="summary"?"PROFILE":m[1].toUpperCase();
    const plan=rank(saved(),m[2]);
    if(plan&&key==="SKILLS")await focusSkills(plan.track,m[2],model);
    if(!plan)fail("I couldn’t match the requested role to a saved career track.");
    const mark="\\section*{"+key+"}";
    function section(t){
      const pos=t.indexOf(mark);
      if(pos<0||pos!==t.lastIndexOf(mark))fail("Use a Folio resume with a single "+key+" section.");
      const a=pos+mark.length,n=t.slice(a).search(/\\(?:section\*?\{|end\{document\})/);
      if(n<0)fail("Missing section boundary.");
      return [a,a+n];
    }
    const [a,b]=section(raw);
    for(const draft of candidates(plan.track,plan.ranked,false)){
      const [x,y]=section(draft.source);
      const body=draft.source.slice(x,y);
      const heading=key==="PROJECTS"?/\\resumeProject\{/g:key==="EXPERIENCE"?/\\resumeSubheading\{/g:null;
      if(heading&&(body.match(heading)||[]).length!==(raw.slice(a,b).match(heading)||[]).length)
        fail("That role changes the project and experience counts. Tailor the whole resume instead.");
      const next=splice(raw,a,b,body);
      try{await verify(next);return next}catch(e){if(!/overflow/i.test(e.message)||key!=="PROJECTS")throw e}
    }
    fail("The updated section would overflow one page.");
  }
  if((m=s.match(/^(?:make|give) (?:my |the |this )?(?:resume|cv|it) (?:a |more )?(.+?)[ -](?:focused|oriented|focus)$/))){
    const roleName=({"product":"product analyst","analytics":"data analyst","data":"data analyst","mechanical":"mechanical design engineer","business":"business analyst","growth":"growth analyst"})[m[1]]||m[1];
    s="tailor resume for "+roleName;
  }
  const role=targetRole(s.replace(/^(?:adapt|rewrite|turn|transform|update|customize|customise|rework|optimi[sz]e|reshape|position)\s+(?:my |this |the )?(?:resume|cv|it|this)\s+/,"tailor resume "));
  if(role&&!/\b(?:bullet|project|skills|experience|summary|profile|education|cgpa)\b/.test(s.split(/\s+(?:for|to|as|into|towards?)\s+/)[0])&&/^(?:change|convert|adapt|make|rewrite|tailor|retarget|switch|turn|transform|update|customize|customise|rework|optimi[sz]e|reshape|position)\b/.test(s)&&
      /\b(?:for|to|as|into|towards?)\b/.test(s)&&!/\b(?:bullet|skill|project|experience|summary|profile|education|salary|years|cgpa|add|claim|include)\b/i.test(role)){
    if(/\b(?:keep|keeping|preserve|preserving|without changing|leave)\b.*\b(?:experience|projects|skills|summary|profile)\b/.test(clean.toLowerCase()))
      fail("For protected sections, request only the sections to change, for example ‘Rewrite only my summary and skills for Product Analyst’.");
    const pick=model||null;
    return (await retarget(raw,saved(),role,pick,verify)).source;
  }
  if(/\b(?:sort|reorder|rank|arrange|organize|organise|showcase|spotlight|emphasize|frontload|surface|rearrange)\b/.test(s)){
    if(/\b(?:experiences?|internships?|employers?)\b/.test(s)&&!/\bbullets?\b/.test(s)){
      const jobs=entries.filter(x=>x.type==="experience");
      if(jobs.length<2)fail("I need at least two experience entries to rank.");
      const ids=await prioritize(jobs.map(x=>x.label+" "+x.items.join(" ")),s,model,jobs.length);
      return swapOrder(raw,jobs,ids.map(i=>jobs[i]));
    }
    if(/\bprojects\b/.test(s)&&projects.length>1){
      const order=await prioritize(projects.map(p=>p.label+" "+p.items.join(" ")),s,model,projects.length);
      return swapOrder(raw,projects,order.map(i=>projects[i]));
    }
    const g=entryFor(groups,s,selected);
    const order=await prioritize(g.items,s,model,g.items.length);
    return splice(raw,g.start,g.end,order.map(i=>g.items[i]).join("\n"));
  }
  if(!/^(?:reduce|trim|cut|keep|retain|shorten|limit|lessen|remove|delete|drop|move|put|promote|bring|place|shift|make|give|cap)\b/.test(s))
    fail("I can’t safely map that request to existing evidence. Try naming a project and a specific change.");
  const g=entryFor(groups,s,selected);
  if(/\\(?:begin|end|section|input|include|def|newcommand)\b/.test(raw.slice(g.start,g.end)))fail("Nested or custom lists need a manual edit.");
  let items;
  const pos=x=>({first:0,second:1,third:2,fourth:3,last:g.items.length-1,top:0,bottom:g.items.length-1})[x]??Number(x)-1;
  const move=s.match(/^(?:move|put|bring|place|shift|promote)\b.*?\b(?:bullet\s*#?(\d+)|(first|second|third|fourth|last) bullet)\b.*?\s(?:to |at |in )?(?:the )?(?:position |slot )?(first|second|third|fourth|last|top|bottom|\d+)(?: position| place| spot)?(?: (?:in|for|of|under) .+)?$/);
  const topic=s.match(/^(remove|delete|drop|move|put|bring|keep) (?:the )?(.+?) bullet(?: (?:in|from|under|of|for) (.+?))?(?: (?:to|at) (?:the )?(top|bottom|first|last))?$/);
  if(move){
    const from=pos(move[1]||move[2]),to=pos(move[3]);
    if(!g.items[from]||!g.items[to])fail("That bullet position is outside this list.");
    items=shift(g.items,from,to);
  }else if(topic&&!/\b(first|second|third|fourth|last|\d+)\b/.test(topic[2])){
    const terms=[...words(topic[2])];
    const matches=g.items.filter(x=>terms.length&&terms.every(w=>hit(x,w)));
    if(matches.length!==1)fail("Name a unique bullet or use its number.");
    const rest=g.items.filter(x=>x!==matches[0]);
    if(topic[1]==="keep")items=matches;
    else if(/remove|drop|delete/.test(topic[1]))items=rest;
    else if(topic[4])items=/bottom|last/.test(topic[4])?rest.concat(matches):matches.concat(rest);
    else fail("Specify top or bottom.");
  }else if((m=s.match(/\b(?:bullet|point|item)s?\s+(?:that (?:mention|mentions|cover|covers)|about|on|related to|focused on|for|mentioning|with)\s+(.+?)\s*(?:(?:to |at )(?:the )?(?:top|bottom|first|last))?$/))){
    const k=Number(s.match(/\b(\d+)\s+(?:best |strongest )?(?:bullet|point|item)s?/)?.[1]||1);
    if(!k||k>g.items.length)fail("Invalid bullet count.");
    const ids=await prioritize(g.items,m[1],model,k);
    const kept=g.items.filter((_,i)=>!ids.includes(i)),chosen=ids.map(i=>g.items[i]);
    if(/^(?:keep|retain)/.test(s))items=chosen;
    else if(/^(?:remove|delete|drop)/.test(s))items=kept;
    else if(/^(?:move|put|promote|bring|place)/.test(s))items=/\b(last|bottom)$/.test(s)?kept.concat(chosen):chosen.concat(kept);
    else fail("Specify keep, move or remove.");
  }else{
    if(/^(?:remove|delete|drop)\b/.test(s)&&/\b\d+ (bullets|points|items)\b/.test(s))fail("Name the bullet to remove, or say how many to keep.");
    if(/\b(?:about|mentioning|related to|focused on|containing|best|strongest)\b/.test(s))fail("Use ‘keep the best bullet about SQL’ with a list selected.");
    items=editList(g,s.replace(/^(?:bring|place)/,"move").replace(/\b(?:cap|give|make)\b/,"limit"));
  }
  if(!items.length)fail("That would empty the list.");
  return splice(raw,g.start,g.end,items.join("\n"));
}
export async function planEdits(raw,request,ctx){
  const commands=request.trim().replace(/^((?:in|under|for) [^,\n]{1,80}),\s*(?=(?:keep|reduce|remove|move|put|cut|trim|limit|drop|delete)\b)/gim,"$1 ").replace(/^(?:[-*•]|\d+[.)])\s+/gm,"").replace(/\b(?:and |then )?(?:don.t|do not) change (?:the )?(?:format|layout|formatting)\.?$/i,"").replace(/\b((?:experience|internships?|projects?)(?: section)?)\s*,\s*(?=(?:put|place|move|list|arrange|order|keep)\b)/gi,"$1: ").split(/(?:[;\n]+|,\s*(?:and |then )?(?=(?:move|put|keep|reduce|remove|hide|restore|swap|replace|shorten|focus|prioritize)\b)|\s+(?:and then|then|and)\s+(?=(?:please |move|put|keep|reduce|trim|remove|hide|restore|swap|replace|shorten|focus|prioritize|give|limit|show|drop|highlight|bring|make|add|change|include|delete|increase|rewrite|set)\b))/i).map(x=>x.trim()).filter(Boolean);
  if(!commands.length||commands.length>6)fail("Describe one to six edits, one per line.");
  let source=raw;
  for(const cmd of commands){
    const next=await step(source,cmd,ctx);
    if(next===source)fail("No safe change found for “"+cmd.slice(0,90)+"”. Check the current wording or name a different target.");
    source=next;
  }
  if(raw===source)fail("These edits cancel each other out.");
  const a=raw.split("\n"),b=source.split("\n");
  let i=0,j=0;
  while(i<a.length&&i<b.length&&a[i]===b[i])i++;
  while(j<a.length-i&&j<b.length-i&&a[a.length-1-j]===b[b.length-1-j])j++;
  const start=a.slice(0,i).join("\n").length+Number(i>0);
  const end=raw.length-(j?a.slice(-j).join("\n").length+1:0);
  const after=b.slice(i,b.length-j).join("\n");
  if(splice(raw,start,end,after)!==source)return {source,start:0,end:raw.length,after:source,commands};
  return {source,start,end,after,commands};
}
