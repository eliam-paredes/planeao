import React, { useMemo, useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import TransactionModal from './TransactionModal';
import BankInboxPanel from './BankInboxPanel';
import { useFinances } from '../../context/FinancesContext';
import type { Transaction, TransactionType } from '../../types/finance';
import { formatDayLabel, formatMoney, monthKeyOf } from '../../utils/finance';

interface TransactionsTabProps {
    monthKey: string;
}

type TypeFilter = 'all' | TransactionType;

const TransactionsTab: React.FC<TransactionsTabProps> = ({ monthKey }) => {
    const { transactions, categories, settings, getCategory } = useFinances();
    const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
    const [categoryFilter, setCategoryFilter] = useState('all');
    const [search, setSearch] = useState('');
    const [editing, setEditing] = useState<Transaction | null>(null);
    const [creating, setCreating] = useState<TransactionType | null>(null);

    const groups = useMemo(() => {
        const q = search.trim().toLowerCase();
        const filtered = transactions
            .filter(t => monthKeyOf(t.date) === monthKey)
            .filter(t => typeFilter === 'all' || t.type === typeFilter)
            .filter(t => categoryFilter === 'all' || t.categoryId === categoryFilter)
            .filter(t => !q || t.note.toLowerCase().includes(q) || (getCategory(t.categoryId)?.name.toLowerCase().includes(q) ?? false))
            .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);

        const byDay = new Map<string, Transaction[]>();
        for (const t of filtered) {
            const list = byDay.get(t.date) ?? [];
            list.push(t);
            byDay.set(t.date, list);
        }
        return [...byDay.entries()];
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [transactions, monthKey, typeFilter, categoryFilter, search, categories]);

    const currency = settings.currency;

    return (
        <div className="fin-tab">
            <BankInboxPanel />

            <div className="fin-toolbar">
                <div className="fin-segmented">
                    {(['all', 'expense', 'income'] as TypeFilter[]).map(f => (
                        <button key={f} className={typeFilter === f ? 'active' : ''} onClick={() => { setTypeFilter(f); setCategoryFilter('all'); }}>
                            {f === 'all' ? 'Todos' : f === 'expense' ? 'Gastos' : 'Ingresos'}
                        </button>
                    ))}
                </div>
                <select className="glass-input fin-toolbar-select" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                    <option value="all">Todas las categorías</option>
                    {categories.filter(c => typeFilter === 'all' || c.type === typeFilter).map(c => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                </select>
                <input className="glass-input fin-toolbar-search" type="search" placeholder="Buscar…" value={search} onChange={e => setSearch(e.target.value)} />
                <span style={{ flex: 1 }} />
                <button className="glass-button fin-income-button" onClick={() => setCreating('income')}>
                    <GoogleIcon name="add" size={18} /> Ingreso
                </button>
                <button className="glass-button fin-primary-button" onClick={() => setCreating('expense')}>
                    <GoogleIcon name="add" size={18} /> Gasto
                </button>
            </div>

            {groups.length === 0 ? (
                <div className="fin-empty glass-panel">
                    <GoogleIcon name="receipt_long" size={40} />
                    <p>No hay movimientos en este mes{typeFilter !== 'all' || categoryFilter !== 'all' || search ? ' con estos filtros' : ''}.</p>
                    <button className="glass-button fin-primary-button" onClick={() => setCreating('expense')}>Registrar el primero</button>
                </div>
            ) : (
                <div className="fin-day-list">
                    {groups.map(([day, list]) => {
                        const dayTotal = list.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);
                        return (
                            <section key={day} className="fin-day glass-panel">
                                <header className="fin-day-header">
                                    <span>{formatDayLabel(day)}</span>
                                    <span className={dayTotal >= 0 ? 'fin-pos' : 'fin-neg'}>
                                        {dayTotal >= 0 ? '+' : '−'}{formatMoney(Math.abs(dayTotal), currency)}
                                    </span>
                                </header>
                                {list.map(t => {
                                    const cat = getCategory(t.categoryId);
                                    return (
                                        <button key={t.id} className="fin-tx-row" onClick={() => setEditing(t)}>
                                            <span className="fin-cat-icon" style={{ background: `${cat?.color ?? '#64748b'}26`, color: cat?.color ?? '#64748b' }}>
                                                <GoogleIcon name={cat?.icon ?? 'help'} size={20} />
                                            </span>
                                            <span className="fin-tx-main">
                                                <span className="fin-tx-title">{t.note || cat?.name || 'Sin categoría'}</span>
                                                <span className="fin-tx-sub">
                                                    {t.source === 'gmail' && <GoogleIcon name="mail" size={14} />}
                                                    {cat?.name ?? 'Sin categoría'}
                                                </span>
                                            </span>
                                            <span className={`fin-tx-amount ${t.type === 'income' ? 'fin-pos' : cat?.isSavings ? 'fin-sav' : 'fin-neg'}`}>
                                                {t.type === 'income' ? '+' : '−'}{formatMoney(t.amount, currency)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </section>
                        );
                    })}
                </div>
            )}

            {creating && <TransactionModal defaultType={creating} onClose={() => setCreating(null)} />}
            {editing && <TransactionModal transaction={editing} onClose={() => setEditing(null)} />}
        </div>
    );
};

export default TransactionsTab;
