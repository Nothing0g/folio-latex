import {rank,candidates} from "./tailor.js?v=4";
export function targetRole(request){
  const s=request.trim().replace(/[,.\s]*(?:without changing|keep(?:ing)?|preserv(?:e|ing)|maintain(?:ing)?|do not change)\b.*$/i,"").trim();
  if(/^(?:replace|remove|move|reduce|keep|delete)\b/i.test(request)||/\bbullets?\b/i.test(s))return "";
  if(!/r[eé]sum[eé]|\bcv\b|tailor|convert|retarget|\bfrom\b|switch|make (?:it|this)|change (?:it|this)/i.test(s))return "";
  return s.split(/\s+(?:into|to|for|as|towards?)\s+/i).at(-1).replace(/^(?:an?|the)\s+/i,"").replace(/\s+(?:role|position|resume|cv)\.?$/i,"").trim();
}
function bounds(raw,key){
  const mark="\\section*{"+key+"}",i=raw.indexOf(mark);
  if(i<0||raw.lastIndexOf(mark)!==i)throw Error("Use a Folio resume with standard sections. No changes made.");
  const start=i+mark.length;
  const len=raw.slice(start).search(/\\(?:section\*?\{|end\{document\})/);
  if(len<0)throw Error("Incomplete section in resume.");
  return [start,start+len];
}
export function transplant(raw,source){
  for(const key of ["PROFILE","EXPERIENCE","PROJECTS","SKILLS"]){
    const [a,b]=bounds(raw,key),[x,y]=bounds(source,key);
    raw=raw.slice(0,a)+source.slice(x,y)+raw.slice(b);
  }
  return raw;
}
export async function retarget(raw,profile,role,pick,verify){
  const plan=rank(profile,role);
  if(!plan)throw Error("No matching career track. Specify a role in your master profile.");
  const {track,ranked}=plan;
  let ai=false;
  if(pick){
    const top=ranked.slice(0,track.count);
    const model=async(...args)=>{const order=await pick(...args);ai=true;return order};
    const order=await evidenceOrder(role,top.map(({p})=>[p.name,p.tags,p.skills.join(", "),p.text].join(" ")),model);
    ranked.splice(0,top.length,...order.map(i=>top[i]));
    await focusSkills(track,role,model);
  }
  let last;
  for(const draft of candidates(track,ranked,false)){
    const source=transplant(raw,draft.source);
    if(source===raw)throw Error("The resume already matches this track.");
    try{await verify(source);return {source,ai,track:track.name}}
    catch(e){last=e;if(!/overflow/i.test(e.message))throw e}
  }
  throw last||Error("Could not fit this resume on one page.");
}

// Score only evidence already present. A model can break close ties, never generate a fact.
const signals=[
  [/product analyst|user research|engagement|retention|user behaviour|user behavior/i,
    ["user research","survey","engagement","prototype","retention","motivation","feedback","funnel","conversion","acquisition"]],
  [/growth analyst|growth marketing|acquisition|conversion/i,
    ["conversion","acquisition","funnel","survey","customer","market sizing","sales","marketing","retention"]],
  [/inventory|supply chain|procurement|material planning/i,
    ["inventory","planning","stock","material","procurement","supplier","vendor","bom","orders","lead times"]],
  [/demand|reliability|capacity/i,
    ["peak","demand","volume","rate","hourly","failure","cancellation","booking","reliability"]]
];
const clean=s=>s.toLowerCase().replace(/[^a-z0-9+#]+/g," ").trim();
export function relevance(topic,text){
  const terms=new Set(clean(topic).split(" ").filter(w=>w.length>2&&!/^(the|for|and|only|sort|rank|reorder|projects?|experience|analyst|skills|about|with|focus|focused|most|relevant|role|bullet[s]?|from|project|analysis|customer|research|user|using|based|their|strongest|best)$/.test(w)));
  const evidence=" "+clean(text)+" ";
  const has=w=>evidence.includes(" "+w+" ")||evidence.includes(" "+w+"s ")||evidence.includes(" "+w+"ed ");
  const related=new Set(signals.filter(([pattern])=>pattern.test(topic)).flatMap(([,keys])=>keys));
  return [...terms].filter(has).length*2+[...related].filter(has).length;
}
export async function evidenceOrder(topic,options,model){
  let order=options.map((_,i)=>i);
  if(model&&options.length>1&&options.length<=9){
    let answer;
    try{answer=await model(topic,options.map(x=>x.slice(0,270)),options.length)}
    catch(e){if(!/Browser AI unavailable/.test(e.message))throw e}
    if(answer!==undefined){
      const ids=String(answer).split(",").map(n=>Number(n)-1);
      if(ids.length!==options.length||new Set(ids).size!==options.length||ids.some(i=>!Number.isInteger(i)||!options[i]))
        throw Error("Invalid model selection. No changes made.");
      order=ids;
    }
  }
  const scores=options.map(v=>relevance(topic,v));
  return order.sort((a,b)=>scores[b]-scores[a]);
}
function phrases(row){
  const m=row.match(/^(\\item\s+\\textbf\{[^{}]*\}\s+)([^\\{}%]+)$/);
  if(!m)return null;
  const parts=m[2].split(/, (?![^()]*\))/);
  if(parts.some(x=>!x||x.includes("(")!==x.includes(")")))return null;
  return {prefix:m[1],parts};
}
export async function focusSkills(track,role,model){
  const rows=track.skills;
  if(!rows?.length)return;
  const ids=await evidenceOrder(role,rows.map(r=>r.replace(/\\item|\\textbf|[{}]/g,"").trim()),model);
  track.skills=ids.map(i=>{
    const p=phrases(rows[i]);
    if(!p)return rows[i];
    return p.prefix+p.parts.sort((a,b)=>relevance(role,b)-relevance(role,a)).join(", ");
  });
}

