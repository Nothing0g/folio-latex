// Only the public backend origin belongs here. Remain on GIS token mode until deployment.
export const workerOrigin="https://folio-drive-auth.shubhamworks-folio.workers.dev";
export function renewalService(origin=workerOrigin){
  if(!origin)return null;
  const call=async(path,body)=>{
    const r=await fetch(origin+"/"+path,{method:"POST",credentials:"omit",redirect:"error",
      referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(20000),
      headers:{"Content-Type":"application/json","X-Folio":"drive"},body:JSON.stringify(body)});
    if(!r.ok)throw Object.assign(Error(r.status===409?"Google did not grant offline access. Use standard sign-in or grant consent again.":"Google renewal unavailable."),{status:r.status});
    const v=await r.json();
    if(path!=="disconnect"&&(!v.access_token||!(v.expires_in>60)||path==="connect"&&!/^[a-f0-9]{64}$/.test(v.session)))throw Error("Invalid renewal response.");
    return v;
  };
  return {connect:code=>call("connect",{code}),refresh:session=>call("renew",{session}),remove:session=>call("disconnect",{session})};
}
