import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import GoogleIcon from '../components/GoogleIcon';
import ImportExportButtons from '../components/ImportExportButtons';
import ProjectCard from '../components/Work/ProjectCard';
import WhiteboardDetail from '../components/Whiteboards/WhiteboardDetail';
import NoteDetail from '../components/Notes/NoteDetail';
import EditableTitle from '../components/Workspace/EditableTitle';
import ItemCard, { NewItemCard, formatDate, wordCountLabel } from '../components/Workspace/ItemCard';
import { useWork } from '../context/WorkContext';
import { useWhiteboards } from '../context/WhiteboardsContext';
import { useNotes } from '../context/NotesContext';
import '../styles/Work.css';
import '../styles/Whiteboards.css';

type OpenItem = { type: 'whiteboard' | 'note'; id: string } | null;

const WorkPage: React.FC = () => {
    const { projects, addProject, renameProject, deleteProject, toggleProjectPause } = useWork();
    const { whiteboards, addWhiteboard, unassignProject: unassignWhiteboards } = useWhiteboards();
    const { notes, addNote, unassignProject: unassignNotes } = useNotes();

    // Deep link: /?project=<id> (used by the project cards on Whiteboards and Notas)
    const [searchParams, setSearchParams] = useSearchParams();
    const [activeProjectId, setActiveProjectId] = useState<string | null>(() => searchParams.get('project'));

    useEffect(() => {
        // Drop the deep link param once consumed
        if (searchParams.has('project')) setSearchParams({}, { replace: true });
    }, [searchParams, setSearchParams]);
    const [openItem, setOpenItem] = useState<OpenItem>(null);

    const activeProject = projects.find(p => p.id === activeProjectId);

    // ---- An item opened from inside a project ----
    if (activeProject && openItem) {
        const back = () => setOpenItem(null);
        const backTitle = `Volver a ${activeProject.name}`;
        return openItem.type === 'whiteboard'
            ? <WhiteboardDetail whiteboardId={openItem.id} onBack={back} backTitle={backTitle} />
            : <NoteDetail noteId={openItem.id} onBack={back} backTitle={backTitle} onOpenNote={(id) => setOpenItem({ type: 'note', id })} />;
    }

    // ---- Project detail: its whiteboards and notes ----
    if (activeProject) {
        const projectWhiteboards = whiteboards.filter(wb => wb.projectId === activeProject.id);
        const projectNotes = notes.filter(n => n.projectId === activeProject.id);

        const handleDelete = () => {
            const confirmed = window.confirm(
                `¿Eliminar el proyecto "${activeProject.name}"? Sus whiteboards y notas no se borran: quedan sin proyecto.`
            );
            if (confirmed) {
                unassignWhiteboards(activeProject.id);
                unassignNotes(activeProject.id);
                deleteProject(activeProject.id);
                setActiveProjectId(null);
            }
        };

        return (
            <div className="page-container" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
                <div className="project-detail-header">
                    <button className="back-button" onClick={() => setActiveProjectId(null)} title="Volver a Proyectos">
                        <GoogleIcon name="arrow_back" size={24} />
                    </button>

                    <EditableTitle value={activeProject.name} onSave={(name) => renameProject(activeProject.id, name)} />

                    <div className="project-detail-actions">
                        <button
                            className={`btn-icon-round ${activeProject.isPaused ? 'is-paused' : ''}`}
                            onClick={() => toggleProjectPause(activeProject.id)}
                            title={activeProject.isPaused ? 'Reanudar proyecto' : 'Pausar proyecto'}
                        >
                            <GoogleIcon name={activeProject.isPaused ? 'play_arrow' : 'pause'} size={20} />
                        </button>
                        <button className="btn-icon-danger" onClick={handleDelete} title="Eliminar proyecto">
                            <GoogleIcon name="delete" size={20} />
                        </button>
                    </div>
                </div>

                <section className="whiteboards-section">
                    <div className="whiteboards-section-header">
                        <h2 className="whiteboards-section-title">
                            <GoogleIcon name="draw" size={22} style={{ color: 'var(--color-primary)' }} />
                            Whiteboards
                            <span className="count-badge">{projectWhiteboards.length}</span>
                        </h2>
                    </div>
                    <div className="whiteboards-grid">
                        {projectWhiteboards.map(wb => (
                            <ItemCard
                                key={wb.id}
                                icon="draw"
                                title={wb.name}
                                metaLeft={wb.whiteboardData?.elements?.length ? `${wb.whiteboardData.elements.length} elementos` : 'Vacío'}
                                metaRight={formatDate(wb.updatedAt)}
                                onClick={() => setOpenItem({ type: 'whiteboard', id: wb.id })}
                            />
                        ))}
                        <NewItemCard
                            label="Nuevo Whiteboard"
                            onClick={() => setOpenItem({ type: 'whiteboard', id: addWhiteboard(activeProject.id).id })}
                        />
                    </div>
                </section>

                <section className="whiteboards-section">
                    <div className="whiteboards-section-header">
                        <h2 className="whiteboards-section-title">
                            <GoogleIcon name="description" size={22} style={{ color: 'var(--color-secondary)' }} />
                            Notas
                            <span className="count-badge">{projectNotes.length}</span>
                        </h2>
                    </div>
                    <div className="whiteboards-grid">
                        {projectNotes.map(note => (
                            <ItemCard
                                key={note.id}
                                icon="description"
                                title={note.name}
                                metaLeft={wordCountLabel(note.content)}
                                metaRight={formatDate(note.updatedAt)}
                                onClick={() => setOpenItem({ type: 'note', id: note.id })}
                            />
                        ))}
                        <NewItemCard
                            label="Nueva Nota"
                            onClick={() => setOpenItem({ type: 'note', id: addNote(activeProject.id).id })}
                        />
                    </div>
                </section>
            </div>
        );
    }

    // ---- Project grid ----
    return (
        <div className="page-container" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <h1 className="work-page-title">Work</h1>
                    <p>Tus proyectos agrupan whiteboards y notas.</p>
                </div>
                <ImportExportButtons page="work" />
            </header>

            <div className="projects-header-container">
                <div className="projects-metrics">
                    <div className="metric-item">
                        <span className="metric-label">Total Proyectos</span>
                        <span className="metric-value">{projects.length}</span>
                    </div>
                    <div className="metric-item">
                        <span className="metric-label">Activos</span>
                        <span className="metric-value">{projects.filter(p => !p.isPaused).length}</span>
                    </div>
                </div>
                <button className="btn-new-project" onClick={() => addProject()}>
                    <GoogleIcon name="add" size={20} /> Nuevo Proyecto
                </button>
            </div>

            <div className="projects-grid">
                {projects.map(project => (
                    <ProjectCard
                        key={project.id}
                        project={project}
                        whiteboardCount={whiteboards.filter(wb => wb.projectId === project.id).length}
                        noteCount={notes.filter(n => n.projectId === project.id).length}
                        onClick={(id) => {
                            setOpenItem(null);
                            setActiveProjectId(id);
                        }}
                    />
                ))}

                <div className="project-card project-card-new" onClick={() => addProject()}>
                    <GoogleIcon name="add" size={32} />
                    <span style={{ fontWeight: 600 }}>Nuevo Proyecto</span>
                </div>
            </div>
        </div>
    );
};

export default WorkPage;
