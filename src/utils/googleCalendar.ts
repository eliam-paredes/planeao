/**
 * Minimal Google Calendar REST client. Runs entirely in the browser with the
 * user's own OAuth token: events go only between this device and Google.
 */

const API = 'https://www.googleapis.com/calendar/v3';

export class CalendarAuthError extends Error {}

export interface CalendarInfo {
    id: string;
    name: string;
    color: string;
    primary: boolean;
    /** The user can create and change events in it. */
    writable: boolean;
}

export interface CalEvent {
    id: string;
    calendarId: string;
    title: string;
    /** Epoch ms. For all-day events, local midnight; `end` is exclusive. */
    start: number;
    end: number;
    allDay: boolean;
    color: string;
    colorId?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    meetLink?: string;
    /** An occurrence of a repeating event: changes apply to this one only. */
    recurring: boolean;
    /** The repeating event this occurrence belongs to. */
    recurringEventId?: string;
    editable: boolean;
}

/** What the editor sends to create or change an event. */
export interface EventDraft {
    calendarId: string;
    title: string;
    start: number;
    end: number;
    allDay: boolean;
    /** '' = the calendar's color. */
    colorId?: string;
    description?: string;
    location?: string;
    /** RRULE lines; [] removes the repetition. */
    recurrence?: string[];
}

/** Google Calendar's event colors, as its current UI shows them. */
export const EVENT_COLORS: { id: string; name: string; color: string }[] = [
    { id: '1', name: 'Lavanda', color: '#7986cb' },
    { id: '2', name: 'Salvia', color: '#33b679' },
    { id: '3', name: 'Uva', color: '#8e24aa' },
    { id: '4', name: 'Flamenco', color: '#e67c73' },
    { id: '5', name: 'Plátano', color: '#f6bf26' },
    { id: '6', name: 'Mandarina', color: '#f4511e' },
    { id: '7', name: 'Pavo real', color: '#039be5' },
    { id: '8', name: 'Grafito', color: '#616161' },
    { id: '9', name: 'Arándano', color: '#3f51b5' },
    { id: '10', name: 'Albahaca', color: '#0b8043' },
    { id: '11', name: 'Tomate', color: '#d50000' },
];

/* Local-time date helpers (DST-safe day steps). */
/** Same local time of day, `n` days later. */
export const addDays = (ms: number, n: number) => {
    const d = new Date(ms);
    d.setDate(d.getDate() + n);
    return d.getTime();
};

export const startOfDay = (ms: number) => {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

export const formatTime = (ms: number) =>
    new Date(ms).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const calFetch = async <T,>(path: string, token: string, init: RequestInit = {}): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
        const res = await fetch(`${API}${path}`, {
            ...init,
            headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
        });
        if (res.status === 401) throw new CalendarAuthError('El permiso de Google Calendar expiró.');
        if (res.status === 204 || res.status === 410) return undefined as T; // deleted (or already gone)
        if (res.ok) return res.json() as Promise<T>;
        const detail = await res.text().catch(() => '');
        const rateLimited = res.status === 429 || (res.status === 403 && /quota|rate ?limit/i.test(detail));
        if (rateLimited && attempt < 3) {
            await sleep(1500 * 2 ** attempt);
            continue;
        }
        if (rateLimited) throw new Error('Google limitó las consultas a Calendar por un momento. Prueba de nuevo en un minuto.');
        if (res.status === 403 && /insufficient/i.test(detail)) throw new CalendarAuthError('Falta permiso para Google Calendar. Vuelve a conectar y acepta los permisos.');
        throw new Error(`Google Calendar respondió ${res.status}${/has not been used|disabled/.test(detail) ? ' (la Google Calendar API no está habilitada en el proyecto de Google Cloud)' : ''}`);
    }
};

interface ApiCalendar {
    id: string;
    summary?: string;
    summaryOverride?: string;
    backgroundColor?: string;
    primary?: boolean;
    accessRole?: string;
    hidden?: boolean;
}

export const listCalendars = async (token: string): Promise<CalendarInfo[]> => {
    const out: CalendarInfo[] = [];
    let pageToken = '';
    do {
        const page = await calFetch<{ items?: ApiCalendar[]; nextPageToken?: string }>(
            `/users/me/calendarList?maxResults=250${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`,
            token,
        );
        for (const c of page.items ?? []) {
            if (c.hidden) continue;
            out.push({
                id: c.id,
                name: c.summaryOverride || c.summary || c.id,
                color: c.backgroundColor || '#039be5',
                primary: !!c.primary,
                writable: c.accessRole === 'owner' || c.accessRole === 'writer',
            });
        }
        pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return out.sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.writable) - Number(a.writable) || a.name.localeCompare(b.name));
};

interface ApiTime { date?: string; dateTime?: string }

interface ApiEvent {
    id: string;
    status?: string;
    summary?: string;
    description?: string;
    location?: string;
    htmlLink?: string;
    hangoutLink?: string;
    colorId?: string;
    start?: ApiTime;
    end?: ApiTime;
    recurringEventId?: string;
    recurrence?: string[];
    locked?: boolean;
    eventType?: string;
}

/** 'YYYY-MM-DD' as local midnight. */
const parseDate = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
};

export const toDateString = (ms: number) => {
    const d = new Date(ms);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const toEvent = (e: ApiEvent, cal: CalendarInfo): CalEvent | null => {
    if (e.status === 'cancelled' || !e.start || !e.end) return null;
    const allDay = !!e.start.date;
    const start = allDay ? parseDate(e.start.date!) : Date.parse(e.start.dateTime!);
    const end = allDay ? parseDate(e.end.date!) : Date.parse(e.end.dateTime!);
    if (Number.isNaN(start) || Number.isNaN(end)) return null;
    return {
        id: e.id,
        calendarId: cal.id,
        title: e.summary || '(Sin título)',
        start,
        end: Math.max(end, start),
        allDay,
        colorId: e.colorId,
        color: EVENT_COLORS.find(c => c.id === e.colorId)?.color ?? cal.color,
        description: e.description,
        location: e.location,
        htmlLink: e.htmlLink,
        meetLink: e.hangoutLink,
        recurring: !!e.recurringEventId,
        recurringEventId: e.recurringEventId,
        editable: cal.writable && !e.locked && (!e.eventType || e.eventType === 'default' || e.eventType === 'focusTime' || e.eventType === 'outOfOffice'),
    };
};

/** Every event (repeating ones expanded) of `cals` between two instants. */
export const listEvents = async (token: string, cals: CalendarInfo[], timeMin: number, timeMax: number): Promise<CalEvent[]> => {
    const perCal = await Promise.all(cals.map(async cal => {
        const out: CalEvent[] = [];
        let pageToken = '';
        do {
            const q = new URLSearchParams({
                timeMin: new Date(timeMin).toISOString(),
                timeMax: new Date(timeMax).toISOString(),
                singleEvents: 'true',
                orderBy: 'startTime',
                maxResults: '2500',
            });
            if (pageToken) q.set('pageToken', pageToken);
            const page = await calFetch<{ items?: ApiEvent[]; nextPageToken?: string }>(
                `/calendars/${encodeURIComponent(cal.id)}/events?${q}`,
                token,
            );
            for (const e of page.items ?? []) {
                const ev = toEvent(e, cal);
                if (ev) out.push(ev);
            }
            pageToken = page.nextPageToken ?? '';
        } while (pageToken);
        return out;
    }));
    return perCal.flat();
};

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

const toApiBody = (d: Partial<EventDraft>) => {
    const body: Record<string, unknown> = {};
    if (d.title !== undefined) body.summary = d.title;
    if (d.description !== undefined) body.description = d.description;
    if (d.location !== undefined) body.location = d.location;
    if (d.recurrence !== undefined) body.recurrence = d.recurrence;
    // Google clears an event's own color with null.
    if (d.colorId !== undefined) body.colorId = d.colorId || null;
    if (d.start !== undefined && d.end !== undefined) {
        if (d.allDay) {
            body.start = { date: toDateString(d.start), dateTime: null };
            body.end = { date: toDateString(Math.max(d.end, d.start + 86400000)), dateTime: null };
        } else {
            body.start = { dateTime: new Date(d.start).toISOString(), timeZone: timeZone(), date: null };
            body.end = { dateTime: new Date(d.end).toISOString(), timeZone: timeZone(), date: null };
        }
    }
    return body;
};

const eventPath = (calendarId: string, eventId?: string) =>
    `/calendars/${encodeURIComponent(calendarId)}/events${eventId ? `/${encodeURIComponent(eventId)}` : ''}`;

export const createEvent = async (token: string, draft: EventDraft, cal: CalendarInfo): Promise<CalEvent | null> =>
    toEvent(await calFetch<ApiEvent>(eventPath(draft.calendarId), token, {
        method: 'POST',
        body: JSON.stringify(toApiBody({
            ...draft,
            description: draft.description || undefined,
            location: draft.location || undefined,
            colorId: draft.colorId || undefined,
            recurrence: draft.recurrence?.length ? draft.recurrence : undefined,
        })),
    }), cal);

export const patchEvent = async (token: string, calendarId: string, eventId: string, patch: Partial<EventDraft>, cal: CalendarInfo): Promise<CalEvent | null> =>
    toEvent(await calFetch<ApiEvent>(eventPath(calendarId, eventId), token, { method: 'PATCH', body: JSON.stringify(toApiBody(patch)) }), cal);

/** The repetition rules of a repeating event (its series, not an occurrence). */
export const getRecurrence = async (token: string, calendarId: string, eventId: string): Promise<string[]> =>
    (await calFetch<ApiEvent>(eventPath(calendarId, eventId), token))?.recurrence ?? [];

/** Moves an event to another calendar (not for occurrences of a repeating event). */
export const moveEvent = (token: string, calendarId: string, eventId: string, destination: string) =>
    calFetch<ApiEvent>(`${eventPath(calendarId, eventId)}/move?destination=${encodeURIComponent(destination)}`, token, { method: 'POST' });

export const deleteEvent = (token: string, calendarId: string, eventId: string) =>
    calFetch<void>(eventPath(calendarId, eventId), token, { method: 'DELETE' });
