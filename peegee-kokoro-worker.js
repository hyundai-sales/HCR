let kokoro=null;
let loading=null;

self.onmessage=async({data})=>{
  try{
    if(data.type==="load"){
      if(!loading){
        loading=(async()=>{
          self.postMessage({type:"progress",message:"Loading Kokoro Heart voice model…"});
          const{KokoroTTS}=await import("https://cdn.jsdelivr.net/npm/kokoro-js/+esm");
          kokoro=await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX",{dtype:"q8",device:"wasm"});
        })();
      }
      await loading;
      self.postMessage({type:"loaded"});
      return;
    }
    if(data.type==="generate"){
      if(!kokoro)throw new Error("Kokoro Heart has not finished loading.");
      const output=await kokoro.generate(String(data.text||""),{voice:"af_heart",speed:Number(data.speed)||1});
      const samples=output.audio instanceof Float32Array?output.audio:new Float32Array(output.audio);
      const transferable=samples.slice().buffer;
      self.postMessage({type:"audio",requestId:data.requestId,samples:transferable,sampleRate:output.sampling_rate||24000},[transferable]);
    }
  }catch(error){
    loading=null;
    self.postMessage({type:"error",requestId:data?.requestId,message:error?.message||String(error)});
  }
};
