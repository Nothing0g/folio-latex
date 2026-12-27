// Google Identity Services token model. The public client ID is origin restricted.
// Credentials stay outside the workspace. Only an explicit workspace allowlist goes to Drive.
const clientId="207306368811-k5tkk7qvv1gksctjeaod2sejquuc47ch.apps.googleusercontent.com";
const scope="https://www.googleapis.com/auth/drive.appdata";
const name="folio-workspace-v1.gz";
const select=(obj,keys)=>Object.fromEntries(keys.filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
const allowed=k=>k==="resume-profile" || /^(target|outreach):[a-z0-9_-]+$/i.test(k);
export function extras(prefix,storage){
  return Object.fromEntries(Object.keys(storage).filter(k=>k.startsWith(prefix)&&allowed(k.slice(prefix.length)))
    .sort().map(k=>[k.slice(prefix.length),storage.getItem(k)]));
}
export function snapshot(state,local){
  return {format:1,projects:state.projects.map(p=>select(p,["uid","name","entry","engine","files","versions","tags","favorite","folder","modified","onePage","cloud","savedPdf"])),
    tags:state.tags||[],snippets:state.snippets||[],ignored:state.ignored||[],
    local:Object.fromEntries(Object.entries(local).filter(([k])=>allowed(k)).sort())};
}
function binary(v){
  let s="";
  for(let i=0;i<v.length;i+=16384)s+=String.fromCharCode(...v.subarray(i,i+16384));
  return {folioBytes:btoa(s)};
}
export function encode(data){
  return JSON.stringify(data,(_,v)=>v instanceof Uint8Array?binary(v):v instanceof ArrayBuffer?binary(new Uint8Array(v)):v);
}
export function decode(raw){
  const data=JSON.parse(raw,(k,v)=>{
    if(["__proto__","constructor","prototype"].includes(k))throw Error("Unsupported workspace field.");
    return v && typeof v.folioBytes==="string" && Object.keys(v).length===1
      ? Uint8Array.from(atob(v.folioBytes),c=>c.charCodeAt(0)):v;
  });
  if(data?.format!==1 || !Array.isArray(data.projects)||!data.projects.length ||
    ![data.tags,data.ignored,data.snippets].every(Array.isArray)||
    !data.local||Array.isArray(data.local)||typeof data.local!=="object"||
    Object.entries(data.local).some(([k,v])=>!allowed(k)||typeof v!=="string"||!JSON.parse(v))||
    data.projects.some(p=>!p.uid||typeof p.name!=="string"||typeof p.files?.[p.entry]!=="string"||
      !Array.isArray(p.versions)||!Array.isArray(p.tags)||p.cloud&&!/^[a-z0-9-]+$/.test(p.cloud.id)||
      p.savedPdf && !(p.savedPdf instanceof Uint8Array))||
    new Set(data.projects.map(p=>p.uid)).size!==data.projects.length)
    throw Error("Invalid Google workspace. Local data unchanged.");
  return data;
}
async function digest(raw){
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw)))));
}
export function direction(previous,local,remote,empty){
  if(!remote){
    if(previous)throw Error("Google backup missing. Sync paused to protect your data.");
    return empty?"empty":"start";
  }
  if(local===remote)return "same";
  if(previous===remote)return "push";
  if(previous===local||(!previous&&empty))return "pull";
  throw Object.assign(Error("Both copies changed. Choose which workspace to keep. Neither has been overwritten."),{conflict:true});
}
export function googleWorkspace(host){
  let token="",expiry=0,script,active=false,busy=false,timer,again=false,authenticating=false;
  const marker=host.key+":google-state-v1";
  const status=host.status;
  const connected=()=>active&&Date.now()<expiry;
  let baseline=localStorage.getItem(marker)||null,stale=false,verified=false,epoch=0;
  let conflict=null,expiryTimer,renew=false;
  const cache=host.session;
  const service=host.renewal;
  let handle="",refreshing=null;
  function dropHandle(){
    const old=handle;
    handle="";
    if(old)service?.remove(old).catch(()=>host.notice("Local sign-out completed. Google can revoke remaining access in account settings."));
  }
  function forget(remove=true){
    if(remove)dropHandle();
    active=verified=false;token="";expiry=0;conflict=null;
    clearTimeout(timer);clearTimeout(expiryTimer);
    if(remove)cache?.clear().catch(()=>host.notice("Could not remove the device session. Check browser storage."));
  }
  function expired(remove=true){
    forget(remove);renew=true;
    status("Google access expired. Click Reconnect Google to resume. Your work stays on this device.","renew");
  }
  function watchExpiry(){
    clearTimeout(expiryTimer);
    if(cache)expiryTimer=setTimeout(()=>{
      if(handle){if(!document.hidden)refreshAccess().then(ok=>{if(ok&&!busy&&!conflict)run()});return}
      if(!connected()){expired(false);resume()}else watchExpiry();
    },Math.max(0,expiry-Date.now()-(handle?60000:0)));
  }
  async function refreshAccess(){
    if(!handle||!service)return false;
    if(refreshing)return refreshing;
    const turn=epoch,session=handle;
    refreshing=(async()=>{
      try{
        const grant=await service.refresh(session);
        if(turn!==epoch||session!==handle)return false;
        token=grant.access_token;expiry=Date.now()+Number(grant.expires_in)*1000-30000;
        active=true;renew=false;watchExpiry();
        if(verified&&baseline)await cache?.save(token,expiry,JSON.parse(baseline).id,()=>epoch===turn&&session===handle,session);
        return turn===epoch&&session===handle;
      }catch(e){
        if(turn!==epoch||session!==handle)return false;
        if(e.status===401){expired();return false}
        status("Google renewal interrupted. Retrying in a minute. Changes are saved locally.","pending");
        clearTimeout(expiryTimer);
        expiryTimer=setTimeout(()=>refreshAccess().then(ok=>{if(ok)run()}),60000);
        return false;
      }
    })();
    try{return await refreshing}finally{refreshing=null}
  }
  async function resume(){
    if(!cache||connected()||authenticating)return;
    const turn=epoch;
    let saved;
    try{saved=await cache.load()}catch{
      if(turn===epoch&&!connected())status("Device session unavailable. Reconnect Google.","renew");
      return;
    }
    if(!saved||turn!==epoch||connected()||authenticating)return;
    if(!baseline||JSON.parse(baseline).id!==saved.file||!saved.token||!Number.isFinite(saved.expiry)){
      expired();return;
    }
    handle=service&&saved.session||"";
    if(!handle&&saved.expiry<=Date.now()){expired();return}
    token=saved.token;expiry=saved.expiry;renew=false;active=verified=true;watchExpiry();
    if(window.navigator?.onLine===false){status("Offline. Google sync will resume when online.","pending");return}
    if(handle&&expiry<=Date.now()+60000&&!await refreshAccess())return;
    await run();
  }
  const peers=window.BroadcastChannel?new window.BroadcastChannel(marker+":live"):null;
  function clearSession(){
    epoch++;authenticating=renew=false;forget();
    status("Google disconnected. Local copies remain on this device.","local");
  }
  function requestSession(){
    if(!peers||connected()||authenticating||!baseline||stale)return;
    const id=crypto.randomUUID(),reply=new window.BroadcastChannel(marker+":"+id),turn=epoch;
    const timeout=setTimeout(()=>reply.close(),4000);
    reply.onmessage=async({data})=>{
      clearTimeout(timeout);reply.close();
      if(data.expiry<=Date.now()||baseline!==data.marker)return;
      const hash=await digest(encode(host.read()));
      if(turn!==epoch||connected()||authenticating||baseline!==localStorage.getItem(marker))return;
      if(hash!==JSON.parse(baseline).hash){
        status("Google session available. Local changes differ. Check your original tab before syncing.","error");return;
      }
      token=data.token;expiry=data.expiry;renew=false;active=verified=true;watchExpiry();
      status("Google synced · Shared browser session","ok");
      if(host.safe())run();
    };
    peers.postMessage({type:"request",id});
  }
  if(peers){
    peers.onmessage=({data})=>{
      if(data.type==="disconnect")clearSession();
      if(data.type==="ready")cache?resume():requestSession();
      if(!cache&&data.type==="request"&&connected()&&verified&&!stale&&baseline===localStorage.getItem(marker)){
        const reply=new window.BroadcastChannel(marker+":"+data.id);
        reply.postMessage({token,expiry,marker:baseline});reply.close();
      }
    };
    if(!cache)setTimeout(requestSession,0);
  }
  function prepare(){
    if(!script&&!window.google?.accounts?.oauth2){
      script=document.createElement("script");
      script.src="https://accounts.google.com/gsi/client";
      script.onerror=()=>{script=null;status("Google sign-in failed to load. Check browser protections and retry.","error")};
      document.head.append(script);
    }
  }
  function login(select=false,automatic=!!service){
    if(busy||authenticating)return;
    if(!window.google?.accounts?.oauth2){prepare();status("Loading Google. Click again in a moment.","pending");return}
    const turn=++epoch;authenticating=true;verified=false;
    const fail=()=>{if(turn!==epoch)return;authenticating=false;status("Google sign-in cancelled or blocked. Allow popups and retry.","error")};
    if(automatic&&service){
      window.google.accounts.oauth2.initCodeClient({client_id:clientId,scope,include_granted_scopes:false,
        ux_mode:"popup",select_account:select||!baseline,error_callback:fail,
        callback:async r=>{
          if(turn!==epoch)return;
          if(!r.code||r.error)return fail();
          try{
            const grant=await service.connect(r.code);
            if(turn!==epoch){await service.remove(grant.session);return}
            dropHandle();handle=grant.session;authenticating=false;
            token=grant.access_token;expiry=Date.now()+Number(grant.expires_in)*1000-30000;
            active=true;renew=false;watchExpiry();run();
          }catch(e){
            if(turn!==epoch)return;
            authenticating=false;
            status(e.status===409?e.message:"Could not enable automatic renewal. Try standard sign-in.","error");
          }
        }}).requestCode();
      return;
    }
    window.google.accounts.oauth2.initTokenClient({client_id:clientId,scope,include_granted_scopes:false,
      error_callback:fail,callback:r=>{
        if(turn!==epoch)return;
        if(!r.access_token||r.error)return fail();
        authenticating=false;dropHandle();
        token=r.access_token;expiry=Date.now()+Number(r.expires_in)*1000-30000;
        active=true;renew=false;watchExpiry();run();
      }}).requestAccessToken({prompt:select===true||!baseline?"select_account":""});
  }
  async function api(path,options={},retry=true){
    if(!connected()&&handle&&!await refreshAccess())throw Error("Google renewal pending.");
    if(!connected())throw Error("Sign in again to resume Google sync.");
    const turn=epoch;
    const res=await fetch("https://www.googleapis.com/"+path,{...options,
      headers:{Authorization:"Bearer "+token,...options.headers},credentials:"omit",
      cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(90000)});
    if(turn!==epoch||!active)throw Error("Google disconnected.");
    if(res.status===401){
      if(handle&&retry){
        if(await refreshAccess())return api(path,options,false);
        throw Error("Google renewal pending.");
      }
      expired();throw Error("Google session expired. Sign in again.");
    }
    if(res.status===412)throw Error("Another device saved changes. Sync again.");
    if(!res.ok)throw Error("Google Drive returned "+res.status+". Local files are safe. Retry sync.");
    return res;
  }
  async function lookup(){
    const q=new URLSearchParams({spaces:"appDataFolder",q:"name = '"+name+"' and trashed = false",fields:"nextPageToken,files(id,version)"});
    const list=await (await api("drive/v3/files?"+q)).json();
    if(list.nextPageToken||list.files.length>1)throw Error("Multiple Google backups found. Sync paused.");
    return list.files[0];
  }
  async function write(file,raw){
    const bytes=await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
    let path="upload/drive/v3/files",body,headers={};
    if(file){
      const latest=await api("drive/v3/files/"+file.id+"?fields=id,version");
      if((await latest.json()).version!==file.version)throw Error("Google changed during sync. Retry.");
      const tag=latest.headers.get("etag");
      if(tag)headers["If-Match"]=tag;
      headers["Content-Type"]="application/octet-stream";
      path+="/"+file.id+"?uploadType=media";body=bytes;
    }else{
      if(await lookup())throw Error("Another device created a backup. Please retry.");
      const boundary="folio"+crypto.randomUUID();
      headers["Content-Type"]="multipart/related; boundary="+boundary;
      body=new Blob(["--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n",
        JSON.stringify({name,parents:["appDataFolder"]}),"\r\n--"+boundary+"\r\nContent-Type: application/octet-stream\r\n\r\n",bytes,"\r\n--"+boundary+"--\r\n"]);
      path+="?uploadType=multipart";
    }
    return (await api(path+"&fields=id,version",{method:file?"PATCH":"POST",body,headers})).json();
  }
  async function run(choice){
    const decision=choice==="local"||choice==="google"?choice:null;
    if(window.navigator?.locks)return window.navigator.locks.request(marker,()=>syncOnce(decision));
    return syncOnce(decision);
  }
  async function syncOnce(decision){
    if(!active)return;
    if(!connected()&&handle&&!await refreshAccess())return;
    if(!connected()){expired(false);setTimeout(resume,0);return}
    if(conflict&&!decision)return;
    const turn=epoch;
    if(busy){again=true;return}
    busy=true;clearTimeout(timer);status("Checking Google Drive…","pending");
    try{
      if(stale||baseline!==(localStorage.getItem(marker)||null))throw Error("Another tab synced changes. Reload this tab before syncing to protect both copies.");
      const previous=JSON.parse(baseline||"null");
      let file=await lookup();
      if(previous && previous.id!==file?.id){
        forget();
        throw Error("Different Google account or missing backup. Use the original Google account in this browser.");
      }
      let remoteHash=previous?.hash,remote;
      if(file&&file.version!==previous?.version){
        const response=await api("drive/v3/files/"+file.id+"?alt=media");
        const raw=await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).text();
        remote=decode(raw);remoteHash=await digest(raw);
      }
      const raw=encode(host.read()),local=await digest(raw);
      if(turn!==epoch||!active)return;
      let mode;
      if(decision&&(!conflict||local!==conflict.local||remoteHash!==conflict.remoteHash||file?.id!==conflict.file)){
        conflict=null;throw Error("The workspace changed. Click Sync now to compare again.");
      }
      try{mode=direction(previous?.hash,local,remoteHash,host.empty())}
      catch(e){
        if(!e.conflict)throw e;
        if(!decision){
          conflict={local,remoteHash,file:file.id,localCopy:raw,googleCopy:encode(remote),here:host.read().projects.map(x=>x.name),there:remote.projects.map(x=>x.name)};
          status(e.message,"conflict");return;
        }
        if(!host.safe())throw Error("Return to All projects and wait for GitHub sync to finish.");
        await cache.backup({local:raw,google:encode(remote),date:Date.now()});
        if(turn!==epoch||!active||raw!==encode(host.read())||baseline!==(localStorage.getItem(marker)||null))throw Error("Workspace changed. Retry sync.");
        mode=decision==="local"?"push":"pull";
      }
      conflict=null;
      if(mode==="empty")throw Error("No Google workspace yet. Sign in on your original Folio device first.");
      if(mode==="start"&&!host.confirm()){forget();status("Google backup cancelled.","local");return}
      if(mode==="pull"){
        if(!host.safe()||encode(host.read())!==raw)throw Error("Return to All projects and sync again to load new changes.");
        await host.restore(remote);
      }else if(mode!=="same"){
        if(mode==="start"&&host.prepare)await host.prepare();
        const current=encode(host.read());
        file=await write(file,current);
        remoteHash=await digest(current);
      }
      baseline=JSON.stringify({id:file.id,version:file.version,hash:remoteHash});
      localStorage.setItem(marker,baseline);
      if(!active)return;
      if(!verified){
        verified=true;
        try{await cache?.save(token,expiry,file.id,()=>epoch===turn&&connected(),handle||undefined)}
        catch{status("Google synced. This browser could not remember your session.","error");return}
        if(turn===epoch&&connected())peers?.postMessage({type:"ready"});
      }
      if(turn!==epoch||!connected())return;
      status("Google synced · "+new Date().toLocaleTimeString(),"ok");
    }catch(e){
      if(turn!==epoch||renew)return;
      if(!connected()&&!handle)forget();
      status(e.message||"Google sync failed. Retry.","error");
    }finally{
      busy=false;
      if(again){again=false;schedule()}
    }
  }
  function schedule(){
    if(!active||conflict)return;
    clearTimeout(timer);
    if(busy){again=true;return}
    status("Google changes pending","pending");
    timer=setTimeout(run,2400);
  }
  function disconnect(){
    if(busy||authenticating){host.notice("Wait for Google sync to finish.");return}
    clearSession();peers?.postMessage({type:"disconnect"});
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&active){
    if(handle&&expiry<=Date.now()+60000)refreshAccess().then(ok=>{if(ok&&host.safe())run()});
    else if(host.safe())run()
  }});
  window.addEventListener("storage",event=>{
    if(event.key!==marker||baseline===event.newValue)return;
    stale=true;clearTimeout(timer);
    const current=event.newValue;
    digest(encode(host.read())).then(hash=>{
      if(localStorage.getItem(marker)!==current)return;
      if(current&&hash===JSON.parse(current).hash){
        baseline=current;stale=false;
        if(!connected())cache?resume():requestSession();
      }else status("Another tab synced changes. Reload before editing to protect both copies.","error");
    });
  });
  window.addEventListener("online",()=>{if(active)run()});
  window.addEventListener("folio-workspace-change",schedule);
  return {prepare,login,run,schedule,disconnect,connected,resume,conflict:()=>conflict,automatic:()=>!!handle};
}
