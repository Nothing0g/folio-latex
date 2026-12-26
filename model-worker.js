// Isolated, on-device generation. No document text is sent to an inference API.
let generator;
self.onmessage=async({data:{system,user,choices,keep}})=>{
  try{
    if(!generator){
      const {pipeline,env}=await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js");
      env.allowLocalModels=false;
      env.backends.onnx.wasm.numThreads=1;
      generator=await pipeline("text-generation","HuggingFaceTB/SmolLM2-360M-Instruct",{
        revision:"a10cc1512eabd3dde888204e902eca88bddb4951",device:"wasm",dtype:"q8",
        progress_callback:p=>{
          if(p.status==="progress"&&p.file.endsWith(".onnx"))postMessage({progress:Math.round(p.progress)});
        }
      });
    }
    postMessage({progress:100});
    // Rank only valid single-digit choices in one forward pass.
    if(choices){
      if(choices>9)throw Error("Too many options");
      let answer;
      const ids=Array.from({length:choices},(_,i)=>generator.tokenizer.encode(String(i+1),{add_special_tokens:false})[0]);
      await generator([{role:"system",content:system},{role:"user",content:user.slice(0,4000)}],{
        max_new_tokens:1,do_sample:false,logits_processor:[(_,scores)=>{
          const ranked=ids.map((id,i)=>({num:i+1,score:scores.data[id]}));
          if(ranked.every(x=>Number.isFinite(x.score)))
            answer=ranked.sort((a,b)=>b.score-a.score).slice(0,keep).map(x=>x.num).join(",");
          return scores;
        }]
      });
      postMessage({answer});return;
    }
    const [out]=await generator([{role:"system",content:system},{role:"user",content:user.slice(0,4000)}],
      {max_new_tokens:75,do_sample:false,return_full_text:false});
    const r=out.generated_text;
    postMessage({answer:Array.isArray(r)?r.at(-1).content:r});
  }catch{postMessage({failed:true})}
};
