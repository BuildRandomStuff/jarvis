// Local speech recognition: OpenAI's open-source Whisper model running on-device
// through transformers.js (WebAssembly). Audio never leaves this computer.
// Bundled copy in the desktop app; on the website (where it isn't uploaded) load it from the CDN.
const { pipeline, env } = await import('./vendor/transformers.min.js')
  .catch(() => import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js'));

env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL = 'Xenova/whisper-base.en';
let asr = null, loading = null;

function load() {
  if (asr) return Promise.resolve(asr);
  if (!loading) {
    loading = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: p => postMessage({ type: 'progress', p: { status: p.status, file: p.file, loaded: p.loaded, total: p.total } })
    }).then(a => (asr = a)).catch(e => { loading = null; throw e; });
  }
  return loading;
}

self.onmessage = async e => {
  const { type, id, audio } = e.data;
  try {
    if (type === 'load') { await load(); postMessage({ type: 'ready' }); }
    else if (type === 'transcribe') {
      await load();
      const out = await asr(audio, { chunk_length_s: 30 });
      postMessage({ type: 'result', id, text: (out.text || '').trim() });
    }
  } catch (err) { postMessage({ type: 'error', id, error: String(err?.message || err) }); }
};
