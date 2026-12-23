import React, { Suspense, lazy } from 'react';
import { localeFor } from '../services/languages';
import { ChevronDownIcon, Mark, MicrophoneIcon } from './icons/Icons';
import { LANGUAGES, LEVELS, VOICES, languageMeta, useLearningSettings } from './shell/LearningSettings';
import { PLACES, type Place } from './shell/places';

const VoiceMark = lazy(() => import('./VoiceMark'));

/** Longer greetings (and wide scripts) step down so they always fit one line. */
export const helloSize = (word: string) => {
    const width = [...word].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 1.9 : 1), 0);
    return width <= 5 ? 's' : width <= 7 ? 'm' : 'l';
};

type Option = { value: string; label: string };

const Pick: React.FC<{ label: string; value: string; options: Option[]; onChange: (v: string) => void }> = ({ label, value, options, onChange }) => (
    <span className="pick">
        {options.find(o => o.value === value)?.label ?? value}<ChevronDownIcon />
        <select aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
            {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
    </span>
);

const LANGUAGE_OPTIONS = LANGUAGES.map(l => ({ value: l.name, label: l.beta ? `${l.name} (beta)` : l.name }));
const article = (word: string) => (/^[aeiou]/i.test(word) ? 'an' : 'a') + ` ${word.toLowerCase()}`;
const LEVEL_OPTIONS = LEVELS.map(l => ({ value: l.id, label: article(l.label) }));
const VOICE_OPTIONS = VOICES.map(v => ({ value: v.id, label: article(v.label) }));

interface TalkHomeProps {
    place: Place;
    onPlace: (p: Place) => void;
    /** What the tutor does during a conversation, from the enabled skills. */
    perks: string[];
    error: string | null;
    onStart: () => void;
    /** Starts the free voice mode; missing when this browser cannot listen and speak by itself. */
    onStartFree?: () => void;
    onSettings: () => void;
}

/** Talk, before a conversation: your settings as one sentence, and a place to talk in. */
export const TalkHome: React.FC<TalkHomeProps> = ({ place, onPlace, perks, error, onStart, onStartFree, onSettings }) => {
    const s = useLearningSettings();
    const language = languageMeta(s.learnLanguage);
    const beta = [language, languageMeta(s.nativeLanguage)].find(l => l.beta);

    // The two languages always differ: picking the other one swaps them.
    const pickLearn = (v: string) => { if (v === s.nativeLanguage) s.setNativeLanguage(s.learnLanguage); s.setLearnLanguage(v); };
    const pickNative = (v: string) => { if (v === s.learnLanguage) s.setLearnLanguage(s.nativeLanguage); s.setNativeLanguage(v); };

    return (
        <div className="home">
            <div className="home-say">
                <h1 key={language.name} className="hello rise" data-size={helloSize(language.greeting)} lang={localeFor(language.name)}>{language.greeting}</h1>
                <p className="sentence">
                    Practice <Pick label="Language to practice" value={s.learnLanguage} options={LANGUAGE_OPTIONS} onChange={pickLearn} /> at{' '}
                    <Pick label="Level" value={s.level} options={LEVEL_OPTIONS} onChange={s.setLevel} /> pace, with{' '}
                    <Pick label="Tutor’s voice" value={s.voice} options={VOICE_OPTIONS} onChange={s.setVoice} /> tutor’s voice and{' '}
                    <Pick label="Language for explanations" value={s.nativeLanguage} options={LANGUAGE_OPTIONS} onChange={pickNative} /> for explanations.
                </p>
                {beta && (
                    <p className="home-extra mute small">
                        <b className="text-white">{beta.name} is in beta.</b> The tutor can make mistakes in it and may not understand it well when spoken. Check new phrases with a native speaker.
                    </p>
                )}
                {error && <div className="notice" role="alert">{error}</div>}
                <div className="go">
                    <button type="button" className="btn btn-gold btn-lg" onClick={onStart}><MicrophoneIcon />Start talking</button>
                    {onStartFree && <button type="button" className="btn btn-lg" onClick={onStartFree}>Try free voice</button>}
                </div>
                {onStartFree && <p className="home-extra mute small">Free voice uses no voice minutes. It sounds more robotic, and you take turns. Your browser may send what you say to its own speech service.</p>}
                <p className="home-extra mute small">
                    {perks.length > 0 && <>{perks.join(', ')}. </>}
                    <button type="button" className="link text-white" onClick={onSettings}>Change what your tutor does</button>
                </p>
            </div>

            <div className="home-place">
                <div className="scene">
                    {place.image
                        ? <img key={place.id} src={place.image} alt={place.alt} />
                        : <Suspense fallback={null}><VoiceMark /></Suspense>}
                    <div className="scene-note"><b>You’re {place.where}</b><span className="mute">{place.idea}</span></div>
                </div>
                <div className="places" role="group" aria-label="Choose a place">
                    {PLACES.map(p => (
                        <button key={p.id} type="button" className="place" aria-pressed={p.id === place.id} onClick={() => onPlace(p)}>
                            <i>{p.image ? <img src={p.image} alt="" /> : <Mark />}</i>
                            {p.label}
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};
