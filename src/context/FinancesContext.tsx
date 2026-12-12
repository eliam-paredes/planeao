/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import type { FinanceCategory, FinancesData, Transaction } from '../types/finance';
import { saveToLocal, loadFromLocal, STORAGE_KEYS } from './LocalSave';
import { DEFAULT_FINANCES, SAVINGS_CATEGORY_ID, normalizeFinances } from '../utils/finance';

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
    /** Hides Gmail messages from future imports. */
    dismissGmail: (messageIds: string[]) => void;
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
            transactions: prev.transactions.map(t => (t.id === id ? { ...t, ...input } : t)),
        }));
    };

    const deleteTransaction = (id: string) => {
        setData(prev => ({ ...prev, transactions: prev.transactions.filter(t => t.id !== id) }));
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

    const dismissGmail = (messageIds: string[]) => {
        setData(prev => ({
            ...prev,
            gmailDismissed: [...new Set([...prev.gmailDismissed, ...messageIds])].slice(-500),
        }));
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
            dismissGmail,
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
