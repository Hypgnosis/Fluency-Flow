import React from 'react';
import { Mark } from '../icons/Icons';

/** The Glossos mark. Takes the colour of the text around it. */
export const LogoMark: React.FC<{ size?: number; className?: string }> = ({ size = 28, className }) => (
    <span className={`inline-flex justify-center ${className ?? ''}`} style={{ height: size }}><Mark className="h-full w-auto" /></span>
);

export const Wordmark: React.FC = () => <span className="brand"><Mark /><span>Glossos</span></span>;
