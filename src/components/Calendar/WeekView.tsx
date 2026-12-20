import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addDays, formatTime, startOfDay, type CalEvent } from '../../utils/googleCalendar';

/** Google Calendar–style week: all-day row on top, 24h time grid below. */

const HOUR_PX = 48;
const SNAP_MIN = 15;
const GUTTER_PX = 56;
const DAY_MS = 86400000;

export interface TimeRange { start: number; end: number; allDay: boolean }

interface Props {
    /** Local midnight of each day shown. */
    days: number[];
    events: CalEvent[];
    /** The user may create events (a writable calendar exists). */
    canCreate: boolean;
    onCreate: (range: TimeRange) => void;
    onOpen: (ev: CalEvent) => void;
    onChange: (ev: CalEvent, range: { start: number; end: number }) => void;
}

const dayName = (ms: number) =>
    new Date(ms).toLocaleDateString('es', { weekday: 'short' }).replace('.', '').toUpperCase();

const gmtLabel = () => {
    const off = -new Date().getTimezoneOffset();
    const h = Math.trunc(off / 60);
    const m = Math.abs(off % 60);
    return `GMT${off >= 0 ? '+' : '-'}${Math.abs(h)}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
};

/** Dark text on light event colors, white on dark ones. */
const textOn = (hex: string) => {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#0b1220';
    const n = parseInt(m[1], 16);
    const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const lum = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return lum > 0.16 ? '#0b1220' : '#ffffff';
};

const isLong = (e: CalEvent) => e.allDay || e.end - e.start >= DAY_MS;

interface Segment {
    ev: CalEvent;
    top: number;
    bottom: number;
    col: number;
    cols: number;
    /** The event goes on from the day before / into the next day. */
    cutTop: boolean;
    cutBottom: boolean;
}

/** Timed events of one day, side by side where they overlap (like Google). */
const layoutDay = (events: CalEvent[], dayStart: number, dayEnd: number): Segment[] => {
    const segs: Segment[] = events
        .filter(e => !isLong(e) && e.start < dayEnd && e.end > dayStart)
        .map(ev => {
            const s = Math.max(ev.start, dayStart);
            const en = Math.min(ev.end, dayEnd);
            return {
                ev,
                top: (s - dayStart) / 60000,
                bottom: Math.max((en - dayStart) / 60000, (s - dayStart) / 60000 + 15),
                col: 0,
                cols: 1,
                cutTop: ev.start < dayStart,
                cutBottom: ev.end > dayEnd,
            };
        })
        .sort((a, b) => a.top - b.top || b.bottom - a.bottom);

    let cluster: Segment[] = [];
    let colEnds: number[] = [];
    let clusterEnd = -1;
    const close = () => {
        cluster.forEach(s => (s.cols = colEnds.length));
        cluster = [];
        colEnds = [];
    };
    for (const s of segs) {
        if (s.top >= clusterEnd) close();
        let col = colEnds.findIndex(end => end <= s.top);
        if (col === -1) {
            col = colEnds.length;
            colEnds.push(s.bottom);
        } else colEnds[col] = s.bottom;
        s.col = col;
        cluster.push(s);
        clusterEnd = Math.max(clusterEnd, s.bottom);
    }
    close();
    return segs;
};

interface AllDayItem { ev: CalEvent; from: number; to: number; lane: number }

const layoutAllDay = (events: CalEvent[], days: number[]): AllDayItem[] => {
    const viewEnd = addDays(days[days.length - 1], 1);
    const items = events
        .filter(e => isLong(e) && e.start < viewEnd && e.end > days[0])
        .map(ev => {
            let from = days.findIndex((d, i) => ev.start < (days[i + 1] ?? viewEnd) && ev.start >= d);
            if (from === -1) from = 0;
            let to = days.findIndex(d => d >= ev.end);
            if (to === -1) to = days.length;
            return { ev, from, to: Math.max(to, from + 1), lane: 0 };
        })
        .sort((a, b) => a.from - b.from || (b.to - b.from) - (a.to - a.from));
    const laneEnds: number[] = [];
    for (const it of items) {
        let lane = laneEnds.findIndex(end => end <= it.from);
        if (lane === -1) lane = laneEnds.length;
        laneEnds[lane] = it.to;
        it.lane = lane;
    }
    return items;
};

type Drag =
    | { kind: 'create'; day: number; anchor: number; cur: number }
    | { kind: 'move'; ev: CalEvent; x0: number; y0: number; day0: number; min0: number; moved: boolean; dDays: number; dMin: number }
    | { kind: 'resize'; ev: CalEvent; end: number };

const snap = (min: number) => Math.round(min / SNAP_MIN) * SNAP_MIN;

const sameEvent = (a: CalEvent, b: CalEvent) => a.id === b.id && a.calendarId === b.calendarId;

const WeekView: React.FC<Props> = ({ days, events, canCreate, onCreate, onOpen, onChange }) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const colsRef = useRef<HTMLDivElement>(null);
    const [drag, setDrag] = useState<Drag | null>(null);
    const dragRef = useRef<Drag | null>(null);
    const suppressClick = useRef(false);
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 30000);
        return () => clearInterval(id);
    }, []);

    // Open at 7:00, like the reference.
    useLayoutEffect(() => {
        if (scrollRef.current) scrollRef.current.scrollTop = 7 * HOUR_PX - 4;
    }, []);

    const setDragBoth = (d: Drag | null) => {
        dragRef.current = d;
        setDrag(d);
    };

    /** Day column and minute under the pointer. */
    const pointAt = (clientX: number, clientY: number) => {
        const rect = colsRef.current!.getBoundingClientRect();
        const day = Math.min(days.length - 1, Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * days.length)));
        const min = Math.min(24 * 60, Math.max(0, ((clientY - rect.top) / HOUR_PX) * 60));
        return { day, min };
    };

    const timeAt = (day: number, min: number) => days[day] + min * 60000;

    // While dragging, follow the pointer anywhere on the page.
    const dragging = drag !== null;
    useEffect(() => {
        if (!dragging) return;
        const onMove = (e: PointerEvent) => {
            const d = dragRef.current;
            if (!d) return;
            const p = pointAt(e.clientX, e.clientY);
            if (d.kind === 'create') setDragBoth({ ...d, day: d.day, cur: snap(p.min) });
            else if (d.kind === 'resize') {
                const end = timeAt(p.day, snap(p.min));
                setDragBoth({ ...d, end: Math.max(end, d.ev.start + SNAP_MIN * 60000) });
            } else {
                const moved = d.moved || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 4;
                setDragBoth({ ...d, moved, dDays: p.day - d.day0, dMin: snap(p.min - d.min0) });
            }
        };
        const onUp = () => {
            const d = dragRef.current;
            setDragBoth(null);
            if (!d) return;
            if (d.kind === 'create') {
                const a = Math.min(d.anchor, d.cur);
                const b = Math.max(d.anchor, d.cur);
                if (b - a >= SNAP_MIN) {
                    suppressClick.current = true;
                    onCreate({ start: timeAt(d.day, a), end: timeAt(d.day, b), allDay: false });
                }
            } else if (d.kind === 'resize') {
                suppressClick.current = true;
                if (d.end !== d.ev.end) onChange(d.ev, { start: d.ev.start, end: d.end });
            } else if (d.moved) {
                suppressClick.current = true;
                const start = addDays(d.ev.start, d.dDays) + d.dMin * 60000;
                if (start !== d.ev.start) onChange(d.ev, { start, end: start + (d.ev.end - d.ev.start) });
            }
            setTimeout(() => (suppressClick.current = false), 0);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        return () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [dragging]);

    // Mouse/pen drag; on touch the finger scrolls and a tap opens or creates.
    const onColsPointerDown = (e: React.PointerEvent) => {
        if (e.pointerType === 'touch' || e.button !== 0 || !canCreate) return;
        if ((e.target as HTMLElement).closest('.wv-event')) return;
        e.preventDefault();
        const p = pointAt(e.clientX, e.clientY);
        const m = Math.floor(p.min / SNAP_MIN) * SNAP_MIN;
        setDragBoth({ kind: 'create', day: p.day, anchor: m, cur: m });
    };

    const onColsClick = (e: React.MouseEvent) => {
        if (suppressClick.current || !canCreate || (e.target as HTMLElement).closest('.wv-event')) return;
        const p = pointAt(e.clientX, e.clientY);
        const start = timeAt(p.day, Math.floor(p.min / 30) * 30);
        onCreate({ start, end: start + 3600000, allDay: false });
    };

    const onEventPointerDown = (e: React.PointerEvent, ev: CalEvent, resize: boolean) => {
        if (e.pointerType === 'touch' || e.button !== 0 || !ev.editable) return;
        e.preventDefault();
        e.stopPropagation();
        if (resize) {
            setDragBoth({ kind: 'resize', ev, end: ev.end });
            return;
        }
        const p = pointAt(e.clientX, e.clientY);
        setDragBoth({ kind: 'move', ev, x0: e.clientX, y0: e.clientY, day0: p.day, min0: p.min, moved: false, dDays: 0, dMin: 0 });
    };

    const onEventClick = (e: React.MouseEvent, ev: CalEvent) => {
        e.stopPropagation();
        if (!suppressClick.current) onOpen(ev);
    };

    // Events as the drag would leave them, to preview it live.
    const shown = useMemo(() => {
        if (!drag || drag.kind === 'create') return events;
        return events.map(e => {
            if (!sameEvent(e, drag.ev)) return e;
            if (drag.kind === 'resize') return { ...e, end: drag.end };
            if (!drag.moved) return e;
            const start = addDays(e.start, drag.dDays) + drag.dMin * 60000;
            return { ...e, start, end: start + (e.end - e.start) };
        });
    }, [events, drag]);

    const allDay = useMemo(() => layoutAllDay(shown, days), [shown, days]);
    const lanes = allDay.reduce((n, it) => Math.max(n, it.lane + 1), 0);
    const today = startOfDay(now);
    const cols = `repeat(${days.length}, minmax(0, 1fr))`;

    return (
        <div className={`wv ${drag?.kind === 'move' && drag.moved ? 'wv-moving' : ''}`} style={{ '--wv-gutter': `${GUTTER_PX}px`, '--wv-hour': `${HOUR_PX}px` } as React.CSSProperties}>
            <div className="wv-scroll" ref={scrollRef}>
                <div className="wv-head">
                    <div className="wv-days-head" style={{ gridTemplateColumns: `var(--wv-gutter) ${cols}` }}>
                        <div />
                        {days.map(d => (
                            <div key={d} className={`wv-day-head ${d === today ? 'today' : ''} ${d < today ? 'past' : ''}`}>
                                <span className="wv-day-name">{dayName(d)}</span>
                                <span className="wv-day-num">{new Date(d).getDate()}</span>
                            </div>
                        ))}
                    </div>
                    <div className="wv-allday-row">
                        <div className="wv-gmt">{gmtLabel()}</div>
                        <div
                            className="wv-allday"
                            style={{ gridTemplateColumns: cols, gridTemplateRows: `repeat(${Math.max(lanes, 1)}, 24px)` }}
                            onDoubleClick={e => {
                                if (!canCreate || (e.target as HTMLElement).closest('.wv-chip')) return;
                                const rect = e.currentTarget.getBoundingClientRect();
                                const i = Math.min(days.length - 1, Math.floor(((e.clientX - rect.left) / rect.width) * days.length));
                                onCreate({ start: days[i], end: addDays(days[i], 1), allDay: true });
                            }}
                        >
                            {days.map((d, i) => <div key={d} className="wv-allday-cell" style={{ gridColumn: i + 1, gridRow: `1 / -1` }} />)}
                            {allDay.map(({ ev, from, to, lane }) => (
                                <button
                                    key={`${ev.calendarId}:${ev.id}`}
                                    className={`wv-chip ${ev.end <= now ? 'past' : ''}`}
                                    style={{ gridColumn: `${from + 1} / ${to + 1}`, gridRow: lane + 1, background: ev.color, color: textOn(ev.color) }}
                                    onClick={() => onOpen(ev)}
                                    title={ev.title}
                                >
                                    {!ev.allDay && <span className="wv-chip-time">{formatTime(ev.start)}</span>}
                                    {ev.title}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                <div className="wv-body">
                    <div className="wv-hours">
                        {Array.from({ length: 24 }, (_, h) => (
                            <div key={h} className="wv-hour-label" style={{ top: h * HOUR_PX }}>
                                {h === 0 ? '' : `${String(h).padStart(2, '0')}:00`}
                            </div>
                        ))}
                    </div>
                    <div
                        className={`wv-cols ${canCreate ? 'can-create' : ''}`}
                        ref={colsRef}
                        style={{ gridTemplateColumns: cols }}
                        onPointerDown={onColsPointerDown}
                        onClick={onColsClick}
                    >
                        {days.map((d, i) => {
                            const dayEnd = addDays(d, 1);
                            const segs = layoutDay(shown, d, dayEnd);
                            const isToday = d === today;
                            return (
                                <div key={d} className={`wv-col ${isToday ? 'today' : ''}`}>
                                    {segs.map(s => {
                                        const ev = s.ev;
                                        const height = ((s.bottom - s.top) / 60) * HOUR_PX;
                                        const compact = height < 34;
                                        const active = drag && drag.kind !== 'create' && sameEvent(drag.ev, ev);
                                        return (
                                            <div
                                                key={`${ev.calendarId}:${ev.id}`}
                                                className={`wv-event ${compact ? 'compact' : ''} ${ev.editable ? 'editable' : ''} ${active ? 'dragging' : ''} ${ev.end <= now ? 'past' : ''} ${s.cutTop ? 'cut-top' : ''} ${s.cutBottom ? 'cut-bottom' : ''}`}
                                                style={{
                                                    top: (s.top / 60) * HOUR_PX,
                                                    height: height - 2,
                                                    left: `calc(${(s.col / s.cols) * 100}% + 1px)`,
                                                    width: `calc(${100 / s.cols}% - ${s.cols > 1 ? 3 : 10}px)`,
                                                    background: ev.color,
                                                    color: textOn(ev.color),
                                                }}
                                                onPointerDown={e => onEventPointerDown(e, ev, false)}
                                                onClick={e => onEventClick(e, ev)}
                                                title={`${ev.title}\n${formatTime(ev.start)} – ${formatTime(ev.end)}`}
                                            >
                                                {compact ? (
                                                    <span className="wv-event-title">{ev.title}, <span className="wv-event-time">{formatTime(ev.start)}</span></span>
                                                ) : (
                                                    <>
                                                        <span className="wv-event-title">{ev.title}</span>
                                                        <span className="wv-event-time">{formatTime(ev.start)} – {formatTime(ev.end)}</span>
                                                        {ev.location && height > 70 && <span className="wv-event-time">{ev.location}</span>}
                                                    </>
                                                )}
                                                {ev.editable && !s.cutBottom && (
                                                    <div className="wv-resize" onPointerDown={e => onEventPointerDown(e, ev, true)} onClick={e => e.stopPropagation()} />
                                                )}
                                            </div>
                                        );
                                    })}
                                    {drag?.kind === 'create' && drag.day === i && (
                                        <div
                                            className="wv-event wv-ghost"
                                            style={{
                                                top: (Math.min(drag.anchor, drag.cur) / 60) * HOUR_PX,
                                                height: Math.max(((Math.abs(drag.cur - drag.anchor)) / 60) * HOUR_PX, HOUR_PX / 4) - 2,
                                                left: 1,
                                                width: 'calc(100% - 10px)',
                                            }}
                                        >
                                            <span className="wv-event-title">(Sin título)</span>
                                            <span className="wv-event-time">
                                                {formatTime(timeAt(i, Math.min(drag.anchor, drag.cur)))} – {formatTime(timeAt(i, Math.max(drag.anchor, drag.cur, Math.min(drag.anchor, drag.cur) + SNAP_MIN)))}
                                            </span>
                                        </div>
                                    )}
                                    {isToday && (
                                        <div className="wv-now" style={{ top: ((now - d) / 3600000) * HOUR_PX }} />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default WeekView;
