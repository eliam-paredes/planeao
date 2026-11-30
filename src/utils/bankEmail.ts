import type { BankInboxItem } from '../types/finance';
import { toDateStr } from './finance';

/**
 * Turns a bank alert email into a movement. Generic on purpose (Dominican banks:
 * RD$/US$, "Monto:", "Comercio:"…); the user reviews every result before it's saved.
 */

/** Sender domains searched in Gmail. Public, generic list — no personal data. */
export const BANK_SENDERS = [
    'popularenlinea.com', 'bpd.com.do', 'bancopopular.com.do',
    'banreservas.com', 'banreservas.com.do',
    'bhd.com.do', 'bhdleon.com.do',
    'scotiabank.com', 'scotiabank.com.do',
    'apap.com.do', 'bancosantacruz.com.do', 'promerica.com.do',
    'bancocaribe.com.do', 'bdi.com.do', 'vimenca.com', 'lafise.com',
    'cibao.com.do', 'qik.do',
];

const INCOME_RE = /(recibiste|has recibido|ha recibido|te (?:enviaron|transfiri[oó]|depositaron)|dep[oó]sito|abono|acreditad[oa]|cr[eé]dito a (?:tu|su) cuenta|n[oó]mina|transferencia recibida|pago recibido|reembolso|devoluci[oó]n)/i;

const CURRENCY = '(RD\\$|US\\$|DOP|USD|\\$)';
const NUMBER = '(\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const SUFFIX = '(?:\\s?(RD\\$|US\\$|DOP|USD)\\b)?';
const LABELED_RE = new RegExp(`(?:monto|importe|valor|total|cantidad)[^\\d$]{0,25}?${CURRENCY}?\\s?${NUMBER}${SUFFIX}`, 'i');
const SYMBOL_RE = new RegExp(`${CURRENCY}\\s?${NUMBER}`, 'i');

const normCurrency = (token: string | undefined, fallback: string): string => {
    const t = (token ?? '').toUpperCase();
    if (t === 'US$' || t === 'USD') return 'USD';
    if (t === 'RD$' || t === 'DOP') return 'DOP';
    return fallback;
};

/** "1,234.56" | "1.234,56" | "1234" | "12,5" → number */
export const parseAmount = (raw: string): number => {
    let s = raw.trim();
    const lastSep = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    if (lastSep !== -1 && s.length - lastSep - 1 <= 2) {
        s = s.slice(0, lastSep).replace(/[.,]/g, '') + '.' + s.slice(lastSep + 1);
    } else {
        s = s.replace(/[.,]/g, '');
    }
    return Math.round(parseFloat(s) * 100) / 100;
};

const findAmount = (flat: string, defaultCurrency: string) => {
    const labeled = LABELED_RE.exec(flat);
    if (labeled) return { currency: normCurrency(labeled[1] || labeled[3], defaultCurrency), amount: parseAmount(labeled[2]) };
    const symbol = SYMBOL_RE.exec(flat);
    if (symbol) return { currency: normCurrency(symbol[1], defaultCurrency), amount: parseAmount(symbol[2]) };
    return null;
};

const MERCHANT_RES = [
    /(?:comercio|establecimiento|merchant|lugar|descripci[oó]n)\s*:?\s*([^\n]{2,60})/i,
    /(?:beneficiario|destinatario|a nombre de|de parte de|remitente|ordenante|enviado por)\s*:?\s*([^\n]{2,60})/i,
    /\ben\s+([A-Z0-9][A-Z0-9 .*&'-]{2,40}?)(?:\s+(?:el|por|con|a las)\b|[.,\n])/,
];

const findMerchant = (text: string): string => {
    for (const re of MERCHANT_RES) {
        const m = re.exec(text);
        if (!m) continue;
        const value = m[1].replace(/\s+/g, ' ').replace(/[.:;,\-\s]+$/, '').trim();
        if (value && !/^\d/.test(value)) return value.slice(0, 60);
    }
    return '';
};

/** Hides card/account/reference numbers: "****1234", "809-123-4567" → "•••". */
export const maskNumbers = (value: string): string =>
    value.replace(/[*xX•]*\d[\d\s-]{2,}\d/g, m => (m.replace(/\D/g, '').length >= 4 ? '•••' : m)).trim();

export interface RawEmail {
    id: string;
    subject: string;
    body: string;
    receivedAt: number;
}

export const parseBankEmail = (email: RawEmail, defaultCurrency: string): BankInboxItem | null => {
    const text = `${email.subject}\n${email.body.replace(/\u00a0/g, ' ')}`;
    const flat = text.replace(/\s+/g, ' ');
    const money = findAmount(flat, defaultCurrency);
    if (!money || !(money.amount > 0)) return null;
    return {
        id: email.id,
        type: INCOME_RE.test(flat) ? 'income' : 'expense',
        amount: money.amount,
        currency: money.currency,
        date: toDateStr(new Date(email.receivedAt)),
        merchant: maskNumbers(findMerchant(text)),
        subject: maskNumbers(email.subject).slice(0, 140),
        receivedAt: email.receivedAt,
    };
};
