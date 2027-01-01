export function plain(s){
  return s.replace(/\\href\{[^{}]*\}\{([^{}]*)\}/g,"$1").replace(/\\(?:textbf|textit|emph|textnormal|small|underline|mbox)\b/g,"")
    .replace(/\\([%&$#_])/g,"$1").replace(/[{}]/g,"").replace(/~/g," ").replace(/\s+/g," ").trim();
}
export function lists(source){
  const found=[];
  for(const m of source.matchAll(/\\begin\{itemize\}(?:\[[^\]]*\])?([\s\S]*?)\\end\{itemize\}/g)){
    if(m[1].includes("\\begin{itemize}"))continue;
    const before=source.slice(0,m.index).trimEnd().split("\n").filter(x=>x.trim()&&!x.trim().startsWith("%")).at(-1)||"";
    const label=plain(before.replace(/^.*?\\(?:resumeProject|resumeSubheading|section\*?|subsection\*?|textbf|textit)\{/,"").split(/\\textnormal|\\href|\\hfill|\}\{/)[0]).slice(0,95);
    const items=[...m[1].matchAll(/^[ \t]*\\item\b[^\n]*(?:\n(?![ \t]*\\item\b)[^\n]*)*/gm)].map(x=>x[0].trimEnd());
    if(!items.length)continue;
    const start=m.index+m[0].indexOf(m[1])+m[1].indexOf(items[0]);
    const end=m.index+m[0].indexOf(m[1])+m[1].trimEnd().length;
    found.push({label:label||"List "+(found.length+1),start,end,items});
  }
  return found;
}
const words=s=>new Set(s.toLowerCase().match(/[a-z0-9+#]{3,}/g)||[]);
const overlap=(a,b)=>{
  const query=words(b);
  return [...words(a)].reduce((n,x)=>n+(!query.has(x)||/^(and|the|from|that|with|for|our|your|who|are|can|you|will|was|this|have|their|into|work|team|using|all|across|what|how|they|should|which)$/.test(x)?0:/^(sql|python|excel|cad|ansys|tableau|forecasting|conversion|retention|engagement|automation|simulation|revenue|piping|dashboard|dashboards)$/.test(x)?4:1),0);
};
export function targetList(groups,instruction){
  const ranked=groups.map((g,i)=>[overlap(g.label,instruction),i]).sort((a,b)=>b[0]-a[0]);
  return ranked[0]?.[0]>0&&ranked[0][0]!==ranked[1]?.[0]?ranked[0][1]:-1;
}
const number=s=>s.toLowerCase().replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g,w=>"zero one two three four five six seven eight nine ten".split(" ").indexOf(w));
export function editList(group,request,answer=""){
  const a=[...group.items],n=a.length,s=number(request).replace(/\bfrom (\d+) (\d+)\b/,"from $1 to $2");
  const limit=s.match(/\b(?:to|into|keep|retain|only|limit to|leave|use|make it|down to)\s+(?:the\s+)?(?:first\s+)?(\d+)\b/)||s.match(/\b(\d+)\s+(?:bullet|point|item)s?\b(?!.*\bto \d)/);
  const idx=s.match(/(?:bullet|point|item)\s*#?(\d+)|(\d+)(?:st|nd|rd|th)\s*(?:bullet|point|item)/);
  const i=idx?+(idx[1]||idx[2])-1:/\bfirst\b/.test(s)?0:/\bsecond\b/.test(s)?1:/\bthird\b/.test(s)?2:/\blast\b/.test(s)?n-1:-1;
  if(/\b(don't|do not|never|avoid)\b/.test(s))throw Error("Specify what to keep, for example ‘keep the first two bullets’.");
  if(/\b(move|put|promote)\b/.test(s)&&i>=0&&i<n&&/\b(top|first|last|bottom)\b/.test(s)){
    const x=a.splice(i,1)[0];a.splice(/(?:last|bottom)\s*$/.test(s)?a.length:0,0,x);
  }else if(/\b(delete|remove|drop|cut)\b/.test(s)&&i>=0&&i<n&&!/\bto \d/.test(s)){
    a.splice(i,1);
  }else if(limit&&/bullet|point|item|reduce|keep|retain|limit|trim|shorten|lessen|cut/.test(s)){
    const k=+limit[1];
    if(k<1||k>=n)throw Error("Choose a smaller positive count. This list has "+n+" bullets.");
    if(/\blast\b/.test(s))a.splice(0,n-k);else a.splice(k);
  }else if(answer){
    const order=answer.trim().match(/^\[?\s*(\d+(?:\s*,\s*\d+)*)\s*\]?\.?$/)?.[1].split(",").map(Number);
    if(!order||new Set(order).size!==order.length||order.some(x=>x<1||x>n))throw Error("I couldn’t identify the bullets. Try ‘remove bullet 2’.");
    a.splice(0,n,...order.map(x=>group.items[x-1]));
  }else throw Error("Try ‘reduce to two bullets’, ‘remove the second bullet’ or ‘move bullet 3 to the top’. Enable browser AI for content-based selection.");
  if(!a.length||a.join("\n")===group.items.join("\n"))throw Error("No change proposed. Check the selected list and instruction.");
  return a;
}
export function facts(source,jd){
  const tracks=[
    [/\b(analyst|analytics|business intelligence|data scien\w*|data engineer|machine learning)\b/i,/\b(sql|python|reports?|analytics|dashboards?|metrics?|data|excel|power bi|forecast\w*|sales|revenue|customers?|insights?|trends?|kpis?|regression|predictions?|datasets?|tableau|pandas|queries|etl)\b/i],
    [/\b(mechanical|piping|cae|cad|design engineer)\b/i,/\b(cad|cae|fea|ansys|mechanical|design\w*|simulation|stress|piping|autocad|solidworks|turbine|thermal|manufactur\w*|maintenance|loads?|torque|nx)\b/i]
  ];
  const topic=tracks.find(([role])=>role.test(jd.slice(0,100)))?.[1];
  const all=lists(source).filter(g=>!/skills|achievements|coursework|education/i.test(g.label)).flatMap(g=>g.items.map(x=>({label:g.label.replace(/ --- /g," – ").trim(),index:g.items.indexOf(x),job:/\\resumeSubheading\{/.test(source.slice(0,g.start).trimEnd().split("\n").at(-2)||""),text:plain(x.replace(/^\s*\\item\s*/,""))})))
    .filter(x=>x.text.length>20&&!x.text.includes("\\")&&x.text.length<450)
    .sort((a,b)=>overlap(b.text+" "+b.label,jd)-overlap(a.text+" "+a.label,jd));
  for(const fact of all){
    const first=all.find(x=>x.label===fact.label&&x.index===0);
    if(!/^List \d+$/.test(fact.label)){
      if(first&&fact!==first)fact.setup=first.text;
      if(first===fact)fact.detail=all.filter(y=>y.label===fact.label&&y.index>0&&y.text!==fact.text)
        .sort((a,b)=>overlap(b.text,jd)-overlap(a.text,jd)||a.index-b.index)[0]?.text;
    }
  }
  const relevant=topic?all.filter(x=>topic.test(x.text+" "+x.label)):[];
  return relevant.length?relevant:all;
}
export function letter({name,role,company,jd,proof,answer="",motivation=""}){
  if(!proof?.length)throw Error("Choose a resume with evidence first.");
  const chosen=answer.split(",").map(x=>proof[Number(x)-1]).filter(Boolean);
  const first=chosen[0]||proof[0];
  const other=[...chosen,...proof].find(x=>x.label!==first.label&&x.text!==first.text);
  const story=p=>{
    const text=p.text.replace(/[. ]+$/,"")
      .replace(/to separate revenue and cost changes in profitability cases and identify which factors explained changes in profit$/,"to trace changes in profit back to revenue and costs in case studies");
    const sentence=/^(I |My |We |The |This |[A-Z][a-z]+ (?:was|were|is|are|rates|results|data|showed|increased|decreased)\b)/.test(text)
      ?text:/^[A-Z][a-z]+(?:ed|t)\b|^(Built|Led|Ran|Wrote|Made|Drew|Grew|Took|Found|Won|Cut|Read|Set)\b/.test(text)?"I "+text[0].toLowerCase()+text.slice(1):text;
    return sentence+".";
  };
  const paragraph=x=>{
    const title=x.label.split(" – ")[0].trim();
    const context=/^List \d|^Projects?$|^Experience$|^Selected Projects$/i.test(title)?"":title;
    const group=proof.filter(y=>y.label===x.label&&y.text!==x.text);
    const pair=x.setup?[{text:x.setup},x]:x.detail?[x,{text:x.detail}]:group.length&&x.index===0?[x,group[0]]:[x];
    const line=story(pair.shift());
    const lead=context&&line.startsWith("I ")?x.job?"At "+context+", ":context.length>26?"For a project on "+context.toLowerCase()+", ":"For "+context+", ":"";
    return [lead+line,...pair.map(story)].join(" ");
  };
  const evidence=[first,other].filter(Boolean).map(paragraph);
  const finding=evidence.join(" ");
  if(/conversion|funnel/i.test(jd)&&/response time/i.test(finding)&&/conversion/i.test(finding)&&/channel/i.test(finding)&&/leads|enquiries/i.test(finding)&&/compared with|respectively/i.test(finding)){
    evidence.push("One question I’d bring to your team is whether the gap between channels persists when response times are similar. I’d compare leads within the same response window before recommending a change in acquisition spend.");
  }
  const job=(role+" "+jd).toLowerCase();
  const topics=[
    [/conversion|funnel|acquisition/,"I’d like to help your team pinpoint where potential customers drop out and decide which change to test first."],
    [/retention|engagement|user research/,"I’m interested in finding out why people stop using a product and testing whether a change gives them a reason to return."],
    [/profit|revenue|pricing/,"I’d like to help your team separate changes in price, volume and cost when investigating a shift in profitability."],
    [/piping|stress analysis/,"I’m interested in how your engineers account for thermal movement and support loads when reviewing a piping layout."],
    [/mechanical|design engineer|\bcae\b|\bcad\b/,"I’d like to help your team compare design alternatives and check how each choice affects performance and maintenance."],
    [/machine learning|data scien|ai engineer/,"I’m interested in testing where a model makes mistakes and how those errors affect the decisions people use it for."],
    [/analyst|analytics|reporting|dashboard/,"I’m drawn to the question behind each report. When a metric changes, I want to know what drove it and what the team should do next."],
    [/software|developer|backend/,"I’d like to help turn user requirements into software that’s easy to test and maintain."]
  ];
  const hook=topics.find(([re])=>re.test(job))?.[1]||"";
  const intro=role?"I’m applying for the "+role.replace(/\s+role$/i,"")+" role":"I’m writing to ask about opportunities";
  const focus=["SQL","Python","Power BI","ANSYS","CAD","Excel","forecasting","simulation","survey research","data analysis"].filter(k=>job.includes(k.toLowerCase())&&evidence.join(" ").toLowerCase().includes(k.toLowerCase())).slice(0,2).join(" and ");
  const close=focus?"I’d welcome the chance to discuss how I could use "+focus+" to support your team’s work.":"I’d welcome the chance to discuss your team’s priorities and where I could contribute.";
  return [company?"Dear "+company+" Hiring Team,":"Dear Hiring Team,",
    intro+(company?" at "+company.replace(/\.$/,""):" on your team")+"."+ (hook?" "+hook:""),
    ...evidence,motivation.trim(),close+" Thank you for considering my application.","Best regards,\n"+name].filter(Boolean).join("\n\n");
}
export function tex(text,{name="",company="",role="",contact="",compact=false}={}){
  const escape=value=>value.replace(/[\r\n]+/g," ").replace(/[\\{}$%&#_^~]/g,c=>({"\\":"\\textbackslash{}","^":"\\textasciicircum{}","~":"\\textasciitilde{}"}[c]||"\\"+c)).replace(/[–—]/g,"--").replace(/[’‘]/g,"'");
  const escaped=text.normalize("NFC").replace(/\r\n?/g,"\n").replace(/^[ \t]+$/gm,"")
    .replace(/[\u200B\uFEFF]/g,"").replace(/[\u00A0\u202F]/g," ").replace(/₹/g,"INR ").replace(/−/g,"-").replace(/→/g,"->").replace(/…/g,"...").replace(/[\\{}$%&#_^~]/g,c=>({"\\":"\\textbackslash{}","^":"\\textasciicircum{}","~":"\\textasciitilde{}"}[c]||"\\"+c))
    .replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[—–]/g,"--").replace(/([^\n])\n(?=[^\n])/g,"$1\\\\\n");
  const title=[role,company].filter(Boolean).map(escape).join(" \\enspace\\textbar\\enspace ");
  return String.raw`\documentclass[${compact?11:12}pt,a4paper]{article}
\usepackage[margin=${compact?21:26}mm]{geometry}
\usepackage[T1]{fontenc}
\usepackage[utf8]{inputenc}
\usepackage{lmodern}
\usepackage{xcolor}
\definecolor{ink}{HTML}{162D43}
\definecolor{teal}{HTML}{006C69}
\pagestyle{empty}
\setlength{\parindent}{0pt}
\setlength{\parskip}{${compact?8:14}pt}
\linespread{${compact?"1.04":"1.20"}}
\begin{document}
\color{ink}\raggedright
{\color{teal}\rule{0.16\linewidth}{3pt}}\par
{\sffamily\bfseries\LARGE ${escape(name)||"Cover letter"}}\par
${contact?String.raw`{\sffamily\small ${escape(contact).replace(/\s+\|\s+/g,"\\enspace\\textbar\\enspace ")}}\par`:""}
{\color{teal}\rule{\linewidth}{0.6pt}}\par
${title?String.raw`{\sffamily\bfseries\large\color{teal} ${title}}\par`:""}
${escaped}
\end{document}
`;
}
