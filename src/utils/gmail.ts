import type { RawEmail } from './bankEmail';

/**
 * Minimal read-only Gmail REST client. Runs entirely in the browser with the
 * user's own OAuth token: emails never go to Firebase or any other server.
 */

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthError extends Error {}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const gmailFetch = async <T,>(path: string, token: string): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
        const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
        if (res.status === 401) throw new GmailAuthError('El permiso de Gmail expiró.');
        if (res.ok) return res.json() as Promise<T>;
        const detail = await res.text().catch(() => '');
        // Per-user rate limit: back off and retry a few times.
        const rateLimited = res.status === 429 || (res.status === 403 && /quota|rate ?limit/i.test(detail));
        if (rateLimited && attempt < 3) {
            await sleep(2000 * 2 ** attempt);
            continue;
        }
        if (rateLimited) throw new Error('Google limitó las consultas a Gmail por un momento. Prueba de nuevo en un minuto.');
        throw new Error(`Gmail respondió ${res.status}${detail.includes('has not been used') || detail.includes('disabled') ? ' (la Gmail API no está habilitada en el proyecto de Google Cloud)' : ''}`);
    }
};

export interface GmailPart {
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailPart[];
}

interface GmailMessage {
    id: string;
    internalDate: string;
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
}

export const decodeBase64Url = (data: string): string => {
    const bin = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    return new TextDecoder('utf-8').decode(bytes);
};

const htmlToText = (html: string): string => {
    const doc = new DOMParser().parseFromString(
        html.replace(/<(br|\/p|\/div|\/tr|\/li|\/h\d)[^>]*>/gi, '\n'),
        'text/html',
    );
    return doc.body?.textContent ?? '';
};

/** Prefers text/plain; falls back to the HTML part converted to text. */
const extractBody = (part: GmailPart | undefined): string => {
    if (!part) return '';
    const plain: string[] = [];
    const html: string[] = [];
    const walk = (p: GmailPart) => {
        if (p.body?.data) {
            if (p.mimeType === 'text/plain') plain.push(decodeBase64Url(p.body.data));
            else if (p.mimeType === 'text/html') html.push(decodeBase64Url(p.body.data));
        }
        p.parts?.forEach(walk);
    };
    walk(part);
    if (plain.length) return plain.join('\n');
    return html.map(htmlToText).join('\n');
};

/** Runs `fn` over `items` with at most `limit` requests in flight. */
export const mapLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
    const out: R[] = new Array(items.length);
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            const i = next++;
            out[i] = await fn(items[i]);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return out;
};

const normalizeName = (s: string) =>
    s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s/_-]+/g, ' ').trim().toLowerCase();

/**
 * Emails under each of the user's Gmail labels from the last `days` days.
 * Label names are user data (stored in their finances), never hard-coded.
 */
export const fetchLabelledEmails = async (
    token: string,
    labelNames: string[],
    /** Ids already handled: listed but not downloaded again. */
    skip: (id: string) => boolean,
    days = 45,
): Promise<{ emails: (RawEmail & { label: string })[]; listedIds: string[]; labelIds: string[]; missing: string[] }> => {
    const { labels = [] } = await gmailFetch<{ labels?: { id: string; name: string }[] }>('/labels', token);
    const found: { name: string; id: string }[] = [];
    const missing: string[] = [];
    for (const name of labelNames) {
        const label = labels.find(l => normalizeName(l.name) === normalizeName(name));
        if (label) found.push({ name, id: label.id });
        else missing.push(name);
    }

    const refs: { id: string; label: string }[] = [];
    const seen = new Set<string>();
    for (const { name, id } of found) {
        const list = await gmailFetch<{ messages?: { id: string }[] }>(
            `/messages?maxResults=200&labelIds=${encodeURIComponent(id)}&q=${encodeURIComponent(`newer_than:${days}d`)}`,
            token,
        );
        for (const m of list.messages ?? []) {
            if (seen.has(m.id)) continue; // same email under two labels: first source wins
            seen.add(m.id);
            refs.push({ id: m.id, label: name });
        }
    }

    const emails = await mapLimit(refs.filter(r => !skip(r.id)), 5, async ({ id, label }) => {
        const msg = await gmailFetch<GmailMessage>(`/messages/${id}?format=full`, token);
        const subject = msg.payload?.headers?.find(h => h.name.toLowerCase() === 'subject')?.value ?? '';
        return { id, label, subject, body: extractBody(msg.payload), receivedAt: Number(msg.internalDate) || Date.now() };
    });
    return { emails, listedIds: refs.map(r => r.id), labelIds: found.map(f => f.id), missing };
};

/**
 * Of `ids`, the messages under none of `labelIds` (or deleted): imports that
 * came from outside the user's labels, e.g. a promo email.
 */
export const findUnlabelled = async (token: string, ids: string[], labelIds: string[]): Promise<string[]> => {
    const results = await mapLimit(ids, 5, async id => {
        const res = await fetch(`${API}/messages/${id}?format=minimal`, { headers: { Authorization: `Bearer ${token}` } });
        if (res.status === 404) return id;
        if (!res.ok) return null; // unknown: leave it alone
        const msg = (await res.json()) as { labelIds?: string[] };
        return msg.labelIds?.some(l => labelIds.includes(l)) ? null : id;
    });
    return results.filter((id): id is string => id !== null);
};
