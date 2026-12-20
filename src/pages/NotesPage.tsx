import React, { useState } from 'react';
import GoogleIcon from '../components/GoogleIcon';
import ImportExportButtons from '../components/ImportExportButtons';
import NoteDetail from '../components/Notes/NoteDetail';
import ItemCard, { NewItemCard, formatDate, wordCountLabel } from '../components/Workspace/ItemCard';
import ProjectLinksSection from '../components/Workspace/ProjectLinksSection';
import ProjectFilter, { countByProject, filterByProject, type ProjectFilterValue } from '../components/Workspace/ProjectFilter';
import { useWork } from '../context/WorkContext';
import { useNotes } from '../context/NotesContext';
import '../styles/Layout.css';
import '../styles/Whiteboards.css';
import '../styles/Notes.css';

const NotesPage: React.FC = () => {
    const { projects } = useWork();
    const { notes, addNote } = useNotes();
    const [activeId, setActiveId] = useState<string | null>(null);
    const [filter, setFilter] = useState<ProjectFilterValue>('all');

    if (activeId) {
        return <NoteDetail noteId={activeId} onBack={() => setActiveId(null)} backTitle="Volver a Notas" onOpenNote={setActiveId} />;
    }

    const projectName = (id?: string) => projects.find(p => p.id === id)?.name;
    const visible = filterByProject(notes, filter, projects);

    const handleCreate = () => {
        const projectId = filter !== 'all' && filter !== 'none' ? filter : undefined;
        setActiveId(addNote(projectId).id);
    };

    return (
        <div className="page-container" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
            <header className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                    <h1 className="notes-page-title">Notas</h1>
                    <p>Notas en Markdown, sueltas o agrupadas por proyecto.</p>
                </div>
                <ImportExportButtons page="notes" />
            </header>

            <ProjectLinksSection
                countFor={(id) => notes.filter(i => i.projectId === id).length}
                countLabel={(n) => `${n} ${n === 1 ? 'nota' : 'notas'}`}
            />

            <section className="whiteboards-section">
                <div className="whiteboards-section-header">
                    <h2 className="whiteboards-section-title">
                        <GoogleIcon name="description" size={22} style={{ color: 'var(--color-secondary)' }} />
                        Mis Notas
                        <span className="count-badge">{notes.length}</span>
                    </h2>
                    <button className="btn-new-project" onClick={handleCreate}>
                        <GoogleIcon name="add" size={20} /> Nueva Nota
                    </button>
                </div>
                <div className="project-filter-row">
                    <ProjectFilter
                        projects={projects}
                        value={filter}
                        onChange={setFilter}
                        counts={countByProject(notes, projects)}
                    />
                </div>

                <div className="whiteboards-grid">
                    {visible.map(note => (
                        <ItemCard
                            key={note.id}
                            icon="description"
                            title={note.name}
                            tag={filter === 'all' ? projectName(note.projectId) : undefined}
                            metaLeft={wordCountLabel(note.content)}
                            metaRight={formatDate(note.updatedAt)}
                            onClick={() => setActiveId(note.id)}
                        />
                    ))}
                    <NewItemCard label="Nueva Nota" onClick={handleCreate} />
                </div>
            </section>
        </div>
    );
};

export default NotesPage;
