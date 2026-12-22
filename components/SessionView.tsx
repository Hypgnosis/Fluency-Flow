import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { TranscriptionEntry } from '../types';
import { localeFor } from '../services/languages';
import { languageMeta } from './shell/LearningSettings';
import type { Place } from './shell/places';
import { SkillAttachmentView } from './skills/SkillAttachmentView';
import { SceneImage, SceneImageSkeleton } from './SceneImage';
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
    onReplay: (url: string) => void;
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

/** Spoken transcripts sometimes carry markdown emphasis (*fui*); show plain text. */
const plainSpeech = (text: string) => text.replace(/\*{1,2}([^*]+)\*{1,2}/g, '$1');

interface TurnProps { entry: TranscriptionEntry; learning: string; tag: string; ended: boolean; onReplay: (url: string) => void }

/** Memoized so the live microphone level does not re-render every message. */
const Turn = React.memo<TurnProps>(({ entry, learning, tag, ended, onReplay }) => {
    const live = entry.isFinal || ended ? '' : 'caret';

    if (entry.attachment) return <div className="turn"><SkillAttachmentView attachment={entry.attachment} learnLanguage={learning} /></div>;
    if (entry.isNote) return <p className="turn turn-note">{entry.text}</p>;

    if (entry.speaker === 'Tutor') {
        return (
            <div className="turn turn-tutor">
                <p className={`speech ${live}`} lang={tag}>{plainSpeech(entry.text)}</p>
                {entry.isGeneratingImage && <SceneImageSkeleton />}
                {entry.sceneImageUrl && !entry.isGeneratingImage && <SceneImage imageDataUrl={entry.sceneImageUrl} description={entry.text} />}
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
                            <button className="replay" onClick={() => onReplay(entry.audioUrl!)}><PlayIcon />Hear yourself</button>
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
});
Turn.displayName = 'Turn';

export const SessionView: React.FC<SessionViewProps> = (p) => {
    const logRef = useRef<HTMLDivElement>(null);
    const language = languageMeta(p.learning);
    const tag = localeFor(p.learning);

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
                                <p className="hello" data-size={helloSize(language.greeting)} lang={tag}>{language.greeting}</p>
                            </div>
                        )}
                        {p.log.map(entry => <Turn key={entry.id} entry={entry} learning={p.learning} tag={tag} ended={p.status === 'ended'} onReplay={p.onReplay} />)}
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
