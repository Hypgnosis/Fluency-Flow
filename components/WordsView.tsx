import React from 'react';
import { VocabularyCard } from '../types';
import { CameraIcon } from './icons/Icons';
import { VocabularyCollection } from './VocabularyCard';

interface WordsViewProps {
    cards: VocabularyCard[];
    learning: string;
    analyzing: boolean;
    error: string | null;
    onOpenCamera: () => void;
    onPractice: (id: string) => void;
    onDelete: (id: string) => void;
}

export const WordsView: React.FC<WordsViewProps> = ({ cards, learning, analyzing, error, onOpenCamera, onPractice, onDelete }) => {
    const capture = (
        <button className="btn btn-gold" onClick={onOpenCamera} disabled={analyzing}>
            {analyzing ? <span className="spinner" /> : <CameraIcon />}
            {analyzing ? 'Making your card' : cards.length ? 'Add a word' : 'Open camera'}
        </button>
    );
    const notice = error && <div className="notice mt-5" role="alert">{error}</div>;

    if (cards.length === 0) {
        return (
            <div className="words">
                <div className="words-empty">
                    <div>
                        <h1>What’s that called?</h1>
                        <p className="mute">Point your camera at something nearby and keep the {learning} word for it as a card.</p>
                        {capture}
                        {notice}
                    </div>
                    <div className="scene">
                        <img src="/images/scenes/market.webp" alt="A market stall full of peppers, tomatoes and lemons" />
                        <div className="reticle" style={{ left: '38%', top: '59%', width: 128, height: 128, translate: '-50% -50%' }} />
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="words">
            <div className="words-head">
                <h1>{cards.length === 1 ? 'Your first word' : `Your ${cards.length} words`}</h1>
                {capture}
            </div>
            {notice}
            <VocabularyCollection cards={cards} onPracticeCard={onPractice} onDeleteCard={onDelete} />
        </div>
    );
};
