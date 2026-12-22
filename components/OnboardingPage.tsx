import React, { useState, Suspense, lazy } from 'react';
import { localeFor } from '../services/languages';
import { LANGUAGES, LEVELS } from './shell/LearningSettings';
import { ArrowLeftIcon } from './icons/Icons';
import { Wordmark } from './ui/Logo';

const VoiceMark = lazy(() => import('./VoiceMark'));

interface OnboardingPageProps {
    onComplete: (nativeLanguage: string, learningLanguage: string) => void;
}

const LanguageGrid: React.FC<{ value: string; exclude?: string; onChange: (v: string) => void }> = ({ value, exclude, onChange }) => (
    <div className="lang-grid">
        {LANGUAGES.filter(l => l.name !== exclude).map(l => (
            <button key={l.name} className="lang" type="button" aria-pressed={value === l.name} onClick={() => onChange(l.name)}>
                <b lang={localeFor(l.name)}>{l.native}</b>
                <span>{l.name}{l.beta && ' (beta)'}</span>
            </button>
        ))}
    </div>
);

/** Starts from the browser's language, so most people can just press Continue. */
const guessNative = () => {
    const code = navigator.language.slice(0, 2).toLowerCase();
    const guess = LANGUAGES.find(l => l.code.toLowerCase() === code)?.name ?? 'English';
    return guess === 'Spanish' ? 'English' : guess;
};

const STEPS = 4;

/** First-run setup: what you learn, what you speak, your level, then how it works. */
export default function OnboardingPage({ onComplete }: OnboardingPageProps) {
    const [step, setStep] = useState(0);
    const [native, setNative] = useState(guessNative);
    const [learning, setLearning] = useState('Spanish');
    const [level, setLevel] = useState<string>('Beginner');

    const chooseLearning = (language: string) => {
        setLearning(language);
        if (language === native) setNative(language === 'English' ? 'Spanish' : 'English');
    };

    const finish = () => {
        try {
            localStorage.setItem('glossos_onboarded', 'true');
            localStorage.setItem('glossos_native_lang', native);
            localStorage.setItem('glossos_learning_lang', learning);
            localStorage.setItem('glossos_level', level);
        } catch { /* storage unavailable */ }
        onComplete(native, learning);
    };

    return (
        <div className="onboard">
            <div className="onboard-top">
                {step === 0
                    ? <Wordmark />
                    : <button className="btn" onClick={() => setStep(step - 1)}><ArrowLeftIcon />Back</button>}
                <div className="steps" role="img" aria-label={`Step ${step + 1} of ${STEPS}`}>{[0, 1, 2, 3].map(i => <i key={i} data-on={i <= step} />)}</div>
            </div>

            <main className="onboard-main rise" key={step}>
                {step === 0 && <><h1>What do you want to speak?</h1><LanguageGrid value={learning} onChange={chooseLearning} /></>}
                {step === 1 && <><h1>And what do you speak already?</h1><LanguageGrid value={native} exclude={learning} onChange={setNative} /></>}
                {step === 2 && (
                    <>
                        <h1>How much {learning} do you know?</h1>
                        <div className="grid gap-3">
                            {LEVELS.map(l => (
                                <button key={l.id} type="button" className="lang" aria-pressed={level === l.id} onClick={() => setLevel(l.id)}>
                                    <strong className="block text-xl font-semibold">{l.label}</strong>
                                    <span>{l.description}</span>
                                </button>
                            ))}
                        </div>
                    </>
                )}
                {step === 3 && (
                    <div className="ready">
                        <div className="ready-art"><Suspense fallback={null}><VoiceMark /></Suspense></div>
                        <div>
                            <h1>You’re ready to talk.</h1>
                            <ul>
                                <li><b>Pick a place</b><span className="mute">A café, a market, an airport. Your tutor plays the scene with you.</span></li>
                                <li><b>Speak {learning}</b><span className="mute">Mistakes are fine. Your tutor corrects you as you go.</span></li>
                                {level !== 'Advanced' && <li><b>Tap “I’m stuck” any time</b><span className="mute">You’ll get an explanation in {native} and something to say next.</span></li>}
                                <li><b>Explore the rest</b><span className="mute">Learn words with your camera, get your writing corrected, or practice offline.</span></li>
                            </ul>
                        </div>
                    </div>
                )}
                <div className="onboard-foot">
                    <button className="btn btn-gold btn-lg" onClick={step < STEPS - 1 ? () => setStep(step + 1) : finish}>
                        {step < STEPS - 1 ? 'Continue' : 'Choose a place'}
                    </button>
                </div>
            </main>
        </div>
    );
}
