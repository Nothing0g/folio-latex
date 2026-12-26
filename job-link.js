// Explicit URLs only. Never send applicant data or the JD to a proxy.
export async function jobLookup(payload,{desktop=false,reader=false}={}){
  const url=payload.url?new URL(payload.url):null;
  if(url&&(url.protocol!=="https:"||url.username||url.password||!url.hostname.includes(".")||
    /(?:^|\.)local$|^\d+\.\d+\.\d+\.\d+$|:/.test(url.hostname)))
    throw Error("Use the public HTTPS address of a single job.");
  let error;
  if(desktop)try{
    const res=await fetch("http://127.0.0.1:8768/lookup",{method:"POST",credentials:"omit",referrerPolicy:"no-referrer",
      headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),signal:AbortSignal.timeout(65000)});
    const data=await res.json();
    if(data.text&&Array.isArray(data.sources))return data;
    error=data.error;
  }catch{}
  if(!url)return {title:payload.title,company:payload.company,text:payload.title+"\n"+payload.company,sources:[],note:"Title and company only. No employer research."};
  url.hash="";
  for(const k of [...url.searchParams.keys()])if(/^(utm_|ref$|source$|trk$)/i.test(k))url.searchParams.delete(k);
  const result=(title,company,body,note)=>({title,company,text:title+"\n"+body.slice(0,23000),sources:[{url:url.href,title,stage:"Job posting"}],note});
  const oracle=url.pathname.match(/\/CandidateExperience\/(?:[\w-]+\/)?sites\/([\w-]+)\/job\/(\d+)\/?$/i);
  const strip=s=>s.replace(/<[^>]*>/g," ").replace(/&nbsp;/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
  const get=async path=>{
    const r=await fetch(path,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(18000)});
    if(!r.ok)throw Error("Posting unavailable.");
    return r;
  };
  if(oracle&&url.hostname.endsWith(".oraclecloud.com"))try{
    const r=await get(url.origin+"/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?onlyData=true&finder=ById;Id="+oracle[2]+",siteNumber="+oracle[1]);
    const j=(await r.json()).items[0];
    const body=strip([j.ExternalDescriptionStr,j.ExternalResponsibilitiesStr,j.ExternalQualificationsStr].join(" "));
    if(String(j.Id)===oracle[2]&&j.Title&&body.length>150)return result(j.Title,j.EmployerName||"",body,"Oracle Careers");
  }catch{}
  let endpoint;
  const green=url.pathname.match(/^\/([\w-]+)\/jobs\/(\d+)/);
  const lever=url.pathname.match(/^\/([\w-]+)\/([\da-f-]{36})/i);
  if(green&&/^(?:boards|job-boards)\.greenhouse\.io$/.test(url.hostname))
    endpoint="https://boards-api.greenhouse.io/v1/boards/"+green[1]+"/jobs/"+green[2];
  if(lever&&url.hostname==="jobs.lever.co")endpoint="https://api.lever.co/v0/postings/"+lever[1]+"/"+lever[2]+"?mode=json";
  if(endpoint)try{
    const r=await fetch(endpoint,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(15000)});
    const job=await r.json(),title=job.title||job.text;
    const body=[job.content,job.descriptionPlain,...(job.lists||[]).map(x=>x.content),job.additionalPlain].filter(Boolean).join(" ")
      .replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/<[^>]*>/g," ").replace(/&amp;/g,"&").replace(/&nbsp;/g," ").replace(/\s+/g," ");
    if(r.ok&&title&&body.length>150)return {title,company:job.company_name||"",text:title+"\n"+body.slice(0,23000),sources:[{url:url.href,title,stage:"Job posting"}],note:"Public job board"};
  }catch{}
  if(!endpoint&&!oracle)try{
    const html=await (await get(url.href)).text();
    for(const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)){
      try{
        const x=JSON.parse(m[1]);
        const jobs=[].concat(x["@graph"]||x).filter(v=>v["@type"]==="JobPosting");
        if(jobs.length!==1)continue;
        const j=jobs[0],body=strip(j.description);
        if(j.title&&body.length>150)return result(j.title,j.hiringOrganization?.name||"",body,"Employer website");
      }catch{}
    }
  }catch{}
  if(reader){
    if([...url.searchParams.keys()].some(k=>/token|session|signature|key|auth|email|password/i.test(k)))throw Error("Use a public posting without private access parameters.");
    try{
      const text=await (await get("https://r.jina.ai/"+url.href)).text();
      const title=text.match(/^Title:\s*(.+)$/mi)?.[1]?.trim().slice(0,150);
      const body=text.split("Markdown Content:").at(-1).trim();
      if(title&&body.length>300&&/requirements|responsibilities|qualifications|experience|skills|about the role/i.test(body)&&
        !/verify you are human|access denied|no longer available|position has been filled|search results|captcha/i.test(title+" "+body.slice(0,500)))
        return result(title,"",body,"Public page via Jina Reader");
    }catch{}
  }
  throw Error(reader?"Could not read a single public job. Paste the JD instead.":"Direct access failed. Enable the public reader for this link or paste the JD.");
}
