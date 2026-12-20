// The browser never receives an API key. The loopback helper owns the connection.
const base="http://127.0.0.1:8768";
const reason={
  setup:"Connect Hunter Free on this PC first.",
  not_found:"No verified match. Check the spelling or try LinkedIn.",
  mismatch:"The name, profile or company did not match. Address withheld.",
  unknown:"Hunter couldn’t verify this address.",
  invalid:"Invalid address. Check the spelling before emailing.",
  disposable:"Disposable mailbox. Use a work email.",
  webmail:"Personal mailbox. Use a work email.",
  accept_all:"Catch-all domain. This mailbox is unconfirmed."
};
export function settingsLink(){
  const a=document.createElement("a");
  a.textContent="Hunter setup ↗";
  a.href=base+"/hunter";
  a.target="_blank";a.rel="noreferrer noopener";
  return a;
}
export function resultLabel(data){
  if(data.error)return data.error;
  if(data.status!=="valid")return reason[data.status]||"No verified match.";
  const label={found:"Published",previously_found:"Previously published",inferred:"Inferred by Hunter"};
  return ["Hunter valid",label[data.provenance],data.date,data.cached?"Cached":""].filter(Boolean).join(" · ");
}
export function mailAction(get,onResult){
  const control=document.createElement("div");
  control.className="h-action";
  const button=document.createElement("button"),status=document.createElement("small");
  button.type="button";button.className="h-button";
  status.setAttribute("role","status");
  control.append(button,status);
  let snapshot="",running=false;
  function refresh(){
    const r=get();
    const id=JSON.stringify([r.person,r.email,r.company,r.linkedin,r.domain]);
    if(snapshot!==id){
      snapshot=id;
      status.textContent=r.mailResult?resultLabel(r.mailResult):"";
    }
    status.classList.toggle("h-valid",r.mailResult?.status==="valid");
    button.textContent=running?"Checking…":r.email?"Verify email":"Find work email";
    button.title=r.email?"Check this address using Hunter Free":"Find and check one address with Hunter Free";
    button.disabled=running || r.blocked || !!(r.mailResult?.status==="valid" && r.mailResult.email===r.email && Date.now()-(r.mailResult.checked||0)<3600000);
  }
  button.onclick=async()=>{
    const r=get(),start=snapshot;
    if(!r.email && (!r.person||!r.company)){
      status.textContent="Enter their full name and company first.";
      return;
    }
    const payload=r.email ? {action:"verify_email", email:r.email} :
      {action:"find_email", name:r.person,company:r.company,domain:r.domain||"",linkedin:r.linkedin||""};
    running=true;refresh();status.textContent="Checking with the local helper…";
    try{
      const res=await fetch(base+"/lookup",{method:"POST",headers:{"Content-Type":"application/json"},
        credentials:"omit",referrerPolicy:"no-referrer",body:JSON.stringify(payload),signal:AbortSignal.timeout(75000)});
      const data=await res.json();
      if(!control.isConnected || start!==snapshot)return;
      if(data.status==="valid" && !data.email)throw Error();
      if(data.status==="setup"||data.error){
        status.textContent=resultLabel(data);
        if(!control.closest(".h-composer"))status.append(" ",settingsLink());
      }else if(data.status){
        const result={status:data.status,provenance:data.provenance||"",date:data.date||"",cached:!!data.cached,checked:Date.now(),email:data.status==="valid"?data.email:r.email};
        onResult(result);
        status.textContent=resultLabel(result);
      }else throw Error();
    }catch{
      if(start===snapshot)status.textContent="Start Folio Web Lookup on your desktop, then retry.";
    }finally{running=false;refresh();}
  };
  refresh();
  return {control,refresh};
}
