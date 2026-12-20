import React, { useState } from 'react';

interface EditableTitleProps {
    value: string;
    onSave: (value: string) => void;
}

/** Title that turns into an input on double click. */
const EditableTitle: React.FC<EditableTitleProps> = ({ value, onSave }) => {
    const [isEditing, setIsEditing] = useState(false);
    const [input, setInput] = useState(value);

    const save = () => {
        const trimmed = input.trim();
        if (trimmed && trimmed !== value) onSave(trimmed);
        setIsEditing(false);
    };

    if (isEditing) {
        return (
            <input
                type="text"
                className="whiteboard-detail-title-input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onBlur={save}
                onKeyDown={(e) => {
                    if (e.key === 'Enter') save();
                    if (e.key === 'Escape') setIsEditing(false);
                }}
                autoFocus
            />
        );
    }

    return (
        <h2
            className="whiteboard-detail-title"
            title="Doble clic para renombrar"
            onDoubleClick={() => {
                setInput(value);
                setIsEditing(true);
            }}
        >
            {value}
        </h2>
    );
};

export default EditableTitle;
