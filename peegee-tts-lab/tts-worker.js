let kokoro = null;
let supertonic = null;
let activeEngine = null;

self.onmessage = async ({data}) => {
  try {
    if (data.type === 'load') {
      const started = performance.now();
      self.postMessage({type:'progress',message:'Loading model libraries…'});
      if (data.engine === 'kokoro') {
        supertonic = null;
        if (!kokoro) {
          const {KokoroTTS} = await import('https://cdn.jsdelivr.net/npm/kokoro-js/+esm');
          self.postMessage({type:'progress',message:'Downloading Kokoro voice model…'});
          kokoro = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-ONNX',{dtype:'q8'});
        }
      } else {
        kokoro = null;
        if (!supertonic) {
          const {pipeline} = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1');
          self.postMessage({type:'progress',message:'Downloading Supertonic voice model…'});
          supertonic = await pipeline('text-to-speech','onnx-community/Supertonic-TTS-ONNX',{dtype:'q8'});
        }
      }
      activeEngine = data.engine;
      self.postMessage({type:'loaded',engine:activeEngine,ms:performance.now()-started});
    }
    if (data.type === 'unload') {
      kokoro = null; supertonic = null; activeEngine = null;
    }
    if (data.type === 'generate') {
      const started = performance.now();
      let output;
      if (data.engine === 'kokoro' && kokoro) {
        output = await kokoro.generate(data.text,{voice:data.voice,speed:data.speed});
      } else if (data.engine === 'supertonic' && supertonic) {
        const speaker = 'https://huggingface.co/onnx-community/Supertonic-TTS-ONNX/resolve/main/voices/F1.bin';
        output = await supertonic(data.text,{speaker_embeddings:speaker,num_inference_steps:data.steps,speed:data.speed});
      } else {
        throw new Error('Load the selected model before generating speech.');
      }
      const samples = output.audio instanceof Float32Array ? output.audio : new Float32Array(output.audio);
      const sampleRate = output.sampling_rate || output.sample_rate || 24000;
      const wav = encodeWav(samples,sampleRate);
      self.postMessage({type:'audio',wav,ms:performance.now()-started,duration:samples.length/sampleRate},[wav]);
    }
  } catch (error) {
    self.postMessage({type:'error',message:error?.message || String(error)});
  }
};

function encodeWav(samples,sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const write = (offset,value) => { for(let i=0;i<value.length;i++) view.setUint8(offset+i,value.charCodeAt(i)); };
  write(0,'RIFF'); view.setUint32(4,36+samples.length*2,true); write(8,'WAVE');
  write(12,'fmt '); view.setUint32(16,16,true); view.setUint16(20,1,true);
  view.setUint16(22,1,true); view.setUint32(24,sampleRate,true);
  view.setUint32(28,sampleRate*2,true); view.setUint16(32,2,true);
  view.setUint16(34,16,true); write(36,'data'); view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++) {
    const sample = Math.max(-1,Math.min(1,samples[i]));
    view.setInt16(44+i*2,sample<0?sample*0x8000:sample*0x7fff,true);
  }
  return buffer;
}