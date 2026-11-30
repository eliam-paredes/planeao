import { BANK_SENDERS, type RawEmail } from './bankEmail';

/**
 * Minimal read-only Gmail REST client. Runs entirely in the browser with the
 * user's own OAuth token: emails never go to Firebase or any other server.
 */

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

export class GmailAuthError extends Error {}

const gmailFetch = async <T,>(path: string, token: string): Promise<T> => {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) throw new GmailAuthError('El permiso de Gmail expiró.');
    if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`Gmail respondió ${res.status}${detail.includes('has not been used') || detail.includes('disabled') ? ' (la Gmail API no está habilitada en el proyecto de Google Cloud)' : ''}`);
    }
    return res.json() as Promise<T>;
};

interface GmailPart {
    mimeType?: string;
    body?: { data?: string };
    parts?: GmailPart[];
}

interface GmailMessage {
    id: string;
    internalDate: string;
    payload?: GmailPart & { headers?: { name: string; value: string }[] };
}

const decodeBase64Url = (data: string): string => {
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
const mapLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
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

/** Bank alert emails from the last `days` days, newest first. */
export const fetchBankEmails = async (token: string, days = 45): Promise<RawEmail[]> => {
    const q = `from:(${BANK_SENDERS.join(' OR ')}) newer_than:${days}d`;
    const list = await gmailFetch<{ messages?: { id: string }[] }>(
        `/messages?maxResults=200&q=${encodeURIComponent(q)}`,
        token,
    );
    const ids = (list.messages ?? []).map(m => m.id);

    return mapLimit(ids, 8, async id => {
        const msg = await gmailFetch<GmailMessage>(`/messages/${id}?format=full`, token);
        const subject = msg.payload?.headers?.find(h => h.name.toLowerCase() === 'subject')?.value ?? '';
        return { id, subject, body: extractBody(msg.payload), receivedAt: Number(msg.internalDate) || Date.now() };
    });
};
