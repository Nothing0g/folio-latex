import test from "node:test";
import assert from "node:assert/strict";
import {snapshot,decode,encode,direction,googleWorkspace} from "./drive.js";
const local={"resume-profile":'{"name":"Example"}',"outreach:1":'{"history":[]}',"target:1":'{"company":"Test"}'};
const state={projects:[{uid:"1",name:"Résumé",entry:"a.tex",files:{"a.tex":"Example","pic.png":new Uint8Array([1,2])},savedPdf:new Uint8Array([37,80,68,70]),versions:[],tags:[],secret:"do-not-copy"}]};
test("preserve binary files, PDF, profile and tracker, omit credentials",()=>{
 const raw=encode(snapshot({...state,secret:"do-not-copy"},{...local,"github:folio-resumes:v1":"do-not-copy"}));
 assert(!raw.includes("do-not-copy"));
 assert.deepEqual(decode(raw),snapshot(state,local));
 assert.throws(()=>decode('{"format":1}'));
});
test("protect different local and cloud changes",()=>{
 assert.equal(direction("a","a","b",false),"pull");
 assert.equal(direction("a","b","a",false),"push");
 assert.throws(()=>direction("a","b","c",false));
 assert.throws(()=>direction("a","b",null,false));
 assert.equal(direction(null,"demo","b",true),"pull");
 assert.equal(direction(null,"demo",null,true),"empty");
});
test("create, restore on clean second device and sync back with only a Google grant",async()=>{
 let file,bytes,writes=0;
 globalThis.document=new EventTarget();
 globalThis.window=new EventTarget();
 window.google={accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:"fake-google",expires_in:3600})})}}};
 globalThis.fetch=async(url,opts)=>{
   assert.equal(opts.headers.Authorization,"Bearer fake-google");
   assert(url.startsWith("https://www.googleapis.com/"));
   if(url.includes("upload/")){
     writes++;
     if(!file){
       const boundary=opts.headers["Content-Type"].split("boundary=")[1];
       const body=Buffer.from(await opts.body.arrayBuffer());
       const prefix=Buffer.from("application/octet-stream\r\n\r\n");
       bytes=body.subarray(body.indexOf(prefix)+prefix.length,body.indexOf("\r\n--"+boundary+"--"));
     }else bytes=opts.body;
     file={id:"blob",version:String(writes)};
     return Response.json(file);
   }
   if(url.includes("alt=media"))return new Response(bytes);
   if(url.includes("/blob?"))return Response.json(file);
   return Response.json({files:file?[file]:[]});
 };
 function device(empty){
   const store=new Map();
   let data=empty?snapshot({...state,projects:[]},{}):snapshot(state,local);
   return {get:()=>data,async login(){
     globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
     return new Promise((resolve,reject)=>{
       const client=googleWorkspace({key:"test",safe:()=>true,confirm:()=>true,empty:()=>empty,read:()=>data,
         restore:d=>{data=d;empty=false},status:(msg,k)=>{if(k==="ok")resolve();if(k==="error")reject(Error(msg))}});
       client.login();
     });
   }};
 }
 const a=device(false),b=device(true);
 await a.login();await b.login();
 assert.deepEqual(b.get(),a.get());
 b.get().projects[0].name="Updated";
 await b.login();await a.login();
 assert.equal(a.get().projects[0].name,"Updated");
 assert.equal(writes,2);
});
