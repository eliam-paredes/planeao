import { useCallback, useEffect, useRef, useState } from 'react';
import { connectCalendar } from '../firebase';
import {
    CalendarAuthError, createEvent, EVENT_COLORS, deleteEvent, getRecurrence, listCalendars, listEvents, moveEvent, patchEvent,
    type CalEvent, type CalendarInfo, type EventDraft,
} from '../utils/googleCalendar';

/**
 * Two-way sync with Google Calendar for the visible range. Reads on open, every
 * minute while the page is visible and when the app comes back to the front;
 * every change made here goes to Google right away (shown first, then
 * confirmed or rolled back).
 *
 * Kept only on this device: the account, which calendars are hidden, and a
 * copy of the last events seen so the week shows up instantly and offline.
 * Google gives a browser app a ~1h token and no refresh token: after that it
 * needs one click to reconnect.
 */

const SETTINGS_KEY = 'planeao-calendar';
const TOKEN_KEY = 'planeao-calendar-token';
const CACHE_KEY = 'planeao-calendar-cache';
const POLL_MS = 60 * 1000;

interface Settings { account: string; hidden: string[] }
type Token = { accessToken: string; expiresAt: number };
interface Cache { calendars: CalendarInfo[]; ranges: Record<string, CalEvent[]> }

const readJson = <T,>(key: string, fallback: T): T => {
    try {
        return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback;
    } catch {
        return fallback;
    }
};

const readToken = (): Token | null => {
    const t = readJson<Token | null>(TOKEN_KEY, null);
    return t && t.expiresAt > Date.now() ? t : null;
};

const colorFor = (colorId: string | undefined, cal: CalendarInfo) =>
    EVENT_COLORS.find(c => c.id === colorId)?.color ?? cal.color;

const rangeKey =(from: number, to: number) => `${from}-${to}`;

const writeCache = (cache: Cache) => {
    // Only the latest few weeks: enough to open instantly, never grows.
    const keys = Object.keys(cache.ranges).slice(-6);
    const ranges = Object.fromEntries(keys.map(k => [k, cache.ranges[k]]));
    cache.ranges = ranges;
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
    } catch {
        // Storage full: the cache is optional.
    }
};

export type CalendarStatus = 'idle' | 'connecting' | 'loading' | 'saving' | 'error';

export const useGoogleCalendar = (from: number, to: number) => {
    const [settings, setSettings] = useState<Settings>(() => ({ account: '', hidden: [], ...readJson<Partial<Settings>>(SETTINGS_KEY, {}) }));
    useEffect(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)), [settings]);

    const [saved] = useState(() => readJson<Cache>(CACHE_KEY, { calendars: [], ranges: {} }));
    const cache = useRef<Cache>(saved);
    const [token, setToken] = useState<Token | null>(readToken);
    const [calendars, setCalendars] = useState<CalendarInfo[]>(saved.calendars);
    const [events, setEvents] = useState<CalEvent[]>(() => saved.ranges[rangeKey(from, to)] ?? []);
    const [status, setStatus] = useState<CalendarStatus>('idle');
    const [error, setError] = useState('');
    const [lastSync, setLastSync] = useState<number | null>(null);

    const range = useRef({ from, to });
    const loadSeq = useRef(0);
    const pending = useRef(0);

    const onAuthError = useCallback((e: unknown) => {
        if (e instanceof CalendarAuthError) {
            localStorage.removeItem(TOKEN_KEY);
            setToken(null);
        }
        setError(e instanceof Error ? e.message : 'No se pudo hablar con Google Calendar.');
        setStatus('error');
    }, []);

    const load = useCallback(async (t: Token, refreshCalendars = false) => {
        // Don't overwrite a change still on its way to Google.
        if (pending.current > 0) return;
        const seq = ++loadSeq.current;
        const { from: f, to: tt } = range.current;
        setStatus(s => (s === 'connecting' ? s : 'loading'));
        try {
            let cals = cache.current.calendars;
            if (refreshCalendars || cals.length === 0) {
                cals = await listCalendars(t.accessToken);
                cache.current.calendars = cals;
                setCalendars(cals);
            }
            const evs = await listEvents(t.accessToken, cals, f, tt);
            if (seq !== loadSeq.current || pending.current > 0) return;
            const key = rangeKey(f, tt);
            delete cache.current.ranges[key];
            cache.current.ranges[key] = evs;
            writeCache(cache.current);
            setEvents(evs);
            setLastSync(Date.now());
            setError('');
            setStatus('idle');
        } catch (e) {
            if (seq === loadSeq.current) onAuthError(e);
        }
    }, [onAuthError]);

    // New range: show what's cached for it, then ask Google.
    useEffect(() => {
        range.current = { from, to };
        setEvents(cache.current.ranges[rangeKey(from, to)] ?? []);
        const t = readToken();
        if (t) load(t);
    }, [from, to, load]);

    // Keep in step with Google while the page is open.
    const lastCalRefresh = useRef(0);
    useEffect(() => {
        const tick = () => {
            if (document.visibilityState !== 'visible') return;
            const t = readToken();
            if (!t) {
                setToken(null);
                return;
            }
            const withCals = Date.now() - lastCalRefresh.current > 10 * 60 * 1000;
            if (withCals) lastCalRefresh.current = Date.now();
            load(t, withCals);
        };
        const id = setInterval(tick, POLL_MS);
        const onVisible = () => document.visibilityState === 'visible' && tick();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('focus', onVisible);
        return () => {
            clearInterval(id);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('focus', onVisible);
        };
    }, [load]);

    const connect = async (switchAccount = false) => {
        setStatus('connecting');
        setError('');
        try {
            const { email, ...t } = await connectCalendar(switchAccount ? undefined : settings.account || undefined);
            localStorage.setItem(TOKEN_KEY, JSON.stringify(t));
            if (email !== settings.account) {
                // Another account: nothing cached belongs to it.
                cache.current = { calendars: [], ranges: {} };
                writeCache(cache.current);
                setCalendars([]);
                setEvents([]);
                setSettings({ account: email, hidden: [] });
            }
            setToken(t);
            lastCalRefresh.current = Date.now();
            await load(t, true);
        } catch (e) {
            const code = (e as { code?: string })?.code;
            const cancelled = code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
            setError(cancelled ? '' : e instanceof Error ? e.message : 'No se pudo conectar Google Calendar.');
            setStatus(cancelled ? 'idle' : 'error');
        }
    };

    const disconnect = () => {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(CACHE_KEY);
        cache.current = { calendars: [], ranges: {} };
        setToken(null);
        setCalendars([]);
        setEvents([]);
        setSettings({ account: '', hidden: [] });
        setError('');
        setStatus('idle');
    };

    const refresh = () => {
        const t = readToken();
        if (t) {
            lastCalRefresh.current = Date.now();
            load(t, true);
        } else setToken(null);
    };

    const toggleCalendar = (id: string) =>
        setSettings(s => ({ ...s, hidden: s.hidden.includes(id) ? s.hidden.filter(h => h !== id) : [...s.hidden, id] }));

    /** Shows a change at once, sends it to Google, then re-reads (or rolls back). */
    const mutate = async (optimistic: (evs: CalEvent[]) => CalEvent[], send: (t: string) => Promise<unknown>) => {
        const t = readToken();
        if (!t) {
            setToken(null);
            setError('El permiso de Google Calendar expiró. Reconecta para guardar cambios.');
            return false;
        }
        const before = events;
        setEvents(optimistic);
        pending.current++;
        setStatus('saving');
        try {
            await send(t.accessToken);
            return true;
        } catch (e) {
            setEvents(before);
            onAuthError(e);
            return false;
        } finally {
            pending.current--;
            if (pending.current === 0) {
                const fresh = readToken();
                if (fresh) load(fresh);
            }
        }
    };

    const calendarOf = (id: string) => calendars.find(c => c.id === id) ?? { id, name: id, color: '#039be5', primary: false, writable: true };

    const create = (draft: EventDraft) => {
        const cal = calendarOf(draft.calendarId);
        const temp: CalEvent = {
            ...draft, id: `temp-${Date.now()}`, color: colorFor(draft.colorId, cal), recurring: false, editable: false,
            title: draft.title || '(Sin título)',
        };
        return mutate(evs => [...evs, temp], tok => createEvent(tok, draft, cal));
    };

    const update = (ev: CalEvent, patch: Partial<EventDraft>) => {
        const target = patch.calendarId ?? ev.calendarId;
        const cal = calendarOf(target);
        return mutate(
            evs => evs.map(e => (e.id === ev.id && e.calendarId === ev.calendarId
                ? { ...e, ...patch, calendarId: target, color: colorFor(patch.colorId ?? e.colorId, cal) }
                : e)),
            async tok => {
                const { calendarId, recurrence, ...rest } = patch;
                let calId = ev.calendarId;
                if (calendarId && calendarId !== ev.calendarId) {
                    await moveEvent(tok, ev.calendarId, ev.id, calendarId);
                    calId = calendarId;
                }
                if (Object.keys(rest).length) await patchEvent(tok, calId, ev.id, rest, cal);
                // The repetition belongs to the series, not to one occurrence.
                if (recurrence !== undefined) await patchEvent(tok, calId, ev.recurringEventId ?? ev.id, { recurrence }, cal);
            },
        );
    };

    /** The rules of the series `ev` belongs to; [] when it does not repeat. */
    const seriesRecurrence = async (ev: CalEvent): Promise<string[]> => {
        if (!ev.recurringEventId) return [];
        const t = readToken();
        if (!t) return [];
        try {
            return await getRecurrence(t.accessToken, ev.calendarId, ev.recurringEventId);
        } catch (e) {
            onAuthError(e);
            return [];
        }
    };

    const remove = (ev: CalEvent) =>
        mutate(evs => evs.filter(e => !(e.id === ev.id && e.calendarId === ev.calendarId)), tok => deleteEvent(tok, ev.calendarId, ev.id));

    const visible = events.filter(e => !settings.hidden.includes(e.calendarId));

    return {
        account: settings.account,
        hidden: settings.hidden,
        connected: !!token,
        /** Connected before on this device; the 1h permission ran out. */
        expired: !token && !!settings.account,
        calendars,
        events: visible,
        status,
        error,
        lastSync,
        connect,
        disconnect,
        refresh,
        toggleCalendar,
        create,
        update,
        remove,
        seriesRecurrence,
    };
};

export type GoogleCalendarApi = ReturnType<typeof useGoogleCalendar>;
