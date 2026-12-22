import React, { useState } from 'react';
import type { SavedMistake } from '../../services/sessionManager';
import { checkAnswer, type AnswerCheck } from '../../services/practice';
import { localeFor } from '../../services/languages';
import { SpeakerButton } from '../lens/VocabCardView';
import { Button } from '../ui/primitives';

interface Props {
    /** Fixed for the whole round, so marking one as learned does not shift the others. */
    mistakes: SavedMistake[];
    onLearned: (mistake: SavedMistake) => Promise<boolean>;
    onDone: () => void;
}

const FEEDBACK: Record<AnswerCheck, string> = {
    right: 'That’s right!',
    accents: 'Right words. Check the accents:',
    wrong: 'Not quite. The correct way is:',
};

/** Shows what you said, lets you correct it yourself, then compares. */
export const MistakePractice: React.FC<Props> = ({ mistakes, onLearned, onDone }) => {
    const [round] = useState(mistakes);
    const [position, setPosition] = useState(0);
    const [answer, setAnswer] = useState('');
    const [result, setResult] = useState<AnswerCheck | null>(null);
    const [score, setScore] = useState(0);
    const [saving, setSaving] = useState(false);
    const mistake = round[position];

    if (!mistake) {
        return (
            <div className="py-10 text-center">
                <h3 className="text-2xl font-semibold text-white">{score} of {round.length} right</h3>
                <p className="mt-2 text-slate-400">{score === round.length ? 'Great work.' : 'Practice again whenever you like.'}</p>
                <Button variant="primary" className="mt-6" onClick={onDone}>Done</Button>
            </div>
        );
    }

    const check = (e: React.FormEvent) => {
        e.preventDefault();
        if (!answer.trim() || result) return;
        const r = checkAnswer(answer, mistake.correct);
        setResult(r);
        if (r !== 'wrong') setScore(s => s + 1);
    };
    const next = () => { setPosition(p => p + 1); setAnswer(''); setResult(null); };
    const learned = async () => {
        setSaving(true);
        const ok = await onLearned(mistake);
        setSaving(false);
        if (ok) next();
    };

    return (
        <form onSubmit={check}>
            <p className="text-sm text-slate-400">{position + 1} of {round.length}</p>
            <p className="mt-4 text-sm text-slate-400">You said</p>
            <p className="speech mt-1 text-2xl text-white" lang={localeFor(mistake.language)}>{mistake.incorrect}</p>
            <label className="field mt-6">
                <span>How would you say it correctly?</span>
                <input
                    key={mistake.id} autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false}
                    lang={localeFor(mistake.language)} value={answer} readOnly={!!result} onChange={e => setAnswer(e.target.value)}
                />
            </label>

            {!result ? (
                <div className="mt-4 grid grid-cols-2 gap-3">
                    <Button type="button" onClick={() => setResult('wrong')}>Show answer</Button>
                    <Button type="submit" variant="primary" disabled={!answer.trim()}>Check</Button>
                </div>
            ) : (
                <>
                    <div role="status" className="mt-4 rounded-2xl bg-raised p-4">
                        <p className={`font-semibold ${result === 'wrong' ? 'text-bad' : 'text-good'}`}>{answer.trim() ? FEEDBACK[result] : 'The correct way is:'}</p>
                        <div className="mt-2 flex items-center gap-2">
                            <p className="speech text-xl text-white" lang={localeFor(mistake.language)}>{mistake.correct}</p>
                            <SpeakerButton text={mistake.correct} locale={localeFor(mistake.language)} label={`Hear ${mistake.correct}`} small />
                        </div>
                        {mistake.explanation && <p className="mt-2 text-sm text-slate-400">{mistake.explanation}</p>}
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                        {result !== 'wrong' && !mistake.learned
                            ? <Button type="button" icon="check" loading={saving} onClick={learned}>I know this</Button>
                            : <span />}
                        <Button type="button" variant="primary" onClick={next}>Next</Button>
                    </div>
                </>
            )}
        </form>
    );
};
