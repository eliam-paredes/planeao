import React, { useMemo, useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import { useFinances } from '../../context/FinancesContext';
import { useBankInbox } from '../../context/BankInbox';
import type { BankInboxItem } from '../../types/finance';
import { formatMoney, formatShortDate, suggestCategoryId } from '../../utils/finance';

/**
 * Imports bank movements from the user's Gmail alerts. Nothing is added to the
 * books until it's confirmed here (with the category picked).
 */
const BankInboxPanel: React.FC = () => {
    const { transactions, categories, settings, gmailDismissed, addTransaction, dismissGmail, getCategory } = useFinances();
    const { connected, connect, sync, items, lastSync, status, error } = useBankInbox(settings.currency);
    const [chosen, setChosen] = useState<Record<string, string>>({});

    const hidden = useMemo(
        () => new Set([...gmailDismissed, ...transactions.map(t => t.externalId).filter(Boolean) as string[]]),
        [gmailDismissed, transactions],
    );
    const pending = items.filter(i => !hidden.has(i.id));

    const categoryFor = (item: BankInboxItem) =>
        chosen[item.id] ?? suggestCategoryId(item, transactions, categories);

    const confirm = (item: BankInboxItem) => {
        const categoryId = categoryFor(item);
        if (!categoryId) return;
        addTransaction({
            type: item.type,
            amount: item.amount,
            date: item.date,
            categoryId,
            note: item.merchant || item.subject,
            source: 'gmail',
            externalId: item.id,
        });
    };

    const busy = status === 'connecting' || status === 'syncing';
    const lastSyncLabel = lastSync
        ? new Date(lastSync).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })
        : null;

    return (
        <section className={`fin-inbox glass-panel ${pending.length ? 'has-items' : ''}`} aria-label="Movimientos desde Gmail">
            <header className="fin-inbox-header">
                <GoogleIcon name={pending.length ? 'mark_email_unread' : 'mail'} size={20} />
                {pending.length > 0 ? (
                    <>
                        <span>Por revisar desde Gmail</span>
                        <span className="fin-inbox-count">{pending.length}</span>
                    </>
                ) : (
                    <span className="fin-inbox-hint">
                        {status === 'syncing' ? 'Buscando movimientos en Gmail…'
                            : connected && lastSyncLabel ? `Gmail al día · revisado a las ${lastSyncLabel}`
                                : 'Importa los movimientos que tu banco te envía por correo'}
                    </span>
                )}
                <span style={{ flex: 1 }} />
                {pending.length > 1 && (
                    <button className="glass-button fin-small" onClick={() => pending.forEach(confirm)} disabled={busy}>
                        <GoogleIcon name="done_all" size={16} /> Confirmar todos
                    </button>
                )}
                {connected ? (
                    <button className="fin-icon-button" onClick={sync} disabled={busy} title="Buscar movimientos nuevos">
                        <GoogleIcon name="sync" size={20} className={busy ? 'fin-spin' : ''} />
                    </button>
                ) : (
                    <button className="glass-button fin-small" onClick={connect} disabled={busy}>
                        <GoogleIcon name="link" size={16} /> {status === 'connecting' ? 'Conectando…' : lastSync ? 'Reconectar Gmail' : 'Conectar Gmail'}
                    </button>
                )}
            </header>

            {error && <p className="fin-inbox-error">{error}</p>}

            {pending.map(item => {
                const categoryId = categoryFor(item);
                const cat = getCategory(categoryId);
                const otherCurrency = item.currency && item.currency !== settings.currency;
                return (
                    <div key={item.id} className="fin-inbox-row">
                        <span className="fin-cat-icon" style={{ background: `${cat?.color ?? '#64748b'}26`, color: cat?.color ?? '#64748b' }}>
                            <GoogleIcon name={cat?.icon ?? 'help'} size={20} />
                        </span>
                        <span className="fin-tx-main">
                            <span className="fin-tx-title" title={item.subject}>{item.merchant || item.subject || 'Movimiento'}</span>
                            <span className="fin-tx-sub">
                                {formatShortDate(item.date)}
                                {otherCurrency && (
                                    <span className="fin-inbox-tag" title={`El correo está en ${item.currency}; se guardará el monto sin convertir.`}>
                                        {item.currency}
                                    </span>
                                )}
                            </span>
                        </span>
                        <select
                            className="glass-input fin-inbox-select"
                            value={categoryId}
                            onChange={e => setChosen(prev => ({ ...prev, [item.id]: e.target.value }))}
                            aria-label="Categoría"
                        >
                            {categories.filter(c => c.type === item.type).map(c => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                        </select>
                        <span className={`fin-tx-amount ${item.type === 'income' ? 'fin-pos' : 'fin-neg'}`}>
                            {item.type === 'income' ? '+' : '−'}{formatMoney(item.amount, otherCurrency ? item.currency : settings.currency)}
                        </span>
                        <button className="fin-icon-button fin-inbox-ok" onClick={() => confirm(item)} title="Confirmar">
                            <GoogleIcon name="check" size={20} />
                        </button>
                        <button className="fin-icon-button" onClick={() => dismissGmail([item.id])} title="Descartar">
                            <GoogleIcon name="close" size={20} />
                        </button>
                    </div>
                );
            })}
        </section>
    );
};

export default BankInboxPanel;
