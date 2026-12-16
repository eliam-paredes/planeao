import React, { useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import { useGmailSync } from '../../context/GmailSyncContext';
import { useFinances } from '../../context/FinancesContext';
import type { GmailSource } from '../../types/finance';

/** Gmail labels to read (each with an optional fixed category). */
const SourcesEditor: React.FC<{ initial: GmailSource[]; onDone: () => void; canCancel: boolean }> = ({ initial, onDone, canCancel }) => {
    const { categories, setGmailSources } = useFinances();
    const [rows, setRows] = useState<GmailSource[]>(initial.length ? initial : [{ label: '' }]);
    const update = (i: number, patch: Partial<GmailSource>) =>
        setRows(prev => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    const valid = rows.some(r => r.label.trim());

    const save = (e: React.FormEvent) => {
        e.preventDefault();
        if (!valid) return;
        setGmailSources(rows);
        onDone();
    };

    return (
        <form className="fin-sources" onSubmit={save}>
            <p className="fin-inbox-hint">
                Etiquetas de Gmail de donde leer movimientos. Si eliges una categoría, todo lo de esa etiqueta va ahí;
                si no, se adivina por comercio.
            </p>
            {rows.map((row, i) => (
                <div key={i} className="fin-source-row">
                    <GoogleIcon name="label" size={18} />
                    <input
                        className="glass-input fin-inbox-label-input"
                        value={row.label}
                        onChange={e => update(i, { label: e.target.value })}
                        placeholder="Nombre de la etiqueta"
                        aria-label="Etiqueta de Gmail"
                    />
                    <GoogleIcon name="arrow_forward" size={16} />
                    <select
                        className="glass-input fin-inbox-select"
                        value={row.categoryId ?? ''}
                        onChange={e => update(i, { categoryId: e.target.value || undefined })}
                        aria-label="Categoría"
                    >
                        <option value="">Automática</option>
                        {categories.filter(c => !c.isSavings).map(c => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                    <button
                        type="button"
                        className="fin-icon-button"
                        onClick={() => setRows(prev => (prev.length > 1 ? prev.filter((_, j) => j !== i) : [{ label: '' }]))}
                        title="Quitar"
                    >
                        <GoogleIcon name="close" size={18} />
                    </button>
                </div>
            ))}
            <div className="fin-source-actions">
                <button type="button" className="glass-button fin-small" onClick={() => setRows(prev => [...prev, { label: '' }])}>
                    <GoogleIcon name="add" size={16} /> Agregar etiqueta
                </button>
                <span style={{ flex: 1 }} />
                {canCancel && <button type="button" className="glass-button fin-small" onClick={onDone}>Cancelar</button>}
                <button type="submit" className="glass-button fin-small fin-primary-button" disabled={!valid}>Guardar</button>
            </div>
        </form>
    );
};

/** Status bar for the automatic Gmail import (sources, connect / reconnect / re-read). */
const BankInboxPanel: React.FC = () => {
    const { settings, getCategory } = useFinances();
    const { connected, expired, connect, sync, rescan, lastSync, lastImported, lastStats, status, error } = useGmailSync();
    const sources = settings.gmailSources ?? [];
    const [editing, setEditing] = useState(false);
    const busy = status === 'connecting' || status === 'syncing';
    const time = lastSync ? new Date(lastSync).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }) : '';

    if (sources.length === 0 || editing) {
        return (
            <section className="fin-inbox glass-panel" aria-label="Importación desde Gmail">
                <SourcesEditor initial={sources} onDone={() => setEditing(false)} canCancel={sources.length > 0} />
            </section>
        );
    }

    const message =
        status === 'connecting' ? 'Conectando con Gmail…'
            : status === 'syncing' ? 'Leyendo movimientos de Gmail…'
                : !connected ? (expired ? 'El permiso de Gmail expiró (dura 1 hora). Reconecta para seguir importando.' : 'Importa automáticamente los movimientos que tu banco te envía por correo.')
                    : lastSync ? `Gmail sincronizado a las ${time}${lastImported ? ` · ${lastImported} movimiento${lastImported === 1 ? '' : 's'} nuevo${lastImported === 1 ? '' : 's'}` : ''}`
                        : 'Gmail conectado.';

    return (
        <section className="fin-inbox glass-panel" aria-label="Importación desde Gmail">
            <header className="fin-inbox-header">
                <GoogleIcon name={connected ? 'mark_email_read' : 'mail'} size={20} />
                <span className="fin-inbox-hint">{message}</span>
                <span style={{ flex: 1 }} />
                <button className="glass-button fin-small fin-inbox-label" onClick={() => setEditing(true)} title="Configurar etiquetas">
                    <GoogleIcon name="label" size={16} />
                    {sources.map(s => s.categoryId ? `${s.label} → ${getCategory(s.categoryId)?.name ?? '?'}` : s.label).join(' · ')}
                </button>
                {connected ? (
                    <button className="fin-icon-button" onClick={sync} disabled={busy} title="Leer Gmail ahora">
                        <GoogleIcon name="sync" size={20} className={busy ? 'fin-spin' : ''} />
                    </button>
                ) : (
                    <button className="glass-button fin-small" onClick={connect} disabled={busy}>
                        <GoogleIcon name="link" size={16} /> {expired ? 'Reconectar Gmail' : 'Conectar Gmail'}
                    </button>
                )}
            </header>
            {connected && lastStats && !busy && lastImported === 0 && (
                <p className="fin-inbox-hint">
                    {lastStats.listed === 0
                        ? 'No hay correos de los últimos 45 días en esas etiquetas.'
                        : `${lastStats.listed} correos en las etiquetas · ${lastStats.imported} ya importados · ${lastStats.deleted} borrados por ti · ${lastStats.ignored + lastStats.rejected} sin movimiento reconocible.`}
                    {lastStats.ignored > 0 && (
                        <> <button className="glass-button fin-small" onClick={rescan}>Volver a leer todo</button></>
                    )}
                </p>
            )}
            {error && <p className="fin-inbox-error">{error}</p>}
        </section>
    );
};

export default BankInboxPanel;
