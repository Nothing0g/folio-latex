import test from "node:test";
import assert from "node:assert/strict";
import {lists,editList,targetList,facts,letter,tex} from "./writing.js";
import {jobLookup} from "./job-link.js";
const block=String.raw`\resumeProject{Analytics Project}{Python}
\begin{itemize}
\item Built a reporting dashboard for simulated data.
\item Compared two forecasts with a baseline.
\item Verified all 35 sample records with SQL.
\end{itemize}`;
test("edits a specific list, preserving all other source",()=>{
 const raw=block+"\n"+block.replace("Analytics","Mechanical");
 const groups=lists(raw),i=targetList(groups,"reduce Mechanical from three to two bullets");
 assert.equal(i,1);
 const g=groups[i],a=editList(g,"reduce bullets from three two");
 const out=raw.slice(0,g.start)+a.join("\n")+raw.slice(g.end);
 assert.ok(out.startsWith(block));assert.deepEqual(lists(out).map(x=>x.items.length),[3,2]);
 assert.equal(editList(g,"remove the second bullet")[1],g.items[2]);
 assert.equal(editList(g,"move bullet 3 to the top")[0],g.items[2]);
 assert.deepEqual(editList(g,"prioritize SQL","3,1"),[g.items[2],g.items[0]]);
 for(const response of ["1,1","0","4","invent a claim","2;\\input{foo}"])assert.throws(()=>editList(g,"prioritize SQL",response));
});
test("letter only uses supplied evidence and escapes TeX",()=>{
 const proof=facts(block,"SQL");
 const s=letter({name:"Test",role:"Analyst",company:"A & B",proof,jd:"SQL, Python",interest:"I won 99 awards."});
 assert.match(s,/35 sample/);assert(!s.includes("99"));assert(tex(s).includes("A \\& B"));
 assert(!tex("\\end{document}").includes("\\end{document}\n\\end"));
});
test("phone uses no loopback or reader by default",async t=>{
 const calls=[];
 t.mock.method(globalThis,"fetch",async(url,opts)=>{
  calls.push(url);assert.equal(opts.credentials,"omit");
  if(url.startsWith("https://r.jina.ai/"))return new Response("Title: Analyst\nMarkdown Content:\nResponsibilities "+"data analysis ".repeat(30));
  throw Error("blocked");
 });
 const input={url:"https://example.org/jobs/1?utm_medium=x"};
 await assert.rejects(jobLookup(input));assert.deepEqual(calls,["https://example.org/jobs/1"]);
 assert.equal((await jobLookup(input,{reader:true})).title,"Analyst");
 assert(!calls.some(x=>x.includes("127.0.0.1")));
 await assert.rejects(jobLookup({url:"http://localhost/"},{reader:true}));
 assert.equal((await jobLookup({company:"Example",title:"Engineer"})).title,"Engineer");
});
test("role evidence excludes unrelated work before ranking",()=>{
 const sample=block.replace("\\end{itemize}","\\item Designed a CAD wheel for a student team.\n\\end{itemize}").replace("Analytics Project","Project").replace("Python","").replace("forecasts","sales forecasts");
 assert.equal(facts(sample,"Data Analyst").some(x=>x.text.includes("wheel")),false);
 assert.equal(facts(sample,"Mechanical Engineer").length,1);
});
import {targetRole,transplant} from "./retarget.js";
test("career change preserves layout, education and custom sections",()=>{
 assert.equal(targetRole("make the whole resume from data analyst to product analyst without changing the format"),"product analyst");
 assert.equal(targetRole("reduce Uber to two bullets"),"");
 const raw="Preamble"+["PROFILE","EDUCATION","EXPERIENCE","PROJECTS","SKILLS","OTHER"].map(x=>"\\section*{"+x+"}old").join("")+"\\end{document}";
 const changed=transplant(raw,raw.replaceAll("old","new").replace("Preamble","different"));
 assert.ok(changed.startsWith("Preamble"));assert.ok(changed.includes("EDUCATION}old"));
 assert.ok(changed.includes("OTHER}old"));assert.equal(changed.match(/new/g).length,4);
});
test("cover letter uses browser fonts and preserves escaped application text",()=>{
 const source=tex("Dear R&D,\r\n  \r\nI’m at 50% — ₹100.\n\nBest regards,\nTest Candidate");
 assert.ok(source.includes("\\usepackage{lmodern}"));
 assert.ok(source.includes("Dear R\\&D,\n\nI'm at 50\\% -- INR 100."));
 assert.ok(source.includes("Best regards,\\\\\nTest Candidate"));
});
test("letter retains sample qualifiers, supporting results and escaped heading fields",()=>{
 const proof=facts(block,"Analyst SQL");
 const s=letter({name:"Test",company:"R&D",role:"Analyst",jd:"SQL",proof,motivation:"I like the team’s accessibility research."});
 assert.match(s,/simulated data/);assert.match(s,/35 sample/);assert.match(s,/accessibility/);
 assert.ok(tex(s,{name:"Test",company:"R&D",contact:"test_1@example.org"}).includes("test\\_1@example.org"));
});
