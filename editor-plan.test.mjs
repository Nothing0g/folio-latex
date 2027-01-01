import test from "node:test";
import assert from "node:assert/strict";
import {planEdits} from "./editor-plan.js";
import {lists} from "./writing.js";
const block=String.raw`\resumeProject{Uber}{SQL}
\begin{itemize}
\item Built a report in order to monitor sample orders.
\item Analysed 30 simulated bookings with SQL.
\item Reviewed cancellations by region.
\end{itemize}`;
const other=block.replace("Uber","Fit app").replace("SQL.","Python.");
const raw="header\n\\section*{PROJECTS}\n"+other+"\n"+block+"\n\\end{document}";
const run=(cmd,ctx={})=>planEdits(raw,cmd,ctx);
test("apply a batch preserving headers and footers",async()=>{
 const c=await run("Could you put Uber first and limit every project to two bullets?");
 assert.deepEqual(lists(c.source).map(g=>[g.label,g.items.length]),[["Uber",2],["Fit app",2]]);
 assert.equal(raw.slice(0,c.start)+c.after+raw.slice(c.end),c.source);
 assert.ok(c.source.includes("30 simulated bookings"));
 assert.equal(c.source.split("\\section")[0],"header\n");
});
test("never interpret unsupported prose as a deletion",async()=>{
 for(const cmd of ["add a PhD","make it sound incredible","reduce Uber to 2 bullets and add a fake job","replace “sample” with “paid”","remove the last bullet","do not remove the last Uber bullet","put Unknown first","move Uber before Unknown","reduce Uber to zero bullets","increase revenue to 100%","tailor my summary for data analyst"]){
   await assert.rejects(run(cmd,{model:async()=>"1"}),undefined,cmd);
 }
});
test("model is restricted to permutations of the original facts",async()=>{
 const r=await run("rank Uber bullets by business impact",{model:async()=>"2,3,1"});
 assert.equal(lists(r.source)[1].items[0],lists(raw)[1].items[1]);
 for(const str of ["1,2,2","3,4,5","1",String.raw`\input{other}`])await assert.rejects(run("rank Uber bullets by impact",{model:async()=>str}));
});
test("swap a project only from saved evidence",async()=>{
 const text=other.replace("Fit app","Loan approvals");
 const profile=()=>({projects:[{name:"Loan approvals",source:text,case:text}]});
 assert.equal((await run("swap Uber for Loan approvals",{profile})).source,raw.replace(block,text));
 await assert.rejects(run("swap Uber for Space travel",{profile}));
});
test("plain language and constrained copy edits",async()=>{
 for(const cmd of ["I want Uber down to two bullets","2 bullets for Uber","Please reduce Uber from three to two bullets"])assert.equal(lists((await run(cmd)).source)[1].items.length,2);
 assert.equal((await run("tighten Uber")).source,raw.replace(block,block.replace("in order to","to")));
 assert.match(lists((await run("move the Uber bullet about cancellations to the top")).source)[1].items[0],/cancellations/);
});
const job=name=>"\\resumeSubheading{"+name+"}{City}{Role}{2025}\n\\begin{itemize}\n\\item Example work at "+name+".\n\\end{itemize}\n";
const experience=(...names)=>"\\section*{EXPERIENCE}\n"+names.map(job).join("")+"\\section*{PROJECTS}\n"+block;
const request="In Experience section, put CrackNonTech First and NTPC at second";
test("place two jobs by ordinal, including a profile replacement",async()=>{
 const profile=()=>({tracks:[{head:experience("NTPC Limited, Dadri","Other")}]});
 let note;
 const a=await planEdits(experience("CrackNonTech","EIL"),request,{profile,notice:x=>note=x});
 assert.equal(a.source,experience("CrackNonTech","NTPC Limited, Dadri"));
 assert.match(note,/Replaces: EIL/);
 const b=await planEdits(experience("NTPC","EIL","CrackNonTech"),request,{});
 assert.equal(b.source,experience("CrackNonTech","NTPC","EIL"));
 await assert.rejects(planEdits(b.source,request,{}),/already/);
 await assert.rejects(planEdits(experience("Aaa","Bbb"),"put NTPC first",{profile}),/all positions/);
 await assert.rejects(planEdits(b.source,"put NTPC first and EIL first",{}),/distinct/);
});
test("semantic experience ranking asks the browser model and preserves blocks",async()=>{
 const c=await planEdits(experience("NTPC","CrackNonTech"),"rank experience by analytical work",{model:async()=>"2,1"});
 assert.equal(c.source,experience("CrackNonTech","NTPC"));
});
test("scoped instructions keep the name across commas, swap whole blocks and move individual points",async()=>{
 const r=await run("For Uber, reduce the bullets from three to two");
 assert.deepEqual(lists(r.source).map(x=>x.items.length),[3,2]);
 const a=await run("Swap Uber and Fit app");
 assert.deepEqual(lists(a.source).map(x=>x.label),["Uber","Fit app"]);
 const b=await run("Move bullet 3 to second place in Uber");
 assert.equal(lists(b.source)[1].items[1],lists(raw)[1].items[2]);
 const c=await run("Remove the cancellations bullet from Uber");
 assert.equal(lists(c.source)[1].items.length,2);
 await assert.rejects(run("Remove the unknown bullet from Uber"));
});
test("alternate headings retain their associated roles and dates",async()=>{
 const doc=String.raw`\section*{Experience}
\textbf{Designer} \hfill 2021
\textit{Acme} \hfill Delhi
\begin{itemize}
\item Designed a sample form.
\end{itemize}

\textbf{Intern} \hfill 2020
\textit{Beta} \hfill Pune
\begin{itemize}
\item Built a model.
\end{itemize}`;
 const result=await planEdits(doc,"Swap Beta and Acme",{});
 assert.ok(result.source.indexOf("Intern")<result.source.indexOf("Designer"));
 assert.deepEqual(lists(result.source).map(x=>x.label.trim()),["Beta","Acme"]);
});
import {evidenceOrder,focusSkills} from "./retarget.js";
test("direct evidence outranks a weak model guess and ties use the real ranking order",async()=>{
 const choices=["Drawing","User research survey prototype","Diagram"];
 assert.deepEqual(await evidenceOrder("product analyst",choices,async()=>"3,1,2"),[1,2,0]);
 await assert.rejects(evidenceOrder("test",choices,async()=>"1,1,3"),/Invalid/);
 const track={skills:["\\item \\textbf{Analytics:} Excel (Power Query, VBA), funnel analysis, survey research"]};
 await focusSkills(track,"product analyst");
 assert.equal(track.skills[0],"\\item \\textbf{Analytics:} funnel analysis, survey research, Excel (Power Query, VBA)");
});
test("strongest subset retains the sample qualifier even if model ranks it last",async()=>{
 let calls=0;
 const doc=raw.replaceAll("Built a report in order to monitor sample orders.","Built a report for orders.");
 const c=await planEdits(doc,"Keep the two strongest bullets in Uber for business impact",{model:async()=>{calls++;return "3,1,2"}});
 assert.equal(calls,1);assert.equal(lists(c.source)[1].items.length,2);
 assert.match(lists(c.source)[1].items[0],/30 simulated/);
 assert.ok(c.source.includes("Reviewed cancellations"));
 assert.deepEqual(lists(c.source)[0],lists(doc)[0]);
});
test("a full rewrite cannot silently override protected experience",async()=>{
 await assert.rejects(run("Convert my resume to product analyst without changing experience or projects"),/protected sections/);
});
