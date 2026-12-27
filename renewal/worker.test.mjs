import test from "node:test";
import assert from "node:assert/strict";
import worker,{DriveSession} from "./worker.mjs";
test("offline grants stay encrypted, renew and disconnect",async t=>{
 const db=new Map();db.deleteAll=()=>db.clear();db.setAlarm=()=>{};db.put=db.set.bind(db);
 const env={GOOGLE_CLIENT_SECRET:"dummy"};
 const obj=new DriveSession({storage:db,blockConcurrencyWhile:f=>f()},env);
 env.SESSIONS={idFromName:x=>x,get:()=>({fetch:(u,o)=>obj.fetch(new Request(u,o))})};
 const call=(path,body,Origin="https://folio.shubhamworks.in")=>worker.fetch(new Request("https://test/"+path,{method:"POST",body:JSON.stringify(body),headers:{Origin,"X-Folio":"drive","Content-Type":"application/json"}}),env);
 t.mock.method(globalThis,"fetch",async(_,o)=>{
   o.body=new URLSearchParams(o.body);const first=o.body.has("code");
   if(!first)assert.equal(o.body.get("refresh_token"),"private");
   return Response.json({scope:"https://www.googleapis.com/auth/drive.appdata",access_token:"dummy",expires_in:3600,...first?{refresh_token:"private"}:{}});
 });
 assert.equal((await call("connect",{},"https://wrong.example")).status,403);
 const result=await (await call("connect",{code:"demo"})).json();
 assert.equal(result.refresh_token,undefined);assert.ok(db.get("grant").cipher);
 const {session}=result;assert.equal(session.length,64);
 assert.equal((await call("renew",{session})).status,200);
 assert.equal((await call("disconnect",{session})).status,200);
 assert.equal((await call("renew",{session})).status,401);
});
