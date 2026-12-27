import test from "node:test";
import assert from "node:assert/strict";
import {googleWorkspace,snapshot,encode} from "./drive.js";
import {sessionStore} from "./drive-session.js";
function setup(){
 const records=new Map(),storage=new Map();
 const session=sessionStore(async(mode,fn)=>fn({get:k=>records.get(k),put:(v,k)=>records.set(k,structuredClone(v)),delete:k=>records.delete(k)}),"test");
 globalThis.localStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)};
 globalThis.document=new EventTarget();globalThis.window=new EventTarget();
 const workspace=snapshot({projects:[{uid:"1",name:"Example",entry:"main.tex",files:{"main.tex":"Demo"},tags:[],versions:[]}]},{});
 const env={session,workspace,records,prompts:0,writes:0,version:0};
 window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>{env.prompts++;o.callback({access_token:"fake-access",expires_in:3600})}})}}};
 const file=()=>({id:"one",version:String(env.version)});
 globalThis.fetch=async(url,opts)=>{
   assert.equal(opts.headers.Authorization,"Bearer fake-access");
   if(env.reject)return new Response("",{status:401});
   if(url.includes("upload/")){env.writes++;env.version++;return Response.json(file())}
   if(url.includes("alt=media"))return new Response(new Blob([encode(env.remote)]).stream().pipeThrough(new CompressionStream("gzip")));
   if(url.includes("one?"))return Response.json(file());
   return Response.json({files:env.version?[file()]:[]});
 };
 env.open=renewal=>googleWorkspace({renewal,key:"session-test",session,read:()=>env.workspace,confirm:()=>true,safe:()=>true,empty:()=>false,restore:async x=>env.workspace=x,status:(msg,k)=>{env.msg=msg;env.kind=k}});
 return env;
}
async function start(t){
 const env=setup(),a=env.open();t.after(()=>a.disconnect());
 a.login();
 for(let i=0;i<100&&env.kind!=="ok";i++)await new Promise(r=>setTimeout(r,10));
 assert.equal(env.kind,"ok",env.msg);
 return env;
}
test("hard reload uses an encrypted live grant and logout clears it",async t=>{
 const e=await start(t);
 assert.ok([...e.records.values()][0].cipher);
 assert.ok(!JSON.stringify([...e.records.values()]).includes("fake-access"));
 const b=e.open();t.after(()=>b.disconnect());await b.resume();
 assert.equal(b.connected(),true);assert.equal(e.prompts,1);assert.equal(e.writes,1);
 b.disconnect();assert.equal(await e.session.load(),null);
});
test("expired and revoked grants stop sync and allow reconnect",async t=>{
 const e=await start(t),b=e.open();t.after(()=>b.disconnect());
 await e.session.save("fake-access",Date.now()-1,"one",()=>true);
 await b.resume();assert.equal(e.kind,"renew");assert.equal(b.connected(),false);
 await e.session.save("fake-access",Date.now()+100000,"one",()=>true);
 e.reject=true;await b.resume();assert.equal(e.kind,"renew");assert.equal(await e.session.load(),null);
});
for(const side of ["google","local"])test("conflict archives both before explicit "+side+" choice",async t=>{
 const e=await start(t),b=e.open();t.after(()=>b.disconnect());
 e.remote=structuredClone(e.workspace);e.remote.projects[0].name="Remote";e.version++;
 e.workspace.projects[0].name="Here";
 await b.resume();assert.equal(e.kind,"conflict");assert.equal(e.writes,1);
 assert.deepEqual(b.conflict().there,["Remote"]);assert.equal(b.connected(),true);
 await b.run(side);assert.equal(e.kind,"ok",e.msg);
 assert.equal(e.workspace.projects[0].name,side==="google"?"Remote":"Here");
 assert.equal(e.writes,side==="google"?1:2);
 assert.ok([...e.records.values()].some(x=>x.local?.includes("Here")&&x.google.includes("Remote")));
});
test("automatic renewal survives reload after expiry without a login popup",async t=>{
 const e=setup(),handle="a".repeat(64);let count=0,removed=false;
 const grant={access_token:"fake-access",expires_in:3600};
 const service={connect:async()=>({...grant,session:handle}),refresh:async h=>{assert.equal(h,handle);count++;return grant},remove:async()=>{removed=true}};
 window.google.accounts.oauth2.initCodeClient=o=>({requestCode:()=>o.callback({code:"dummy"})});
 const a=e.open(service);t.after(()=>a.disconnect());
 a.login();
 for(let i=0;i<100&&e.kind!=="ok";i++)await new Promise(r=>setTimeout(r,10));
 assert.equal((await e.session.load()).session,handle);
 await e.session.save("fake-access",Date.now()-1,"one",()=>true,handle);
 const b=e.open(service);t.after(()=>b.disconnect());await b.resume();assert.equal(b.automatic(),true);assert.equal(count,1);assert.equal(e.prompts,0);
 assert.ok((await e.session.load()).expiry>Date.now());
 b.disconnect();assert.ok(removed);assert.equal(await e.session.load(),null);
});
