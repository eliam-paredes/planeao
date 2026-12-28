/**
 * The repeat presets the event editor offers, as Google Calendar RRULEs.
 * A rule the presets cannot express is kept as it is ("custom").
 */

export type RepeatKind = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'monthlyNth' | 'yearly' | 'days' | 'custom';
export type RepeatEnd = 'never' | 'until' | 'count';

export interface Repeat {
    kind: RepeatKind;
    end: RepeatEnd;
    /** 'YYYY-MM-DD', last day included. */
    until: string;
    count: number;
    /** For kind 'days': the weekdays it happens on, as 'MO', 'TU'… */
    days: string[];
    /** The original rule, when kind is 'custom'. */
    raw?: string;
}

export const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAY_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ORDINALS = ['primer', 'segundo', 'tercer', 'cuarto', 'último'];

export const NO_REPEAT: Repeat = { kind: 'none', end: 'never', until: '', count: 10, days: [] };

/** Monday first, as the week is shown in the editor. */
export const WEEK = [
    { code: 'MO', short: 'L', name: 'lunes' },
    { code: 'TU', short: 'M', name: 'martes' },
    { code: 'WE', short: 'X', name: 'miércoles' },
    { code: 'TH', short: 'J', name: 'jueves' },
    { code: 'FR', short: 'V', name: 'viernes' },
    { code: 'SA', short: 'S', name: 'sábado' },
    { code: 'SU', short: 'D', name: 'domingo' },
];

const sortDays = (days: string[]) => WEEK.map(w => w.code).filter(c => days.includes(c));

/** 1–4 for the first to fourth weekday of the month, -1 for the last (5th). */
const nthOfMonth = (d: Date) => {
    const n = Math.ceil(d.getDate() / 7);
    return n >= 5 ? -1 : n;
};

/** The presets for an event starting at `start`, with their labels. */
export const repeatOptions = (start: number): { kind: RepeatKind; label: string }[] => {
    const d = new Date(start);
    const n = nthOfMonth(d);
    return [
        { kind: 'none', label: 'No se repite' },
        { kind: 'daily', label: 'Cada día' },
        { kind: 'weekdays', label: 'Todos los días laborables (lun – vie)' },
        { kind: 'weekly', label: `Cada semana el ${DAY_NAMES[d.getDay()]}` },
        { kind: 'monthly', label: `Cada mes el día ${d.getDate()}` },
        { kind: 'monthlyNth', label: `Cada mes el ${ORDINALS[n === -1 ? 4 : n - 1]} ${DAY_NAMES[d.getDay()]}` },
        { kind: 'yearly', label: `Cada año el ${d.toLocaleDateString('es', { day: 'numeric', month: 'long' })}` },
        { kind: 'days', label: 'Ciertos días de la semana…' },
    ];
};

const compactUntil = (until: string, allDay: boolean) => {
    const [y, m, d] = until.split('-').map(Number);
    if (allDay) return `${y}${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
    // End of that local day, in UTC as Google wants for timed events.
    return new Date(y, m - 1, d, 23, 59, 59).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};

/** The `recurrence` lines for Google; [] when the event does not repeat. */
export const toRecurrence = (r: Repeat, start: number, allDay: boolean): string[] => {
    if (r.kind === 'none') return [];
    if (r.kind === 'custom') return r.raw ? [r.raw] : [];
    const d = new Date(start);
    const day = DAYS[d.getDay()];
    const parts = {
        daily: 'FREQ=DAILY',
        weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
        weekly: `FREQ=WEEKLY;BYDAY=${day}`,
        monthly: `FREQ=MONTHLY;BYMONTHDAY=${d.getDate()}`,
        monthlyNth: `FREQ=MONTHLY;BYDAY=${nthOfMonth(d)}${day}`,
        yearly: 'FREQ=YEARLY',
        days: `FREQ=WEEKLY;BYDAY=${(r.days.length ? sortDays(r.days) : [day]).join(',')}`,
    }[r.kind];
    let rule = `RRULE:${parts}`;
    if (r.end === 'until' && r.until) rule += `;UNTIL=${compactUntil(r.until, allDay)}`;
    if (r.end === 'count' && r.count > 0) rule += `;COUNT=${Math.round(r.count)}`;
    return [rule];
};

const parseUntil = (v: string) => {
    const m = /^(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(v);
    if (!m) return '';
    if (!m[4]) return `${m[1]}-${m[2]}-${m[3]}`;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6], +m[7]));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Reads Google's `recurrence` back into a preset, or 'custom' when none fits. */
export const fromRecurrence = (lines: string[] | undefined, start: number): Repeat => {
    const rules = (lines ?? []).filter(l => l.startsWith('RRULE:'));
    if (!rules.length) return NO_REPEAT;
    const raw = rules[0];
    const custom: Repeat = { ...NO_REPEAT, kind: 'custom', raw };
    // EXDATE/RDATE lines or several rules: keep them untouched.
    if ((lines ?? []).length > 1) return custom;

    const fields: Record<string, string> = {};
    for (const p of raw.slice(6).split(';')) {
        const [k, v] = p.split('=');
        if (k && v !== undefined) fields[k.toUpperCase()] = v;
    }
    delete fields.WKST; // week start does not change these presets
    const { FREQ, BYDAY, BYMONTHDAY, UNTIL, COUNT, INTERVAL, ...rest } = fields;
    if ((INTERVAL && INTERVAL !== '1') || Object.keys(rest).length) return custom;

    const d = new Date(start);
    const day = DAYS[d.getDay()];
    let kind: RepeatKind | null = null;
    if (FREQ === 'DAILY' && !BYDAY && !BYMONTHDAY) kind = 'daily';
    else if (FREQ === 'WEEKLY' && BYDAY === 'MO,TU,WE,TH,FR' && !BYMONTHDAY) kind = 'weekdays';
    else if (FREQ === 'WEEKLY' && (!BYDAY || BYDAY === day) && !BYMONTHDAY) kind = 'weekly';
    else if (FREQ === 'MONTHLY' && !BYDAY && (!BYMONTHDAY || BYMONTHDAY === String(d.getDate()))) kind = 'monthly';
    else if (FREQ === 'MONTHLY' && !BYMONTHDAY && BYDAY && BYDAY === `${nthOfMonth(d)}${day}`) kind = 'monthlyNth';
    else if (FREQ === 'YEARLY' && !BYDAY && !BYMONTHDAY) kind = 'yearly';
    else if (FREQ === 'WEEKLY' && BYDAY && !BYMONTHDAY && BYDAY.split(',').every(c => DAYS.includes(c))) kind = 'days';
    if (!kind) return custom;

    return {
        kind,
        end: UNTIL ? 'until' : COUNT ? 'count' : 'never',
        until: UNTIL ? parseUntil(UNTIL) : '',
        count: COUNT ? Number(COUNT) || 10 : 10,
        days: kind === 'days' ? sortDays(BYDAY.split(',')) : [],
    };
};

/** A short Spanish description of a rule the presets cannot show. */
export const describeCustom = (raw: string) => {
    const f = /FREQ=(\w+)/.exec(raw)?.[1];
    const i = Number(/INTERVAL=(\d+)/.exec(raw)?.[1] ?? 1);
    const unit = { DAILY: ['día', 'días'], WEEKLY: ['semana', 'semanas'], MONTHLY: ['mes', 'meses'], YEARLY: ['año', 'años'] }[f ?? ''];
    if (!unit) return 'Personalizada';
    return `Personalizada: cada ${i > 1 ? `${i} ${unit[1]}` : unit[0]}`;
};

const list = (items: string[]) =>
    items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;

/** One sentence that says when the event happens, e.g. "Se repite cada lunes y viernes, 8 veces". */
export const summarize = (r: Repeat, start: number) => {
    const d = new Date(start);
    const what = {
        none: '',
        custom: '',
        daily: 'todos los días',
        weekdays: 'de lunes a viernes',
        weekly: `cada ${DAY_NAMES[d.getDay()]}`,
        monthly: `el día ${d.getDate()} de cada mes`,
        monthlyNth: repeatOptions(start).find(o => o.kind === 'monthlyNth')!.label.replace(/^Cada mes el/, 'el') + ' de cada mes',
        yearly: `cada ${d.toLocaleDateString('es', { day: 'numeric', month: 'long' })}`,
        days: r.days.length === 7 ? 'todos los días' : `cada ${list(sortDays(r.days).map(c => WEEK.find(w => w.code === c)!.name))}`,
    }[r.kind];
    let until = '';
    if (r.end === 'until' && r.until) {
        const [y, m, dd] = r.until.split('-').map(Number);
        until = `, hasta el ${new Date(y, m - 1, dd).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}`;
    } else if (r.end === 'count') until = `, ${r.count} ${r.count === 1 ? 'vez' : 'veces'}`;
    return `Se repite ${what}${until}.`;
};
