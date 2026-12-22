import React from 'react';
import { PhoneticFeedback as PhoneticFeedbackType, PronunciationAnalysis } from '../types';
import { CheckIcon } from './icons/Icons';

const DIFFICULTY = {
    easy: ['good', 'Easy to fix'],
    medium: ['fair', 'Takes practice'],
    hard: ['bad', 'A tricky one'],
} as const;

export const PhoneticFeedbackCard: React.FC<{ feedback: PhoneticFeedbackType }> = ({ feedback }) => {
    const [tone, label] = DIFFICULTY[feedback.difficulty];
    return (
        <div className="panel grid gap-3">
            <div className="flex items-baseline gap-4">
                <span className="speech text-4xl">{feedback.phoneme}</span>
                <span className={`small font-semibold ${tone}`}>{label}</span>
            </div>
            <p><b>{feedback.issue}</b> {feedback.guidance}</p>
            <details>
                <summary className="link cursor-pointer py-2">Mouth and tongue</summary>
                <p className="mt-2">{feedback.mouthPosition}</p>
                {feedback.nativeComparison && <p className="mute mt-2">{feedback.nativeComparison}</p>}
            </details>
            <p className="mute">Try: <span className="speech">{feedback.practiceWords.join(', ')}</span></p>
        </div>
    );
};

export const PronunciationAnalysisCard: React.FC<{ analysis: PronunciationAnalysis }> = ({ analysis }) => (
    <div className="grid gap-3">
        <div className="panel">
            <div className="flex items-baseline justify-between mb-3">
                <h3 className="text-xl">How that sounded</h3>
                <b className="text-2xl">{analysis.accuracyPercentage}%</b>
            </div>
            <div className="meter"><i style={{ width: `${analysis.accuracyPercentage}%` }} /></div>
            <ul className="mt-4 grid gap-2">
                {analysis.strengths.map(s => <li key={s} className="flex gap-2"><CheckIcon className="icon good mt-0.5" />{s}</li>)}
            </ul>
            {analysis.improvements.length > 0 && (
                <>
                    <h4 className="font-semibold mt-4 mb-1">Next time</h4>
                    <ul className="grid gap-1 list-disc pl-5">{analysis.improvements.map(s => <li key={s}>{s}</li>)}</ul>
                </>
            )}
        </div>
        {analysis.feedback.map((fb, i) => <PhoneticFeedbackCard key={i} feedback={fb} />)}
    </div>
);
