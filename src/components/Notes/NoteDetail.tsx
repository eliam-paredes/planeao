import React, { useCallback, useMemo, useState } from 'react';
import GoogleIcon from '../GoogleIcon';
import EditableTitle from '../Workspace/EditableTitle';
import ProjectSelect from '../Workspace/ProjectSelect';
import SaveStatus from '../Workspace/SaveStatus';
import NoteEditor from './NoteEditor';
import { parseWikiTarget } from './editor/obsidianSyntax';
import { useNotes } from '../../context/NotesContext';
import { STORAGE_KEYS } from '../../context/LocalSave';
import { useCloudFreshness } from '../../hooks/useCloudFreshness';
import type { Note } from '../../types/work';
import '../../styles/Whiteboards.css';
import '../../styles/Notes.css';

interface NoteDetailProps {
    noteId: string;
    onBack: () => void;
    backTitle?: string;
    /** Opens another note (followed [[wikilink]] or backlink) */
    onOpenNote: (id: string) => void;
}

const getNoteTime = (note: Note) => note.updatedAt || 0;

const WIKILINK_RE = /\[\[([^[\]\n]+)\]\]/g;

/** Does `content` contain a [[link]] to `name`? */
const linksTo = (content: string, name: string) => {
    const lower = name.toLowerCase();
    for (const match of content.matchAll(WIKILINK_RE)) {
        if (parseWikiTarget(match[1]).target.toLowerCase() === lower) return true;
    }
    return false;
};

/** A one-line excerpt around the first link to `name` */
const backlinkExcerpt = (content: string, name: string) => {
    const lower = name.toLowerCase();
    const line = content.split('\n').find(l =>
        [...l.matchAll(WIKILINK_RE)].some(m => parseWikiTarget(m[1]).target.toLowerCase() === lower)
    ) ?? '';
    return line.replace(/^\s*(?:[-*+>]|\d+\.)\s*(\[[ xX]\]\s*)?/, '').replace(/^#+\s*/, '').trim();
};

const NoteDetail: React.FC<NoteDetailProps> = ({ noteId, onBack, backTitle = 'Volver', onOpenNote }) => {
    const { notes, addNote, renameNote, deleteNote, updateNoteContent, setNoteProject, reloadNotesFromLocal } = useNotes();
    const note = notes.find(n => n.id === noteId);
    const [version, setVersion] = useState(0);

    const cloudStatus = useCloudFreshness<Note>({
        storageKey: STORAGE_KEYS.NOTES,
        itemId: noteId,
        getItemTime: getNoteTime,
        reload: reloadNotesFromLocal,
        onCloudLoaded: setVersion
    });

    const handlePersist = useCallback((markdown: string) => {
        updateNoteContent(noteId, markdown);
    }, [noteId, updateNoteContent]);

    const noteNames = useMemo(
        () => notes.filter(n => n.id !== noteId).map(n => n.name),
        [notes, noteId]
    );

    const backlinks = useMemo(() => {
        if (!note) return [];
        return notes
            .filter(n => n.id !== note.id && n.content && linksTo(n.content, note.name))
            .map(n => ({ note: n, excerpt: backlinkExcerpt(n.content, note.name) }));
    }, [notes, note]);

    // Like Obsidian: following a link to a note that doesn't exist creates it
    const handleOpenWikiLink = useCallback((target: string) => {
        if (!target) return;
        const lower = target.toLowerCase();
        const existing = notes.find(n => n.name.toLowerCase() === lower);
        if (existing) {
            if (existing.id !== noteId) onOpenNote(existing.id);
            return;
        }
        const current = notes.find(n => n.id === noteId);
        onOpenNote(addNote(current?.projectId, target).id);
    }, [notes, noteId, addNote, onOpenNote]);

    if (!note) {
        return (
            <div className="empty-tab-state">
                <GoogleIcon name="description" size={40} />
                <h3>Esta nota ya no existe</h3>
                <button className="btn-new-project" onClick={onBack} style={{ marginTop: '1rem' }}>
                    <GoogleIcon name="arrow_back" size={18} /> {backTitle}
                </button>
            </div>
        );
    }

    const handleDelete = () => {
        const confirmed = window.confirm(
            `¿Estás seguro de que deseas eliminar permanentemente la nota "${note.name}"? Esta acción no se puede deshacer.`
        );
        if (confirmed) {
            onBack();
            deleteNote(note.id);
        }
    };

    return (
        <div className="page-container note-detail-page">
            <div className="whiteboard-detail-header">
                <button className="back-button" onClick={onBack} title={backTitle}>
                    <GoogleIcon name="arrow_back" size={24} />
                </button>

                <EditableTitle value={note.name} onSave={(name) => renameNote(note.id, name)} />

                <div className="whiteboard-detail-actions">
                    <div className="whiteboard-save-indicator">
                        <SaveStatus cloudStatus={cloudStatus} isSaving={false} />
                    </div>
                    <ProjectSelect value={note.projectId} onChange={(projectId) => setNoteProject(note.id, projectId)} />
                    <button className="btn-icon-danger" onClick={handleDelete} title="Eliminar nota">
                        <GoogleIcon name="delete" size={20} />
                    </button>
                </div>
            </div>

            <div className="note-editor-pane">
                <NoteEditor
                    key={`${note.id}-${version}`}
                    initialValue={note.content || ''}
                    onPersist={handlePersist}
                    noteNames={noteNames}
                    onOpenWikiLink={handleOpenWikiLink}
                />

                {backlinks.length > 0 && (
                    <section className="note-backlinks">
                        <h4>
                            <GoogleIcon name="link" size={16} />
                            Enlazada desde
                            <span className="count-badge">{backlinks.length}</span>
                        </h4>
                        <ul>
                            {backlinks.map(({ note: from, excerpt }) => (
                                <li key={from.id}>
                                    <button onClick={() => onOpenNote(from.id)}>
                                        <span className="note-backlink-name">{from.name}</span>
                                        {excerpt && <span className="note-backlink-excerpt">{excerpt}</span>}
                                    </button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </div>
    );
};

export default NoteDetail;
