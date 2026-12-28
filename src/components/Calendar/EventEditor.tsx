import React, { useEffect, useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import { addDays, EVENT_COLORS, formatTime, toDateString, type CalEvent, type CalendarInfo, type EventDraft } from '../../utils/googleCalendar';
import { DAYS, describeCustom, fromRecurrence, NO_REPEAT, repeatOptions, summarize, toRecurrence, WEEK, type Repeat, type RepeatEnd, type RepeatKind } from '../../utils/recurrence';

interface Props {
    /** Existing event, or null for a new one. */
    event: CalEvent | null;
    /** Start values for a new event. */
    initial: { start: number; end: number; allDay: boolean };
    calendars: CalendarInfo[];
    onSave: (draft: EventDraft) => void;
    onDelete?: () => void;
    onClose: () => void;
    /** Reads the rules of the series an occurrence belongs to. */
    loadRecurrence?: (ev: CalEvent) => Promise<string[]>;
}

const toTimeString = (ms: number) => formatTime(ms);

const combine = (date: string, time: string) => {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = (time || '00:00').split(':').map(Number);
    return new Date(y, m - 1, d, hh, mm).getTime();
};

const ENDS: { value: RepeatEnd; label: string }[] = [
    { value: 'never', label: 'Nunca' },
    { value: 'until', label: 'El día' },
    { value: 'count', label: 'Tras' },
];

const longDate = (ms: number) =>
    new Date(ms).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });

const EventEditor: React.FC<Props> = ({ event, initial, calendars, onSave, onDelete, onClose, loadRecurrence }) => {
    const writable = calendars.filter(c => c.writable);
    const src = event ?? { ...initial, title: '', description: '', location: '', colorId: '', calendarId: (writable.find(c => c.primary) ?? writable[0])?.id ?? '' };
    const readOnly = !!event && !event.editable;

    const [title, setTitle] = useState(event ? (event.title === '(Sin título)' ? '' : event.title) : '');
    const [allDay, setAllDay] = useState(src.allDay);
    const [startDate, setStartDate] = useState(toDateString(src.start));
    const [startTime, setStartTime] = useState(toTimeString(src.start));
    // All-day ends are exclusive in Google; the form shows the last day.
    const [endDate, setEndDate] = useState(toDateString(src.allDay ? addDays(src.end, -1) : src.end));
    const [endTime, setEndTime] = useState(toTimeString(src.end));
    const [calendarId, setCalendarId] = useState(src.calendarId);
    const [colorId, setColorId] = useState(src.colorId ?? '');
    const [repeat, setRepeat] = useState<Repeat>(NO_REPEAT);
    // Only a repetition the user touched is sent, so a series is never rewritten by accident.
    const [repeatDirty, setRepeatDirty] = useState(false);
    const [repeatLoading, setRepeatLoading] = useState(!!event?.recurringEventId && !!loadRecurrence);
    const [description, setDescription] = useState(src.description ?? '');
    const [confirmDelete, setConfirmDelete] = useState(false);

    useEffect(() => {
        if (!event?.recurringEventId || !loadRecurrence) return;
        let alive = true;
        loadRecurrence(event).then(lines => {
            if (!alive) return;
            setRepeat(fromRecurrence(lines, event.start));
            setRepeatLoading(false);
        });
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const start = allDay ? combine(startDate, '00:00') : combine(startDate, startTime);
    const end = allDay ? addDays(combine(endDate, '00:00'), 1) : combine(endDate, endTime);
    const valid = !!startDate && !!endDate && end > start && !!calendarId;
    const cal = calendars.find(c => c.id === (event?.calendarId ?? calendarId));

    // Moving the start keeps the duration, like Google.
    const changeStart = (date: string, time: string) => {
        const duration = end - start;
        setStartDate(date);
        setStartTime(time);
        if (!date) return;
        const ns = allDay ? combine(date, '00:00') : combine(date, time);
        const ne = ns + Math.max(duration, allDay ? 86400000 : 0);
        setEndDate(toDateString(allDay ? addDays(ne, -1) : ne));
        if (!allDay) setEndTime(toTimeString(ne));
    };

    const save = (e: React.FormEvent) => {
        e.preventDefault();
        if (!valid || readOnly) return;
        onSave({
            calendarId, title: title.trim(), start, end, allDay, colorId, description,
            ...(repeatDirty ? { recurrence: toRecurrence(repeat, start, allDay) } : {}),
        });
    };

    const changeRepeat = (patch: Partial<Repeat>) => {
        setRepeat(r => {
            const next = { ...r, ...patch };
            if (next.end === 'until' && !next.until) next.until = toDateString(addDays(start, 30));
            // Start a day picker from the event's own weekday.
            if (next.kind === 'days' && !next.days.length) next.days = [DAYS[new Date(start).getDay()]];
            return next;
        });
        setRepeatDirty(true);
    };
    const options = repeatOptions(start);
    const repeating = !repeatLoading && repeat.kind !== 'none';

    if (readOnly && event) {
        return (
            <div className="cal-modal-backdrop" onMouseDown={onClose}>
                <div className="cal-modal glass-modal-panel" onMouseDown={e => e.stopPropagation()}>
                    <div className="cal-modal-head">
                        <span className="cal-dot" style={{ background: event.color }} />
                        <h3>{event.title}</h3>
                        <button className="cal-icon-button" onClick={onClose} title="Cerrar"><GoogleIcon name="close" size={20} /></button>
                    </div>
                    <p className="cal-detail">
                        {event.allDay ? longDate(event.start) : `${longDate(event.start)} · ${formatTime(event.start)} – ${formatTime(event.end)}`}
                    </p>
                    {event.location && <p className="cal-detail"><GoogleIcon name="location_on" size={16} /> {event.location}</p>}
                    {cal && <p className="cal-detail"><GoogleIcon name="calendar_today" size={16} /> {cal.name}</p>}
                    {event.description && <p className="cal-description">{event.description.replace(/<[^>]+>/g, ' ')}</p>}
                    <p className="cal-fine">Solo lectura: no tienes permiso para cambiar este evento.</p>
                    <div className="cal-modal-actions">
                        {event.htmlLink && (
                            <a className="glass-button cal-small" href={event.htmlLink} target="_blank" rel="noreferrer">
                                <GoogleIcon name="open_in_new" size={16} /> Abrir en Google
                            </a>
                        )}
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="cal-modal-backdrop" onMouseDown={onClose}>
            <form className="cal-modal glass-modal-panel" onMouseDown={e => e.stopPropagation()} onSubmit={save}>
                <div className="cal-modal-head">
                    <input
                        className="cal-title-input"
                        placeholder="Añade un título"
                        value={title}
                        onChange={e => setTitle(e.target.value)}
                        autoFocus
                    />
                    <button type="button" className="cal-icon-button" onClick={onClose} title="Cerrar"><GoogleIcon name="close" size={20} /></button>
                </div>

                {event?.recurring && (
                    <p className="cal-fine"><GoogleIcon name="repeat" size={14} /> Evento que se repite: los cambios solo aplican a esta vez; la repetición aplica a toda la serie.</p>
                )}

                <div className="cal-row">
                    <GoogleIcon name="schedule" size={18} />
                    <div className="cal-times">
                        <span className="cal-time-group">
                            <input type="date" className="glass-input" value={startDate} onChange={e => changeStart(e.target.value, startTime)} />
                            {!allDay && <input type="time" className="glass-input" value={startTime} step={300} onChange={e => changeStart(startDate, e.target.value)} />}
                        </span>
                        <span className="cal-time-group">
                            <span className="cal-muted">–</span>
                            {!allDay && <input type="time" className="glass-input" value={endTime} step={300} onChange={e => setEndTime(e.target.value)} />}
                            <input type="date" className="glass-input" value={endDate} min={startDate} onChange={e => setEndDate(e.target.value)} />
                        </span>
                    </div>
                </div>
                <label className="cal-check">
                    <input
                        type="checkbox"
                        checked={allDay}
                        onChange={e => {
                            setAllDay(e.target.checked);
                            if (!e.target.checked && endDate === startDate) {
                                setStartTime('09:00');
                                setEndTime('10:00');
                            }
                        }}
                    />
                    Todo el día
                </label>
                {!valid && startDate && endDate && <p className="cal-error">El final debe ser después del inicio.</p>}

                <div className="cal-row">
                    <GoogleIcon name="calendar_today" size={18} />
                    <select
                        className="glass-input"
                        value={calendarId}
                        onChange={e => setCalendarId(e.target.value)}
                        disabled={!!event?.recurring}
                        title={event?.recurring ? 'Un evento que se repite no se puede mover de calendario desde aquí' : 'Calendario'}
                    >
                        {writable.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                </div>

                <div className="cal-row">
                    <GoogleIcon name="palette" size={18} />
                    <div className="cal-colors">
                        <button
                            type="button"
                            className={`cal-swatch ${colorId === '' ? 'active' : ''}`}
                            style={{ background: calendars.find(c => c.id === calendarId)?.color }}
                            onClick={() => setColorId('')}
                            title="Color del calendario"
                        />
                        {EVENT_COLORS.map(c => (
                            <button
                                type="button"
                                key={c.id}
                                className={`cal-swatch ${colorId === c.id ? 'active' : ''}`}
                                style={{ background: c.color }}
                                onClick={() => setColorId(c.id)}
                                title={c.name}
                            />
                        ))}
                    </div>
                </div>

                <div className={`cal-row ${repeating ? 'cal-row-on' : ''}`}>
                    <GoogleIcon name="repeat" size={18} />
                    <select
                        className="glass-input"
                        value={repeat.kind}
                        disabled={repeatLoading}
                        onChange={e => changeRepeat({ kind: e.target.value as RepeatKind })}
                        title="Repetición"
                    >
                        {repeatLoading && <option value={repeat.kind}>Cargando…</option>}
                        {!repeatLoading && options.map(o => <option key={o.kind} value={o.kind}>{o.label}</option>)}
                        {!repeatLoading && repeat.kind === 'custom' && repeat.raw && (
                            <option value="custom">{describeCustom(repeat.raw)}</option>
                        )}
                    </select>
                </div>

                {repeating && repeat.kind !== 'custom' && (
                    <div className="cal-repeat-card">
                        {repeat.kind === 'days' && (
                            <div className="cal-repeat-field">
                                <span className="cal-repeat-label">Días</span>
                                <div className="cal-weekdays" role="group" aria-label="Días que se repite">
                                    {WEEK.map(w => {
                                        const on = repeat.days.includes(w.code);
                                        return (
                                            <button
                                                type="button"
                                                key={w.code}
                                                className={`cal-weekday ${on ? 'active' : ''}`}
                                                aria-pressed={on}
                                                title={w.name}
                                                // At least one day stays on.
                                                onClick={() => changeRepeat({ days: on ? (repeat.days.length > 1 ? repeat.days.filter(d => d !== w.code) : repeat.days) : [...repeat.days, w.code] })}
                                            >
                                                {w.short}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <div className="cal-repeat-field">
                            <span className="cal-repeat-label">Termina</span>
                            <div className="cal-repeat-ends">
                                <div className="cal-segmented" role="radiogroup" aria-label="Cuándo termina">
                                    {ENDS.map(o => (
                                        <button
                                            type="button"
                                            key={o.value}
                                            role="radio"
                                            aria-checked={repeat.end === o.value}
                                            className={repeat.end === o.value ? 'active' : ''}
                                            onClick={() => changeRepeat({ end: o.value })}
                                        >
                                            {o.label}
                                        </button>
                                    ))}
                                </div>
                                {repeat.end === 'until' && (
                                    <input
                                        type="date"
                                        className="glass-input"
                                        value={repeat.until}
                                        min={startDate}
                                        onChange={e => changeRepeat({ until: e.target.value })}
                                        aria-label="Último día"
                                    />
                                )}
                                {repeat.end === 'count' && (
                                    <span className="cal-count-wrap">
                                        <input
                                            type="number"
                                            className="glass-input cal-count"
                                            min={1}
                                            max={730}
                                            value={repeat.count}
                                            onChange={e => changeRepeat({ count: Math.max(1, Number(e.target.value) || 1) })}
                                            aria-label="Número de veces"
                                        />
                                        <span>veces</span>
                                    </span>
                                )}
                            </div>
                        </div>

                        <p className="cal-repeat-summary">
                            <GoogleIcon name="event_repeat" size={16} />
                            {summarize(repeat, start)}
                        </p>
                        {repeatDirty && event?.recurring && (
                            <p className="cal-fine">Este cambio se aplicará a toda la serie.</p>
                        )}
                    </div>
                )}
                {repeatDirty && event?.recurring && !(repeating && repeat.kind !== 'custom') && (
                    <p className="cal-fine cal-indent">Este cambio de repetición se aplicará a toda la serie.</p>
                )}
                <div className="cal-row">
                    <GoogleIcon name="notes" size={18} />
                    <textarea className="glass-input" placeholder="Descripción" rows={3} value={description} onChange={e => setDescription(e.target.value)} />
                </div>
                {event?.meetLink && (
                    <div className="cal-row">
                        <GoogleIcon name="videocam" size={18} />
                        <a href={event.meetLink} target="_blank" rel="noreferrer">Unirse con Google Meet</a>
                    </div>
                )}

                <div className="cal-modal-actions">
                    {onDelete && (
                        confirmDelete ? (
                            <>
                                <span className="cal-muted">¿Eliminar{event?.recurring ? ' esta vez' : ''}?</span>
                                <button type="button" className="glass-button cal-small cal-danger" onClick={onDelete}>Sí, eliminar</button>
                                <button type="button" className="glass-button cal-small" onClick={() => setConfirmDelete(false)}>No</button>
                            </>
                        ) : (
                            <button type="button" className="cal-icon-button" onClick={() => setConfirmDelete(true)} title="Eliminar">
                                <GoogleIcon name="delete" size={20} />
                            </button>
                        )
                    )}
                    {event?.htmlLink && !confirmDelete && (
                        <a className="cal-icon-button" href={event.htmlLink} target="_blank" rel="noreferrer" title="Abrir en Google Calendar">
                            <GoogleIcon name="open_in_new" size={20} />
                        </a>
                    )}
                    <span className="cal-spacer" />
                    <button type="submit" className="glass-button cal-small cal-primary" disabled={!valid}>Guardar</button>
                </div>
            </form>
        </div>
    );
};

export default EventEditor;
