import { decodeBase64Url, gmailFetch, mapLimit, type GmailPart } from './gmail';

/**
 * Newsletters straight from the user's Gmail, in the browser: emails are never
 * stored or sent to any server (only to the voice API the user picks).
 */

export interface GmailLabel {
    id: string;
    name: string;
}

export interface NewsletterMeta {
    id: string;
    from: string;
    subject: string;
    snippet: string;
    receivedAt: number;
    labelIds: string[];
}

export interface NewsletterContent {
    /** Readable paragraphs, in order. */
    paragraphs: string[];
    /** Original HTML, shown in "ver original". */
    html: string;
}

export const listLabels = async (token: string): Promise<GmailLabel[]> => {
    const { labels = [] } = await gmailFetch<{ labels?: { id: string; name: string; type?: string }[] }>('/labels', token);
    return labels
        .filter(l => l.type === 'user' || l.id.startsWith('CATEGORY_'))
        .map(l => ({ id: l.id, name: CATEGORY_NAMES[l.id] ?? l.name }))
        .filter(l => l.name)
        .sort((a, b) => a.name.localeCompare(b.name, 'es'));
};

const CATEGORY_NAMES: Record<string, string> = {
    CATEGORY_UPDATES: 'Gmail · Notificaciones',
    CATEGORY_PROMOTIONS: 'Gmail · Promociones',
    CATEGORY_SOCIAL: 'Gmail · Social',
    CATEGORY_FORUMS: 'Gmail · Foros',
    CATEGORY_PERSONAL: '',
};

interface MetaMessage {
    id: string;
    internalDate: string;
    snippet?: string;
    labelIds?: string[];
    payload?: { headers?: { name: string; value: string }[] };
}

const header = (m: MetaMessage, name: string) =>
    m.payload?.headers?.find(h => h.name.toLowerCase() === name)?.value ?? '';

/** "Morning Brew <crew@morningbrew.com>" → "Morning Brew". */
const senderName = (from: string) => {
    const match = from.match(/^\s*"?([^"<]+?)"?\s*<.+>\s*$/);
    return (match?.[1] ?? from).trim();
};

const decodeEntities = (s: string) => new DOMParser().parseFromString(s, 'text/html').body.textContent ?? s;

/**
 * The latest newsletters of each label (no date limit, so a label whose emails
 * are old or infrequent still shows up), merged newest first.
 * `perLabel` says how many each label has, to spot an empty one.
 */
export const fetchNewsletters = async (
    token: string,
    labelIds: string[],
    perLabelMax = 25,
): Promise<{ items: NewsletterMeta[]; perLabel: Record<string, number> }> => {
    const lists = await Promise.all(labelIds.map(labelId =>
        gmailFetch<{ messages?: { id: string }[] }>(
            `/messages?maxResults=${perLabelMax}&labelIds=${encodeURIComponent(labelId)}`,
            token,
        ),
    ));
    const ids = new Set<string>();
    const perLabel: Record<string, number> = {};
    lists.forEach((list, i) => {
        perLabel[labelIds[i]] = list.messages?.length ?? 0;
        list.messages?.forEach(m => ids.add(m.id));
    });
    const metas = await mapLimit([...ids], 5, id =>
        gmailFetch<MetaMessage>(`/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`, token),
    );
    const items = metas
        .map(m => ({
            id: m.id,
            from: senderName(header(m, 'from')),
            subject: header(m, 'subject') || '(sin asunto)',
            snippet: decodeEntities(m.snippet ?? ''),
            receivedAt: Number(m.internalDate) || 0,
            labelIds: m.labelIds ?? [],
        }))
        .sort((a, b) => b.receivedAt - a.receivedAt);
    return { items, perLabel };
};

const collectParts = (part: GmailPart | undefined) => {
    const plain: string[] = [];
    const html: string[] = [];
    const walk = (p: GmailPart) => {
        if (p.body?.data) {
            if (p.mimeType === 'text/plain') plain.push(decodeBase64Url(p.body.data));
            else if (p.mimeType === 'text/html') html.push(decodeBase64Url(p.body.data));
        }
        p.parts?.forEach(walk);
    };
    if (part) walk(part);
    return { plain: plain.join('\n'), html: html.join('\n') };
};

const BLOCK = 'p,div,td,th,li,h1,h2,h3,h4,h5,h6,blockquote,pre,tr,section,article,header,footer,table';

/** Text of an HTML email split into paragraphs, without hidden preheaders or images. */
const htmlToParagraphs = (html: string): string[] => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    doc.querySelectorAll('style,script,head,title,img,svg,noscript').forEach(el => el.remove());
    doc.querySelectorAll<HTMLElement>('[style]').forEach(el => {
        const s = el.getAttribute('style')?.replace(/\s/g, '').toLowerCase() ?? '';
        if (s.includes('display:none') || s.includes('visibility:hidden') || s.includes('max-height:0') || /font-size:0(px)?[;$]/.test(s)) el.remove();
    });
    doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    // Mark block ends so text from separate blocks never runs together.
    doc.querySelectorAll(BLOCK).forEach(el => el.append('\n\n'));
    doc.querySelectorAll('li').forEach(el => el.prepend('• '));
    return (doc.body?.textContent ?? '').split(/\n\s*\n/);
};

const NOISE = [
    /^(ver|view|read|leer)\b.{0,40}\b(navegador|browser|online|web)/i,
    /^(view|ver) (this|este) (email|correo)/i,
    /^(share|compartir|forward|reenviar)\b.{0,30}$/i,
    /^(advertisement|publicidad|sponsored|patrocinado)$/i,
    /^(follow us|síguenos|siguenos)/i,
];

/** Footer starts: everything from here to the end is skipped when near the end. */
const FOOTER = /(unsubscribe|darse de baja|date de baja|cancelar (tu |la )?suscripci|manage (your )?(preferences|subscription)|update your preferences|you('| a)re receiving this|recibes este correo|you received this|copyright ©|©\s?\d{4})/i;

const cleanParagraph = (p: string) =>
    p
        .replace(/(?:[\u200b-\u200f\u00ad\u2060\ufeff\u00a0]|\u034f)/g, ' ')
        .replace(/\[?(https?:\/\/|www\.)\S+\]?/gi, '')
        .replace(/<\s*>|\(\s*\)|\[\s*\]/g, '')
        .replace(/[ \t]*\n[ \t]*/g, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();

export const toParagraphs = (raw: string[]): string[] => {
    let ps = raw.map(cleanParagraph).filter(p => /[\p{L}\p{N}]/u.test(p) && !NOISE.some(r => r.test(p)));
    // Merge consecutive duplicates (newsletters repeat titles in nested tables).
    ps = ps.filter((p, i) => p !== ps[i - 1]);
    const footerAt = ps.findIndex((p, i) => i > ps.length * 0.6 && FOOTER.test(p));
    if (footerAt > 0) ps = ps.slice(0, footerAt);
    return ps;
};

export const fetchNewsletterContent = async (token: string, id: string): Promise<NewsletterContent> => {
    const msg = await gmailFetch<{ payload?: GmailPart }>(`/messages/${id}?format=full`, token);
    const { plain, html } = collectParts(msg.payload);
    const paragraphs = toParagraphs(html ? htmlToParagraphs(html) : plain.split(/\n\s*\n/));
    return { paragraphs, html };
};

/** Minutes to listen at normal speed (~155 words per minute). */
export const listeningMinutes = (paragraphs: string[]) =>
    Math.max(1, Math.round(paragraphs.join(' ').split(/\s+/).length / 155));
