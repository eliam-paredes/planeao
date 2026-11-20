import React, { useState } from 'react';
import FinanceModal from './FinanceModal';
import { useFinances } from '../../context/FinancesContext';
import type { Transaction, TransactionType } from '../../types/finance';
import { todayStr } from '../../utils/finance';

interface TransactionModalProps {
    transaction?: Transaction;
    defaultType?: TransactionType;
    defaultCategoryId?: string;
    onClose: () => void;
}

const TransactionModal: React.FC<TransactionModalProps> = ({ transaction, defaultType = 'expense', defaultCategoryId, onClose }) => {
    const { categories, addTransaction, updateTransaction, deleteTransaction } = useFinances();

    const [type, setType] = useState<TransactionType>(transaction?.type ?? defaultType);
    const [amount, setAmount] = useState(transaction ? String(transaction.amount) : '');
    const [date, setDate] = useState(transaction?.date ?? todayStr());
    const [note, setNote] = useState(transaction?.note ?? '');
    const typeCategories = categories.filter(c => c.type === type);
    const [categoryId, setCategoryId] = useState(transaction?.categoryId ?? defaultCategoryId ?? typeCategories.find(c => !c.isSavings)?.id ?? '');

    const changeType = (t: TransactionType) => {
        setType(t);
        const first = categories.find(c => c.type === t && !c.isSavings);
        setCategoryId(first?.id ?? '');
    };

    const parsedAmount = Number(amount);
    const isValid = parsedAmount > 0 && !!date && !!categoryId;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (!isValid) return;
        const input = { type, amount: parsedAmount, date, categoryId, note: note.trim() };
        if (transaction) {
            updateTransaction(transaction.id, input);
        } else {
            addTransaction(input);
        }
        onClose();
    };

    const handleDelete = () => {
        if (transaction && window.confirm('¿Eliminar este movimiento?')) {
            deleteTransaction(transaction.id);
            onClose();
        }
    };

    return (
        <FinanceModal title={transaction ? 'Editar movimiento' : 'Nuevo movimiento'} onClose={onClose}>
            <form className="fin-form" onSubmit={handleSubmit}>
                <div className="fin-type-toggle">
                    <button type="button" className={type === 'expense' ? 'active expense' : ''} onClick={() => changeType('expense')}>
                        Gasto / Ahorro
                    </button>
                    <button type="button" className={type === 'income' ? 'active income' : ''} onClick={() => changeType('income')}>
                        Ingreso
                    </button>
                </div>

                <label className="fin-field">
                    <span>Monto</span>
                    <input
                        className="glass-input fin-amount-input"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="any"
                        value={amount}
                        onChange={e => setAmount(e.target.value)}
                        placeholder="0"
                        autoFocus
                        required
                    />
                </label>

                <div className="fin-field-row">
                    <label className="fin-field">
                        <span>Fecha</span>
                        <input className="glass-input" type="date" value={date} onChange={e => setDate(e.target.value)} required />
                    </label>
                    <label className="fin-field">
                        <span>Categoría</span>
                        <select className="glass-input" value={categoryId} onChange={e => setCategoryId(e.target.value)} required>
                            {typeCategories.map(c => (
                                <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                        </select>
                    </label>
                </div>

                <label className="fin-field">
                    <span>Nota (opcional)</span>
                    <input className="glass-input" type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="Ej: almuerzo con el equipo" />
                </label>

                <div className="fin-form-actions">
                    {transaction && (
                        <button type="button" className="glass-button fin-danger-button" onClick={handleDelete}>Eliminar</button>
                    )}
                    <span style={{ flex: 1 }} />
                    <button type="button" className="glass-button" onClick={onClose}>Cancelar</button>
                    <button type="submit" className="glass-button fin-primary-button" disabled={!isValid}>
                        {transaction ? 'Guardar' : 'Agregar'}
                    </button>
                </div>
            </form>
        </FinanceModal>
    );
};

export default TransactionModal;
