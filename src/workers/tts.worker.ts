/// <reference lib="webworker" />
/**
 * Local text-to-speech with a Piper voice model (VITS, ONNX), off the main
 * thread: text → phonemes (eSpeak, WASM) → audio (ONNX Runtime, WASM).
 *
 * The runtime files ship with the app. The voice model is downloaded once from
 * Hugging Face and kept in the browser's private storage (OPFS), so after that
 * it works offline. Text never leaves the device.
 */
import * as ort from 'onnxruntime-web/wasm';
import ortWasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import ortMjs from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import createPiperPhonemize from '@diffusionstudio/piper-wasm/build/piper_phonemize.js';
import piperWasm from '@diffusionstudio/piper-wasm/build/piper_phonemize.wasm?url';
import piperData from '@diffusionstudio/piper-wasm/build/piper_phonemize.data?url';

export type TtsRequest =
    | { type: 'speak'; id: number; run: number; voiceId: string; text: string }
    /** Drops queued requests from runs before `run` (after a seek or stop). */
    | { type: 'cancel'; run: number }
    /** Loads the model ahead of time, only if it is already on this device. */
    | { type: 'preload'; voiceId: string }
    | { type: 'stored' };

export type TtsResponse =
    | { type: 'audio'; id: number; blob: Blob }
    | { type: 'error'; id: number; message: string }
    | { type: 'cancelled'; id: number }
    | { type: 'progress'; voiceId: string; loaded: number; total: number }
    | { type: 'ready'; voiceId: string }
    | { type: 'stored'; voiceIds: string[] };

const post = (msg: TtsResponse) => self.postMessage(msg);
const absolute = (url: string) => new URL(url, self.location.href).href;

const MODELS_BASE = 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main';
/** Spanish Piper voices offered in the app (see PIPER_VOICES in utils/speech). */
const MODEL_PATHS: Record<string, string> = {
    'es_MX-ald-medium': 'es/es_MX/ald/medium/es_MX-ald-medium.onnx',
    'es_ES-davefx-medium': 'es/es_ES/davefx/medium/es_ES-davefx-medium.onnx',
    'es_ES-carlfm-x_low': 'es/es_ES/carlfm/x_low/es_ES-carlfm-x_low.onnx',
};

// ---- Model storage (OPFS) ----

const modelsDir = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('piper', { create: true });

const readStored = async (name: string): Promise<Blob | null> => {
    try {
        return await (await (await modelsDir()).getFileHandle(name)).getFile();
    } catch {
        return null;
    }
};

const writeStored = async (name: string, blob: Blob) => {
    const handle = await (await modelsDir()).getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
};

const download = async (url: string, onProgress?: (loaded: number, total: number) => void): Promise<Blob> => {
    const res = await fetch(url);
    if (!res.ok || !res.body) throw new Error(`No se pudo descargar la voz (${res.status}).`);
    const total = Number(res.headers.get('Content-Length')) || 0;
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        onProgress?.(loaded, total);
    }
    return new Blob(chunks as BlobPart[]);
};

/** The file from OPFS, or downloaded and saved there the first time. */
const getFile = async (url: string, onProgress?: (loaded: number, total: number) => void) => {
    const name = url.split('/').at(-1)!;
    const cached = await readStored(name);
    if (cached && cached.size > 0) return cached;
    const blob = await download(url, onProgress);
    await writeStored(name, blob);
    return blob;
};

// ---- Phonemizer: one eSpeak instance reused for every sentence ----

interface PhonemizeModule {
    callMain: (args: string[]) => void;
}

let phonemizerOut: string[] = [];
let phonemizer: Promise<PhonemizeModule> | null = null;

const getPhonemizer = () =>
    (phonemizer ??= createPiperPhonemize({
        print: (line: string) => phonemizerOut.push(line),
        printErr: (line: string) => console.warn('[piper]', line),
        locateFile: (file: string) =>
            file.endsWith('.wasm') ? absolute(piperWasm) : file.endsWith('.data') ? absolute(piperData) : file,
    }).catch((e: unknown) => {
        phonemizer = null;
        throw e;
    }));

const phonemize = async (text: string, espeakVoice: string): Promise<number[]> => {
    const module = await getPhonemizer();
    phonemizerOut = [];
    // Output is printed synchronously during callMain.
    module.callMain(['-l', espeakVoice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
    const ids: number[] = [];
    for (const line of phonemizerOut) {
        try {
            ids.push(...(JSON.parse(line).phoneme_ids as number[]));
        } catch {
            // Not a result line.
        }
    }
    return ids;
};

// ---- Voice model ----

interface ModelConfig {
    audio: { sample_rate: number };
    espeak: { voice: string };
    inference: { noise_scale: number; length_scale: number; noise_w: number };
    speaker_id_map?: Record<string, number>;
}

ort.env.wasm.wasmPaths = { mjs: absolute(ortMjs), wasm: absolute(ortWasm) };
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

let model: { voiceId: string; config: ModelConfig; session: ort.InferenceSession } | null = null;

/** One model in memory at a time; switching voices loads the other one. */
const getModel = async (voiceId: string) => {
    if (model?.voiceId === voiceId) return model;
    const path = MODEL_PATHS[voiceId];
    if (!path) throw new Error(`Voz desconocida: ${voiceId}`);
    const [configBlob, modelBlob] = await Promise.all([
        getFile(`${MODELS_BASE}/${path}.json`),
        getFile(`${MODELS_BASE}/${path}`, (loaded, total) => post({ type: 'progress', voiceId, loaded, total })),
        getPhonemizer(),
    ]);
    const config = JSON.parse(await configBlob!.text()) as ModelConfig;
    await model?.session.release();
    model = null;
    const session = await ort.InferenceSession.create(new Uint8Array(await modelBlob!.arrayBuffer()), { executionProviders: ['wasm'] });
    model = { voiceId, config, session };
    post({ type: 'ready', voiceId });
    return model;
};

const toWav = (pcm: Float32Array, sampleRate: number): Blob => {
    const view = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const text = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + pcm.length * 2, true);
    text(8, 'WAVE');
    text(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, pcm.length * 2, true);
    pcm.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
    return new Blob([view.buffer], { type: 'audio/wav' });
};

const synthesize = async (voiceId: string, text: string): Promise<Blob> => {
    const { config, session } = await getModel(voiceId);
    const ids = await phonemize(text, config.espeak.voice);
    if (ids.length === 0) throw new Error('No hay texto para leer.');
    const feeds: Record<string, ort.Tensor> = {
        input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([
            config.inference.noise_scale, config.inference.length_scale, config.inference.noise_w,
        ]), [3]),
    };
    if (config.speaker_id_map && Object.keys(config.speaker_id_map).length) {
        feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
    }
    const { output } = await session.run(feeds);
    return toWav(output.data as Float32Array, config.audio.sample_rate);
};

// ---- Messages ----

// Requests run one by one, in order: the model uses the whole worker.
let queue = Promise.resolve();
let minRun = 0;

self.onmessage = (e: MessageEvent<TtsRequest>) => {
    const req = e.data;
    if (req.type === 'cancel') {
        minRun = Math.max(minRun, req.run);
        return;
    }
    if (req.type === 'preload') {
        const path = MODEL_PATHS[req.voiceId];
        queue = queue.then(async () => {
            if (path && model?.voiceId !== req.voiceId && (await readStored(path.split('/').at(-1)!))?.size) {
                await getModel(req.voiceId).catch(() => {});
            }
        });
        return;
    }
    if (req.type === 'stored') {
        Promise.all(Object.entries(MODEL_PATHS).map(async ([id, path]) => ((await readStored(path.split('/').at(-1)!))?.size ? id : null)))
            .then(ids => post({ type: 'stored', voiceIds: ids.filter((id): id is string => !!id) }));
        return;
    }
    queue = queue.then(async () => {
        if (req.run < minRun) return post({ type: 'cancelled', id: req.id });
        try {
            post({ type: 'audio', id: req.id, blob: await synthesize(req.voiceId, req.text) });
        } catch (err) {
            post({ type: 'error', id: req.id, message: err instanceof Error ? err.message : String(err) });
        }
    });
};
