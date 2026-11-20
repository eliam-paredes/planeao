import React from 'react';

interface ProgressRingProps {
    /** 0..1 (values above 1 render as a full ring). */
    value: number;
    color: string;
    size?: number;
    stroke?: number;
}

const ProgressRing: React.FC<ProgressRingProps> = ({ value, color, size = 30, stroke = 3.5 }) => {
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    const clamped = Math.max(0, Math.min(1, value));
    return (
        <svg className="fin-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
            <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeOpacity={0.12} strokeWidth={stroke} />
            <circle
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={color}
                strokeWidth={stroke}
                strokeLinecap="round"
                strokeDasharray={`${clamped * c} ${c}`}
                transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
        </svg>
    );
};

export default ProgressRing;
