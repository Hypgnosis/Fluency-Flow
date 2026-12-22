import React from 'react';

type IconProps = { className?: string };

const line = (d: React.ReactNode) => ({ className }: IconProps) => (
    <svg className={className ?? 'icon'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const solid = (d: React.ReactNode) => ({ className }: IconProps) => (
    <svg className={className ?? 'icon'} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">{d}</svg>
);

export const MicrophoneIcon = line(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></>);
export const CameraIcon = line(<><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7H8l1.5-2.5h5L16 7h2.5A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z" /><circle cx="12" cy="13" r="3.25" /></>);
export const ChevronDownIcon = line(<path d="m6 9 6 6 6-6" />);
export const ArrowLeftIcon = line(<path d="M19 12H5m6-6-6 6 6 6" />);
export const CloseIcon = line(<path d="M6 6l12 12M18 6 6 18" />);
export const CheckIcon = line(<path d="m5 12.5 4.5 4.5L19 7.5" />);
export const FlipIcon = line(<path d="M4 10a8 8 0 0 1 14.5-3.5L20 8m0-4v4h-4M20 14a8 8 0 0 1-14.5 3.5L4 16m0 4v-4h4" />);
export const TrashIcon = line(<path d="M4.5 7h15M10 11v6m4-6v6M6.5 7l.8 11.2A2 2 0 0 0 9.3 20h5.4a2 2 0 0 0 2-1.8L17.500 7M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />);
export const HelpIcon = line(<><circle cx="12" cy="12" r="8.5" /><path d="M9.75 9.75a2.3 2.3 0 1 1 3.4 2c-.75.42-1.15.9-1.15 1.75M12 16.4v.1" /></>);
export const StopIcon = solid(<rect x="6" y="6" width="12" height="12" rx="2.5" />);
export const PlayIcon = solid(<path d="M8 5.6v12.8a1 1 0 0 0 1.52.85l10.4-6.4a1 1 0 0 0 0-1.7L9.520 4.750A1 1 0 0 0 8 5.600Z" />);

/** The Glossos mark, drawn from the original logo. */
export const Mark: React.FC<IconProps> = ({ className }) => (
    <svg className={className ?? 'mark'} viewBox="40 10 320 380" fill="currentColor" aria-hidden="true">
        <path d="M172 56.6v33.4a115 115 0 0 0 0 220v33.4a147 147 0 0 1 0-286.8Z" />
        <path d="M228 56.6v33.4a115 115 0 0 1-12 223.5v32.6a147 147 0 0 0 12-289.5Z" />
        <path d="m200 16 16 16v336l-16 16-16-16V32Z" />
    </svg>
);
