const origin="https://folio.shubhamworks.in";
const scope="https://www.googleapis.com/auth/drive.appdata";
const client="207306368811-k5tkk7qvv1gksctjeaod2sejquuc47ch.apps.googleusercontent.com";
const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS",
  "Access-Control-Allow-Headers":"Content-Type, X-Folio","Cache-Control":"no-store","Vary":"Origin"};
const reply=(status,data={})=>Response.json(data,{status,headers});
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
const bytes=s=>new TextEncoder().encode(s);
async function grant(env,args){
  let res;try{res=await fetch("https://oauth2.googleapis.com/token",{method:"POST",redirect:"manual",
    headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({client_id:client,client_secret:env.GOOGLE_CLIENT_SECRET,...args}).toString()});}catch(e){
    const message=String(e.message);
    const category=["redirect","network","blocked","disallowed","invalid","fetch","limit","internal","unsupported","timeout","header","url","body","string"].find(k=>message.toLowerCase().includes(k));
    throw Object.assign(Error(),{reason:"transport_"+(e instanceof TypeError?"type":"other")+"_"+(category||"unknown")})
  }
  const data=await res.json().catch(()=>{throw Object.assign(Error(),{reason:"upstream_"+res.status})});
  if(!res.ok){
    if(data.error==="invalid_grant"||args.code&&data.error==="invalid_request")return null;
    if(["invalid_client","redirect_uri_mismatch","unauthorized_client","access_denied","unsupported_grant_type","invalid_scope"].includes(data.error))throw Object.assign(Error("Configuration"),{reason:data.error});
    throw Object.assign(Error(),{reason:"oauth_"+res.status});
  }
  if(!data.access_token||!(data.expires_in>60)||data.scope&&data.scope!==scope)throw Error("Invalid Google grant");
  return data;
}
export default {
  async fetch(req,env){
    if(req.headers.get("Origin")!==origin)return new Response(null,{status:403});
    if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
    if(req.method!=="POST"||req.headers.get("X-Folio")!=="drive"||req.headers.get("Content-Type")!=="application/json")return reply(403);
    if(!env.GOOGLE_CLIENT_SECRET||!env.SESSIONS)return reply(503);
    const path=new URL(req.url).pathname;
    if(path==="/health")return reply(200,{ready:true});
    if(!["/connect","/renew","/disconnect"].includes(path))return reply(404);
    if(Number(req.headers.get("Content-Length"))>4096)return reply(413);
    try{
      const body=await req.json();
      let session=body.session,initial;
      if(path==="/connect"){
        if(typeof body.code!=="string"||!body.code||body.code.length>2048)return reply(400);
        initial=await grant(env,{grant_type:"authorization_code",code:body.code,redirect_uri:origin});
        if(!initial)return reply(401);
        if(initial.scope!==scope||!initial.refresh_token)return reply(409);
        session=hex(crypto.getRandomValues(new Uint8Array(32)));
      }
      if(typeof session!=="string"||!(/^[0-9a-f]{64}$/).test(session))return reply(401);
      const id=env.SESSIONS.idFromName(hex(await crypto.subtle.digest("SHA-256",bytes(session))));
      return await env.SESSIONS.get(id).fetch("https://internal"+path,{method:"POST",body:JSON.stringify({session,initial})});
    }catch(e){return e.reason?reply(502,{error:e.reason}):reply(503)}
  }
};
// Each device gets its own opaque random handle. Only its digest indexes storage.
// Google refresh tokens remain encrypted at rest and never appear in public responses.
export class DriveSession{
  constructor(state,env){this.state=state;this.env=env}
  async alarm(){await this.state.storage.deleteAll()}
  async fetch(req){
    return this.state.blockConcurrencyWhile(async()=>{
      const db=this.state.storage;
      try{
        const path=new URL(req.url).pathname;
        if(path==="/disconnect"){await db.deleteAll();return reply(200)}
        const {session,initial}=await req.json();
        const key=await crypto.subtle.importKey("raw",Uint8Array.from(session.match(/../g),x=>parseInt(x,16)),"AES-GCM",false,["encrypt","decrypt"]);
        let data=initial;
        if(!data){
          const saved=await db.get("grant");
          if(!saved||saved.until<=Date.now()){await db.deleteAll();return reply(401)}
          const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:saved.iv},key,saved.cipher);
          data=await grant(this.env,{grant_type:"refresh_token",refresh_token:new TextDecoder().decode(plain)});
          if(!data){await db.deleteAll();return reply(401)}
        }
        if(data.refresh_token){
          const iv=crypto.getRandomValues(new Uint8Array(12));
          const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv},key,bytes(data.refresh_token));
          const until=Date.now()+Math.min(90*86400,data.refresh_token_expires_in||Infinity)*1000;
          await db.setAlarm(until);
          await db.put("grant",{iv,cipher,until});
        }
        return reply(200,{access_token:data.access_token,expires_in:data.expires_in,...(initial?{session}:{})});
      }catch{return reply(503)}
    });
  }
}
