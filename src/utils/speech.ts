/**
 * Text-to-speech for the newsletters with a small Spanish voice model (Piper,
 * ONNX) that runs inside the browser, in a worker: free, private, and offline
 * once the model is downloaded. Spoken segment by segment so the reader can
 * highlight what is being said, jump around, and resume where it left off.
 */
import type { TtsRequest, TtsResponse } from '../workers/tts.worker';

export interface PiperVoice {
    id: string;
    name: string;
    detail: string;
    /** Download size of the model, in MB. */
    sizeMB: number;
}

export const PIPER_VOICES: PiperVoice[] = [
    { id: 'es_MX-ald-medium', name: 'Aldo', detail: 'Español latino · calidad media', sizeMB: 63 },
    { id: 'es_ES-davefx-medium', name: 'David', detail: 'Español de España · calidad media', sizeMB: 63 },
    { id: 'es_ES-carlfm-x_low', name: 'Carlos', detail: 'Español de España · la más ligera, suena más robótica', sizeMB: 28 },
];

export interface VoicePrefs {
    voiceId: string;
    rate: number;
}

export const DEFAULT_VOICE: VoicePrefs = { voiceId: PIPER_VOICES[0].id, rate: 1 };

export const RATES = [0.8, 1, 1.15, 1.25, 1.5, 1.75, 2];

/** A unit of speech: one sentence group, and the paragraph it belongs to. */
export interface Segment {
    text: string;
    paragraph: number;
}

/** Short segments: Chrome cuts long utterances, and they make seeking precise. */
export const toSegments = (paragraphs: string[], max = 280): Segment[] => {
    const out: Segment[] = [];
    paragraphs.forEach((p, paragraph) => {
        const sentences = p.match(/[^.!?…]+[.!?…]+["'”»)]*\s*|[^.!?…]+$/g) ?? [p];
        let current = '';
        for (const s of sentences) {
            if (current && current.length + s.length > max) {
                out.push({ text: current.trim(), paragraph });
                current = '';
            }
            current += s;
        }
        if (current.trim()) out.push({ text: current.trim(), paragraph });
    });
    return out;
};

export interface SpeakerEvents {
    onSegment: (index: number) => void;
    onEnd: () => void;
    onError: (message: string) => void;
    /** Waiting for the model to generate the current segment. */
    onLoading: (loading: boolean) => void;
    /** First use of a voice: model download progress (0–1), null when done. */
    onDownload: (progress: number | null) => void;
}

class Cancelled extends Error {}

let worker: Worker | null = null;
const pending = new Map<number, { resolve: (blob: Blob) => void; reject: (e: Error) => void }>();
const listeners = new Set<(msg: TtsResponse) => void>();
let nextId = 0;

/** One worker for the whole app, created on first use. */
const getWorker = () => {
    if (worker) return worker;
    worker = new Worker(new URL('../workers/tts.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<TtsResponse>) => {
        const msg = e.data;
        if (msg.type === 'audio') pending.get(msg.id)?.resolve(msg.blob);
        else if (msg.type === 'error') pending.get(msg.id)?.reject(new Error(msg.message));
        else if (msg.type === 'cancelled') pending.get(msg.id)?.reject(new Cancelled());
        if ('id' in msg) pending.delete(msg.id);
        listeners.forEach(l => l(msg));
    };
    worker.onerror = () => {
        pending.forEach(p => p.reject(new Error('El motor de voz no pudo iniciar.')));
        pending.clear();
        worker = null;
    };
    return worker;
};

const send = (req: TtsRequest) => getWorker().postMessage(req);

/** Voices already downloaded on this device. */
export const storedVoices = (): Promise<string[]> =>
    new Promise(resolve => {
        const listener = (msg: TtsResponse) => {
            if (msg.type !== 'stored') return;
            listeners.delete(listener);
            resolve(msg.voiceIds);
        };
        listeners.add(listener);
        send({ type: 'stored' });
    });

/**
 * Plays `segments` from `start`, generating each one with the local model a
 * couple of segments ahead so playback doesn't wait between sentences.
 */
export class Speaker {
    private run = 0;
    private audio: HTMLAudioElement | null = null;
    private cache = new Map<number, Promise<string>>();
    private cacheVoice = '';
    private segments: Segment[] = [];
    private prefs: VoicePrefs = DEFAULT_VOICE;
    private events: SpeakerEvents = { onSegment: () => {}, onEnd: () => {}, onError: () => {}, onLoading: () => {}, onDownload: () => {} };
    private listener = (msg: TtsResponse) => {
        if (msg.type === 'progress' && msg.total > 0) this.events.onDownload(msg.loaded / msg.total);
        else if (msg.type === 'ready') this.events.onDownload(null);
    };

    setEvents(events: SpeakerEvents) {
        this.events = events;
        listeners.add(this.listener);
    }

    load(segments: Segment[], voiceId: string) {
        this.stop();
        this.clearCache();
        this.segments = segments;
        // Warm the model up while the user reads, so play starts right away.
        send({ type: 'preload', voiceId });
    }

    play(start: number, prefs: VoicePrefs) {
        this.stop();
        if (prefs.voiceId !== this.cacheVoice) this.clearCache();
        this.prefs = prefs;
        this.cacheVoice = prefs.voiceId;
        this.playFrom(start, this.run);
    }

    /** Speed applies live: the audio is resampled, the voice keeps its pitch. */
    setRate(rate: number) {
        this.prefs = { ...this.prefs, rate };
        if (this.audio) this.audio.playbackRate = rate;
    }

    stop() {
        this.run++;
        // Drop segments queued for the previous run that haven't started yet.
        if (worker) send({ type: 'cancel', run: this.run });
        if (this.audio) {
            this.audio.pause();
            this.audio = null;
        }
        this.events.onLoading(false);
    }

    private clearCache() {
        this.cache.forEach(p => p.then(url => URL.revokeObjectURL(url)).catch(() => {}));
        this.cache.clear();
    }

    private synth(index: number): Promise<string> {
        const cached = this.cache.get(index);
        if (cached) return cached;
        const id = ++nextId;
        const request = new Promise<Blob>((resolve, reject) => {
            pending.set(id, { resolve, reject });
            send({ type: 'speak', id, run: this.run, voiceId: this.prefs.voiceId, text: this.segments[index].text });
        }).then(blob => URL.createObjectURL(blob));
        request.catch(() => this.cache.get(index) === request && this.cache.delete(index));
        this.cache.set(index, request);
        return request;
    }

    private async playFrom(index: number, run: number): Promise<void> {
        if (index >= this.segments.length) return this.events.onEnd();
        this.events.onSegment(index);
        this.events.onLoading(true);
        let url: string;
        try {
            url = await this.synth(index);
        } catch (e) {
            if (run !== this.run) return;
            if (e instanceof Cancelled) return this.playFrom(index, run); // stale cache entry: ask again
            this.events.onLoading(false);
            this.events.onError(`No se pudo generar la voz: ${e instanceof Error ? e.message : e}`);
            return;
        }
        if (run !== this.run) return;
        this.events.onLoading(false);
        for (let i = index + 1; i <= index + 2 && i < this.segments.length; i++) this.synth(i).catch(() => {});
        const audio = new Audio(url);
        audio.playbackRate = this.prefs.rate;
        this.audio = audio;
        audio.onended = () => run === this.run && this.playFrom(index + 1, run);
        audio.play().catch(e => run === this.run && this.events.onError(e instanceof Error ? e.message : 'No se pudo reproducir.'));
    }
}
