/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { BankInboxItem, FinanceCategory, FinancesData, GmailSource, Transaction } from '../types/finance';
import { saveToLocal, loadFromLocal, STORAGE_KEYS } from './LocalSave';
import { DEFAULT_FINANCES, SAVINGS_CATEGORY_ID, normalizeFinances, suggestCategoryId } from '../utils/finance';
import { GMAIL_PARSER_VERSION } from '../utils/bankEmail';

export type TransactionInput = Omit<Transaction, 'id' | 'createdAt'>;
export type CategoryInput = Omit<FinanceCategory, 'id'>;

interface FinancesContextType extends FinancesData {
    addTransaction: (input: TransactionInput) => void;
    updateTransaction: (id: string, input: TransactionInput) => void;
    deleteTransaction: (id: string) => void;

    setBudget: (categoryId: string, limit: number) => void;

    /** Returns the id of the new category. */
    addCategory: (input: CategoryInput) => string;
    updateCategory: (id: string, input: CategoryInput) => void;
    /** Moves the category's transactions to `fallbackId` before deleting it. */
    deleteCategory: (id: string, fallbackId: string) => void;

    setCurrency: (currency: string) => void;
    setGmailSources: (sources: GmailSource[]) => void;
    /**
     * Adds Gmail movements not imported (or deleted) before, and re-parses ones
     * from an older parser (`rejectedIds`: emails that no longer yield a movement,
     * e.g. declined charges). Idempotent.
     */
    importFromGmail: (items: BankInboxItem[], rejectedIds?: string[]) => void;
    getCategory: (id: string) => FinanceCategory | undefined;
}

const FinancesContext = createContext<FinancesContextType | undefined>(undefined);

// Firebase RTDB rejects `undefined` values, so strip them before saving.
const stripUndefined = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const FinancesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [data, setData] = useState<FinancesData>(() =>
        normalizeFinances(loadFromLocal<FinancesData>(STORAGE_KEYS.FINANCES, DEFAULT_FINANCES))
    );

    useEffect(() => {
        saveToLocal(STORAGE_KEYS.FINANCES, stripUndefined(data));
    }, [data]);

    const addTransaction = (input: TransactionInput) => {
        const tx: Transaction = { ...input, id: crypto.randomUUID(), createdAt: Date.now() };
        setData(prev => ({ ...prev, transactions: [...prev.transactions, tx] }));
    };

    const updateTransaction = (id: string, input: TransactionInput) => {
        setData(prev => ({
            ...prev,
            transactions: prev.transactions.map(t => {
                if (t.id !== id) return t;
                const next = { ...t, ...input };
                // The user picked a category: imports must not overwrite it anymore.
                if (t.categoryAuto && input.categoryId !== t.categoryId) next.categoryAuto = false;
                return next;
            }),
        }));
    };

    const deleteTransaction = (id: string) => {
        setData(prev => {
            const removed = prev.transactions.find(t => t.id === id);
            return {
                ...prev,
                transactions: prev.transactions.filter(t => t.id !== id),
                // A deleted Gmail movement must not come back on the next sync.
                gmailDismissed: removed?.externalId
                    ? [...prev.gmailDismissed, removed.externalId].slice(-500)
                    : prev.gmailDismissed,
            };
        });
    };

    const setBudget = (categoryId: string, limit: number) => {
        setData(prev => {
            const others = prev.budgets.filter(b => b.categoryId !== categoryId);
            return { ...prev, budgets: limit > 0 ? [...others, { categoryId, limit }] : others };
        });
    };

    const addCategory = (input: CategoryInput): string => {
        const id = crypto.randomUUID();
        setData(prev => ({ ...prev, categories: [...prev.categories, { ...input, id }] }));
        return id;
    };

    const updateCategory = (id: string, input: CategoryInput) => {
        setData(prev => ({
            ...prev,
            categories: prev.categories.map(c => (c.id === id ? { ...c, ...input } : c)),
        }));
    };

    const deleteCategory = (id: string, fallbackId: string) => {
        if (id === SAVINGS_CATEGORY_ID) return; // built-in, required by the savings goal
        setData(prev => ({
            ...prev,
            categories: prev.categories.filter(c => c.id !== id),
            budgets: prev.budgets.filter(b => b.categoryId !== id),
            transactions: prev.transactions.map(t => (t.categoryId === id ? { ...t, categoryId: fallbackId } : t)),
        }));
    };

    const setCurrency = (currency: string) => {
        setData(prev => ({ ...prev, settings: { ...prev.settings, currency } }));
    };

    const setGmailSources = (sources: GmailSource[]) => {
        const clean = sources
            .map(s => ({ label: s.label.trim(), ...(s.categoryId ? { categoryId: s.categoryId } : {}) }))
            .filter(s => s.label);
        setData(prev => ({ ...prev, settings: { ...prev.settings, gmailSources: clean.length ? clean : undefined } }));
    };

    const importFromGmail = (items: BankInboxItem[], rejectedIds: string[] = []) => {
        setData(prev => {
            const pickCategory = (item: BankInboxItem, history: Transaction[]) =>
                item.categoryId && prev.categories.some(c => c.id === item.categoryId && c.type === item.type)
                    ? item.categoryId
                    : suggestCategoryId(item, history, prev.categories);
            const byId = new Map(items.map(i => [i.id, i]));
            const rejected = new Set(rejectedIds);
            let changed = false;

            // Re-parse transactions imported by an older parser: fix the fields it
            // got wrong, keep a category the user chose, drop declined charges.
            const transactions: Transaction[] = [];
            for (const t of prev.transactions) {
                const outdated = t.source === 'gmail' && t.externalId && (t.importVersion ?? 1) < GMAIL_PARSER_VERSION;
                if (!outdated) {
                    transactions.push(t);
                    continue;
                }
                if (rejected.has(t.externalId!)) {
                    changed = true;
                    continue;
                }
                const item = byId.get(t.externalId!);
                if (!item) {
                    transactions.push(t); // email out of the sync window: leave as is
                    continue;
                }
                changed = true;
                const note = item.merchant || item.subject;
                // Re-guess categories the import guessed; keep ones the user chose.
                const keepCategory = t.type === item.type && t.categoryAuto === false;
                transactions.push({
                    ...t,
                    type: item.type,
                    amount: item.amount,
                    date: item.date,
                    note,
                    categoryId: keepCategory ? t.categoryId : pickCategory(item, []) || t.categoryId,
                    categoryAuto: keepCategory ? false : true,
                    importVersion: GMAIL_PARSER_VERSION,
                });
            }

            const known = new Set([...prev.gmailDismissed, ...prev.transactions.map(t => t.externalId)]);
            const added: Transaction[] = [];
            for (const item of items) {
                if (known.has(item.id)) continue;
                const categoryId = pickCategory(item, [...transactions, ...added]);
                if (!categoryId) continue;
                added.push({
                    id: crypto.randomUUID(),
                    createdAt: item.receivedAt || Date.now(),
                    type: item.type,
                    amount: item.amount,
                    date: item.date,
                    categoryId,
                    note: item.merchant || item.subject,
                    source: 'gmail',
                    externalId: item.id,
                    importVersion: GMAIL_PARSER_VERSION,
                    categoryAuto: true,
                });
            }

            if (!changed && added.length === 0) return prev;
            return { ...prev, transactions: [...transactions, ...added] };
        });
    };

    const getCategory = (id: string) => data.categories.find(c => c.id === id);

    return (
        <FinancesContext.Provider value={{
            ...data,
            addTransaction,
            updateTransaction,
            deleteTransaction,
            setBudget,
            addCategory,
            updateCategory,
            deleteCategory,
            setCurrency,
            setGmailSources,
            importFromGmail,
            getCategory,
        }}>
            {children}
        </FinancesContext.Provider>
    );
};

export const useFinances = () => {
    const context = useContext(FinancesContext);
    if (!context) {
        throw new Error('useFinances must be used within a FinancesProvider');
    }
    return context;
};
