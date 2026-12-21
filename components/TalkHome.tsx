import React, { Suspense, lazy } from 'react';
import { LANGUAGES, LEVELS, VOICES, getLanguage } from '../data/languages';
import { PLACES, Place } from '../data/places';
import { ChevronDownIcon, CloseIcon, Mark, MicrophoneIcon } from './icons/Icons';

const VoiceMark = lazy(() => import('./VoiceMark'));

/** Longer greetings (and wide scripts) step down so they always fit one line. */
export const helloSize = (word: string) => {
    const width = [...word].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 1.9 : 1), 0);
    return width <= 5 ? 's' : width <= 7 ? 'm' : 'l';
};

const Pick: React.FC<{
    label: string;
    value: string;
    options: { value: string; label: string }[];
    onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
    <span className="pick">
        {options.find(o => o.value === value)?.label ?? value}<ChevronDownIcon />
        <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    </span>
);

const plain = (values: string[]) => values.map(v => ({ value: v, label: v }));

interface TalkHomeProps {
    learning: string; onLearning: (v: string) => void;
    native: string; onNative: (v: string) => void;
    level: string; onLevel: (v: string) => void;
    voice: string; onVoice: (v: string) => void;
    place: Place; onPlace: (p: Place) => void;
    practiceWord: string | null; onClearPractice: () => void;
    error: string | null;
    onStart: () => void;
}

export const TalkHome: React.FC<TalkHomeProps> = (p) => {
    const language = getLanguage(p.learning);
    const names = plain(LANGUAGES.map(l => l.name));

    return (
        <div className="home">
            <div className="home-say">
                <h1 key={language.name} className="hello rise" data-size={helloSize(language.hello)} lang={language.tag}>{language.hello}</h1>
                <p className="sentence">
                    Practice <Pick label="Language to practice" value={p.learning} options={names} onChange={p.onLearning} /> at{' '}
                    <Pick label="Level" value={p.level} options={LEVELS} onChange={p.onLevel} /> pace, with{' '}
                    <Pick label="Tutor’s voice" value={p.voice} options={plain(VOICES)} onChange={p.onVoice} /> as your tutor and{' '}
                    <Pick label="Language for explanations" value={p.native} options={names} onChange={p.onNative} /> for explanations.
                </p>
                {p.practiceWord && (
                    <div className="chip">
                        <span>Working on <b className="speech" lang={language.tag}>{p.practiceWord}</b></span>
                        <button className="btn-icon" onClick={p.onClearPractice} aria-label="Stop working on this word"><CloseIcon /></button>
                    </div>
                )}
                {p.error && <div className="notice" role="alert">{p.error}</div>}
                <div className="go">
                    <button className="btn btn-gold btn-lg" onClick={p.onStart}><MicrophoneIcon />Start talking</button>
                    <span className="mute small">Uses your microphone</span>
                </div>
            </div>

            <div className="home-place">
                <div className="scene">
                    {p.place.image
                        ? <img key={p.place.id} src={p.place.image} alt={p.place.alt} />
                        : <Suspense fallback={null}><VoiceMark /></Suspense>}
                    <div className="scene-note"><b>You’re {p.place.where}</b><span className="mute">{p.place.idea}</span></div>
                </div>
                <div className="places" role="group" aria-label="Choose a place">
                    {PLACES.map(place => (
                        <button key={place.id} className="place" aria-pressed={place.id === p.place.id} onClick={() => p.onPlace(place)}>
                            <i>{place.image ? <img src={place.image} alt="" /> : <Mark />}</i>
                            {place.label}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};
