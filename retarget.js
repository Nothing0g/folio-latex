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
    try{
      const n=Number(await pick(top.map(x=>x.p.name+" · "+x.p.skills.join(", "))));
      if(Number.isInteger(n)&&n>=1&&n<=top.length){
        ranked.unshift(...ranked.splice(n-1,1));ai=true;
      }
    }catch{}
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
