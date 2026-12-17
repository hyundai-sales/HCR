let kokoro=null;
let loading=null;
let TextSplitterStreamClass=null;
const activeStreams=new Map();
self.onmessage=async({data})=>{
  try{
    if(data.type==="load"){
      if(!loading){
        loading=(async()=>{
          self.postMessage({type:"progress",message:"Loading Kokoro Heart voice model…"});
          const{KokoroTTS,TextSplitterStream}=await import("https://cdn.jsdelivr.net/npm/kokoro-js/+esm");
          kokoro=await KokoroTTS.from_pretrained("onnx-community/Kokoro-82M-v1.0-ONNX",{dtype:"q8",device:"wasm"});
          TextSplitterStreamClass=TextSplitterStream;
        })();
      }
      await loading;self.postMessage({type:"loaded"});return;
    }
    if(data.type==="streamStart"){
      if(!kokoro||!TextSplitterStreamClass)throw new Error("Kokoro Heart has not finished loading.");
      const splitter=new TextSplitterStreamClass();
      const stream=kokoro.stream(splitter,{voice:"af_heart",speed:Number(data.speed)||1});
      const task=(async()=>{
        for await(const{audio}of stream){
          const samples=audio.audio instanceof Float32Array?audio.audio:new Float32Array(audio.audio);
          const transferable=samples.slice().buffer;
          self.postMessage({type:"audio",requestId:data.requestId,samples:transferable,sampleRate:audio.sampling_rate||24000},[transferable]);
        }
        self.postMessage({type:"streamComplete",requestId:data.requestId});
      })();
      activeStreams.set(data.requestId,{splitter,task});return;
    }
    if(data.type==="streamText"){activeStreams.get(data.requestId)?.splitter.push(String(data.text||""));return;}
    if(data.type==="streamEnd"){
      const active=activeStreams.get(data.requestId);
      if(active){active.splitter.close();await active.task;activeStreams.delete(data.requestId);}
      return;
    }
    if(data.type==="generate"){
      if(!kokoro||!TextSplitterStreamClass)throw new Error("Kokoro Heart has not finished loading.");
      const splitter=new TextSplitterStreamClass();
      const stream=kokoro.stream(splitter,{voice:"af_heart",speed:Number(data.speed)||1});
      const task=(async()=>{
        for await(const{audio}of stream){
          const samples=audio.audio instanceof Float32Array?audio.audio:new Float32Array(audio.audio);
          const transferable=samples.slice().buffer;
          self.postMessage({type:"audio",requestId:data.requestId,samples:transferable,sampleRate:audio.sampling_rate||24000},[transferable]);
        }
        self.postMessage({type:"streamComplete",requestId:data.requestId});
      })();
      splitter.push(String(data.text||""));splitter.close();await task;
    }
  }catch(error){self.postMessage({type:"error",requestId:data?.requestId,message:error?.message||String(error)});}
};
