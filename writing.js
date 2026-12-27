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
const overlap=(a,b)=>[...words(a)].filter(x=>words(b).has(x)).length;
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
  const all=lists(source).filter(g=>!/skills|achievements|coursework|education/i.test(g.label)).flatMap(g=>g.items.map(x=>({label:g.label.replace(/ --- /g," – "),text:plain(x.replace(/^\s*\\item\s*/,""))})))
    .filter(x=>x.text.length>20&&!x.text.includes("\\")&&x.text.length<450)
    .sort((a,b)=>overlap(b.text+" "+b.label,jd)-overlap(a.text+" "+a.label,jd));
  const relevant=topic?all.filter(x=>topic.test(x.text+" "+x.label)):[];
  return relevant.length?relevant:all;
}
export function letter({name,role,company,jd,proof,answer="",interest=""}){
  const indices=answer.match(/\d+/g)?.map(Number)||[];
  const first=proof[indices[0]-1]||proof[0];
  const second=proof[indices[1]-1];
  const other=second&&second.label!==first.label?second:proof.find(x=>x.label!==first.label)||second||proof.find(x=>x!==first);
  const position=role?"the "+role+" role":"an opportunity";
  const where=company?" at "+company.replace(/\.$/,""):" on your team";
  const story=p=>{
    const text=p.text.replace(/[. ]+$/,"");
    const sentence=/^(I |My |We |The |This |[A-Z][a-z]+ (?:was|were|is|are|rates|results|data|showed|increased|decreased)\b)/.test(text)
      ?text:/^[A-Z][a-z]+(?:ed|t)\b|^(Built|Led|Ran|Wrote|Made|Drew|Grew|Took|Found|Won|Cut|Read|Set)\b/.test(text)?"I "+text[0].toLowerCase()+text.slice(1):text;
    return sentence+".";
  };
  const topics=[["SQL","SQL"],["Python","Python"],["Power BI","Power BI"],["CAD","CAD"],["ANSYS","ANSYS"],["Excel","Excel"],["simulation","simulation"],["forecasting","forecasting"],["data analysis","data analysis"],["automation","automation"],["design","design"]];
  const focus=topics.filter(([k])=>new RegExp("\\b"+k+"\\b","i").test(jd+" "+role)&&new RegExp("\\b"+k+"\\b","i").test(proof.map(x=>x.text).join(" "))).slice(0,2).map(x=>x[1]).join(" and ");
  const intro=role?"I’m applying for "+position+where+".":"I’m writing to ask about "+position+where+".";
  const text=jd+" "+role;
  const hook=[
    [/analyst|analytics|reporting|dashboard/i,"I’m particularly interested in the work that comes before a dashboard goes live, from choosing a metric to checking whether the data supports the conclusion."],
    [/mechanical|design engineer|CAE|CAD/i,"I’m interested in how your team weighs performance, manufacturability and maintenance when choosing between designs."],
    [/machine learning|data scien|AI engineer/i,"I’d like to work on the gap between a promising model score and a prediction that people can use reliably."],
    [/software|developer|backend/i,"I’d like to help turn user requirements into software that’s easy to test and maintain."],
  ].find(([re])=>re.test(text))?.[1]||"";
  const safe=/^I (?:would like to|want to|am interested in|would welcome) [^.!?\n\\<>{}0-9]{18,155}\.$/.test(interest)&&overlap(interest,text)>=2;
  const context=x=>/^\w+ List |^List \d/.test(x.label)?"":x.label;
  const example=(x,lead)=>context(x)&&/^I /.test(story(x))?lead+context(x)+", "+story(x):story(x);
  return ["Dear Hiring Team,",intro+" "+(safe?interest:hook|| (focus?"I’d like to put my experience with "+focus+" to work on your team.":"")),
    example(first,"In my work on "),
    other?(other.label!==first.label?example(other,"For "):story(other)):"",
    "I’d welcome the chance to walk you through "+(context(first)?"the decisions behind "+context(first):"one of these examples")+" and discuss "+(focus?"how I could use "+focus+" in this role":"your team’s priorities")+". Thank you for your time.",
    "Best regards,\n"+name].filter(Boolean).join("\n\n");
}
export function tex(text){
  const escaped=text.normalize("NFC").replace(/\r\n?/g,"\n").replace(/^[ \t]+$/gm,"")
    .replace(/[\u200B\uFEFF]/g,"").replace(/[\u00A0\u202F]/g," ").replace(/₹/g,"INR ").replace(/−/g,"-").replace(/→/g,"->").replace(/…/g,"...").replace(/[\\{}$%&#_^~]/g,c=>({"\\":"\\textbackslash{}","^":"\\textasciicircum{}","~":"\\textasciitilde{}"}[c]||"\\"+c))
    .replace(/[’‘]/g,"'").replace(/[“”]/g,'"').replace(/[—–]/g,"--").replace(/([^\n])\n(?=[^\n])/g,"$1\\\\\n");
  return "\\documentclass[11pt,a4paper]{article}\n\\usepackage[margin=25mm]{geometry}\n\\usepackage[T1]{fontenc}\n\\usepackage[utf8]{inputenc}\n\\usepackage{lmodern}\n\\pagestyle{empty}\n\\setlength{\\parindent}{0pt}\n\\setlength{\\parskip}{12pt}\n\\begin{document}\n\\raggedright\n"+escaped+"\n\\end{document}\n";
}
