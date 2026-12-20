// Only integer selections cross back from the helper. Never interpolate JD or model prose.
const lines = s=>s.split("\n").filter(x=>x.trimStart().startsWith("\\item "));
const plain = s=>s.replace(/\\(?:item|textbf|textit)\b|[{}]/g,"").replace(/\\([%&#])/g,"$1").trim();
const brief = jd=>{
  const s=jd.trim();
  if(s.length<=1700)return s;
  const important=s.slice(750).split(/\n|(?<=\.)\s+/).filter(x=>/require|qualif|responsib|skill|must|experience|develop|design|analys|proficien/i.test(x));
  return s.slice(0,750)+"\n"+(important.join(" ")||s.slice(750)).slice(0,940);
};
export function forms(line){
  // Move an existing tool or action to the front. Restrict to a single complete claim.
  const m=line.match(/^\\item Used (\\textbf\{[^{}]+\}) to (automate|compare|analyse|analyze|model|build|track|test|evaluate|design|separate|create|calculate|identify|assess|develop) ([^.?!]+)\.$/);
  if(!m){
    const purpose=line.match(/^\\item (Built|Analysed|Designed|Created|Surveyed|Compared|Selected) ([^.?!]+?) to (compare|analyse|test|understand|evaluate|study|limit|assess|identify) ([^.?!]+)\.$/);
    if(purpose && !purpose[2].includes(" to ") && !purpose[4].includes(" and ") &&
        !purpose[2].includes(",") && !purpose[4].includes(",")){
      return [line,"\\item To "+purpose[3]+" "+purpose[4]+", "+purpose[1].toLowerCase()+" "+purpose[2]+"."];
    }
    return [line];
  }
  const past={automate:"Automated",compare:"Compared",analyse:"Analysed",analyze:"Analyzed",model:"Modelled",build:"Built",track:"Tracked",test:"Tested",evaluate:"Evaluated",design:"Designed",separate:"Separated",create:"Created",calculate:"Calculated",identify:"Identified",assess:"Assessed",develop:"Developed"};
  if(/\band (?:identify|build|compare|analyse|create|evaluate|track|test|design)\b/.test(m[3])){
    if(m[2]==="separate" && m[3].includes(" and identify "))
      return [line,"\\item In "+m[1]+", separated "+m[3].replace(" and identify "," and identified ")+"."];
    return [line];
  }
  return [line,"\\item "+past[m[2]]+" "+m[3]+" using "+m[1]+"."];
}
function valid(a,lengths){
  if(!Array.isArray(a)||a.length!==lengths.length||a.some((x,i)=>!Number.isInteger(x)||x<0||x>=lengths[i]))throw Error("Invalid selection");
}
export async function decision(stage,data,signal){
  const r=await fetch("http://127.0.0.1:8768/lookup",{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",
    signal:AbortSignal.any([signal,AbortSignal.timeout(210000)]),headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action:"resume_local",stage,data})});
  const out=await r.json();
  if(!r.ok||out.model!==(stage==="projects"?"qwen3.5:4b":"qwen3.5:9b"))throw Error("Local model unavailable");
  return out.indices;
}
export async function refine(match,jd,ask,progress){
  const t=match.track, pool=match.ranked.slice(0,6), count=t.count;
  const role=brief(jd);
  progress("4B · Matching projects to the role…");
  const indices=await ask("projects",{role,track:t.name,count,projects:pool.map(({p},index)=>({index,name:p.name,skills:p.skills.slice(0,4),evidence:p.text.slice(0,180)}))});
  valid(indices,Array(count).fill(pool.length));
  if(new Set(indices).size!==count)throw Error("Repeated project");
  const ranked=indices.map(i=>pool[i]);
  const choices=[],apply=[];
  function choice(task,values,fn){
    if(values.length<2 || choices.length>=12)return;
    choices.push({task,options:values.map(v=>plain(v).slice(0,215))});
    apply.push(i=>fn(i));
  }
  const jobs=t.jobs.map(job=>({...job}));
  const skills=t.skills.slice();
  choice("Lead skills row",skills,i=>skills.unshift(...skills.splice(i,1)));
  for(const job of jobs){
    const facts=lines(job.b);
    const edited=facts.slice();
    for(const [n,line] of facts.entries()){
      const variants=forms(line);
      choice("Wording",variants,i=>edited[n]=variants[i]);
    }
    choice("First bullet in this experience",facts,i=>edited.unshift(...edited.splice(i,1)));
    job.edited=edited;
  }
  // Keep the context-setting first line of each project (sample size, scope, caveats).
  const reorders=[];
  for(const {p} of ranked){
    const block=t.caseStudy?p.case:p.source;
    const facts=lines(block);
    const order=facts.slice();
    if(facts.length){
      const versions=forms(facts[0]);
      choice("Opening for "+p.name,versions,i=>order[0]=versions[i]);
    }
    if(facts.length>2 && !facts.slice(1).some(s=>/^\s*\\item (?:This |These |Then |It |That |Recommended |Based on )/.test(s))){
      choice("Second bullet for "+p.name,facts.slice(1),i=>order.splice(1,0,...order.splice(i+1,1)));
    }
    reorders.push(order);
  }
  const summaries=["Keep the original profile",...ranked.map(x=>"Highlight "+x.p.name+" and its tools")];
  let summary=0;
  choice("Profile emphasis",summaries,i=>summary=i);
  progress("9B · Editing the profile and prioritising evidence…");
  const selected=await ask("editor",{role,track:t.name,choices});
  valid(selected,choices.map(c=>c.options.length));
  selected.forEach((n,i)=>apply[i](n));
  function replace(block,items){
    let n=0;
    return block.split("\n").map(s=>s.trimStart().startsWith("\\item ")?items[n++]:s).join("\n");
  }
  for(const job of jobs)job.b=replace(job.b,job.edited);
  const attr=t.caseStudy?"case":"source";
  const projects=ranked.map(({p,...rest},i)=>({...rest,p:{...p,[attr]:replace(p[attr],reorders[i])}}));
  const track={...t,jobs,skills,grounded:true};
  if(summary){
    const p=ranked[summary-1].p;
    const tools=p.skills.filter(s=>/^[a-zA-Z0-9 .+#&()-]{2,40}$/.test(s) && plain(p[attr]).toLowerCase().includes(s.toLowerCase())).slice(0,2);
    if(tools.length && /^[a-zA-Z0-9 &+#.,()-]{2,90}$/.test(p.name)){
      const text="Project work includes "+p.name+" ("+tools.join(", ")+").";
      track.focusLine=text.replace(/[&#]/g,"\\$&");
    }
  }
  return {track,ranked:projects};
}
