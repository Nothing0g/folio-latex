// Run with node --test outreach.test.mjs (Node 22.18+).
import test from "node:test";
import assert from "node:assert/strict";
import {message, checkContact, nextDue, contacts, emailOK, mailFile} from "./messages.js";
const profile={name:"Test Author",tracks:[{shortHead:"",order:[]}]};
const project={text:"Built an example report. Checked the totals against a sample. Found missing values in two sample records.",case:""};
const base={role:"Analyst",company:"Example",audience:"peer",person:"Sam",email:"s@example.org",kind:"referral",history:[]};
test("referral wording and history",()=>{
  const a=message(profile,base,project);
  assert.match(a.email,/planning to apply/);
  assert.doesNotMatch(a.email,/I applied/);
  const b=message(profile,{...base,already:true,ref:"100"},project);
  assert.match(b.dm,/job 100/);
  assert.match(b.email,/after an application/);
  assert.match(b.email,/I built an example/);
  assert.match(b.email,/I checked the totals/);
  assert.doesNotMatch(b.email,/missing values/);
  assert.match(message(profile,{...base,history:[{body:b.email}]},project,1).email,/missing values/);
  assert.doesNotMatch(message(profile,base,project,1).email,/missing values/);
  assert.ok(message(profile,{...base,role:"A".repeat(200)},project).invite.length<=200);
});
test("schedule stops after two follow-ups and skips weekends",()=>{
  assert.equal(nextDue("2026-03-06",1),"2026-03-13");
  assert.equal(nextDue("2026-03-13",2),"2026-03-24");
  assert.equal(nextDue("2026-03-24",3),"");
});
test("contact checks and one-recipient restriction",()=>{
  const old={...base,id:"old",status:"waiting",history:[{}]};
  assert.equal(checkContact([old],base),"duplicate");
  assert.equal(checkContact([{...old,status:"blocked"}],{...base,role:"Intern",email:base.email.toUpperCase()}),"blocked");
  assert.ok(!emailOK("a@b.net,c@d.net"));
  assert.throws(()=>mailFile("example@mail.test\nBcc: a@b.org","test","hello"));
  assert.doesNotMatch(mailFile(base.email,"Hello\r\nBcc: hidden@b.org","Hi"),/\r\nBcc/i);
});
test("CSV handles quoted fields and invalid rows",()=>{
  const rows=contacts('Name,Company,Role,Opening,Email,Purpose\nKim,"Acme, LLC",Analyst,"Great ""demo"", thanks",,advice\nRui,Acme,Analyst,,oops,cold\n');
  assert.equal(rows[0].company,"Acme, LLC");
  assert.equal(rows[0].personal,'Great "demo", thanks');
  assert.equal(rows[1],null);
  assert.throws(()=>contacts("unrelated,columns\n1,2"));
});
