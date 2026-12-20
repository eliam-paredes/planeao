/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import type { StandaloneWhiteboard, WhiteboardData } from '../types/work';
import { saveToLocal, loadListFromLocal, STORAGE_KEYS } from './LocalSave';

interface WhiteboardsContextType {
    whiteboards: StandaloneWhiteboard[];
    addWhiteboard: (projectId?: string) => StandaloneWhiteboard;
    renameWhiteboard: (id: string, name: string) => void;
    deleteWhiteboard: (id: string) => void;
    updateWhiteboard: (id: string, whiteboardData: WhiteboardData) => void;
    setWhiteboardProject: (id: string, projectId: string | undefined) => void;
    unassignProject: (projectId: string) => void;
    reloadWhiteboardsFromLocal: () => void;
}

const WhiteboardsContext = createContext<WhiteboardsContextType | undefined>(undefined);

export const WhiteboardsProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
    const [whiteboards, setWhiteboards] = useState<StandaloneWhiteboard[]>(() => {
        return loadListFromLocal<StandaloneWhiteboard>(STORAGE_KEYS.STANDALONE_WHITEBOARDS);
    });

    const reloadWhiteboardsFromLocal = useCallback(() => {
        setWhiteboards(loadListFromLocal<StandaloneWhiteboard>(STORAGE_KEYS.STANDALONE_WHITEBOARDS));
    }, []);

    // Save to LocalStorage (and online) whenever whiteboards change
    useEffect(() => {
        saveToLocal(STORAGE_KEYS.STANDALONE_WHITEBOARDS, whiteboards);
    }, [whiteboards]);

    const addWhiteboard = (projectId?: string): StandaloneWhiteboard => {
        const now = Date.now();
        const newWhiteboard: StandaloneWhiteboard = {
            id: crypto.randomUUID(),
            name: 'Nuevo Whiteboard',
            createdAt: now,
            updatedAt: now,
            ...(projectId ? { projectId } : {})
        };
        setWhiteboards(prev => [...prev, newWhiteboard]);
        return newWhiteboard;
    };

    const renameWhiteboard = (id: string, name: string) => {
        setWhiteboards(prev => prev.map(wb =>
            wb.id === id ? { ...wb, name, updatedAt: Date.now() } : wb
        ));
    };

    const deleteWhiteboard = (id: string) => {
        setWhiteboards(prev => prev.filter(wb => wb.id !== id));
    };

    const updateWhiteboard = useCallback((id: string, whiteboardData: WhiteboardData) => {
        const now = Date.now();
        const dataWithTimestamp = {
            ...whiteboardData,
            updatedAt: whiteboardData?.updatedAt || now
        };
        setWhiteboards(prev => prev.map(wb =>
            wb.id === id ? { ...wb, whiteboardData: dataWithTimestamp, updatedAt: now } : wb
        ));
    }, []);

    const setWhiteboardProject = (id: string, projectId: string | undefined) => {
        setWhiteboards(prev => prev.map(wb => {
            if (wb.id !== id) return wb;
            // Firebase rejects undefined values, so drop the key instead
            const { projectId: _old, ...rest } = wb;
            void _old;
            return { ...rest, ...(projectId ? { projectId } : {}), updatedAt: Date.now() };
        }));
    };

    const unassignProject = (projectId: string) => {
        setWhiteboards(prev => prev.map(wb => {
            if (wb.projectId !== projectId) return wb;
            const { projectId: _old, ...rest } = wb;
            void _old;
            return { ...rest, updatedAt: Date.now() };
        }));
    };

    return (
        <WhiteboardsContext.Provider value={{
            whiteboards,
            addWhiteboard,
            renameWhiteboard,
            deleteWhiteboard,
            updateWhiteboard,
            setWhiteboardProject,
            unassignProject,
            reloadWhiteboardsFromLocal
        }}>
            {children}
        </WhiteboardsContext.Provider>
    );
};

export const useWhiteboards = () => {
    const context = useContext(WhiteboardsContext);
    if (!context) {
        throw new Error('useWhiteboards must be used within a WhiteboardsProvider');
    }
    return context;
};
