/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { connectNewsletterGmail } from '../firebase';
import { GmailAuthError } from '../utils/gmail';
import {
    fetchNewsletterContent, fetchNewsletters, listLabels,
    type GmailLabel, type NewsletterContent, type NewsletterMeta,
} from '../utils/newsletters';
import { DEFAULT_VOICE, PIPER_VOICES, Speaker, toSegments, type Segment, type VoicePrefs } from '../utils/speech';
import { loadFromLocal, saveToLocal, STORAGE_KEYS } from './LocalSave';

/**
 * Newsletters section: a Gmail account (any, not necessarily the Planeao one),
 * the labels that hold newsletters, and a player that reads them aloud.
 *
 * Synced with the rest of the app: account email, chosen labels, what was
 * listened to and voice preferences. Emails and the Gmail token stay on this
 * device; the token lasts ~1h and Google needs a click to renew it.
 */

export interface NewslettersSettings {
    account: string;
    labels: GmailLabel[];
    /** Newsletters listened to the end (latest 300). */
    done: string[];
    voice: VoicePrefs;
}

const DEFAULT_SETTINGS: NewslettersSettings = { account: '', labels: [], done: [], voice: DEFAULT_VOICE };

const TOKEN_KEY = 'planeao-newsletters-token';
const POSITIONS_KEY = 'planeao-newsletters-positions';
const REFRESH_AFTER_MS = 10 * 60 * 1000;

type Token = { accessToken: string; expiresAt: number };

const readToken = (): Token | null => {
    try {
        const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null;
        return t && t.expiresAt > Date.now() ? t : null;
    } catch {
        return null;
    }
};

/** Where each newsletter was left, on this device. */
const readPositions = (): Record<string, number> => {
    try {
        return JSON.parse(localStorage.getItem(POSITIONS_KEY) ?? '{}');
    } catch {
        return {};
    }
};

const savePosition = (id: string, index: number) => {
    const all = readPositions();
    delete all[id];
    if (index > 0) all[id] = index;
    const trimmed = Object.fromEntries(Object.entries(all).slice(-100));
    localStorage.setItem(POSITIONS_KEY, JSON.stringify(trimmed));
};

export type NewsletterStatus = 'idle' | 'connecting' | 'loading' | 'error';

export interface PlayerState {
    current: NewsletterMeta | null;
    content: NewsletterContent | null;
    segments: Segment[];
    index: number;
    playing: boolean;
    /** Waiting for the email or for the model to generate the audio. */
    loading: boolean;
    /** First use of a voice: model download progress (0–1). */
    downloading: number | null;
    error: string;
    /** Keep going with the next unheard newsletter when one ends. */
    playAll: boolean;
}

interface NewslettersContextType {
    settings: NewslettersSettings;
    connected: boolean;
    /** Connected before on this device; the 1h permission ran out. */
    expired: boolean;
    status: NewsletterStatus;
    error: string;
    allLabels: GmailLabel[];
    items: NewsletterMeta[];
    perLabel: Record<string, number>;
    connect: (switchAccount?: boolean) => Promise<void>;
    disconnect: () => void;
    refresh: () => void;
    setLabels: (labels: GmailLabel[]) => void;
    setVoice: (patch: Partial<VoicePrefs>) => void;
    setDone: (id: string, done: boolean) => void;
    savedPosition: (id: string) => number;
    player: PlayerState;
    open: (item: NewsletterMeta, opts?: { play?: boolean; from?: number; playAll?: boolean }) => Promise<void>;
    toggle: () => void;
    seek: (index: number) => void;
    skip: (delta: number) => void;
    next: () => void;
    close: () => void;
}

const NewslettersContext = createContext<NewslettersContextType | undefined>(undefined);

const EMPTY_PLAYER: PlayerState = {
    current: null, content: null, segments: [], index: 0, playing: false, loading: false, downloading: null, error: '', playAll: false,
};

export const NewslettersProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [settings, setSettings] = useState<NewslettersSettings>(() => {
        const saved = loadFromLocal<Partial<NewslettersSettings>>(STORAGE_KEYS.NEWSLETTERS, DEFAULT_SETTINGS);
        const voice = { ...DEFAULT_VOICE, ...saved.voice };
        // Settings from older versions may name a device voice: use the default model then.
        const voiceId = PIPER_VOICES.some(v => v.id === voice.voiceId) ? voice.voiceId : DEFAULT_VOICE.voiceId;
        return { ...DEFAULT_SETTINGS, ...saved, voice: { voiceId, rate: voice.rate } };
    });
    useEffect(() => saveToLocal(STORAGE_KEYS.NEWSLETTERS, settings), [settings]);

    const [token, setToken] = useState<Token | null>(readToken);
    const [status, setStatus] = useState<NewsletterStatus>('idle');
    const [error, setError] = useState('');
    const [allLabels, setAllLabels] = useState<GmailLabel[]>([]);
    const [items, setItems] = useState<NewsletterMeta[]>([]);
    /** How many emails each chosen label has (latest ones read). */
    const [perLabel, setPerLabel] = useState<Record<string, number>>({});
    const [player, setPlayer] = useState<PlayerState>(EMPTY_PLAYER);
    const contentCache = useRef(new Map<string, NewsletterContent>());
    const lastRefresh = useRef(0);
    // Player bookkeeping: the open newsletter, and a counter that drops stale loads.
    const finished = useRef<() => void>(() => {});
    const openSeq = useRef(0);
    const currentId = useRef<string | null>(null);
    const [speaker] = useState(() => new Speaker());

    const latest = useRef({ settings, items, player });
    useEffect(() => {
        latest.current = { settings, items, player };
    });

    const authFailed = useCallback((e: unknown, fallback: string) => {
        if (e instanceof GmailAuthError) {
            localStorage.setItem(TOKEN_KEY, JSON.stringify({ accessToken: '', expiresAt: 0 }));
            setToken(null);
        }
        return e instanceof Error ? e.message : fallback;
    }, []);

    const loadSeq = useRef(0);
    const load = useCallback(async (t: Token) => {
        // Only the latest load may write: an older one (e.g. before the labels
        // changed) finishing late must not replace the list.
        const seq = ++loadSeq.current;
        setStatus('loading');
        setError('');
        try {
            const labels = await listLabels(t.accessToken);
            if (seq !== loadSeq.current) return;
            setAllLabels(labels);
            const saved = latest.current.settings.labels;
            const chosen = saved.filter(l => labels.some(x => x.id === l.id));
            const missing = saved.filter(l => !chosen.includes(l));
            const result = chosen.length
                ? await fetchNewsletters(t.accessToken, chosen.map(l => l.id))
                : { items: [], perLabel: {} };
            if (seq !== loadSeq.current) return;
            setItems(result.items);
            setPerLabel(result.perLabel);
            lastRefresh.current = Date.now();
            setStatus('idle');
            if (missing.length) {
                setError(`No encontré ${missing.length > 1 ? 'las etiquetas' : 'la etiqueta'} "${missing.map(l => l.name).join('", "')}" en este Gmail: elígelas de nuevo en Etiquetas.`);
            }
        } catch (e) {
            if (seq !== loadSeq.current) return;
            setError(authFailed(e, 'No se pudo leer Gmail.'));
            setStatus('error');
        }
    }, [authFailed]);

    const connect = async (switchAccount = false) => {
        setStatus('connecting');
        setError('');
        try {
            const { email, ...t } = await connectNewsletterGmail(switchAccount ? undefined : settings.account || undefined);
            localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
            setToken(t);
            if (email !== latest.current.settings.account) {
                // Labels belong to the account: start over with the new one.
                latest.current.settings = { ...latest.current.settings, account: email, labels: [] };
                setSettings(s => ({ ...s, account: email, labels: [] }));
                setItems([]);
            }
            await load(t);
        } catch (e) {
            const code = (e as { code?: string })?.code;
            const cancelled = code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
            setError(cancelled ? '' : e instanceof Error ? e.message : 'No se pudo conectar Gmail.');
            setStatus(cancelled ? 'idle' : 'error');
        }
    };

    const disconnect = () => {
        speaker.stop();
        openSeq.current++;
        currentId.current = null;
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setSettings(s => ({ ...s, account: '', labels: [] }));
        setItems([]);
        setAllLabels([]);
        setPlayer(EMPTY_PLAYER);
        contentCache.current.clear();
    };

    const refresh = () => {
        const t = readToken();
        setToken(t);
        if (t) load(t);
    };

    const setLabels = (labels: GmailLabel[]) => {
        latest.current.settings = { ...latest.current.settings, labels };
        setSettings(s => ({ ...s, labels }));
        refresh();
    };

    const setDone = (id: string, done: boolean) =>
        setSettings(s => ({
            ...s,
            done: done ? [...s.done.filter(x => x !== id), id].slice(-300) : s.done.filter(x => x !== id),
        }));

    // Load on open and when the app comes back after a while.
    useEffect(() => {
        const maybeLoad = () => {
            const t = readToken();
            setToken(t);
            if (!t) return;
            if (Date.now() - lastRefresh.current > REFRESH_AFTER_MS) load(t);
        };
        const id = setTimeout(maybeLoad, 0);
        const onVisible = () => document.visibilityState === 'visible' && maybeLoad();
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [load]);

    // ---- Player ----

    useEffect(() => {
        speaker.setEvents({
            onSegment: index => {
                setPlayer(p => ({ ...p, index, error: '' }));
                if (currentId.current) savePosition(currentId.current, index);
            },
            onEnd: () => finished.current(),
            onError: message => setPlayer(p => ({ ...p, playing: false, loading: false, error: message })),
            onLoading: loading => setPlayer(p => ({ ...p, loading })),
            onDownload: downloading => setPlayer(p => ({ ...p, downloading })),
        });
        return () => speaker.stop();
    }, [speaker]);

    const open = async (item: NewsletterMeta, opts: { play?: boolean; from?: number; playAll?: boolean } = {}) => {
        speaker.stop();
        const seq = ++openSeq.current;
        currentId.current = item.id;
        const playAll = opts.playAll ?? latest.current.player.playAll;
        let content = contentCache.current.get(item.id) ?? null;
        setPlayer({ ...EMPTY_PLAYER, current: item, content, loading: !content, playAll });
        if (!content) {
            const t = readToken();
            if (!t) {
                setToken(null);
                setPlayer(p => ({ ...p, loading: false, error: 'El permiso de Gmail expiró: reconecta para abrir el correo.' }));
                return;
            }
            try {
                content = await fetchNewsletterContent(t.accessToken, item.id);
                contentCache.current.set(item.id, content);
            } catch (e) {
                const message = authFailed(e, 'No se pudo abrir el correo.');
                if (seq === openSeq.current) setPlayer(p => ({ ...p, loading: false, error: message }));
                return;
            }
        }
        if (seq !== openSeq.current) return; // another newsletter was opened meanwhile
        const segments = toSegments([item.subject, ...content.paragraphs]);
        const from = Math.min(opts.from ?? readPositions()[item.id] ?? 0, Math.max(0, segments.length - 1));
        speaker.load(segments, latest.current.settings.voice.voiceId);
        setPlayer({ ...EMPTY_PLAYER, current: item, content, segments, index: from, playing: !!opts.play, playAll });
        if (opts.play) speaker.play(from, latest.current.settings.voice);
    };

    const onFinished = () => {
        const { player: p, items: list, settings: s } = latest.current;
        if (!p.current) return;
        const id = p.current.id;
        savePosition(id, 0);
        setDone(id, true);
        setPlayer(prev => ({ ...prev, playing: false, index: 0 }));
        if (!p.playAll) return;
        const at = list.findIndex(i => i.id === id);
        const nextItem = list.slice(at + 1).find(i => !s.done.includes(i.id));
        if (nextItem) open(nextItem, { play: true, from: 0, playAll: true });
    };
    useEffect(() => {
        finished.current = onFinished;
    });

    const toggle = () => {
        const p = latest.current.player;
        if (!p.current || !p.segments.length) return;
        if (p.playing) {
            speaker.stop();
            setPlayer(prev => ({ ...prev, playing: false }));
        } else {
            setPlayer(prev => ({ ...prev, playing: true, error: '' }));
            speaker.play(p.index, latest.current.settings.voice);
        }
    };

    const seek = (index: number) => {
        const p = latest.current.player;
        if (!p.segments.length) return;
        const i = Math.max(0, Math.min(index, p.segments.length - 1));
        setPlayer(prev => ({ ...prev, index: i, error: '' }));
        if (p.current) savePosition(p.current.id, i);
        if (p.playing) speaker.play(i, latest.current.settings.voice);
    };

    /** Jumps whole paragraphs, like ±15 s in a podcast app. */
    const skip = (delta: number) => {
        const { segments, index } = latest.current.player;
        if (!segments.length) return;
        const para = segments[index].paragraph;
        if (delta < 0) {
            const startOfThis = segments.findIndex(s => s.paragraph === para);
            const target = index > startOfThis ? para : para - 1;
            seek(Math.max(0, segments.findIndex(s => s.paragraph === target)));
        } else {
            const nextIdx = segments.findIndex(s => s.paragraph > para);
            seek(nextIdx === -1 ? segments.length - 1 : nextIdx);
        }
    };

    const next = () => {
        const { player: p, items: list, settings: s } = latest.current;
        if (!p.current) return;
        const at = list.findIndex(i => i.id === p.current!.id);
        const nextItem = list.slice(at + 1).find(i => !s.done.includes(i.id)) ?? list[at + 1];
        if (nextItem) open(nextItem, { play: p.playing });
    };

    const close = () => {
        speaker.stop();
        openSeq.current++;
        currentId.current = null;
        setPlayer(EMPTY_PLAYER);
    };

    const setVoice = (patch: Partial<VoicePrefs>) => {
        const voice = { ...latest.current.settings.voice, ...patch };
        latest.current.settings = { ...latest.current.settings, voice };
        setSettings(s => ({ ...s, voice }));
        const p = latest.current.player;
        if (!p.playing) return;
        if (Object.keys(patch).length === 1 && patch.rate !== undefined) speaker.setRate(patch.rate);
        else speaker.play(p.index, voice);
    };

    // Lock screen / headphone controls.
    useEffect(() => {
        if (!('mediaSession' in navigator)) return;
        const { current, playing } = player;
        navigator.mediaSession.metadata = current
            ? new MediaMetadata({ title: current.subject, artist: current.from, album: 'Planeao · Newsletters' })
            : null;
        navigator.mediaSession.playbackState = current ? (playing ? 'playing' : 'paused') : 'none';
    }, [player]);

    const handlers = useRef({ toggle, skip, next });
    useEffect(() => {
        handlers.current = { toggle, skip, next };
    });
    useEffect(() => {
        if (!('mediaSession' in navigator)) return;
        const set = (action: MediaSessionAction, fn: () => void) => {
            try {
                navigator.mediaSession.setActionHandler(action, fn);
            } catch {
                // Action not supported by this browser.
            }
        };
        set('play', () => handlers.current.toggle());
        set('pause', () => handlers.current.toggle());
        set('seekbackward', () => handlers.current.skip(-1));
        set('seekforward', () => handlers.current.skip(1));
        set('nexttrack', () => handlers.current.next());
    }, []);

    const hadToken = localStorage.getItem(TOKEN_KEY) !== null;

    return (
        <NewslettersContext.Provider
            value={{
                settings,
                connected: !!token,
                expired: !token && hadToken && !!settings.account,
                status,
                error,
                allLabels,
                items,
                perLabel,
                connect,
                disconnect,
                refresh,
                setLabels,
                setVoice,
                setDone,
                savedPosition: id => readPositions()[id] ?? 0,
                player,
                open,
                toggle,
                seek,
                skip,
                next,
                close,
            }}
        >
            {children}
        </NewslettersContext.Provider>
    );
};

export const useNewsletters = () => {
    const context = useContext(NewslettersContext);
    if (!context) throw new Error('useNewsletters must be used within a NewslettersProvider');
    return context;
};
