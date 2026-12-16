import React, { useEffect, useRef, useState } from 'react';
import '../styles/Layout.css';
import '../styles/Newsletters.css';
import GoogleIcon from '../components/GoogleIcon';
import { useNewsletters } from '../context/NewslettersContext';
import type { GmailLabel, NewsletterMeta } from '../utils/newsletters';
import { listeningMinutes } from '../utils/newsletters';
import { PIPER_VOICES, RATES, storedVoices } from '../utils/speech';

const formatDate = (ms: number) => {
    const d = new Date(ms);
    const today = new Date();
    const yesterday = new Date(today.getTime() - 86400000);
    if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === yesterday.toDateString()) return 'Ayer';
    return d.toLocaleDateString('es', { day: 'numeric', month: 'short' });
};

/** Connect screen: explains the account can be any Gmail. */
const ConnectCard: React.FC = () => {
    const { connect, status, error, expired, settings } = useNewsletters();
    const busy = status === 'connecting';
    return (
        <div className="nl-connect glass-panel">
            <div className="nl-connect-icon"><GoogleIcon name="headphones" size={40} /></div>
            <h2>{expired ? 'Reconecta tu Gmail' : 'Escucha tus newsletters'}</h2>
            <p>
                {expired
                    ? <>El permiso de Google para <strong>{settings.account}</strong> dura una hora. Vuelve a conectarlo para ver lo nuevo.</>
                    : <>Conecta el Gmail donde recibes tus newsletters (puede ser otra cuenta distinta a la de Planeao), elige sus etiquetas y escúchalos como un podcast.</>}
            </p>
            <div className="nl-connect-actions">
                <button className="glass-button nl-primary" onClick={() => connect()} disabled={busy}>
                    <GoogleIcon name={busy ? 'progress_activity' : 'mail'} size={18} className={busy ? 'nl-spin' : ''} />
                    {busy ? 'Conectando…' : expired ? 'Reconectar' : 'Conectar Gmail'}
                </button>
                {expired && (
                    <button className="glass-button" onClick={() => connect(true)} disabled={busy}>Usar otra cuenta</button>
                )}
            </div>
            {error && <p className="nl-error">{error}</p>}
            <p className="nl-fine">Solo lectura. Los correos se leen en tu navegador y no se guardan en ningún servidor.</p>
        </div>
    );
};

/** Chooses which Gmail labels hold newsletters. */
const LabelPicker: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
    const { allLabels, settings, setLabels, status } = useNewsletters();
    const [selected, setSelected] = useState(() => new Set(settings.labels.map(l => l.id)));
    const [query, setQuery] = useState('');
    const shown = allLabels.filter(l => l.name.toLowerCase().includes(query.toLowerCase()));
    const toggle = (id: string) =>
        setSelected(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    const save = () => {
        setLabels(allLabels.filter(l => selected.has(l.id)));
        onDone?.();
    };

    return (
        <div className="nl-labels glass-panel">
            <div className="nl-labels-head">
                <div>
                    <h3>Etiquetas de newsletters</h3>
                    <p>Elige las etiquetas de <strong>{settings.account}</strong> donde llegan tus newsletters.</p>
                </div>
                {allLabels.length > 8 && (
                    <input className="glass-input nl-search" placeholder="Buscar etiqueta…" value={query} onChange={e => setQuery(e.target.value)} />
                )}
            </div>
            {allLabels.length === 0 ? (
                <p className="nl-muted">{status === 'loading' ? 'Cargando etiquetas…' : 'Esta cuenta no tiene etiquetas propias. Crea una en Gmail (por ejemplo "Newsletters") y un filtro que la aplique.'}</p>
            ) : (
                <div className="nl-chips">
                    {shown.map((l: GmailLabel) => (
                        <button key={l.id} className={`nl-chip ${selected.has(l.id) ? 'active' : ''}`} onClick={() => toggle(l.id)}>
                            <GoogleIcon name={selected.has(l.id) ? 'check' : 'label'} size={16} />
                            {l.name}
                        </button>
                    ))}
                </div>
            )}
            <div className="nl-labels-actions">
                {onDone && <button className="glass-button nl-small" onClick={onDone}>Cancelar</button>}
                <button className="glass-button nl-small nl-primary" onClick={save} disabled={selected.size === 0}>
                    Guardar ({selected.size})
                </button>
            </div>
        </div>
    );
};

const NewsletterRow: React.FC<{ item: NewsletterMeta }> = ({ item }) => {
    const { player, open, settings, savedPosition, setDone } = useNewsletters();
    const active = player.current?.id === item.id;
    const done = settings.done.includes(item.id);
    const started = !done && savedPosition(item.id) > 0;
    return (
        <div className={`nl-row ${active ? 'active' : ''} ${done ? 'done' : ''}`} onClick={() => !active && open(item)}>
            <button
                className="nl-row-play"
                title="Reproducir"
                onClick={e => {
                    e.stopPropagation();
                    open(item, { play: true });
                }}
            >
                <GoogleIcon name={active && player.playing ? 'graphic_eq' : 'play_arrow'} size={20} fill />
            </button>
            <div className="nl-row-text">
                <div className="nl-row-top">
                    <span className="nl-row-from">{item.from}</span>
                    <span className="nl-row-date">{formatDate(item.receivedAt)}</span>
                </div>
                <div className="nl-row-subject">{item.subject}</div>
                <div className="nl-row-snippet">{item.snippet}</div>
                {(done || started) && (
                    <span className={`nl-tag ${done ? 'nl-tag-done' : ''}`}>{done ? 'Escuchado' : 'A medias'}</span>
                )}
            </div>
            <button
                className="nl-icon-button nl-row-check"
                title={done ? 'Marcar como no escuchado' : 'Marcar como escuchado'}
                onClick={e => {
                    e.stopPropagation();
                    setDone(item.id, !done);
                }}
            >
                <GoogleIcon name={done ? 'check_circle' : 'radio_button_unchecked'} size={18} fill={done} />
            </button>
        </div>
    );
};

/** The open newsletter as text; the paragraph being read is highlighted. */
const Reader: React.FC = () => {
    const { player, seek, close } = useNewsletters();
    const { current, content, segments, index, loading, error } = player;
    const activeRef = useRef<HTMLParagraphElement>(null);
    const [originalFor, setOriginalFor] = useState<string | null>(null);
    const showOriginal = !!current && originalFor === current.id;
    const activeParagraph = segments[index]?.paragraph ?? -1;

    useEffect(() => {
        if (player.playing) activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, [activeParagraph, player.playing]);

    if (!current) {
        return (
            <div className="nl-reader nl-reader-empty glass-panel">
                <GoogleIcon name="podcasts" size={40} />
                <p>Elige un newsletter para leerlo o escucharlo.</p>
            </div>
        );
    }
    // Paragraph 0 of the segments is the subject; the body starts at 1.
    const firstSegmentOf = (paragraph: number) => segments.findIndex(s => s.paragraph === paragraph);

    return (
        <article className="nl-reader glass-panel">
            <header className="nl-reader-head">
                <div>
                    <span className="nl-row-from">{current.from} · {formatDate(current.receivedAt)}</span>
                    <h2 className={activeParagraph === 0 && player.playing ? 'nl-reading' : ''}>{current.subject}</h2>
                    {content && (
                        <span className="nl-muted">
                            ~{listeningMinutes(content.paragraphs)} min de escucha
                        </span>
                    )}
                </div>
                <div className="nl-reader-tools">
                    {content?.html && (
                        <button className="nl-icon-button" title={showOriginal ? 'Ver texto' : 'Ver original'} onClick={() => setOriginalFor(showOriginal ? null : current.id)}>
                            <GoogleIcon name={showOriginal ? 'article' : 'web'} size={20} />
                        </button>
                    )}
                    <button className="nl-icon-button" title="Cerrar" onClick={close}>
                        <GoogleIcon name="close" size={20} />
                    </button>
                </div>
            </header>
            {loading && !content && <p className="nl-muted">Abriendo el correo…</p>}
            {error && !content && <p className="nl-error">{error}</p>}
            {content && showOriginal && (
                <iframe className="nl-original" sandbox="" srcDoc={content.html} title="Correo original" />
            )}
            {content && !showOriginal && (
                <div className="nl-reader-body">
                    {content.paragraphs.length === 0 && <p className="nl-muted">No encontré texto para leer en este correo.</p>}
                    {content.paragraphs.map((p, i) => {
                        const isActive = i + 1 === activeParagraph;
                        return (
                            <p
                                key={i}
                                ref={isActive ? activeRef : undefined}
                                className={isActive ? 'nl-reading' : ''}
                                onClick={() => seek(firstSegmentOf(i + 1))}
                                title="Escuchar desde aquí"
                            >
                                {p}
                            </p>
                        );
                    })}
                </div>
            )}
        </article>
    );
};

/** Spanish voice models that run on this device. */
const VoiceSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { settings, setVoice, player } = useNewsletters();
    const [downloaded, setDownloaded] = useState<string[] | null>(null);
    useEffect(() => {
        storedVoices().then(setDownloaded);
    }, [player.downloading]);

    return (
        <div className="nl-voice glass-modal-panel">
            <div className="nl-voice-head">
                <h3>Voz</h3>
                <button className="nl-icon-button" onClick={onClose} title="Cerrar"><GoogleIcon name="close" size={18} /></button>
            </div>
            <div className="nl-voice-list">
                {PIPER_VOICES.map(v => {
                    const isStored = downloaded?.includes(v.id);
                    return (
                        <button
                            key={v.id}
                            className={`nl-voice-option ${settings.voice.voiceId === v.id ? 'active' : ''}`}
                            onClick={() => setVoice({ voiceId: v.id })}
                        >
                            <GoogleIcon name={settings.voice.voiceId === v.id ? 'radio_button_checked' : 'radio_button_unchecked'} size={18} />
                            <span>
                                <strong>{v.name}</strong>
                                <small>{v.detail}</small>
                            </span>
                            <em>{downloaded === null ? '' : isStored ? 'Descargada' : `${v.sizeMB} MB`}</em>
                        </button>
                    );
                })}
            </div>
            <p className="nl-fine">
                La voz es un modelo de IA que corre en tu dispositivo: gratis, privada y sin conexión. Se descarga una sola vez
                y queda guardada en el navegador; el texto nunca sale de aquí.
            </p>
        </div>
    );
};

/** Bottom bar: play/pause, ±paragraph, next, speed, voice. */
const PlayerBar: React.FC = () => {
    const { player, toggle, skip, next, seek, settings, setVoice } = useNewsletters();
    const [voiceOpen, setVoiceOpen] = useState(false);
    const { current, segments, index, playing, loading, error } = player;
    if (!current) return null;
    const progress = segments.length > 1 ? index / (segments.length - 1) : 0;

    return (
        <div className="nl-player glass-panel">
            {voiceOpen && <VoiceSettings onClose={() => setVoiceOpen(false)} />}
            <input
                type="range"
                className="nl-progress"
                min={0}
                max={Math.max(0, segments.length - 1)}
                value={index}
                onChange={e => seek(Number(e.target.value))}
                style={{ '--nl-progress': `${progress * 100}%` } as React.CSSProperties}
                aria-label="Posición"
            />
            <div className="nl-player-row">
                <div className="nl-player-info">
                    <strong>{current.subject}</strong>
                    <span className={error ? 'nl-error' : ''}>
                        {error || (player.downloading !== null
                            ? `Descargando la voz (solo la primera vez)… ${Math.round(player.downloading * 100)}%`
                            : loading && playing ? 'Generando voz…' : current.from)}
                    </span>
                </div>
                <div className="nl-player-controls">
                    <button className="nl-icon-button" onClick={() => skip(-1)} title="Párrafo anterior">
                        <GoogleIcon name="replay" size={22} />
                    </button>
                    <button className="nl-play" onClick={toggle} disabled={!segments.length} title={playing ? 'Pausar' : 'Reproducir'}>
                        <GoogleIcon
                            name={loading ? 'progress_activity' : playing ? 'pause' : 'play_arrow'}
                            size={28}
                            fill
                            className={loading ? 'nl-spin' : ''}
                        />
                    </button>
                    <button className="nl-icon-button" onClick={() => skip(1)} title="Siguiente párrafo">
                        <GoogleIcon name="forward_media" size={22} />
                    </button>
                    <button className="nl-icon-button" onClick={next} title="Siguiente newsletter">
                        <GoogleIcon name="skip_next" size={22} />
                    </button>
                </div>
                <div className="nl-player-extra">
                    <button
                        className="nl-rate"
                        onClick={() => setVoice({ rate: RATES[(RATES.indexOf(settings.voice.rate) + 1) % RATES.length] ?? 1 })}
                        title="Velocidad"
                    >
                        {settings.voice.rate}×
                    </button>
                    <button className={`nl-icon-button ${voiceOpen ? 'active' : ''}`} onClick={() => setVoiceOpen(v => !v)} title="Voz">
                        <GoogleIcon name="record_voice_over" size={20} />
                    </button>
                </div>
            </div>
        </div>
    );
};

const NewslettersPage: React.FC = () => {
    const { settings, connected, status, error, items, perLabel, refresh, connect, disconnect, open, player } = useNewsletters();
    const [editingLabels, setEditingLabels] = useState(false);
    const [filter, setFilter] = useState<'pending' | 'all'>('pending');
    /** Show only one label's newsletters; null shows all of them. */
    const [onlyLabel, setOnlyLabel] = useState<string | null>(null);
    const loading = status === 'loading';
    const byLabel = onlyLabel && settings.labels.some(l => l.id === onlyLabel) ? items.filter(i => i.labelIds.includes(onlyLabel)) : items;
    const list = filter === 'pending' ? byLabel.filter(i => !settings.done.includes(i.id)) : byLabel;
    const needsLabels = connected && settings.labels.length === 0;

    const playAll = () => {
        const first = list.find(i => !settings.done.includes(i.id)) ?? list[0];
        if (first) open(first, { play: true, playAll: true });
    };

    return (
        <div className={`page-container newsletters-page ${player.current ? 'with-player' : ''}`}>
            <header className="page-header">
                <div>
                    <h1 className="newsletters-page-title">Newsletters</h1>
                    <p>Tus newsletters de Gmail, para leer o escuchar como podcast.</p>
                </div>
                {settings.account && (
                    <div className="nl-account">
                        <GoogleIcon name={connected ? 'mail' : 'link_off'} size={18} />
                        <span>{settings.account}</span>
                        {connected ? (
                            <button className="nl-icon-button" onClick={refresh} disabled={loading} title="Actualizar">
                                <GoogleIcon name="refresh" size={18} className={loading ? 'nl-spin' : ''} />
                            </button>
                        ) : (
                            <button className="glass-button nl-small" onClick={() => connect()}>Reconectar</button>
                        )}
                        <button className="nl-icon-button" onClick={() => connect(true)} title="Cambiar de cuenta">
                            <GoogleIcon name="switch_account" size={18} />
                        </button>
                        <button className="nl-icon-button" onClick={disconnect} title="Desconectar">
                            <GoogleIcon name="logout" size={18} />
                        </button>
                    </div>
                )}
            </header>

            {!connected && items.length === 0 ? (
                <ConnectCard />
            ) : needsLabels || editingLabels ? (
                <LabelPicker onDone={needsLabels ? undefined : () => setEditingLabels(false)} />
            ) : (
                <>
                    {error && <p className="nl-error nl-banner">{error}</p>}
                    <div className="nl-toolbar">
                        <div className="nl-chips">
                            {settings.labels.map(l => {
                                const count = perLabel[l.id];
                                const active = onlyLabel === l.id;
                                return (
                                    <button
                                        key={l.id}
                                        className={`nl-chip ${active ? 'active' : 'static'} ${count === 0 ? 'empty' : ''}`}
                                        onClick={() => setOnlyLabel(active ? null : l.id)}
                                        title={count === 0 ? 'Esta etiqueta no tiene correos' : active ? 'Ver todas las etiquetas' : 'Ver solo esta etiqueta'}
                                    >
                                        <GoogleIcon name={active ? 'filter_alt' : 'label'} size={14} />
                                        {l.name}
                                        {count !== undefined && <span className="nl-chip-count">{count}</span>}
                                    </button>
                                );
                            })}
                            <button className="nl-chip" onClick={() => setEditingLabels(true)}>
                                <GoogleIcon name="edit" size={14} />Etiquetas
                            </button>
                        </div>
                        <span style={{ flex: 1 }} />
                        <div className="nl-segmented small">
                            <button className={filter === 'pending' ? 'active' : ''} onClick={() => setFilter('pending')}>Por escuchar</button>
                            <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>Todos</button>
                        </div>
                        <button className="glass-button nl-small nl-primary" onClick={playAll} disabled={list.length === 0}>
                            <GoogleIcon name="playlist_play" size={18} /> Escuchar todo
                        </button>
                    </div>
                    <div className="nl-layout">
                        <div className="nl-list glass-panel">
                            {loading && items.length === 0 && <p className="nl-muted nl-pad">Buscando newsletters…</p>}
                            {!loading && list.length === 0 && (
                                <p className="nl-muted nl-pad">
                                    {byLabel.length ? '¡Al día! Ya escuchaste todo.' : 'No hay correos en estas etiquetas.'}
                                </p>
                            )}
                            {list.map(item => <NewsletterRow key={item.id} item={item} />)}
                        </div>
                        <Reader />
                    </div>
                </>
            )}
            <PlayerBar />
        </div>
    );
};

export default NewslettersPage;
