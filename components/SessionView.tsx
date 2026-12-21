import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { TranscriptionEntry } from '../types';
import { getLanguage } from '../data/languages';
import { Place } from '../data/places';
import { ArrowLeftIcon, HelpIcon, MicrophoneIcon, PlayIcon, StopIcon } from './icons/Icons';
import PronunciationScore from './PronunciationScoreCircle';
import { PronunciationAnalysisCard } from './PhoneticFeedback';
import { AudioComparisonPlayer } from './AudioComparisonPlayer';
import { helloSize } from './TalkHome';

const VoiceMark = lazy(() => import('./VoiceMark'));

export type SessionStatus = 'connecting' | 'live' | 'ended';

interface SessionViewProps {
    status: SessionStatus;
    startedAt: number;
    volume: number;
    tutorSpeaking: boolean;
    log: TranscriptionEntry[];
    learning: string;
    place: Place;
    error: string | null;
    canAskForHelp: boolean;
    onHelp: () => void;
    onStop: () => void;
    onRestart: () => void;
    onLeave: () => void;
}

const Clock: React.FC<{ since: number }> = ({ since }) => {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);
    const s = Math.max(0, Math.floor((now - since) / 1000));
    return <span className="clock" aria-label="Time in conversation">{Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}</span>;
};

const Turn: React.FC<{ entry: TranscriptionEntry; tag: string; ended: boolean }> = ({ entry, tag, ended }) => {
    const live = entry.isFinal || ended ? '' : 'caret';

    if (entry.isNote) return <p className="turn turn-note">{entry.text}</p>;

    if (entry.speaker === 'Tutor') {
        return (
            <div className="turn turn-tutor">
                <p className={`speech ${live}`} lang={tag}>{entry.text}</p>
                {entry.isGeneratingImage && <div className="turn-scene turn-scene-wait" />}
                {entry.sceneImageUrl && !entry.isGeneratingImage && <img className="turn-scene" src={entry.sceneImageUrl} alt="Illustration of the scene" />}
            </div>
        );
    }

    return (
        <>
            <div className="turn turn-you">
                <p className={`speech ${live}`} lang={tag}>{entry.text}</p>
                {entry.isFinal && (entry.pronunciationScore !== undefined || entry.audioUrl) && (
                    <div className="turn-tools">
                        {typeof entry.pronunciationScore === 'number' && <PronunciationScore score={entry.pronunciationScore} />}
                        {entry.audioUrl && (
                            <button className="replay" onClick={() => new Audio(entry.audioUrl).play()}><PlayIcon />Hear yourself</button>
                        )}
                    </div>
                )}
            </div>
            {entry.phoneticAnalysis && entry.isFinal && (
                <div className="turn grid gap-3">
                    <PronunciationAnalysisCard analysis={entry.phoneticAnalysis} />
                    {entry.audioUrl && <AudioComparisonPlayer userAudioUrl={entry.audioUrl} word={entry.text.split(' ')[0]} />}
                </div>
            )}
        </>
    );
};

export const SessionView: React.FC<SessionViewProps> = (p) => {
    const logRef = useRef<HTMLDivElement>(null);
    const language = getLanguage(p.learning);

    useEffect(() => {
        const el = logRef.current;
        el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }, [p.log]);

    const [title, detail] =
        p.status === 'connecting' ? ['Connecting', 'Allow the microphone if asked']
            : p.status === 'ended' ? ['Conversation ended', 'Read it back, or go again']
                : p.tutorSpeaking ? ['Tutor speaking', 'Talk over them any time']
                    : ['Listening', `Say it in ${p.learning}`];

    return (
        <div className="session">
            <aside className="stage">
                {p.place.image && <img className="stage-pic" src={p.place.image} alt={p.place.alt} />}
                <div className="stage-mark">
                    <Suspense fallback={null}>
                        <VoiceMark volume={p.status === 'live' ? p.volume : 0} speaking={p.status === 'live' && p.tutorSpeaking} />
                    </Suspense>
                </div>
                <div className="stage-text" role="status"><b>{title}</b><span>{detail}</span></div>
            </aside>

            <section className="talk" aria-label="Conversation">
                <div className="log" ref={logRef}>
                    <div className="log-in">
                        {p.log.length === 0 && p.status !== 'ended' && (
                            <div className="first rise">
                                <p className="mute">{p.status === 'live' ? 'Say hello to begin' : 'Your first word'}</p>
                                <p className="hello" data-size={helloSize(language.hello)} lang={language.tag}>{language.hello}</p>
                            </div>
                        )}
                        {p.log.map(entry => <Turn key={entry.id} entry={entry} tag={language.tag} ended={p.status === 'ended'} />)}
                    </div>
                </div>

                {p.error && <div className="notice mb-3" role="alert">{p.error}</div>}

                <div className="dock">
                    {p.status === 'ended' ? (
                        <>
                            <button className="btn btn-gold" onClick={p.onRestart}><MicrophoneIcon />Go again</button>
                            <button className="btn" onClick={p.onLeave}><ArrowLeftIcon />Change place</button>
                        </>
                    ) : (
                        <>
                            <button className="btn btn-ink" onClick={p.onStop} disabled={p.status === 'connecting'}>
                                {p.status === 'connecting' ? <span className="spinner" /> : <StopIcon />}
                                {p.status === 'connecting' ? 'Connecting' : 'End'}
                            </button>
                            {p.status === 'live' && p.canAskForHelp && (
                                <button className="btn" onClick={p.onHelp}><HelpIcon />I’m stuck</button>
                            )}
                            {p.status === 'live' && <Clock since={p.startedAt} />}
                        </>
                    )}
                </div>
            </section>
        </div>
    );
};
