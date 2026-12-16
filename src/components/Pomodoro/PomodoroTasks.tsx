import React, { useState, useEffect } from 'react';
import GoogleIcon from '../GoogleIcon';
import { v4 as uuidv4 } from 'uuid';
import '../../styles/PomodoroDnD.css';
import { saveToLocal, loadFromLocal, STORAGE_KEYS } from '../../context/LocalSave';

const DAILY_LIMIT = 5;
/** Day after tomorrow allows fewer tasks. */
const limitFor = (offset: number) => (offset === 2 ? 2 : DAILY_LIMIT);

interface Task {
    id: string;
    text: string;
    completed: boolean;
    /** Day the task belongs to (YYYY-MM-DD, local time). */
    date?: string;
    /** True when the task was left unfinished on a past day and moved forward. */
    carriedOver?: boolean;
    /** Day the task was originally planned for, set when it is carried over. */
    originDate?: string;
}

const toKey = (d: Date) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
};

const dayKey = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return toKey(d);
};

const DAYS = [
    { offset: 0, label: 'Hoy' },
    { offset: 1, label: 'Mañana' },
    { offset: 2, label: 'Pasado mañana' },
];

const formatOrigin = (key: string) => {
    if (key === dayKey(-1)) return 'de ayer';
    const [y, m, d] = key.split('-').map(Number);
    return 'del ' + new Date(y, m - 1, d).toLocaleDateString('es-DO', { day: 'numeric', month: 'short' });
};

/**
 * Moves unfinished tasks from past days to today, marked as priority.
 * Finished tasks from past days are dropped. Tasks without a date (older data) become today's.
 */
const rollOver = (list: Task[]): Task[] => {
    const today = dayKey(0);
    let changed = false;
    const result: Task[] = [];
    for (const t of list) {
        if (!t.date) {
            changed = true;
            result.push({ ...t, date: today });
        } else if (t.date < today) {
            changed = true;
            if (!t.completed) {
                result.push({
                    ...t,
                    date: today,
                    carriedOver: true,
                    originDate: t.originDate ?? t.date,
                });
            }
        } else {
            result.push(t);
        }
    }
    return changed ? result : list;
};

const PomodoroTasks: React.FC = () => {
    const [tasks, setTasks] = useState<Task[]>(() => {
        const loaded = loadFromLocal<Task[]>(STORAGE_KEYS.POMODORO_TASKS, []);
        return rollOver(Array.isArray(loaded) ? loaded : []);
    });
    const [today, setToday] = useState(dayKey(0));
    const [selectedOffset, setSelectedOffset] = useState(0);
    const [newTask, setNewTask] = useState('');
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [dragOverOffset, setDragOverOffset] = useState<number | null>(null);

    useEffect(() => {
        saveToLocal(STORAGE_KEYS.POMODORO_TASKS, tasks);
    }, [tasks]);

    // Detect the day changing while the app stays open.
    useEffect(() => {
        const check = () => {
            const now = dayKey(0);
            if (now !== today) {
                setToday(now);
                setTasks(prev => rollOver(prev));
            }
        };
        const interval = setInterval(check, 60_000);
        document.addEventListener('visibilitychange', check);
        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', check);
        };
    }, [today]);

    const selectedDate = dayKey(selectedOffset);
    const countFor = (date: string) => tasks.filter(t => t.date === date && !t.carriedOver).length;
    const plannedCount = countFor(selectedDate);
    const selectedLimit = limitFor(selectedOffset);
    const limitReached = plannedCount >= selectedLimit;

    // Carried-over (priority) tasks always sit at the top.
    const dayTasks = tasks.filter(t => t.date === selectedDate);
    const visibleTasks = [
        ...dayTasks.filter(t => t.carriedOver),
        ...dayTasks.filter(t => !t.carriedOver),
    ];

    const addTask = () => {
        if (!newTask.trim() || limitReached) return;
        setTasks([...tasks, { id: uuidv4(), text: newTask.trim(), completed: false, date: selectedDate }]);
        setNewTask('');
    };

    const playCheckSound = () => {
        try {
            const AudioContext = window.AudioContext || (window as any).webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();
            const now = ctx.currentTime;

            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);

            osc.type = 'sine';
            osc.frequency.setValueAtTime(800, now);
            osc.frequency.exponentialRampToValueAtTime(1200, now + 0.1);

            gain.gain.setValueAtTime(0.05, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

            osc.start(now);
            osc.stop(now + 0.1);
        } catch (e) {
            console.error("Audio play failed", e);
        }
    };

    const toggleTask = (id: string) => {
        setTasks(tasks.map(t => {
            if (t.id === id) {
                const newCompleted = !t.completed;
                if (newCompleted) playCheckSound();
                return { ...t, completed: newCompleted };
            }
            return t;
        }));
    };

    const deleteTask = (id: string) => {
        setTasks(tasks.filter(t => t.id !== id));
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') addTask();
    };

    const handleDragStart = (e: React.DragEvent<HTMLDivElement>, id: string) => {
        setDraggedId(id);
        e.dataTransfer.effectAllowed = 'move';
    };

    // Reorder only within the same group (priority vs. planned) of the selected day.
    const handleDragEnter = (e: React.DragEvent<HTMLDivElement>, targetId: string) => {
        e.preventDefault();
        if (!draggedId || draggedId === targetId) return;

        const dragged = tasks.find(t => t.id === draggedId);
        const target = tasks.find(t => t.id === targetId);
        if (!dragged || !target || !!dragged.carriedOver !== !!target.carriedOver) return;

        const next = [...tasks];
        const from = next.findIndex(t => t.id === draggedId);
        next.splice(from, 1);
        const to = next.findIndex(t => t.id === targetId);
        next.splice(from <= to ? to + 1 : to, 0, dragged);
        setTasks(next);
    };

    const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
    };

    const handleDragEnd = () => {
        setDraggedId(null);
        setDragOverOffset(null);
    };

    /** Whether the dragged task can be dropped on the given day tab. */
    const canDropOn = (offset: number) => {
        const dragged = tasks.find(t => t.id === draggedId);
        if (!dragged) return false;
        const key = dayKey(offset);
        if (dragged.date === key) return false;
        return countFor(key) < limitFor(offset);
    };

    const handleTabDragOver = (e: React.DragEvent<HTMLButtonElement>, offset: number) => {
        if (!draggedId) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = canDropOn(offset) ? 'move' : 'none';
        if (dragOverOffset !== offset) setDragOverOffset(offset);
    };

    const handleTabDrop = (e: React.DragEvent<HTMLButtonElement>, offset: number) => {
        e.preventDefault();
        if (draggedId && canDropOn(offset)) {
            const key = dayKey(offset);
            // A task moved on purpose to another day becomes a regular planned task there.
            setTasks(prev => {
                const moved = prev.find(t => t.id === draggedId);
                if (!moved) return prev;
                const rest = prev.filter(t => t.id !== draggedId);
                return [...rest, { ...moved, date: key, carriedOver: false, originDate: undefined }];
            });
        }
        setDraggedId(null);
        setDragOverOffset(null);
    };

    const completedCount = dayTasks.filter(t => t.completed).length;

    return (
        <div className="pomodoro-tasks glass-panel">
            <h3>
                <span>Acciones de la Sesión</span>
                <span className="task-count" style={{ fontSize: '0.8rem', opacity: 0.6 }}>
                    {completedCount}/{dayTasks.length}
                </span>
            </h3>

            <div className="task-day-tabs" role="tablist">
                {DAYS.map(d => {
                    const key = dayKey(d.offset);
                    const priority = tasks.filter(t => t.date === key && t.carriedOver && !t.completed).length;
                    const isOver = draggedId !== null && dragOverOffset === d.offset;
                    const dropClass = isOver ? (canDropOn(d.offset) ? 'drop-ok' : 'drop-blocked') : '';
                    return (
                        <button
                            key={d.offset}
                            role="tab"
                            aria-selected={selectedOffset === d.offset}
                            className={`task-day-tab ${selectedOffset === d.offset ? 'active' : ''} ${draggedId ? 'drop-zone' : ''} ${dropClass}`}
                            onClick={() => setSelectedOffset(d.offset)}
                            onDragOver={(e) => handleTabDragOver(e, d.offset)}
                            onDragLeave={() => setDragOverOffset(o => (o === d.offset ? null : o))}
                            onDrop={(e) => handleTabDrop(e, d.offset)}
                        >
                            <span>{d.label}</span>
                            <span className="task-day-count">
                                {countFor(key)}/{limitFor(d.offset)}
                                {priority > 0 && <span className="task-day-priority" title="Prioridades de días anteriores">+{priority}</span>}
                            </span>
                        </button>
                    );
                })}
            </div>

            <div className="task-input-container">
                <input
                    type="text"
                    placeholder={limitReached ? `Límite de ${selectedLimit} acciones alcanzado` : 'Agregar una acción...'}
                    value={newTask}
                    onChange={(e) => setNewTask(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="task-input"
                    disabled={limitReached}
                />
                <button onClick={addTask} className="btn-add-task" disabled={limitReached}>
                    <GoogleIcon name="add" size={20} />
                </button>
            </div>

            <div className="task-list">
                {visibleTasks.length === 0 && <p className="no-tasks">No hay acciones pendientes</p>}
                {visibleTasks.map((task) => (
                    <div
                        key={task.id}
                        className={`task-item ${task.completed ? 'completed' : ''} ${task.carriedOver ? 'priority' : ''} ${draggedId === task.id ? 'dragging' : ''}`}
                        draggable
                        onDragStart={(e) => handleDragStart(e, task.id)}
                        onDragEnter={(e) => handleDragEnter(e, task.id)}
                        onDragOver={handleDragOver}
                        onDragEnd={handleDragEnd}
                        style={{ cursor: 'grab' }}
                    >
                        <div className="drag-handle" style={{ marginRight: '8px', cursor: 'grab', display: 'flex', alignItems: 'center', opacity: 0.5 }}>
                            <svg width="12" height="20" viewBox="0 0 12 20" fill="currentColor" xmlns="http://www.w3.org/2000/svg" style={{ display: 'block' }}>
                                <circle cx="4" cy="4" r="1.5" />
                                <circle cx="4" cy="10" r="1.5" />
                                <circle cx="4" cy="16" r="1.5" />
                                <circle cx="8" cy="4" r="1.5" />
                                <circle cx="8" cy="10" r="1.5" />
                                <circle cx="8" cy="16" r="1.5" />
                            </svg>
                        </div>
                        <button onClick={() => toggleTask(task.id)} className="btn-toggle-task">
                            {task.completed ? <GoogleIcon name="check_box" size={20} /> : <GoogleIcon name="check_box_outline_blank" size={20} />}
                        </button>
                        <span className="task-text">
                            {task.text}
                            {task.carriedOver && (
                                <span className="task-priority-badge">
                                    <GoogleIcon name="priority_high" size={12} />
                                    Prioridad {task.originDate ? `· ${formatOrigin(task.originDate)}` : ''}
                                </span>
                            )}
                        </span>
                        <button onClick={() => deleteTask(task.id)} className="btn-delete-task">
                            <GoogleIcon name="delete" size={16} />
                        </button>
                    </div>
                ))}
            </div>
        </div>
    );
};

export default PomodoroTasks;
