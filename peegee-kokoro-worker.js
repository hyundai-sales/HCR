let tts=null;
let loading=null;
let loadingStage="starting";
const activeStreams=new Map();
const MODEL_GPU="https://huggingface.co/litert-community/Kokoro-82M/resolve/main/kokoro_int8_gpu_fp16.litertlm";
const MODEL_CPU="https://huggingface.co/litert-community/Kokoro-82M/resolve/main/kokoro_int8_fp16.litertlm";
async function loadTts(){
  if(loading)return loading;
  loading=(async()=>{
    loadingStage="loading MediaPipe runtime";
    self.postMessage({type:"progress",message:"Downloading/loading PeeGee’s voice model (about 295 MB on first use)…"});
    const{FilesetResolver,TextToSpeech}=await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@latest/audio_bundle.mjs");
    loadingStage="loading MediaPipe WebAssembly";
    const audio=await FilesetResolver.forAudioTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@latest/wasm");
    try{
      loadingStage="initializing Kokoro GPU model";
      self.postMessage({type:"progress",message:"Preparing Kokoro Heart GPU voice…"});
      tts=await TextToSpeech.createFromOptions(audio,{
        baseOptions:{modelAssetPath:MODEL_GPU,delegate:"GPU"},
        defaultVoiceId:"af_heart",
        speakingRate:1,
        targetBucket:64
      });
      self.postMessage({type:"runtime",engine:"MediaPipe",delegate:"GPU"});
    }catch(gpuError){
      console.warn("PeeGee MediaPipe GPU initialization failed; trying CPU model:",gpuError);
      loadingStage="initializing Kokoro CPU fallback";
      self.postMessage({type:"progress",message:"GPU initialization failed; preparing Kokoro Heart CPU fallback…"});
      try{
        tts=await TextToSpeech.createFromOptions(audio,{
          baseOptions:{modelAssetPath:MODEL_CPU,delegate:"CPU"},
          defaultVoiceId:"af_heart",
          speakingRate:1,
          targetBucket:64
        });
      }catch(cpuError){
        throw new Error("GPU initialization failed: "+(gpuError?.message||String(gpuError))+"; CPU fallback failed: "+(cpuError?.message||String(cpuError)));
      }
      self.postMessage({type:"runtime",engine:"MediaPipe",delegate:"CPU"});
    }
  })();
  try{await loading;}catch(error){loading=null;throw new Error("PeeGee voice "+loadingStage+": "+(error?.message||String(error)));}
}
async function startStream(requestId){
  if(!tts)throw new Error("MediaPipe Kokoro Heart has not finished loading.");
  const state={requestId,stream:null,ready:null,pushChain:Promise.resolve(),closed:false,task:null};
  activeStreams.set(requestId,state);
  state.ready=tts.openStream("",{voiceId:"af_heart"},false).then(stream=>{
    state.stream=stream;
    return state;
  });
  await state.ready;
  return state;
}
function startAudioReader(state){
  if(state.task)return state.task;
  state.task=(async()=>{
    try{
      for await(const chunk of state.stream){
        const samples=chunk.samples instanceof Float32Array?chunk.samples:new Float32Array(chunk.samples);
        const transferable=samples.slice().buffer;
        self.postMessage({type:"audio",requestId:state.requestId,samples:transferable,sampleRate:chunk.sampleRateHz||24000},[transferable]);
      }
      self.postMessage({type:"streamComplete",requestId:state.requestId});
    }catch(error){
      self.postMessage({type:"error",requestId:state.requestId,message:error?.message||String(error)});
    }finally{
      activeStreams.delete(state.requestId);
    }
  })();
  return state.task;
}
function pushText(state,text){
  state.pushChain=state.pushChain.then(async()=>{
    await state.ready;
    if(state.closed)throw new Error("PeeGee speech stream is already finished.");
    await state.stream.pushText(String(text||""));
    startAudioReader(state);
  });
  return state.pushChain;
}
self.onmessage=async({data})=>{
  try{
    if(data.type==="load"){
      await loadTts();
      self.postMessage({type:"loaded"});
      return;
    }
    if(data.type==="streamStart"){
      await startStream(data.requestId);
      return;
    }
    if(data.type==="streamText"){
      const state=activeStreams.get(data.requestId);
      if(state&&!state.closed)await pushText(state,data.text);
      return;
    }
    if(data.type==="streamEnd"){
      const state=activeStreams.get(data.requestId);
      if(state&&!state.closed){
        state.closed=true;
        await state.ready;
        await state.pushChain;
        await state.stream.finishInput();
        if(state.task)await state.task;
        else{
          state.task=(async()=>{
            try{
              for await(const chunk of state.stream){
                const samples=chunk.samples instanceof Float32Array?chunk.samples:new Float32Array(chunk.samples);
                const transferable=samples.slice().buffer;
                self.postMessage({type:"audio",requestId:state.requestId,samples:transferable,sampleRate:chunk.sampleRateHz||24000},[transferable]);
              }
              self.postMessage({type:"streamComplete",requestId:state.requestId});
            }catch(error){
              self.postMessage({type:"error",requestId:state.requestId,message:error?.message||String(error)});
            }finally{activeStreams.delete(state.requestId);}
          })();
          await state.task;
        }
      }
      return;
    }
    if(data.type==="generate"){
      const state=await startStream(data.requestId);
      await pushText(state,data.text);
      state.closed=true;
      await state.stream.finishInput();
    }
  }catch(error){
    self.postMessage({type:"error",requestId:data?.requestId,message:error?.message||String(error)});
  }
};
