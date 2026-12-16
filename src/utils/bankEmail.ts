import type { BankInboxItem } from '../types/finance';
import { toDateStr } from './finance';

/**
 * Turns a bank alert email into a movement. Knows the table layout banks like
 * Banco Popular use, with a generic fallback ("Monto: RD$…", "Comercio: …").
 */

/**
 * Bump when the parser changes: transactions imported by an older version are
 * re-parsed from their email on the next sync (or dropped if no longer valid).
 */
export const GMAIL_PARSER_VERSION = 3;

const INCOME_RE = /(recibiste|has recibido|ha recibido|te (?:enviaron|transfiri[oó]|depositaron)|dep[oó]sito|abono|acreditad[oa]|cr[eé]dito a (?:tu|su) cuenta|n[oó]mina|transferencia recibida|pago recibido|reembolso|devoluci[oó]n)/i;

const CURRENCY = '(RD ?\\$|US ?\\$|DOP|USD|\\$)';
const NUMBER = '(\\d{1,3}(?:[.,]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?)';
const SUFFIX = '(?:\\s?(RD\\$|US\\$|DOP|USD)\\b)?';
const LABELED_RE = new RegExp(`(?:monto|importe|valor|total|cantidad)[^\\d$]{0,25}?${CURRENCY}?\\s?${NUMBER}${SUFFIX}`, 'i');
const SYMBOL_RE = new RegExp(`${CURRENCY}\\s?${NUMBER}`, 'i');

const normCurrency = (token: string | undefined, fallback: string): string => {
    const t = (token ?? '').toUpperCase().replace(/\s/g, '');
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
    /(?:comercio|establecimiento|merchant|lugar|descripci[oó]n)[ \t]*:[ \t]*([^\n]{2,60})/i,
    /(?:beneficiario|destinatario|a nombre de|de parte de|remitente|ordenante|enviado por)[ \t]*:?[ \t]*([^\n]{2,60})/i,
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

/** "DLO*UBER*RIDES" → "DLO UBER RIDES" */
const tidyMerchant = (value: string): string =>
    value.replace(/\*+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);

const STATUS = '(Aprobad[ao]|Declinad[ao]|Rechazad[ao]|Denegad[ao]|Reversad[ao]|Anulad[ao]|Pendiente|Procesad[ao]|Exitos[ao])';
const DATE = '(\\d{1,2})/(\\d{1,2})/(\\d{4})';

/**
 * Card movement as a table (Banco Popular). The "Moneda" column is missing in
 * declined notices, and the 4th column may be "Comercio", "Cajero Automatico"…
 *   Monto Moneda Fecha Comercio Estatus
 *   RD$254.00 Peso dominicano 29/11/2026 LA SIRENA SAN ISIDRO Aprobada
 *   Monto Fecha Comercio Estatus
 *   US$29.00 10/11/2026 COURSERA.ORG Declinada
 */
const CARD_TABLE_RE = new RegExp(
    `Monto (?:Moneda )?Fecha (.{2,40}?) Estatus ${CURRENCY}\\s?${NUMBER}(?: [^\\d]{2,40}?)? ${DATE} (.+?) ${STATUS}\\b`,
    'i',
);

/**
 * Transfer as a table, without status:
 *   Monto Fecha Canal
 *   RD $11,000.00 14/11/2026 APP POPULAR Si necesita más información…
 */
const TRANSFER_TABLE_RE = new RegExp(
    `Monto Fecha (Canal|Origen|Concepto|Descripci[oó]n) ${CURRENCY}\\s?${NUMBER} ${DATE} (.{2,40}?)(?= Si | En caso|[.,]|$)`,
    'i',
);

/** A "Monto … Fecha" table we couldn't read: better skip than guess. */
const ANY_TABLE_RE = /\bMonto (?:Moneda )?Fecha\b/i;

const APPROVED_RE = /^(aprobad|procesad|exitos|completad)/i;
const INCOME_SUBJECT_RE = /(dep[oó]sito|cr[eé]dito|abono|acreditaci[oó]n|transferencia recibida|recibiste|reembolso|devoluci[oó]n)/i;
const pad2 = (n: string) => n.padStart(2, '0');

const tableItem = (
    email: RawEmail, currencyToken: string, amountRaw: string, day: string, month: string, year: string,
    merchant: string, defaultCurrency: string,
): BankInboxItem | null => {
    const amount = parseAmount(amountRaw);
    if (!(amount > 0)) return null;
    return {
        id: email.id,
        type: INCOME_SUBJECT_RE.test(email.subject) ? 'income' : 'expense',
        amount,
        currency: normCurrency(currencyToken, defaultCurrency),
        date: `${year}-${pad2(month)}-${pad2(day)}`,
        merchant: maskNumbers(merchant),
        subject: maskNumbers(email.subject).slice(0, 140),
        receivedAt: email.receivedAt,
    };
};

/** undefined = not a table email; null = table email with nothing to import. */
const parseTableEmail = (email: RawEmail, flat: string, defaultCurrency: string): BankInboxItem | null | undefined => {
    const card = CARD_TABLE_RE.exec(flat);
    if (card) {
        const [, column, cur, amount, day, month, year, merchantRaw, status] = card;
        if (!APPROVED_RE.test(status)) return null; // declined/reversed: no money moved
        const merchant = tidyMerchant(merchantRaw);
        return tableItem(email, cur, amount, day, month, year, /cajero/i.test(column) ? `Retiro cajero ${merchant}` : merchant, defaultCurrency);
    }
    const transfer = TRANSFER_TABLE_RE.exec(flat);
    if (transfer) {
        const [, , cur, amount, day, month, year, channel] = transfer;
        const incoming = INCOME_SUBJECT_RE.test(email.subject);
        return tableItem(email, cur, amount, day, month, year, `Transferencia ${incoming ? 'recibida' : 'enviada'} · ${tidyMerchant(channel)}`, defaultCurrency);
    }
    return ANY_TABLE_RE.test(flat) ? null : undefined;
};

/** Marketing from the bank ("gana RD$400", "- Publicidad"): never a movement. */
const PROMO_RE = /publicidad|promoci[oó]n|\bgana\b|\bofertas?\b|sorteo|concurso|\breto\b/i;

/**
 * Payment gateway receipt with a bullet list (AZUL, used by many local merchants):
 *   Te informamos que la transacción realizada en Universidad APEC con el número
 *   de orden #A001 ha sido aprobada con éxito.
 *   - Fecha: 20/11/2026   - Monto: RD$ 11,336.67
 */
const RECEIPT_RE = /transacci[oó]n realizada en (.{2,60}?) con (?:el )?n[uú]mero de orden\b.{0,40}? ha sido (\p{L}+)/iu;
const RECEIPT_DATE_RE = new RegExp(`Fecha:? ${DATE}`, 'i');

const parseReceiptEmail = (email: RawEmail, flat: string, defaultCurrency: string): BankInboxItem | null | undefined => {
    const m = RECEIPT_RE.exec(flat);
    if (!m) return undefined;
    if (!APPROVED_RE.test(m[2])) return null;
    const money = findAmount(flat, defaultCurrency);
    const date = RECEIPT_DATE_RE.exec(flat);
    if (!money || !(money.amount > 0) || !date) return null;
    const [, day, month, year] = date;
    return {
        id: email.id,
        type: 'expense',
        amount: money.amount,
        currency: money.currency,
        date: `${year}-${pad2(month)}-${pad2(day)}`,
        merchant: maskNumbers(tidyMerchant(m[1])),
        subject: maskNumbers(email.subject).slice(0, 140),
        receivedAt: email.receivedAt,
    };
};

export const parseBankEmail = (email: RawEmail, defaultCurrency: string): BankInboxItem | null => {
    if (PROMO_RE.test(email.subject)) return null;
    const text = `${email.subject}\n${email.body.replace(/\u00a0/g, ' ')}`;
    const flat = text.replace(/\s+/g, ' ');

    const table = parseTableEmail(email, flat, defaultCurrency);
    if (table !== undefined) return table;
    const receipt = parseReceiptEmail(email, flat, defaultCurrency);
    if (receipt !== undefined) return receipt;

    const money = findAmount(flat, defaultCurrency);
    if (!money || !(money.amount > 0)) return null;
    return {
        id: email.id,
        type: INCOME_RE.test(email.subject) || INCOME_RE.test(flat.slice(0, 400)) ? 'income' : 'expense',
        amount: money.amount,
        currency: money.currency,
        date: toDateStr(new Date(email.receivedAt)),
        merchant: maskNumbers(tidyMerchant(findMerchant(text))),
        subject: maskNumbers(email.subject).slice(0, 140),
        receivedAt: email.receivedAt,
    };
};
