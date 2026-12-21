import React, { useState } from 'react';
import { VocabularyCard as VocabularyCardType } from '../types';
import { getLanguage } from '../data/languages';
import { MicrophoneIcon, TrashIcon } from './icons/Icons';

interface VocabularyCardDisplayProps {
    card: VocabularyCardType;
    onPractice?: () => void;
    onDelete?: () => void;
}

export const VocabularyCardDisplay: React.FC<VocabularyCardDisplayProps> = ({ card, onPractice, onDelete }) => {
    const [revealed, setRevealed] = useState(false);
    const tag = getLanguage(card.language).tag;

    return (
        <article className="card">
            {card.imageDataUrl && <img src={card.imageDataUrl} alt="" />}
            <div className="card-body">
                <h3 lang={tag}>{card.word}</h3>
                <p className="mute">{[card.pronunciation && `/${card.pronunciation}/`, card.partOfSpeech].filter(Boolean).join(', ')}</p>
                {card.exampleSentence && <p className="speech mt-3" lang={tag}>{card.exampleSentence}</p>}
                <button className="link mt-3 min-h-11" onClick={() => setRevealed(!revealed)} aria-expanded={revealed}>
                    {revealed ? card.translation : 'Show meaning'}
                </button>
            </div>
            <div className="card-foot">
                {onPractice && <button className="btn" onClick={onPractice}><MicrophoneIcon />Practice</button>}
                {onDelete && <button className="btn-icon" onClick={onDelete} aria-label={`Delete ${card.word}`}><TrashIcon /></button>}
            </div>
        </article>
    );
};

export const VocabularyCollection: React.FC<{
    cards: VocabularyCardType[];
    onPracticeCard?: (cardId: string) => void;
    onDeleteCard?: (cardId: string) => void;
}> = ({ cards, onPracticeCard, onDeleteCard }) => (
    <div className="cards">
        {cards.map(card => (
            <VocabularyCardDisplay
                key={card.id}
                card={card}
                onPractice={onPracticeCard && (() => onPracticeCard(card.id))}
                onDelete={onDeleteCard && (() => onDeleteCard(card.id))}
            />
        ))}
    </div>
);
