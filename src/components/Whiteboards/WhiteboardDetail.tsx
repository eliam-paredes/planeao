import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import GoogleIcon from '../GoogleIcon';
import ExcalidrawCanvas, { ExcalidrawErrorBoundary } from '../ExcalidrawCanvas';
import EditableTitle from '../Workspace/EditableTitle';
import ProjectSelect from '../Workspace/ProjectSelect';
import SaveStatus from '../Workspace/SaveStatus';
import { useWhiteboards } from '../../context/WhiteboardsContext';
import { STORAGE_KEYS } from '../../context/LocalSave';
import { useCloudFreshness } from '../../hooks/useCloudFreshness';
import type { StandaloneWhiteboard } from '../../types/work';
import '../../styles/Whiteboards.css';

interface WhiteboardDetailProps {
    whiteboardId: string;
    onBack: () => void;
    backTitle?: string;
}

const getWhiteboardTime = (wb: StandaloneWhiteboard) => wb.whiteboardData?.updatedAt || 0;

const WhiteboardDetail: React.FC<WhiteboardDetailProps> = ({ whiteboardId, onBack, backTitle = 'Volver' }) => {
    const {
        whiteboards,
        renameWhiteboard,
        deleteWhiteboard,
        updateWhiteboard,
        setWhiteboardProject,
        reloadWhiteboardsFromLocal
    } = useWhiteboards();

    const whiteboard = whiteboards.find(wb => wb.id === whiteboardId);

    const [isSaving, setIsSaving] = useState(false);
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [version, setVersion] = useState(() => (whiteboard ? getWhiteboardTime(whiteboard) : 0));
    const containerRef = useRef<HTMLDivElement>(null);

    const cloudStatus = useCloudFreshness<StandaloneWhiteboard>({
        storageKey: STORAGE_KEYS.STANDALONE_WHITEBOARDS,
        itemId: whiteboardId,
        getItemTime: getWhiteboardTime,
        reload: reloadWhiteboardsFromLocal,
        onCloudLoaded: setVersion
    });

    // Sync fullscreen state with document fullscreen changes
    useEffect(() => {
        const handleFullscreenChange = () => {
            const el = containerRef.current;
            setIsFullscreen(!!(document.fullscreenElement && el &&
                (document.fullscreenElement === el || el.contains(document.fullscreenElement))));
        };
        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
        };
    }, []);

    const toggleFullscreen = useCallback(async () => {
        const el = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
        if (!el) return;
        const doc = document as Document & { webkitExitFullscreen?: () => Promise<void> };

        try {
            if (!document.fullscreenElement) {
                if (el.requestFullscreen) await el.requestFullscreen();
                else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
                else setIsFullscreen(prev => !prev);
            } else {
                if (doc.exitFullscreen) await doc.exitFullscreen();
                else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
                else setIsFullscreen(false);
            }
        } catch (err) {
            console.error('Fullscreen toggle error:', err);
            setIsFullscreen(prev => !prev);
        }
    }, []);

    // Memoize initialData per id & version so it never changes reference during active drawing
    const initialData = useMemo(() => ({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        elements: (whiteboard?.whiteboardData?.elements as any) || [],
        appState: {
            theme: 'dark' as const,
            ...(whiteboard?.whiteboardData?.appState || {})
        },
        files: whiteboard?.whiteboardData?.files || {}
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [whiteboardId, version]);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleSave = useCallback((data: any) => {
        updateWhiteboard(whiteboardId, data);
    }, [whiteboardId, updateWhiteboard]);

    const handleSavingStatusChange = useCallback((saving: boolean) => setIsSaving(saving), []);

    if (!whiteboard) {
        return (
            <div className="empty-tab-state">
                <GoogleIcon name="draw" size={40} />
                <h3>Este whiteboard ya no existe</h3>
                <button className="btn-new-project" onClick={onBack} style={{ marginTop: '1rem' }}>
                    <GoogleIcon name="arrow_back" size={18} /> {backTitle}
                </button>
            </div>
        );
    }

    const handleDelete = () => {
        const confirmed = window.confirm(
            `¿Estás seguro de que deseas eliminar permanentemente el whiteboard "${whiteboard.name}"? Esta acción no se puede deshacer.`
        );
        if (confirmed) {
            onBack();
            deleteWhiteboard(whiteboard.id);
        }
    };

    return (
        <div className="page-container whiteboard-detail-page">
            <div className="whiteboard-detail-header">
                <button className="back-button" onClick={onBack} title={backTitle}>
                    <GoogleIcon name="arrow_back" size={24} />
                </button>

                <EditableTitle value={whiteboard.name} onSave={(name) => renameWhiteboard(whiteboard.id, name)} />

                <div className="whiteboard-detail-actions">
                    <ProjectSelect
                        value={whiteboard.projectId}
                        onChange={(projectId) => setWhiteboardProject(whiteboard.id, projectId)}
                    />
                    <button className="btn-icon-danger" onClick={handleDelete} title="Eliminar whiteboard">
                        <GoogleIcon name="delete" size={20} />
                    </button>
                </div>
            </div>

            <div ref={containerRef} className={`whiteboard-tab-wrapper ${isFullscreen ? 'is-fullscreen' : ''}`}>
                <div className="whiteboard-header-bar">
                    <div className="whiteboard-title-info">
                        <GoogleIcon name="draw" size={20} />
                        <span>Pizarrón de <strong>{whiteboard.name}</strong></span>
                    </div>
                    <div className="whiteboard-header-actions">
                        <div className="whiteboard-save-indicator">
                            <SaveStatus cloudStatus={cloudStatus} isSaving={isSaving} />
                        </div>
                        <button
                            type="button"
                            className="whiteboard-fullscreen-btn"
                            onClick={toggleFullscreen}
                            title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                            aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                        >
                            <GoogleIcon name={isFullscreen ? 'fullscreen_exit' : 'fullscreen'} size={18} />
                            <span>{isFullscreen ? 'Salir' : 'Pantalla completa'}</span>
                        </button>
                    </div>
                </div>

                <div className="whiteboard-canvas-container">
                    <ExcalidrawErrorBoundary>
                        <ExcalidrawCanvas
                            key={`${whiteboard.id}-${version}`}
                            projectId={whiteboard.id}
                            initialData={initialData}
                            onSave={handleSave}
                            onSavingStatusChange={handleSavingStatusChange}
                        />
                    </ExcalidrawErrorBoundary>
                </div>
            </div>
        </div>
    );
};

export default WhiteboardDetail;
