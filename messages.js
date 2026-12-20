// Pure browser-side message composition. Only saved profile evidence enters the pitch.
import { rank } from "./tailor.js?v=2";

export const kinds = {
  cold: "Cold introduction", applied: "After applying",
  referral: "Referral request", advice: "Networking & advice"
};
export const channels = { email: "Email", dm: "LinkedIn", invite: "Connect" };
export const states = {
  draft: "Draft", waiting: "Waiting", replied: "Replied",
  interview: "Interview", closed: "Closed", blocked: "Do not contact"
};
export const clean = s => String(s || "").replace(/\s+/g, " ").trim();
export function day(d = new Date()) {
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-");
}
export function nextDue(sent, count) {
  if (count < 1 || count > 2) return "";
  const d = new Date(sent+"T12:00:00");
  for (let i = count === 1 ? 5 : 7; i;) {
    d.setDate(d.getDate()+1);
    if (![0,6].includes(d.getDay())) i--;
  }
  return day(d);
}
export const due = r => r.status === "waiting" && !!r.due && r.due <= day();
export function emailOK(s) {
  return !s || /^[A-Z0-9._+'-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i.test(s);
}
// Read spreadsheet CSV including quoted commas, doubled quotes and multiline cells.
export function contacts(text) {
  const rows=[];
  let row=[], value="", quoted=false;
  for(let i=0;i<=text.length;i++){
    const c=text[i]??"\n";
    if(c==='"'){
      if(quoted && text[i+1]==='"'){value+='"';i++;}
      else quoted=!quoted;
    }else if(!quoted && (c==="," || c==="\n" || c==="\r")){
      row.push(clean(value)); value="";
      if(c!==","){
        if(row.some(Boolean))rows.push(row);
        row=[];
      }
    }else value+=c;
  }
  const headers=(rows.shift()||[]).map(s=>s.toLowerCase());
  if(quoted || !headers.includes("role") || !headers.includes("company"))throw Error("Use the template with Company and Role headers and properly quoted fields.");
  if(rows.length>200)throw Error("Import up to 200 contacts at a time.");
  return rows.map(cells=>{
    const get=key=>cells[headers.indexOf(key)]||"";
    const kind=get("purpose").toLowerCase()||"cold";
    const audience=get("recipient").toLowerCase()||(["referral","advice"].includes(kind)?"peer":"recruiter");
    const r={company:get("company"),role:get("role"),person:get("name"),email:get("email"),applied:get("applied"),
      url:get("url"),ref:get("job id"),personal:get("opening"),kind,audience,already:!!get("applied")};
    if(!r.company || !r.role || !(r.person||r.email) || !emailOK(r.email) ||
       !Object.hasOwn(kinds,kind) || !["peer","lead","recruiter"].includes(audience) ||
       r.url && !/^https:\/\/[^\s]+$/i.test(r.url) ||
       r.applied && (!/^\d{4}-\d\d-\d\d$/.test(r.applied) || r.applied>day() || day(new Date(r.applied+"T12:00:00"))!==r.applied || !["applied","referral"].includes(kind)) ||
       cells.length>headers.length || Object.values(r).some(x=>x.length>3000) ||
       r.company.length>95 || r.person.length>80 || r.role.length>140 || r.personal.length>300 || r.ref.length>60)return null;
    return r;
  });
}
export function checkContact(list, r) {
  const norm = s => clean(s).toLowerCase();
  const prior = list.filter(x => x.id !== r.id && (
    (r.linkedin && r.linkedin===x.linkedin) ||
    (r.email && norm(r.email) === norm(x.email)) ||
    (norm(r.person) && norm(r.company) && norm(x.person) === norm(r.person) && norm(x.company) === norm(r.company))
  ));
  if (prior.some(x => x.status === "blocked")) return "blocked";
  if (prior.some(x => x.history.length && norm(r.role) === norm(x.role) && norm(r.company) === norm(x.company))) return "duplicate";
  return prior.length ? "known" : "";
}
export function evidence(profile, r, jd = "") {
  const chosen = profile.projects.find(p=>p.id===r.proof);
  if (chosen) return chosen;
  if (r.role || jd) {
    const top = rank(profile, r.role+"\n"+jd)?.ranked[0]?.p;
    if (top) return top;
  }
  return null;
}
export function proofLink(project) {
  const link = (project?.case || "").match(/\\href\{(https:\/\/[^\s{}]+)\}/)?.[1] ||
    (project?.source || "").match(/\\href\{(https:\/\/[^\s{}]+)\}/)?.[1] || "";
  try {
    const u = new URL(link.replace(/\\([_%&#])/g, "$1"));
    return u.protocol === "https:" && !u.username && !u.password ? u.href : "";
  } catch { return ""; }
}
function story(project) {
  if (!project) return [];
  const sentences = clean(project.text).split(/(?<=[.!?])\s+(?=[A-Z])/);
  const firstPerson = s => (/^(I |We |My |The |In |[A-Za-z]+s )/.test(s) ? s :
    /^[A-Z][a-z]+(?:ed|t)\b|^(Led|Ran|Wrote|Set up|Drew|Found|Made|Read)\b/.test(s) ?
      "I "+s[0].toLowerCase()+s.slice(1) : s);
  return sentences.map(s => firstPerson(s).replace(/([^.!?])$/, "$1."));
}
function intro(profile) {
  const edu = profile.tracks[0]?.shortHead?.split("\\section*{EDUCATION}")[1];
  const match = edu?.match(/\\resumeSubheading\{([^{}]+)\}\{[^{}]*\}\{[^{}]*?,\s*([^{}]+)\}/);
  if (!match) return "I’m "+profile.name+".";
  const school = match[1].match(/\(([A-Z]{2,10})\)$/)?.[1] || match[1];
  return "I’m "+profile.name+", a "+match[2]+" student at "+school+".";
}
export function message(profile,r,project,step=0) {
  const name = clean(r.person).split(" ")[0];
  const hi = name ? "Hi "+name+"," : "Hello,";
  const company = clean(r.company), role = clean(r.role);
  const ref = clean(r.ref) ? " (job "+clean(r.ref)+")" : "";
  const title = role+ref;
  const roleAt = title+" at "+company;
  const applied = r.kind==="applied" || (r.kind==="referral" && r.already);
  const when = r.applied && applied ? " on "+new Date(r.applied+"T12:00:00").toLocaleDateString("en-GB",{day:"numeric",month:"long"}) : "";
  const to = r.audience;
  const [fact, detail, third] = story(project);
  const pitch = fact && fact.length<90 && detail && detail.length<=135 ? fact+" "+detail : fact;
  const other = pitch===fact?detail:third;
  const example = proofLink(project);
  const track = project && profile.tracks.find(t=>t.order.includes(project.id) && /mechanical design/i.test(t.name));
  const portfolio = track?.head.match(/Portfolio:\s*\\href\{(https:\/\/[^\s{}]+)\}/)?.[1];
  const link = example || portfolio;
  const subject = {
    cold: role+" opportunities at "+company,
    applied: "Application · "+title,
    referral: (applied ? "Advice on my application" : "Referral request")+" · "+roleAt,
    advice: "A question about "+role+" work at "+company
  }[r.kind];
  const ask = {
    cold: to==="peer" ? "Do you know which team I should contact about openings like this?" :
      to==="lead" ? "Would you be open to a short conversation about where I could contribute?" :
      "Are you considering early-career candidates for this kind of work?",
    applied: to==="peer" ? "Could you point me to the person handling this opening?" :
      to==="lead" ? "Would you be open to a brief conversation about the work your team needs help with?" :
      "Could you let me know whether the team is still reviewing applications for this role?",
    referral: applied ? "Does the team accept referrals after an application is in? If so, would you feel comfortable referring me after reviewing my work?" :
      "If my work looks relevant, would you feel comfortable referring me? I’m happy to share any other details you need.",
    advice: "What’s one skill you’d recommend practising before interviewing for a role like this?"
  }[r.kind];
  const lead = applied ? "I applied for the "+role+" role at "+company+ref+when+"." :
    r.kind==="cold" ? "I’m interested in "+role+" opportunities at "+company+"." :
    r.kind==="advice" ? "I’m exploring "+role+" positions at "+company+"." :
    "I’m planning to apply for the "+role+" role at "+company+ref+".";
  const closing = "Thanks,\n"+profile.name;
  const para = (...items)=>items.filter(Boolean).join("\n\n");
  const listing = r.kind==="referral" && r.url && /^https:\/\/[^\s]+$/i.test(r.url) ? "Opening — "+r.url : "";
  let body = para(hi,clean(r.personal),intro(profile)+" "+lead, pitch,
    link ? (example?"Project — ":"Portfolio — ")+link : "",ask,listing,closing);
  let dm = para(hi+" "+lead,clean(r.personal),fact,ask,listing || link);
  const invite = [
    hi+" "+(applied ? "I applied for "+roleAt+"." : "I’m interested in "+roleAt+".")+" I’d love to connect and learn about your team.",
    "Hello, I’m interested in "+company+" and would love to connect and learn about your team.",
    "Hello, I’d love to connect and learn about your work."
  ].find(s=>s.length<=200);
  if (step) {
    const follow = step===1 ? "I wanted to follow up on my note about "+roleAt+"." :
      "One last note about "+roleAt+".";
    const extra = step===1 && other && fact && r.history[0]?.body.includes(fact) && !r.history[0].body.includes(other) && other.length<200 ?
      (other.startsWith("I ") ? "In that project, "+other : other) : "";
    const question = step===2 ? "If the timing isn’t right, no reply is needed. Thanks for taking a look." :
      r.kind==="advice" ? "Even a short pointer on what to focus on would help." :
      r.kind==="referral" ? "If you’re unable to refer me, a pointer to the right contact would also help." :
      "Is there someone else I should reach out to about this?";
    body = para(hi,follow,extra,question,step===2 ? profile.name : closing);
    dm = para(hi+" "+follow,question);
  }
  return {subject:step ? "Following up · "+roleAt : subject, email:body, dm, invite};
}
const b64 = bytes => {
  let s = "";
  for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s);
};
export function mailFile(email,subject,body,pdf) {
  if (!emailOK(email)) throw Error("Check the email address.");
  const encode = s=>b64(new TextEncoder().encode(s));
  const title = (Array.from(clean(subject)).join("").match(/.{1,12}/gu)||[]).map(s=>"=?UTF-8?B?"+encode(s)+"?=").join("\r\n ");
  const fold = s=>s.match(/.{1,76}/g)?.join("\r\n")||"";
  const boundary = "folio-"+crypto.randomUUID();
  return ["X-Unsent: 1","To: "+email,"Subject: "+title,"MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="'+boundary+'"',"","--"+boundary,
    "Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64","",
    fold(encode(body.replace(/\r?\n/g,"\r\n"))),
    ...(pdf ? ["--"+boundary,'Content-Type: application/pdf; name="Resume.pdf"',
      'Content-Disposition: attachment; filename="Resume.pdf"', "Content-Transfer-Encoding: base64","",fold(b64(pdf))] : []),
    "--"+boundary+"--",""].join("\r\n");
}
