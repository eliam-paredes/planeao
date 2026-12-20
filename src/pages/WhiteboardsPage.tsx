import React, { useState } from 'react';
import GoogleIcon from '../components/GoogleIcon';
import ImportExportButtons from '../components/ImportExportButtons';
import WhiteboardDetail from '../components/Whiteboards/WhiteboardDetail';
import ItemCard, { NewItemCard, formatDate } from '../components/Workspace/ItemCard';
import ProjectLinksSection from '../components/Workspace/ProjectLinksSection';
import ProjectFilter, { countByProject, filterByProject, type ProjectFilterValue } from '../components/Workspace/ProjectFilter';
import { useWork } from '../context/WorkContext';
import { useWhiteboards } from '../context/WhiteboardsContext';
import '../styles/Layout.css';
import '../styles/Whiteboards.css';

const WhiteboardsPage: React.FC = () => {
    const { projects } = useWork();
    const { whiteboards, addWhiteboard } = useWhiteboards();
    const [activeId, setActiveId] = useState<string | null>(null);
    const [filter, setFilter] = useState<ProjectFilterValue>('all');

    if (activeId) {
        return <WhiteboardDetail whiteboardId={activeId} onBack={() => setActiveId(null)} backTitle="Volver a Whiteboards" />;
    }

    const projectName = (id?: string) => projects.find(p => p.id === id)?.name;
    const visible = filterByProject(whiteboards, filter, projects);

    const handleCreate = () => {
        const projectId = filter !== 'all' && filter !== 'none' ? filter : undefined;
        setActiveId(addWhiteboard(projectId).id);
    };

    return (
        <div className="page-container" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <h1 className="whiteboards-page-title">Whiteboards</h1>
                    <p>Tus pizarrones, sueltos o agrupados por proyecto.</p>
                </div>
                <ImportExportButtons page="whiteboards" />
            </header>

            <ProjectLinksSection
                countFor={(id) => whiteboards.filter(i => i.projectId === id).length}
                countLabel={(n) => `${n} ${n === 1 ? 'whiteboard' : 'whiteboards'}`}
            />

            <section className="whiteboards-section">
                <div className="whiteboards-section-header">
                    <h2 className="whiteboards-section-title">
                        <GoogleIcon name="gesture" size={22} style={{ color: 'var(--color-secondary)' }} />
                        Mis Whiteboards
                        <span className="count-badge">{whiteboards.length}</span>
                    </h2>
                    <button className="btn-new-project" onClick={handleCreate}>
                        <GoogleIcon name="add" size={20} /> Nuevo Whiteboard
                    </button>
                </div>
                <div className="project-filter-row">
                    <ProjectFilter
                        projects={projects}
                        value={filter}
                        onChange={setFilter}
                        counts={countByProject(whiteboards, projects)}
                    />
                </div>

                <div className="whiteboards-grid">
                    {visible.map(wb => (
                        <ItemCard
                            key={wb.id}
                            icon="draw"
                            title={wb.name}
                            tag={filter === 'all' ? projectName(wb.projectId) : undefined}
                            metaLeft={wb.whiteboardData?.elements?.length ? `${wb.whiteboardData.elements.length} elementos` : 'Vacío'}
                            metaRight={formatDate(wb.updatedAt)}
                            onClick={() => setActiveId(wb.id)}
                        />
                    ))}
                    <NewItemCard label="Nuevo Whiteboard" onClick={handleCreate} />
                </div>
            </section>
        </div>
    );
};

export default WhiteboardsPage;
