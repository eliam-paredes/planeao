/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import type { Note } from '../types/work';
import { saveToLocal, loadListFromLocal, STORAGE_KEYS } from './LocalSave';

interface NotesContextType {
    notes: Note[];
    addNote: (projectId?: string, name?: string) => Note;
    renameNote: (id: string, name: string) => void;
    deleteNote: (id: string) => void;
    updateNoteContent: (id: string, content: string) => void;
    setNoteProject: (id: string, projectId: string | undefined) => void;
    unassignProject: (projectId: string) => void;
    reloadNotesFromLocal: () => void;
}

const NotesContext = createContext<NotesContextType | undefined>(undefined);

export const NotesProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [notes, setNotes] = useState<Note[]>(() => {
        return loadListFromLocal<Note>(STORAGE_KEYS.NOTES);
    });

    const reloadNotesFromLocal = useCallback(() => {
        setNotes(loadListFromLocal<Note>(STORAGE_KEYS.NOTES));
    }, []);

    useEffect(() => {
        saveToLocal(STORAGE_KEYS.NOTES, notes);
    }, [notes]);

    const addNote = (projectId?: string, name?: string): Note => {
        const now = Date.now();
        const newNote: Note = {
            id: crypto.randomUUID(),
            name: name?.trim() || 'Nueva Nota',
            content: '',
            createdAt: now,
            updatedAt: now,
            ...(projectId ? { projectId } : {})
        };
        setNotes(prev => [...prev, newNote]);
        return newNote;
    };

    const renameNote = (id: string, name: string) => {
        setNotes(prev => {
            const oldName = prev.find(n => n.id === id)?.name;
            const now = Date.now();
            // Like Obsidian: renaming a note rewrites the [[links]] that point to it
            const linkRe = oldName && oldName !== name
                ? new RegExp(`\\[\\[${oldName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[#|\\]])`, 'gi')
                : null;
            return prev.map(n => {
                if (n.id === id) return { ...n, name, updatedAt: now };
                if (!linkRe || !n.content) return n;
                const content = n.content.replace(linkRe, `[[${name}`);
                return content === n.content ? n : { ...n, content, updatedAt: now };
            });
        });
    };

    const deleteNote = (id: string) => {
        setNotes(prev => prev.filter(n => n.id !== id));
    };

    const updateNoteContent = useCallback((id: string, content: string) => {
        setNotes(prev => prev.map(n => {
            if (n.id !== id || (n.content || '') === content) return n;
            return { ...n, content, updatedAt: Date.now() };
        }));
    }, []);

    const setNoteProject = (id: string, projectId: string | undefined) => {
        setNotes(prev => prev.map(n => {
            if (n.id !== id) return n;
            // Firebase rejects undefined values, so drop the key instead
            const { projectId: _old, ...rest } = n;
            void _old;
            return { ...rest, ...(projectId ? { projectId } : {}), updatedAt: Date.now() };
        }));
    };

    const unassignProject = (projectId: string) => {
        setNotes(prev => prev.map(n => {
            if (n.projectId !== projectId) return n;
            const { projectId: _old, ...rest } = n;
            void _old;
            return { ...rest, updatedAt: Date.now() };
        }));
    };

    return (
        <NotesContext.Provider value={{
            notes,
            addNote,
            renameNote,
            deleteNote,
            updateNoteContent,
            setNoteProject,
            unassignProject,
            reloadNotesFromLocal
        }}>
            {children}
        </NotesContext.Provider>
    );
};

export const useNotes = () => {
    const context = useContext(NotesContext);
    if (!context) {
        throw new Error('useNotes must be used within a NotesProvider');
    }
    return context;
};
