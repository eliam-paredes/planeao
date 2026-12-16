/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { connectGmail } from '../firebase';
import type { BankInboxItem } from '../types/finance';
import { parseBankEmail } from '../utils/bankEmail';
import { fetchLabelledEmails, findUnlabelled, GmailAuthError } from '../utils/gmail';
import { GMAIL_PARSER_VERSION } from '../utils/bankEmail';
import { useFinances } from './FinancesContext';
import { initialSyncDone } from './OnlineSave';
import { formatMoney } from '../utils/finance';

/**
 * Card charges in another currency (e.g. a US$ subscription) are converted to
 * the app's currency with today's rate, keeping the original in the note.
 * Public rates API: the request carries no user data.
 */
const convertCurrency = async (items: BankInboxItem[], target: string): Promise<BankInboxItem[]> => {
    const foreign = [...new Set(items.map(i => i.currency).filter(c => c && c !== target))];
    if (foreign.length === 0) return items;
    const rates: Record<string, number> = {};
    await Promise.all(foreign.map(async from => {
        try {
            const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`);
            const rate = Number((await res.json())?.rates?.[target]);
            if (rate > 0) rates[from] = rate;
        } catch {
            // No rate: keep the original amount, flagged in the note.
        }
    }));
    return items.map(i => {
        if (!i.currency || i.currency === target) return i;
        const original = formatMoney(i.amount, i.currency);
        const rate = rates[i.currency];
        const label = i.merchant || i.subject;
        return rate
            ? { ...i, amount: Math.round(i.amount * rate * 100) / 100, currency: target, merchant: `${label} (${original})` }
            : { ...i, merchant: `${label} (${original}, sin convertir)` };
    });
};

/**
 * Reads the bank's alert emails straight from Gmail, in the browser, every time
 * the app opens (and when it comes back to the foreground), and imports new
 * movements automatically. Emails are never sent anywhere; only the resulting
 * transactions are saved, like any other.
 *
 * Google gives a browser app a ~1h token and no refresh token, and popups need
 * a click: once it expires the user has to press "Reconectar Gmail".
 */

const TOKEN_KEY = 'planeao-gmail-token';
const RESYNC_AFTER_MS = 5 * 60 * 1000;

type Token = { accessToken: string; expiresAt: number };

const readToken = (): Token | null => {
    try {
        const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null;
        return t && t.expiresAt > Date.now() ? t : null;
    } catch {
        return null;
    }
};

/**
 * Emails that yielded no movement (declined, promo…) under the current parser,
 * so later syncs don't download them again. Reset when the parser changes.
 */
const IGNORED_KEY = 'planeao-gmail-ignored';

const readIgnored = (): Set<string> => {
    try {
        const v = JSON.parse(localStorage.getItem(IGNORED_KEY) ?? 'null') as { v: number; ids: string[] } | null;
        return new Set(v?.v === GMAIL_PARSER_VERSION ? v.ids : []);
    } catch {
        return new Set();
    }
};

const writeIgnored = (ids: Set<string>) =>
    localStorage.setItem(IGNORED_KEY, JSON.stringify({ v: GMAIL_PARSER_VERSION, ids: [...ids].slice(-1000) }));

const writeToken = (t: Token) => localStorage.setItem(TOKEN_KEY, JSON.stringify(t));

/** Gmail was connected on this device before, but the token is gone/expired. */
const hadToken = () => localStorage.getItem(TOKEN_KEY) !== null;

export type GmailStatus = 'idle' | 'connecting' | 'syncing' | 'error';

interface GmailSyncContextType {
    connected: boolean;
    /** Was connected before, the 1h permission ran out: needs a click to reconnect. */
    expired: boolean;
    status: GmailStatus;
    error: string;
    lastSync: number | null;
    /** Movements added by the last sync. */
    lastImported: number;
    /** What the last sync saw, to explain an import that added nothing. */
    lastStats: SyncStats | null;
    connect: () => Promise<void>;
    sync: () => void;
    /** Forgets the emails skipped before and reads the whole label again. */
    rescan: () => void;
}

export interface SyncStats {
    /** Emails under the labels in the sync window. */
    listed: number;
    /** Skipped because already imported as a transaction. */
    imported: number;
    /** Skipped because the user deleted the movement it made. */
    deleted: number;
    /** Skipped because an earlier sync found no movement in it. */
    ignored: number;
    /** Downloaded and read now. */
    read: number;
    /** Read now but not a movement (declined, promo, unknown format). */
    rejected: number;
}

const GmailSyncContext = createContext<GmailSyncContextType | undefined>(undefined);

export const GmailSyncProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const { settings, transactions, gmailDismissed, importFromGmail } = useFinances();
    const [token, setToken] = useState<Token | null>(readToken);
    const [status, setStatus] = useState<GmailStatus>('idle');
    const [error, setError] = useState('');
    const [lastSync, setLastSync] = useState<number | null>(null);
    const [lastImported, setLastImported] = useState(0);
    const [lastStats, setLastStats] = useState<SyncStats | null>(null);
    const running = useRef(false);

    // Latest finance data for the async sync without re-creating it on every change.
    const sources = settings.gmailSources;
    const latest = useRef({ currency: settings.currency, sources, transactions, gmailDismissed, importFromGmail });
    useEffect(() => {
        latest.current = { currency: settings.currency, sources, transactions, gmailDismissed, importFromGmail };
    });

    const runSync = useCallback(async (t: Token) => {
        if (running.current || !latest.current.sources?.length) return;
        running.current = true;
        setStatus('syncing');
        setError('');
        try {
            await initialSyncDone;
            const sourceList = latest.current.sources ?? [];
            // Only download emails not handled yet by the current parser.
            const ignored = readIgnored();
            const handled = new Set([
                ...latest.current.gmailDismissed,
                ...latest.current.transactions
                    .filter(x => x.source === 'gmail' && x.importVersion === GMAIL_PARSER_VERSION)
                    .map(x => x.externalId),
            ]);
            const { emails, listedIds, labelIds, missing } = await fetchLabelledEmails(
                t.accessToken,
                sourceList.map(s => s.label),
                id => ignored.has(id) || handled.has(id),
            );
            if (labelIds.length === 0) throw new Error(`No encontré ${missing.length > 1 ? 'las etiquetas' : 'la etiqueta'} "${missing.join('", "')}" en este Gmail. ¿Iniciaste sesión con la cuenta correcta?`);
            const categoryOf = new Map(sourceList.map(s => [s.label, s.categoryId]));
            const { currency, transactions: txs, gmailDismissed: dismissed, importFromGmail: doImport } = latest.current;
            const results = emails.map(e => {
                const item = parseBankEmail(e, currency);
                const categoryId = categoryOf.get(e.label);
                return { id: e.id, item: item && categoryId ? { ...item, categoryId } : item };
            });
            const parsed = results.map(r => r.item).filter((i): i is BankInboxItem => i !== null);
            const rejectedIds = results.filter(r => r.item === null).map(r => r.id);
            // Local-only debug aid: which emails the parser could not read.
            if (rejectedIds.length) console.info('[Gmail] correos sin movimiento:', emails.filter(e => rejectedIds.includes(e.id)).map(e => e.subject));
            const readIds = new Set(emails.map(e => e.id));
            const skippedIds = listedIds.filter(id => !readIds.has(id));
            const importedIds = new Set(latest.current.transactions.map(x => x.externalId));
            const dismissedIds = new Set(latest.current.gmailDismissed);
            const imported = skippedIds.filter(id => importedIds.has(id)).length;
            const deleted = skippedIds.filter(id => !importedIds.has(id) && dismissedIds.has(id)).length;
            setLastStats({ listed: listedIds.length, imported, deleted, ignored: skippedIds.length - imported - deleted, read: emails.length, rejected: rejectedIds.length });
            rejectedIds.forEach(id => ignored.add(id));
            writeIgnored(ignored);
            // Old imports whose email isn't in this sync: drop them if it isn't in the label.
            const seen = new Set(listedIds);
            const orphanIds = latest.current.transactions
                .filter(x => x.source === 'gmail' && x.externalId && !seen.has(x.externalId) && (x.importVersion ?? 1) < GMAIL_PARSER_VERSION)
                .map(x => x.externalId!);
            if (orphanIds.length) rejectedIds.push(...await findUnlabelled(t.accessToken, orphanIds, labelIds));
            const items = await convertCurrency(parsed, currency);
            const known = new Set([...dismissed, ...txs.map(x => x.externalId)]);
            setLastImported(items.filter(i => !known.has(i.id)).length);
            doImport(items, rejectedIds);
            setLastSync(Date.now());
            setStatus('idle');
            if (missing.length) setError(`No encontré ${missing.length > 1 ? 'las etiquetas' : 'la etiqueta'} "${missing.join('", "')}"; las demás se leyeron bien.`);
        } catch (e) {
            if (e instanceof GmailAuthError) setToken(null);
            setError(e instanceof Error ? e.message : 'No se pudo leer Gmail.');
            setStatus('error');
        } finally {
            running.current = false;
        }
    }, []);

    const connect = async () => {
        setStatus('connecting');
        setError('');
        try {
            const t = await connectGmail();
            writeToken(t);
            setToken(t);
            await runSync(t);
        } catch (e) {
            const code = (e as { code?: string })?.code;
            const cancelled = code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
            setError(
                cancelled ? ''
                    : code === 'auth/user-mismatch' ? 'Elige la misma cuenta de Google con la que iniciaste sesión en Planeao.'
                        : e instanceof Error ? e.message : 'No se pudo conectar Gmail.',
            );
            setStatus(cancelled ? 'idle' : 'error');
        }
    };

    const rescan = () => {
        localStorage.removeItem(IGNORED_KEY);
        sync();
    };

    const sync = () => {
        const t = readToken();
        if (t) runSync(t);
        else setToken(null);
    };

    // Sources changed: read Gmail again right away.
    const sourcesKey = JSON.stringify(sources ?? []);
    const prevSources = useRef(sourcesKey);
    useEffect(() => {
        if (prevSources.current === sourcesKey) return;
        prevSources.current = sourcesKey;
        const t = readToken();
        if (t) runSync(t);
    }, [sourcesKey, runSync]);

    // Read Gmail on open and whenever the app comes back to the foreground.
    const lastSyncRef = useRef<number>(0);
    useEffect(() => {
        if (lastSync) lastSyncRef.current = lastSync;
    }, [lastSync]);

    useEffect(() => {
        const maybeSync = () => {
            const t = readToken();
            if (!t) {
                setToken(null);
                return;
            }
            if (Date.now() - lastSyncRef.current > RESYNC_AFTER_MS) runSync(t);
        };
        const id = setTimeout(maybeSync, 0);
        const onVisible = () => document.visibilityState === 'visible' && maybeSync();
        document.addEventListener('visibilitychange', onVisible);
        return () => {
            clearTimeout(id);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [runSync]);

    return (
        <GmailSyncContext.Provider value={{ connected: !!token, expired: !token && hadToken(), status, error, lastSync, lastImported, lastStats, connect, sync, rescan }}>
            {children}
        </GmailSyncContext.Provider>
    );
};

export const useGmailSync = () => {
    const context = useContext(GmailSyncContext);
    if (!context) throw new Error('useGmailSync must be used within a GmailSyncProvider');
    return context;
};
