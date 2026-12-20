import React, { useEffect, useMemo, useRef, useState } from 'react';
import '../styles/Layout.css';
import '../styles/Calendar.css';
import GoogleIcon from '../components/GoogleIcon';
import WeekView, { type TimeRange } from '../components/Calendar/WeekView';
import EventEditor from '../components/Calendar/EventEditor';
import { useGoogleCalendar } from '../hooks/useGoogleCalendar';
import { addDays, startOfDay, type CalEvent, type EventDraft } from '../utils/googleCalendar';

/** Monday of the week that holds `ms`. */
const startOfWeek = (ms: number) => {
    const d = new Date(startOfDay(ms));
    return addDays(d.getTime(), -((d.getDay() + 6) % 7));
};

const useNarrow = () => {
    const query = '(max-width: 640px)';
    const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
    useEffect(() => {
        const mq = window.matchMedia(query);
        const on = () => setNarrow(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    return narrow;
};

const monthTitle = (days: number[]) => {
    const a = new Date(days[0]);
    const b = new Date(days[days.length - 1]);
    const month = (d: Date, withYear: boolean) =>
        d.toLocaleDateString('es', withYear ? { month: 'long', year: 'numeric' } : { month: 'short' });
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    if (a.getMonth() === b.getMonth()) return cap(month(a, true));
    if (a.getFullYear() === b.getFullYear()) return `${cap(month(a, false))} – ${month(b, false)} ${b.getFullYear()}`;
    return `${cap(month(a, false))} ${a.getFullYear()} – ${month(b, false)} ${b.getFullYear()}`;
};

const ago = (ms: number, now: number) => {
    const s = Math.round((now - ms) / 1000);
    if (s < 60) return 'ahora';
    return `hace ${Math.round(s / 60)} min`;
};

type Editing = { event: CalEvent | null; initial: TimeRange } | null;

/** Only what the form changed, so Google keeps the rest (e.g. rich descriptions). */
const diff = (ev: CalEvent, d: EventDraft): Partial<EventDraft> => {
    const p: Partial<EventDraft> = {};
    if (d.calendarId !== ev.calendarId) p.calendarId = d.calendarId;
    if (d.title !== (ev.title === '(Sin título)' ? '' : ev.title)) p.title = d.title;
    if (d.start !== ev.start || d.end !== ev.end || d.allDay !== ev.allDay) Object.assign(p, { start: d.start, end: d.end, allDay: d.allDay });
    if ((d.colorId ?? '') !== (ev.colorId ?? '')) p.colorId = d.colorId;
    if (d.recurrence !== undefined) p.recurrence = d.recurrence;
    if ((d.description ?? '') !== (ev.description ?? '')) p.description = d.description;
    return p;
};

const CalendarPage: React.FC = () => {
    const narrow = useNarrow();
    const dayCount = narrow ? 3 : 7;
    const [anchor, setAnchor] = useState(() => Date.now());
    const first = narrow ? startOfDay(anchor) : startOfWeek(anchor);
    const days = useMemo(() => Array.from({ length: dayCount }, (_, i) => addDays(first, i)), [first, dayCount]);
    const cal = useGoogleCalendar(days[0], addDays(days[days.length - 1], 1));
    const [editing, setEditing] = useState<Editing>(null);
    const [showCals, setShowCals] = useState(false);
    const calsRef = useRef<HTMLDivElement>(null);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(id);
    }, []);

    useEffect(() => {
        if (!showCals) return;
        const close = (e: MouseEvent) => !calsRef.current?.contains(e.target as Node) && setShowCals(false);
        document.addEventListener('mousedown', close);
        return () => document.removeEventListener('mousedown', close);
    }, [showCals]);

    const shift = (dir: number) => setAnchor(a => addDays(a, dir * dayCount));
    const isCurrent = days.includes(startOfDay(now));
    const canCreate = cal.connected && cal.calendars.some(c => c.writable);
    const busy = cal.status === 'loading' || cal.status === 'saving' || cal.status === 'connecting';

    if (!cal.account) {
        return (
            <div className="page-container calendar-page">
                <header className="page-header">
                    <div>
                        <h1 className="calendar-page-title">Calendario</h1>
                        <p>Tu semana de Google Calendar, aquí mismo.</p>
                    </div>
                </header>
                <div className="cal-connect glass-panel">
                    <div className="cal-connect-icon"><GoogleIcon name="calendar_month" size={40} /></div>
                    <h2>Conecta Google Calendar</h2>
                    <p>Ve tu semana como en Google y crea, mueve o borra eventos desde Planeao. Todo se sincroniza con tu Google Calendar en los dos sentidos.</p>
                    <button className="glass-button cal-primary" onClick={() => cal.connect(true)} disabled={busy}>
                        <GoogleIcon name={busy ? 'progress_activity' : 'link'} size={18} className={busy ? 'cal-spin' : ''} />
                        {busy ? 'Conectando…' : 'Conectar Google Calendar'}
                    </button>
                    {cal.error && <p className="cal-error">{cal.error}</p>}
                    <p className="cal-fine">Puede ser cualquier cuenta de Google. Los eventos van directo entre tu navegador y Google; no se guardan en ningún servidor.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="page-container calendar-page">
            <div className="cal-toolbar">
                <h1 className="calendar-page-title cal-title">{monthTitle(days)}</h1>
                <div className="cal-nav">
                    <button className="glass-button cal-small" onClick={() => setAnchor(Date.now())} disabled={isCurrent}>Hoy</button>
                    <button className="cal-icon-button" onClick={() => shift(-1)} title={narrow ? 'Días anteriores' : 'Semana anterior'}>
                        <GoogleIcon name="chevron_left" size={22} />
                    </button>
                    <button className="cal-icon-button" onClick={() => shift(1)} title={narrow ? 'Días siguientes' : 'Semana siguiente'}>
                        <GoogleIcon name="chevron_right" size={22} />
                    </button>
                </div>
                <span className="cal-spacer" />
                <div className="cal-actions">
                    <span className="cal-sync" title={cal.lastSync ? `Sincronizado ${ago(cal.lastSync, now)}` : undefined}>
                        <GoogleIcon
                            name={busy ? 'sync' : cal.status === 'error' ? 'sync_problem' : cal.connected ? 'cloud_done' : 'cloud_off'}
                            size={18}
                            className={busy ? 'cal-spin' : ''}
                        />
                        <span className="cal-sync-text">
                            {cal.status === 'saving' ? 'Guardando…' : busy ? 'Sincronizando…' : cal.lastSync ? `Sincronizado ${ago(cal.lastSync, now)}` : ''}
                        </span>
                    </span>
                    <button className="cal-icon-button" onClick={cal.refresh} disabled={!cal.connected || busy} title="Sincronizar ahora">
                        <GoogleIcon name="refresh" size={20} />
                    </button>
                    <div className="cal-popover-wrap" ref={calsRef}>
                        <button className={`cal-icon-button ${showCals ? 'active' : ''}`} onClick={() => setShowCals(s => !s)} title="Calendarios y cuenta">
                            <GoogleIcon name="tune" size={20} />
                        </button>
                        {showCals && (
                            <div className="cal-popover glass-modal-panel">
                                <div className="cal-popover-account">
                                    <GoogleIcon name="account_circle" size={18} />
                                    <span>{cal.account}</span>
                                </div>
                                <div className="cal-popover-title">Mis calendarios</div>
                                {cal.calendars.length === 0 && <p className="cal-muted">Sin calendarios todavía.</p>}
                                {cal.calendars.map(c => (
                                    <label key={c.id} className="cal-cal-row">
                                        <input type="checkbox" checked={!cal.hidden.includes(c.id)} onChange={() => cal.toggleCalendar(c.id)} style={{ accentColor: c.color }} />
                                        <span className="cal-dot" style={{ background: c.color }} />
                                        <span className="cal-cal-name">{c.name}</span>
                                        {!c.writable && <GoogleIcon name="lock" size={14} className="cal-muted" />}
                                    </label>
                                ))}
                                <div className="cal-popover-actions">
                                    <button className="glass-button cal-small" onClick={() => cal.connect(true)}>Cambiar cuenta</button>
                                    <button className="glass-button cal-small" onClick={() => { setShowCals(false); cal.disconnect(); }}>Desconectar</button>
                                </div>
                            </div>
                        )}
                    </div>
                    <button
                        className="glass-button cal-small cal-primary"
                        disabled={!canCreate}
                        onClick={() => {
                            const base = isCurrent ? Date.now() : days[0] + 9 * 3600000;
                            const start = Math.ceil(base / 1800000) * 1800000;
                            setEditing({ event: null, initial: { start, end: start + 3600000, allDay: false } });
                        }}
                    >
                        <GoogleIcon name="add" size={18} /> <span>Crear</span>
                    </button>
                </div>
            </div>

            {cal.expired && (
                <div className="cal-banner">
                    <GoogleIcon name="link_off" size={18} />
                    <span>El permiso de Google dura una hora. Reconecta para ver lo nuevo y guardar cambios.</span>
                    <button className="glass-button cal-small cal-primary" onClick={() => cal.connect()} disabled={busy}>Reconectar</button>
                </div>
            )}
            {cal.error && !cal.expired && (
                <div className="cal-banner cal-banner-error">
                    <GoogleIcon name="error" size={18} />
                    <span>{cal.error}</span>
                    <button className="glass-button cal-small" onClick={cal.refresh}>Reintentar</button>
                </div>
            )}

            <div className="cal-frame glass-panel">
                <WeekView
                    days={days}
                    events={cal.events}
                    canCreate={canCreate}
                    onCreate={initial => setEditing({ event: null, initial })}
                    onOpen={ev => setEditing({ event: ev, initial: ev })}
                    onChange={(ev, range) => cal.update(ev, { ...range, allDay: false })}
                />
            </div>

            {editing && (
                <EventEditor
                    key={editing.event ? `${editing.event.calendarId}:${editing.event.id}` : `new-${editing.initial.start}`}
                    event={editing.event}
                    initial={editing.initial}
                    calendars={cal.calendars}
                    loadRecurrence={cal.seriesRecurrence}
                    onClose={() => setEditing(null)}
                    onSave={draft => {
                        const ev = editing.event;
                        setEditing(null);
                        if (!ev) cal.create(draft);
                        else {
                            const patch = diff(ev, draft);
                            if (Object.keys(patch).length) cal.update(ev, patch);
                        }
                    }}
                    onDelete={editing.event ? () => {
                        const ev = editing.event!;
                        setEditing(null);
                        cal.remove(ev);
                    } : undefined}
                />
            )}
        </div>
    );
};

export default CalendarPage;
