import {mailAction,settingsLink,creditCounter} from "./workmail.js?v=2";
// Contact discovery is opt-in. Send search fields only, never a resume or tracker.
const make=(tag,text="",cls="")=>{
  const el=document.createElement(tag);
  el.textContent=text;
  el.className=cls;
  return el;
};
export function sourceLink(url,text){
  try {
    const u=new URL(url);
    if(u.protocol!=="https:" || u.username || u.password)throw Error();
    const a=make("a",text);
    a.href=u.href;a.target="_blank";a.rel="noopener noreferrer";
    return a;
  }catch{return make("span","Source unavailable");}
}
const labels={recruiter:"Recruiters",lead:"Potential managers",peer:"Referral contacts",post:"Hiring emails"};
const colors={recruiter:"Recruiting",lead:"Team lead",peer:"Employee",post:"Public inbox"};
export function peoplePanel(page,state,from,check,compose){
  const panel=make("div","","f-panel");
  panel.innerHTML=[
    '<form class="f-form"><label>Company or job link<input name="target" maxlength="3000" placeholder="Company name or public https://… posting" required autocomplete="off"></label>',
    '<label>Role <span>optional</span><input name="title" maxlength="120" placeholder="e.g. Data Analyst"></label>',
    '<label>Location <span>optional</span><input name="location" placeholder="India" maxlength="60"></label>',
    '<button class="primary" type="submit">Find people</button></form>',
    '<div class="f-sub"><small>Start Folio Web Lookup first. Public searches use the company, role, location and job ID when available. Your profile stays here.</small>',
    '<label class="r-check"><input type="checkbox" data-applied>I already applied</label></div>',
    '<div class="f-status" role="status" aria-live="polite"></div><div class="f-output"></div><div class="f-more"></div>'
  ].join("");
  page.append(panel);
  const service=make("div","","h-service");
  service.append(make("small","Hunter Free · Find sends one name, employer and profile handle to Hunter. Verify sends only the address. Up to 1 credit to find or ½ to verify."),settingsLink());
  service.append(creditCounter());
  panel.querySelector(".f-sub").after(service);
  const $=s=>panel.querySelector(s),form=$("form"), go=$("form button");
  const target=form.elements.target,role=form.elements.title,location=form.elements.location,applied=$("[data-applied]");
  const status=$(".f-status"),out=$(".f-output"),more=$(".f-more");
  if(state.target==null){
    state.target=from.url||from.company||""; state.title=from.role||"";
    state.applied=from.kind==="applied" || !!from.already;
  }
  target.value=state.target;role.value=state.title;location.value=state.location||"";
  applied.checked=state.applied;
  applied.onchange=()=>state.applied=applied.checked;
  function searches(company,title,city){
    more.replaceChildren();
    if(!company)return;
    const search=(term)=>"https://www.linkedin.com/search/results/people/?keywords="+encodeURIComponent([company,term,city].filter(Boolean).join(" "));
    more.append(make("small","Continue on LinkedIn"),
      sourceLink(search("talent acquisition"),"Recruiters ↗"),
      sourceLink(search(title+" manager"),"Managers ↗"),
      sourceLink(search(title),"Employees ↗"),
      sourceLink("https://www.google.com/search?q="+encodeURIComponent('"'+company+'" '+title+' careers "send your resume" '+city),"Hiring posts ↗"));
  }
  function reset(){
    state.target=target.value;state.title=role.value; state.location=location.value;
    state.result=null;state.filter="all";out.replaceChildren();status.textContent="";
    searches(/https?:/i.test(target.value)?"":target.value,role.value,location.value);
  }
  form.oninput=reset;
  function render(data){
    out.replaceChildren();
    const company=data.company, title=data.title||"", city=data.location||"";
    searches(company,title,city);
    for(const source of data.inboxes)source.kind="post";
    const all=[...data.people,...data.inboxes];
    const summary=make("div","","f-summary");
    const meta=make("div");
    meta.append(make("strong",[company,title,city].filter(Boolean).join(" · ")),
      make("small",all.length?"Check current employment and posting dates. A matching profile doesn’t confirm who owns the vacancy.":"No matching public contacts surfaced. Try a shorter company name, another role or the direct searches below."));
    summary.append(meta);
    if(data.website)summary.append(sourceLink(data.website,data.domain+" ↗"));
    out.append(summary);
    if(data.unreadable)out.append(make("small","The posting could not be read. These results use your company and role fields."));
    if(data.partial)out.append(make("small","Some searches returned no results. Coverage may be limited."));
    if(!title)out.append(make("small","Company-wide matches. Add a role to narrow the search or enter it in the composer."));
    if(!all.length)return;
    const switches=make("div","","f-tabs"),cards=make("div","","f-cards");
    out.append(switches,cards);
    for(const [k,label] of Object.entries({all:"All",...labels})){
      const count=all.filter(x=>k==="all"||x.kind===k).length;
      const b=make("button",label+" · "+count);
      b.setAttribute("aria-pressed",String((state.filter||"all")===k));
      b.onclick=()=>{state.filter=k;render(data);};
      switches.append(b);
    }
    const buckets=Object.keys(labels).map(k=>all.filter(x=>x.kind===k));
    const rows=[];
    while(buckets.some(items=>items.length))for(const group of buckets)if(group.length)rows.push(group.shift());
    for(const x of rows){
      if(state.filter && state.filter!=="all" && state.filter!==x.kind)continue;
      const post=x.kind==="post", mail=x.email||"";
      const usable=mail && (!x.mailResult || x.mailResult.status==="valid");
      const record={company,role:title,url:data.jobUrl||"",person:x.name||"",email:mail,
        linkedin:post?"":x.url,contactSource:x.url,audience:post?"recruiter":x.kind,
        domain:data.domain||"",mailResult:x.mailResult,channel:usable?"email":"dm"};
      const prev=check(record);
      const card=make("div","","f-card");
      const head=make("div","","f-head");
      head.append(make("span",post?x.source:colors[x.kind],"f-kind f-"+x.kind));
      head.append(sourceLink(x.url,post?"View source ↗":"LinkedIn ↗"));
      card.append(head,make("strong",post?mail:x.name),make("div",post?x.context:x.headline,"f-caption"));
      if(post){
        card.append(make("small",x.exact?"Address published in this job description. Check its intended use.":"Different or undated post. Verify the role and date first."));
      }else{
        card.append(make("small",x.why.join(" · ")),make("div",mail || "No published work email","f-mail"));
      }
      if(!prev){
        const tool=mailAction(()=>record,result=>{
          x.mailResult=result;
          if(result.status==="valid")x.email=result.email;
          if(out.isConnected && state.result===data)render(data);
        });
        card.append(tool.control);
      }
      const footer=make("div","","f-end");
      const action=make("button",prev==="blocked"?"Do not contact":prev?"In tracker":usable?"Draft email →":"Draft LinkedIn →","r-soft");
      action.disabled=!!prev || !!(post && x.mailResult && x.mailResult.status!=="valid");
      action.onclick=()=>{
        if(post && !x.exact && !confirm("This address comes from a separate hiring source. Have you checked that it is current and relevant?"))return;
        const already=applied.checked;
        compose({...record,already,kind:x.kind==="peer"?"referral":already?"applied":"cold"});
      };
      footer.append(action);
      if(usable && !prev){
        const copy=make("button","Copy email");
        copy.onclick=async()=>{
          try{await navigator.clipboard.writeText(mail);copy.textContent="Copied";}
          catch{status.textContent="Select the email address and copy it manually.";}
        };
        footer.append(copy);
      }
      card.append(footer);
      cards.append(card);
    }
    if(!cards.childElementCount)cards.append(make("small",state.filter==="post"?"No qualifying public recruiting addresses found. Use a LinkedIn message.":"No strong matches for this group. Try a direct search below."));
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const input=target.value.trim();
    if(!input || go.disabled)return;
    const link=/^https:\/\//i.test(input);
    if(/^(?:http:|www\.)/i.test(input)) {status.textContent="Use the full public HTTPS link.";return;}
    const payload={action:"people",title:role.value.trim(),location:location.value.trim()};
    if(link){
      payload.url=input;
      if(input===from.url && from.company)payload.company=from.company;
    }else payload.company=input;
    state.filter="all";state.result=null;
    out.replaceChildren();more.replaceChildren();
    for(const el of form.elements)el.disabled=true;
    status.textContent=link?"Reading the job and searching public profiles…":"Looking for recruiters, team leads and employees…";
    try{
      const res=await fetch("http://127.0.0.1:8768/lookup",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",referrerPolicy:"no-referrer",body:JSON.stringify(payload),signal:AbortSignal.timeout(85000)});
      const data=await res.json();
      if(!panel.isConnected)return;
      if(!Array.isArray(data.people)){
        status.textContent=data.error||"Restart the updated Folio Web Lookup helper.";
        searches(payload.company,payload.title,payload.location);
        return;
      }
      state.result=data;status.textContent="";
      for(const el of form.elements)el.disabled=false;
      render(data);
    }catch{
      status.textContent="Couldn’t reach search. Open Folio Web Lookup on your desktop and retry, or use the links below with a company name.";
      searches(payload.company,payload.title,payload.location);
    }finally{for(const el of form.elements)el.disabled=false;}
  };
  if(state.result)render(state.result);
  else reset();
}
