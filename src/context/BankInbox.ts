import { useCallback, useEffect, useState } from 'react';
import { connectGmail } from '../firebase';
import type { BankInboxItem } from '../types/finance';
import { parseBankEmail } from '../utils/bankEmail';
import { fetchBankEmails, GmailAuthError } from '../utils/gmail';

/**
 * Reads bank alert emails straight from Gmail in the browser, with the OAuth
 * token Google gives when the user connects Gmail. The token only lives in
 * this tab's sessionStorage (~1h) and parsed emails only in memory: nothing
 * from Gmail is stored in Firebase until the user confirms a movement.
 */

const TOKEN_KEY = 'planeao-gmail-token';
const RESYNC_AFTER_MS = 5 * 60 * 1000;

type Token = { accessToken: string; expiresAt: number };

const readToken = (): Token | null => {
    try {
        const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY) ?? 'null') as Token | null;
        return t && t.expiresAt > Date.now() ? t : null;
    } catch {
        return null;
    }
};

const writeToken = (t: Token | null) => {
    if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    else sessionStorage.removeItem(TOKEN_KEY);
};

// Survives switching tabs/pages (the panel unmounts), not a reload.
let cache: { items: BankInboxItem[]; at: number } | null = null;

export type GmailStatus = 'idle' | 'connecting' | 'syncing' | 'error';

export const useBankInbox = (defaultCurrency: string) => {
    const [token, setToken] = useState<Token | null>(readToken);
    const [items, setItems] = useState<BankInboxItem[]>(cache?.items ?? []);
    const [lastSync, setLastSync] = useState<number | null>(cache?.at ?? null);
    const [status, setStatus] = useState<GmailStatus>('idle');
    const [error, setError] = useState('');

    const disconnect = useCallback(() => {
        writeToken(null);
        setToken(null);
    }, []);

    const runSync = useCallback(async (t: Token) => {
        setStatus('syncing');
        setError('');
        try {
            const emails = await fetchBankEmails(t.accessToken);
            const parsed = emails
                .map(e => parseBankEmail(e, defaultCurrency))
                .filter((i): i is BankInboxItem => i !== null);
            cache = { items: parsed, at: Date.now() };
            setItems(parsed);
            setLastSync(cache.at);
            setStatus('idle');
        } catch (e) {
            if (e instanceof GmailAuthError) disconnect();
            setError(e instanceof Error ? e.message : 'No se pudo leer Gmail.');
            setStatus('error');
        }
    }, [defaultCurrency, disconnect]);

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
            setError(
                code === 'auth/user-mismatch' ? 'Elige la misma cuenta de Google con la que iniciaste sesión en Planeao.'
                    : code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' ? ''
                        : e instanceof Error ? e.message : 'No se pudo conectar Gmail.',
            );
            setStatus(code === 'auth/popup-closed-by-user' ? 'idle' : 'error');
        }
    };

    const sync = () => {
        const t = readToken();
        if (t) runSync(t);
        else disconnect();
    };

    // Refresh on open when the cached result is stale and the token still works.
    useEffect(() => {
        const t = readToken();
        if (!t || (cache && Date.now() - cache.at < RESYNC_AFTER_MS)) return;
        const id = setTimeout(() => runSync(t), 0);
        return () => clearTimeout(id);
    }, [runSync]);

    return { connected: !!token, connect, sync, disconnect, items, lastSync, status, error };
};
