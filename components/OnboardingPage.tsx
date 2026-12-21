import React, { useState, Suspense, lazy } from 'react';
import { LANGUAGES } from '../data/languages';
import { ArrowLeftIcon, Mark } from './icons/Icons';

const VoiceMark = lazy(() => import('./VoiceMark'));

interface OnboardingPageProps {
    onComplete: (nativeLanguage: string, learningLanguage: string) => void;
}

const LanguageGrid: React.FC<{ value: string; exclude?: string; onChange: (v: string) => void }> = ({ value, exclude, onChange }) => (
    <div className="lang-grid">
        {LANGUAGES.filter(l => l.name !== exclude).map(l => (
            <button key={l.name} className="lang" aria-pressed={value === l.name} onClick={() => onChange(l.name)}>
                <b lang={l.tag}>{l.endonym}</b>
                <span>{l.name}</span>
            </button>
        ))}
    </div>
);

export default function OnboardingPage({ onComplete }: OnboardingPageProps) {
    const [step, setStep] = useState(0);
    const [native, setNative] = useState('English');
    const [learning, setLearning] = useState('Spanish');

    const chooseLearning = (language: string) => {
        setLearning(language);
        if (language === native) setNative(language === 'English' ? 'Spanish' : 'English');
    };

    const finish = () => {
        localStorage.setItem('glossos_onboarded', 'true');
        localStorage.setItem('glossos_native_lang', native);
        localStorage.setItem('glossos_learning_lang', learning);
        onComplete(native, learning);
    };

    return (
        <div className="onboard">
            <div className="onboard-top">
                {step === 0
                    ? <div className="brand"><Mark />Glossos</div>
                    : <button className="btn" onClick={() => setStep(step - 1)}><ArrowLeftIcon />Back</button>}
                <div className="steps" role="img" aria-label={`Step ${step + 1} of 3`}>{[0, 1, 2].map(i => <i key={i} data-on={i <= step} />)}</div>
            </div>

            <main className="onboard-main rise" key={step}>
                {step === 0 && <><h1>What do you want to speak?</h1><LanguageGrid value={learning} onChange={chooseLearning} /></>}
                {step === 1 && <><h1>And what do you speak already?</h1><LanguageGrid value={native} exclude={learning} onChange={setNative} /></>}
                {step === 2 && (
                    <div className="ready">
                        <div className="ready-art"><Suspense fallback={null}><VoiceMark /></Suspense></div>
                        <div>
                            <h1>You’re ready to talk.</h1>
                            <ul>
                                <li><b>Pick a place</b><span className="mute">A café, a market, an airport. Your tutor plays the scene with you.</span></li>
                                <li><b>Speak {learning}</b><span className="mute">Mistakes are fine. Your tutor corrects you as you go.</span></li>
                                <li><b>Tap “I’m stuck” any time</b><span className="mute">You’ll get an explanation in {native} and something to say next.</span></li>
                            </ul>
                        </div>
                    </div>
                )}
                <div className="onboard-foot">
                    <button className="btn btn-gold btn-lg" onClick={step < 2 ? () => setStep(step + 1) : finish}>
                        {step < 2 ? 'Continue' : 'Choose a place'}
                    </button>
                </div>
            </main>
        </div>
    );
}
