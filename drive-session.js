// Device-only record in the studio store. Never included in project snapshots.
export function sessionStore(store,key){
  const id=key+":google-grant-v1",aad=new TextEncoder().encode(id);
  return {
    async save(token,expiry,file,valid,session){
      const secret=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad},secret,
        new TextEncoder().encode(JSON.stringify({token,expiry,file,session})));
      if(valid())await store("readwrite",s=>s.put({secret,iv,cipher},id));
    },
    async load(){
      const r=await store("readonly",s=>s.get(id));
      if(!r)return null;
      const bytes=await crypto.subtle.decrypt({name:"AES-GCM",iv:r.iv,additionalData:aad},r.secret,r.cipher);
      return JSON.parse(new TextDecoder().decode(bytes));
    },
    clear:()=>store("readwrite",s=>s.delete(id)),
    backup:copies=>store("readwrite",s=>s.put(copies,key+":drive-conflict:"+crypto.randomUUID()))
  };
}
