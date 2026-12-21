import React, { useEffect, useRef } from 'react';
import { CloseIcon } from './icons/Icons';

/** Native dialog: focus trapping, Escape and background inertness come with it. */
export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const dialog = ref.current;
        if (dialog && !dialog.open) dialog.showModal();
        return () => dialog?.close();
    }, []);
    return (
        <dialog
            ref={ref}
            className="modal"
            aria-label={title}
            onCancel={(e) => { e.preventDefault(); onClose(); }}
            onClick={(e) => { if (e.target === ref.current) onClose(); }}
        >
            <div className="modal-body">
                <div className="modal-head">
                    <h2>{title}</h2>
                    <button className="btn-icon" onClick={onClose} aria-label="Close"><CloseIcon /></button>
                </div>
                {children}
            </div>
        </dialog>
    );
};
