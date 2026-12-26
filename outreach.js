import {parseProfile} from "./tailor.js?v=2";
import {kinds, channels, states, day, nextDue, due, emailOK, checkContact, evidence, message, mailFile, clean, contacts} from "./messages.js?v=2";
import {peoplePanel,sourceLink} from "./people.js?v=3";
import {mailAction,settingsLink,resultLabel,creditCounter} from "./workmail.js?v=2";

const by = (el,s)=>el.querySelector(s);
const make = (tag,text,cls="")=>{
  const e=document.createElement(tag);
  e.textContent=text; e.className=cls;
  return e;
};
const button=(label,fn,cls="")=>{
  const b=make("button",label,cls);
  b.onclick=fn;
  return b;
};
const dateLabel = d=>new Date(d+"T12:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"short",year:"numeric"});
const options=(el,choices)=>Object.entries(choices).forEach(([k,v])=>el.add(new Option(v,k)));
const read=(key,def=null)=>{
  try{return JSON.parse(localStorage.getItem(key))??def;}catch{return def;}
};
const recordKey=key=>key+":outreach:";
function records(key){
  try{return Object.keys(localStorage).filter(k=>k.startsWith(recordKey(key)))
    .map(k=>read(k)).filter(r=>r && Array.isArray(r.history) && r.status in states)
    .sort((a,b)=>Number(due(b))-Number(due(a)) || b.modified-a.modified);}
  catch{return [];}
}
export function badge(key){
  const n=records(key).filter(due).length;
  const el=document.getElementById("outreachDue");
  if(el){el.hidden=!n;el.textContent=n+" due";}
}
export function remember(key,uid,meta) {
  try{localStorage.setItem(key+":target:"+uid,JSON.stringify(meta));window.dispatchEvent(new Event("folio-workspace-change"));}catch{}
}
function extractID(url) {
  try {
    const u = new URL(url);
    return u.pathname.match(/\/jobs?\/(?:view\/)?(\d+)(?:\/|$)/i)?.[1] ||
      u.searchParams.get("gh_jid")?.match(/^\d+$/)?.[0] || "";
  }catch{return "";}
}
function newRecord(target={}){
  return {id:crypto.randomUUID(),kind:"cold",audience:"recruiter",company:"",role:"",email:"",
    person:"",ref:extractID(target.url),applied:"",already:false,personal:"",proof:"",url:"",
    channel:"email",edits:{},status:"draft",due:"",history:[],...target};
}
export function openOutreach({key,show,box,profileKey,project,pdf,download,icons}) {
  const current=project?.uid || "";
  const parts=project?.onePage && project.name.split(" — ");
  const target = current && (read(key+":target:"+current) || (parts?.length===2 ? {company:parts[0],role:parts[1]} : {}));
  let profile;
  try{profile=parseProfile(localStorage.getItem(profileKey));}catch{}
  show("Outreach");
  const root=make("div","","reach");
  root.innerHTML='<div class="r-bar"><div class="r-switch"><button data-compose>Compose</button><button data-people>Find people</button><button data-list>Tracker</button></div><small><i data-lucide="lock-keyhole"></i> Local · optional Google sync</small></div><div class="r-page"></div><div class="r-notice" role="status" aria-live="polite"></div>';
  box.append(root);
  const $=s=>by(root,s), page=$(".r-page");
  const note=(s="",error=false)=>{
    const n=$(".r-notice"); n.textContent=s; n.classList.toggle("bad",error);
  };
  function refreshTab(list){
    page.replaceChildren(); note();
    $("[data-compose]").setAttribute("aria-pressed",!list);
    $("[data-people]").setAttribute("aria-pressed","false");
    $("[data-list]").setAttribute("aria-pressed",list);
    $("[data-list]").textContent="Tracker · "+records(key).length;
    box.scrollTop=0;
  }
  function persist(r){
    const id=recordKey(key)+r.id;
    const latest=read(id);
    if((latest?.modified||0)!==(r.modified||0)){
      note("This draft changed in another tab. Reopen it from Tracker.",true);return false;
    }
    try {
      const value={...r,modified:Date.now()};
      localStorage.setItem(id,JSON.stringify(value));window.dispatchEvent(new Event("folio-workspace-change"));r.modified=value.modified;
      badge(key); $("[data-list]").textContent="Tracker · "+records(key).length;
      return true;
    }catch{note("Couldn’t save locally. Copy your draft or free browser storage.",true);return false;}
  }
  let active=null;
  const init=()=>newRecord({...target,uid:current});
  $("[data-compose]").onclick=()=>compose(active||init());
  $("[data-list]").onclick=()=>tracker();
  const searchState={};
  $("[data-people]").onclick=()=>{
    refreshTab(false);
    $("[data-compose]").setAttribute("aria-pressed","false");
    $("[data-people]").setAttribute("aria-pressed","true");
    const from=active||init();
    peoplePanel(page,searchState,from,person=>checkContact(records(key),person),person=>{
      const same=person.company.toLowerCase()===from.company.toLowerCase() &&
        person.role.toLowerCase()===from.role.toLowerCase() && (!from.ref || extractID(person.url)===from.ref);
      const previous=same?{uid:from.uid,proof:from.proof,jd:from.jd,applied:from.applied,ref:from.ref||extractID(person.url)}:{};
      compose(newRecord({...previous,...person}));
    });
  };
  function tracker(filter="all"){
    refreshTab(true);
    page.innerHTML='<div class="r-tools"><input type="search" aria-label="Search outreach" placeholder="Search contacts, companies or roles"><select aria-label="Filter outreach"></select><button data-export>Export CSV</button><button class="primary" data-new>+ New</button></div><div class="r-rows"></div><small>Follow up after 5 weekdays, then 7 more. Two reminders at most. Replies and closed conversations stop reminders. Dates are local.</small>';
    const rows=$(".r-rows"), search=$(".r-tools input"), select=$(".r-tools select");
    const all=records(key);
    if(profile){
      const bulk=make("details","");
      bulk.innerHTML='<summary>Import contacts from CSV</summary><div class="r-detail"><small>Use one row per contact. Include a company, role and a name or email. Purpose can be cold, applied, referral or advice. Recipient can be recruiter, lead or peer. Use YYYY-MM-DD for application dates. Imports create drafts only.</small><div class="r-actions"><button data-template>Download template</button><input type="file" accept=".csv" aria-label="Select contact CSV"><button data-import class="r-soft" disabled>Import drafts</button></div><small data-count></small></div>';
      $(".r-tools").after(bulk);
      const upload=by(bulk,"input"), commit=by(bulk,"[data-import]"), notice=by(bulk,"[data-count]");
      by(bulk,"[data-template]").onclick=()=>download("Folio-contacts.csv","Name,Email,Company,Role,Purpose,Recipient,Job ID,Applied,URL,Opening\r\n","text/csv");
      let pending=[];
      upload.onchange=async()=>{
        commit.disabled=true; pending=[];
        const file=upload.files[0];
        if(!file)return;
        try{
          if(file.size>1000000)throw Error("Choose a CSV under 1 MB.");
          const data=contacts(await file.text());
          let invalid=0, repeats=0;
          for(const x of data){
            if(!x){invalid++;continue;}
            const r=newRecord({...x,ref:x.ref||extractID(x.url)});
            if(checkContact([...all,...pending],r)){repeats++;continue;}
            pending.push(r);
          }
          notice.textContent=pending.length+" ready · "+repeats+" known or blocked · "+invalid+" incomplete or invalid. Check new drafts before using them.";
          commit.disabled=!pending.length;
        }catch(e){notice.textContent=e.message;}
      };
      commit.onclick=()=>{
        commit.disabled=true;
        let count=0;
        const latest=records(key);
        for(const r of pending){
          if(checkContact(latest,r))continue;
          const selected=evidence(profile,r);
          const draft=message(profile,r,selected);
          if(!persist({...r,proof:selected?.id||"",lastSubject:draft.subject,lastBody:draft.email})){
            notice.textContent=count+" saved before storage stopped. Reopen Tracker to review.";
            return;
          }
          count++;
        }
        tracker("draft");note(count+" drafts created. Nothing was sent.");
      };
    }
    options(select,{all:"All contacts",due:"Due now · "+all.filter(due).length,...states});
    select.value=filter;
    $("[data-new]").onclick=()=>compose(newRecord());
    $("[data-export]").disabled=!all.length;
    $("[data-export]").onclick=()=>{
      const cell=s=>'"'+String(s||"").replace(/^\s*[=+@-]/,x=>"'"+x).replaceAll('"','""')+'"';
      const data=[["Name","Email","Company","Role","Job ID","Purpose","Applied","Status","Last sent","Follow up","Channel","Subject","Message","LinkedIn","Source","Email check"]];
      for(const r of all){
        const sent=r.history.at(-1);
        data.push([r.person,r.email,r.company,r.role,r.ref,kinds[r.kind],r.applied,states[r.status],sent?.date,r.due,channels[r.channel],r.lastSubject,r.lastBody,r.linkedin,r.contactSource,r.mailResult?resultLabel(r.mailResult):""]);
      }
      download("Outreach-"+day()+".csv","\uFEFF"+data.map(a=>a.map(cell).join(",")).join("\r\n"),"text/csv;charset=utf-8");
    };
    function draw(){
      rows.replaceChildren();
      for (const r of all){
        if(select.value!=="all" && !(select.value==="due"?due(r):r.status===select.value))continue;
        if(![r.company,r.person,r.role,r.email,r.ref].join(" ").toLowerCase().includes(search.value.trim().toLowerCase()))continue;
        const line=make("div","","r-line");
        const info=button("",()=>compose(r),"r-contact");
        const who=r.person||r.email||r.company;
        info.append(make("span",who.slice(0,1).toUpperCase(),"r-avatar"));
        const text=make("span","");
        text.append(make("strong",[who,r.company===who?"":r.company].filter(Boolean).join(" · ")),make("small",r.role+" · "+kinds[r.kind]));
        info.append(text);
        const timing=make("div","","r-time");
        timing.append(make("small",r.history.length ? "Last sent "+dateLabel(r.history.at(-1).date) : "Unsent"));
        if(r.due) timing.append(make("span",(due(r)?"Due ":"Next ")+dateLabel(r.due),due(r)?"r-hot":""));
        else if(r.history.length>=3)timing.append(make("span","Sequence complete"));
        const status=make("select","");
        status.setAttribute("aria-label","Status for "+who);
        options(status,{...(r.history.length?{waiting:states.waiting}:{draft:states.draft}),replied:states.replied,interview:states.interview,closed:states.closed,blocked:states.blocked});
        status.value=r.status;
        status.onchange=()=>{
          const update={...r,status:status.value,due:status.value==="waiting"?nextDue(r.history.at(-1).date,r.history.length):""};
          if(persist(update)){active=null;tracker(select.value);}
          else status.value=r.status;
        };
        const go=button(r.status==="waiting" && r.due?"Follow up":"Open",()=>compose(r),"r-soft");
        line.append(info,timing,status,go);rows.append(line);
      }
      if(!rows.childElementCount){
        const empty=make("div","","r-empty");
        empty.append(make("strong",all.length?"No matching conversations":"Your outreach starts here"),
          make("p",all.length?"Try another filter or search.":"Save a draft or mark a message sent to track it here."));
        rows.append(empty);
      }
    }
    search.oninput=select.onchange=draw;
    draw();icons();
  }
  function compose(r) {
    refreshTab(false);
    active=r;
    if(!profile){
      page.innerHTML='<div class="r-empty"><strong>Connect your Folio profile</strong><p>Select your trusted Folio_Profile.json to match projects to each role. Google sync includes it when enabled.</p><input type="file" accept=".json" aria-label="Choose Folio profile"></div>';
      const picker=$("input");
      picker.onchange=async()=>{
        const file=picker.files[0]; if(!file)return;
        try{
          if(file.size>1500000)throw Error();
          const raw=await file.text(), parsed=parseProfile(raw);
          localStorage.setItem(profileKey,raw);window.dispatchEvent(new Event("folio-workspace-change"));profile=parsed;
          if(page.contains(picker))compose(r);
        }catch{note("Choose a valid Folio profile and allow site storage.",true);}
      };
      return;
    }
    page.innerHTML=[
      '<div class="r-grid"><div class="r-left">',
      '<div class="r-section"><strong>Contact & opportunity</strong><button data-new><i data-lucide="plus"></i>New</button></div>',
      '<div class="r-pair"><label>Purpose<select name="kind"></select></label><label>Recipient<select name="audience"></select></label></div>',
      '<div class="r-pair"><label>Name<input name="person" placeholder="Full name" maxlength="80"></label><label>Email<input type="email" name="email" maxlength="200" placeholder="Optional"></label></div>',
      '<div class="r-pair"><label>Company<input name="company" maxlength="95" placeholder="Company name"></label><label>Role<input name="role" maxlength="140" placeholder="Job title"></label></div>',
      '<div class="h-composer"></div>',
      '<label class="r-check"><input type="checkbox" name="already">I already applied</label>',
      '<div class="r-pair"><label>Applied on<input type="date" name="applied"></label><label>Job ID<input name="ref" maxlength="60" placeholder="Optional"></label></div>',
      '<details data-job><summary>Job link or description</summary><div class="r-detail">',
      '<div class="r-inline"><input name="url" type="url" maxlength="3000" placeholder="Public job URL" aria-label="Public job URL"><button data-lookup class="r-soft">Extract</button></div>',
      '<small>Extract sends only the link to Folio Web Lookup. Pasting text works offline.</small>',
      '<textarea aria-label="Job description" placeholder="Paste the JD to refine the match…" maxlength="25000"></textarea></div></details>',
      '<label>Personal opening<input name="personal" maxlength="300" placeholder="Optional · one detail you know about them"></label>',
      '<label>Project evidence<select name="proof"></select></label><div class="r-match"></div>',
      '<details data-past><summary>Sent history</summary><div class="r-history"></div></details>',
      '</div><div class="r-right">',
      '<div class="r-section"><strong data-step></strong><div class="r-switch" data-channels></div></div>',
      '<div class="r-letter"><div class="r-inline"><span>Subject</span><input aria-label="Email subject" maxlength="250"><button data-sub title="Copy subject" aria-label="Copy subject"><i data-lucide="copy"></i></button></div>',
      '<textarea aria-label="Message body" maxlength="6000"></textarea>',
      '<div class="r-section"><small data-count></small><button data-reset><i data-lucide="rotate-ccw"></i>Regenerate</button></div></div>',
      '<div class="r-attach"><label class="r-check"><input type="checkbox" data-pdf>Include current resume in EML</label><small></small></div>',
      '<div class="r-actions"><button class="primary" data-copy><i data-lucide="copy"></i>Copy message</button><button data-gmail>Gmail ↗</button><button data-mail>Mail app ↗</button><button data-eml><i data-lucide="download"></i>EML</button></div>',
      '<div class="r-warning" role="alert"></div><div class="r-bottom"><button data-save class="r-soft"><i data-lucide="bookmark"></i>Save draft</button><button data-sent><i data-lucide="check"></i>Mark sent</button><button data-delete title="Delete conversation" aria-label="Delete conversation"><i data-lucide="trash-2"></i></button></div>',
      '<small data-help></small></div></div>'
    ].join("");
    const left=$(".r-left"), fields=Array.from(left.querySelectorAll("[name]"));
    if(r.contactSource){
      const origin=make("div","","f-origin");
      origin.append(sourceLink(r.contactSource, r.linkedin?"LinkedIn profile ↗":"Public source ↗"),
        make("small",r.linkedin?"Confirm their current role before writing.":"Check the hiring post and date before using this address."));
      left.querySelector(".r-pair").after(origin);
    }
    const field=k=>by(left,'[name="'+k+'"]');
    const jd=$("[data-job] textarea"),subject=$(".r-letter input"),body=$(".r-letter textarea");
    const step=r.history.length;
    const locked=!["draft","waiting"].includes(r.status) || step>=3;
    const pdfBox=$("[data-pdf]");
    const readyPDF=current && current===r.uid && pdf && project?.onePage;
    $(".r-attach label").hidden=!readyPDF;
    $(".r-attach small").textContent=readyPDF ? project.name+" · Attach manually in Gmail or Mail." : "Attach your resume manually. Open a compiled tailored resume for EML with PDF.";
    options(field("kind"),kinds);
    options(field("audience"),{recruiter:"Recruiter",lead:"Hiring manager",peer:"Employee / alum"});
    options(field("proof"),{"":"Auto • best match",...Object.fromEntries(profile.projects.map(p=>[p.id,p.name]))});
    field("applied").max=day();
    for(const el of fields){
      if(el.type==="checkbox")el.checked=r[el.name];else el.value=r[el.name]||"";
      el.disabled=!!step||locked;
      el.oninput=()=>{
        if(["person","company","email"].includes(el.name)){
          if(el.name!=="email"){
            if(r.mailResult?.status==="valid")field("email").value=r.email="";
            r.linkedin=""; r.contactSource="";
            left.querySelector(".f-origin")?.remove();
            if(el.name==="company")r.domain="";
          }
          delete r.mailResult;
        }
        r[el.name]=el.type==="checkbox"?el.checked:clean(el.value);
        if(el.name==="kind" && ["referral","advice"].includes(r.kind))field("audience").value=r.audience="peer";
        if(el.name==="url")field("ref").value=r.ref=extractID(r.url);
        if(el.name==="role" && r.proof)field("proof").value=r.proof="";
        note();refresh();
      };
    }
    jd.disabled=$("[data-lookup]").disabled=!!step||locked;
    jd.value=r.jd||"";
    jd.oninput=()=>{r.jd=jd.value;field("proof").value=r.proof="";refresh();};
    $("[data-job]").open=!!r.url&&!r.role;
    $("[data-lookup]").onclick=async()=>{
      if(!/^https:\/\/[^\s]+$/i.test(r.url))return note("Enter a public HTTPS job link.",true);
      const url=r.url, btn=$("[data-lookup]");
      btn.disabled=true;note("Reading the public posting…");
      try{
        const res=await fetch("http://127.0.0.1:8768/lookup",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",referrerPolicy:"no-referrer",body:JSON.stringify({url}),signal:AbortSignal.timeout(65000)});
        const data=await res.json();
        if(!page.contains(btn) || r.url!==url)return;
        if(!data.text || !data.title)return note(data.error||"Paste the job description instead.",true);
        field("role").value=r.role=clean(data.title).slice(0,140);
        if(data.company && clean(data.company).toLowerCase()!==r.company.toLowerCase()){
          field("company").value=clean(data.company).slice(0,95);
          field("company").dispatchEvent(new Event("input"));
        }
        field("url").value=r.url=data.sources?.[0]?.url||r.url;
        field("ref").value=r.ref=extractID(r.url)||r.ref;
        jd.value=r.jd=data.text;
        field("proof").value=r.proof="";
        refresh();note("Job details loaded. Review the role and company.");
      }catch{if(page.contains(btn))note("Start Folio Web Lookup from your desktop, or paste the job description.",true);}
      finally{btn.disabled=false;}
    };
    $("[data-new]").onclick=()=>compose(newRecord());
    $("[data-past]").hidden=!step;
    for(const h of r.history){
      const entry=make("details","");
      entry.append(make("summary",dateLabel(h.date)+" · "+channels[h.channel]),make("p",[h.subject,h.body].filter(Boolean).join("\n\n")));
      $(".r-history").append(entry);
    }
    if(step && r.channel==="invite")r.channel="dm";
    const tabs={};
    for(const [k,v] of Object.entries(channels)){
      if(step && k==="invite")continue;
      tabs[k]=button(v,()=>{r.channel=k;refresh();note();});
      $("[data-channels]").append(tabs[k]);
    }
    let selected, conflict, valid;
    const hunter=mailAction(()=>({...r,blocked:checkContact(records(key),r)==="blocked"}),result=>{
      r.mailResult=result;
      if(result.status==="valid"){
        field("email").value=r.email=result.email;
        r.channel="email";
      }
      refresh();
    });
    const workmail=$(".h-composer");
    if(!step && !locked){
      workmail.append(hunter.control,settingsLink(),make("small","Hunter Free · Send name, employer and profile handle to find (1 credit), or email to verify (½ credit)."));
      workmail.append(creditCounter());
    }else if(r.mailResult)workmail.append(make("small",resultLabel(r.mailResult)));
    else workmail.hidden=true;
    const help=$("[data-help]");
    function counter(){
      $("[data-count]").textContent=r.channel==="invite" ? body.value.length+" / 200 characters" : (body.value.trim().match(/\S+/g)||[]).length+" words";
      const email=r.channel==="email";
      valid=!!(r.company && r.role && body.value.trim() && (!email || subject.value.trim()) && emailOK(r.email) &&
        !(email && r.email && r.mailResult && r.mailResult.status!=="valid") &&
        !(r.channel==="invite" && body.value.length>200) && !(r.applied>day() && !field("applied").parentNode.hidden));
      for(const name of ["copy","gmail","mail","eml","sent","sub"])$("[data-"+name+"]").disabled=!valid||locked||conflict==="blocked";
      $("[data-sent]").disabled ||= !(r.person||r.email);
      $("[data-save]").disabled=locked || !r.role || !r.company;
      $("[data-reset]").disabled=locked||(!r.edits[r.channel] && !(email && r.edits.subject));
      const warn = conflict==="blocked" ? "This contact is marked Do not contact." :
        !emailOK(r.email) ? "Check the recipient address. Enter one email only." :
        !field("applied").parentNode.hidden && r.applied>day() ? "Application dates can’t be in the future." :
        conflict==="duplicate" ? "Already contacted for this role. Check Tracker before sending again." :
        conflict==="known" ? "This contact is already in Tracker." :
        r.channel==="invite" && body.value.length>200 ? "Shorten the connection note to 200 characters." :
        r.edits[r.channel] || (email && r.edits.subject) ? "Manual edits are kept. Regenerate to use changed details." : "";
      $(".r-warning").textContent=warn;
    }
    function refresh(){
      hunter.refresh();
      const email=r.channel==="email";
      const applied=r.kind==="applied" || (r.kind==="referral" && r.already);
      field("already").parentNode.hidden=r.kind!=="referral";
      field("applied").parentNode.hidden=!applied;
      field("ref").parentNode.parentNode.hidden=!applied && r.kind!=="referral";
      field("personal").parentNode.hidden=!!step;
      for(const [k,b] of Object.entries(tabs))b.setAttribute("aria-pressed",r.channel===k);
      subject.parentNode.hidden=$(".r-attach").hidden=!email;
      for(const item of ["gmail","mail","eml"])$("[data-"+item+"]").hidden=!email;
      selected=evidence(profile,r,jd.value);
      conflict=checkContact(records(key),r);
      const ready=!!(r.role && r.company);
      $(".r-match").textContent=selected ? (r.proof?"Selected · ":"Matched · ")+selected.name+"  /  "+selected.skills.slice(0,3).join(", ") : "Choose a project or enter a role to match your profile.";
      $("[data-step]").textContent=locked ? (step>=3?"Sequence complete":states[r.status]) : step ? "Follow-up "+step+" of 2" : "First message";
      const draft=ready ? message(profile,r,selected,step) : {};
      body.placeholder="Enter a company and role to see your draft here.";
      subject.placeholder="Auto-generated subject";
      subject.readOnly=body.readOnly=!ready||locked;
      subject.value=locked?r.lastSubject||"":r.edits.subject??draft.subject??"";
      body.value=locked?r.lastBody||"":r.edits[r.channel]??draft[r.channel]??"";
      if(locked){$("[data-channels]").hidden=true;$(".r-attach").hidden=true;}
      $("[data-delete]").hidden=!r.modified;
      $("[data-save]").textContent=step?"Save follow-up":"Save draft";
      help.textContent=locked?"Reminders stopped. View previous messages under Sent history.":
        step?"Use Copy message to reply in the original thread. "+(r.due?"Suggested follow-up on "+dateLabel(r.due)+".":""):
        "Nothing sends automatically. After sending, mark it sent to schedule a follow-up. Enter a name or email to track it.";
      counter();
    }
    subject.oninput=()=>{r.edits.subject=subject.value;counter();};
    body.oninput=()=>{r.edits[r.channel]=body.value;counter();};
    $("[data-reset]").onclick=()=>{delete r.edits[r.channel];if(r.channel==="email")delete r.edits.subject;refresh();note();};
    async function copy(input){
      try{await navigator.clipboard.writeText(input.value);note(input===body?"Message copied.":"Subject copied.");}
      catch{input.focus();input.select();note("Text selected. Press Ctrl+C to copy.");}
    }
    $("[data-copy]").onclick=()=>copy(body);
    $("[data-sub]").onclick=()=>copy(subject);
    const enc=encodeURIComponent;
    $("[data-mail]").onclick=()=>{
      location.href="mailto:"+enc(r.email).replace("%40","@")+"?subject="+enc(subject.value)+"&body="+enc(body.value);
    };
    $("[data-gmail]").onclick=()=>{
      const q=new URLSearchParams({view:"cm",fs:"1",to:r.email,su:subject.value,body:body.value});
      window.open("https://mail.google.com/mail/?"+q,"_blank","noopener,noreferrer");
      note("Check the draft in Gmail. Add your resume there if needed.");
    };
    $("[data-eml]").onclick=()=>{
      const file=mailFile(r.email,subject.value,body.value,readyPDF&&pdfBox.checked?pdf:null);
      download((r.company+" - "+r.role).replace(/[^\w .-]/g,"_")+".eml",file,"message/rfc822");
      note(pdfBox.checked?"Email file saved with your resume.":"Email file saved without an attachment.");
    };
    function store(sent){
      if(!r.company || !r.role)return;
      const saved={...r,applied:field("applied").parentNode.hidden?"":r.applied,proof:selected?.id||"",lastBody:body.value,lastSubject:r.channel==="email"?subject.value:""};
      delete saved.jd;
      if(sent){
        const date=day();
        saved.history=[...r.history,{date,channel:r.channel,body:saved.lastBody,subject:saved.lastSubject}];
        saved.status="waiting";saved.edits={};
        saved.due=nextDue(date,saved.history.length);
      }
      if(!persist(saved))return;
      active=null;tracker();
      note(sent?(saved.due?"Marked sent. Follow up on "+dateLabel(saved.due)+".":"Marked sent. No further follow-ups scheduled."):"Draft saved in this browser.");
    }
    $("[data-save]").onclick=()=>store(false);
    $("[data-sent]").onclick=()=>{
      if(!valid||locked)return;
      if(checkContact(records(key),r)==="blocked"){refresh();return;}
      if(step && r.due>day() && !confirm("The suggested follow-up date is "+dateLabel(r.due)+". Record an earlier send today?"))return;
      store(true);
    };
    $("[data-delete]").onclick=()=>{
      if(!confirm("Delete this contact, saved messages and follow-up history from this workspace and any connected Google copy?"))return;
      localStorage.removeItem(recordKey(key)+r.id);window.dispatchEvent(new Event("folio-workspace-change"));active=null;badge(key);tracker();
    };
    refresh();icons();
  }
  compose(init());
}
