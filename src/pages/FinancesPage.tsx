import React, { useState } from 'react';
import '../styles/Layout.css';
import '../styles/Finances.css';
import GoogleIcon from '../components/GoogleIcon';
import ImportExportButtons from '../components/ImportExportButtons';
import TransactionsTab from '../components/Finances/TransactionsTab';
import BudgetsTab from '../components/Finances/BudgetsTab';
import CategoriesTab from '../components/Finances/CategoriesTab';
import FinanceOverview from '../components/Finances/FinanceOverview';
import { useFinances } from '../context/FinancesContext';
import { CURRENCIES, currentMonthKey, formatMonthLabel, shiftMonth } from '../utils/finance';

type Tab = 'transactions' | 'budgets' | 'categories';

const TABS: { id: Tab; label: string; icon: string }[] = [
    { id: 'transactions', label: 'Movimientos', icon: 'receipt_long' },
    { id: 'budgets', label: 'Presupuestos', icon: 'donut_large' },
    { id: 'categories', label: 'Categorías', icon: 'category' },
];

const FinancesPage: React.FC = () => {
    const { settings, setCurrency } = useFinances();
    const [tab, setTab] = useState<Tab>('transactions');
    const [monthKey, setMonthKey] = useState(currentMonthKey());
    const currency = settings.currency;
    const isCurrentMonth = monthKey === currentMonthKey();

    return (
        <div className="page-container finances-page">
            <header className="page-header">
                <div>
                    <h1 className="finances-page-title">Finanzas</h1>
                    <p>Controla tus ingresos, gastos y presupuestos.</p>
                </div>
                <div className="fin-header-actions">
                    <select
                        className="glass-input fin-currency-select"
                        value={currency}
                        onChange={e => setCurrency(e.target.value)}
                        title="Moneda"
                    >
                        {CURRENCIES.map(c => <option key={c} value={c}>{c === 'DOP' ? 'RD$ · Peso dominicano' : 'US$ · Dólar'}</option>)}
                    </select>
                    <ImportExportButtons page="finances" />
                </div>
            </header>

            <div className="fin-month-nav">
                <button className="fin-icon-button" onClick={() => setMonthKey(m => shiftMonth(m, -1))} title="Mes anterior">
                    <GoogleIcon name="chevron_left" size={22} />
                </button>
                <h2>{formatMonthLabel(monthKey)}</h2>
                <button className="fin-icon-button" onClick={() => setMonthKey(m => shiftMonth(m, 1))} title="Mes siguiente">
                    <GoogleIcon name="chevron_right" size={22} />
                </button>
                {!isCurrentMonth && (
                    <button className="glass-button fin-small" onClick={() => setMonthKey(currentMonthKey())}>Hoy</button>
                )}
            </div>

            <FinanceOverview monthKey={monthKey} onOpenBudgets={() => setTab('budgets')} />

            <nav className="fin-tabs" role="tablist">
                {TABS.map(t => (
                    <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
                        <GoogleIcon name={t.icon} size={18} />
                        <span>{t.label}</span>
                    </button>
                ))}
            </nav>

            {tab === 'transactions' && <TransactionsTab monthKey={monthKey} onMonthChange={setMonthKey} />}
            {tab === 'budgets' && <BudgetsTab monthKey={monthKey} />}
            {tab === 'categories' && <CategoriesTab />}
        </div>
    );
};

export default FinancesPage;
