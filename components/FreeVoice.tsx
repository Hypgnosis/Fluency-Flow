import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TranscriptionEntry } from '../types';
import { FreeVoiceSession, freeVoicePrompt, type FreeVoiceState } from '../services/freeVoice';
import { localeFor } from '../services/languages';
import { hasVoiceFor } from '../services/speech';
import { engineReady } from '../services/textEngine';
import { useLearningSettings } from './shell/LearningSettings';
import { useShell } from './shell/shellContext';
import type { Place } from './shell/places';
import { SessionView } from './SessionView';

const STATUS: Record<FreeVoiceState, [string, string]> = {
    thinking: ['Thinking', 'One moment'],
    speaking: ['Tutor speaking', 'Wait for them to finish'],
    listening: ['Listening', 'Pause when you’re done'],
    ended: ['Conversation ended', 'Read it back, or go again'],
};

/** Talk without Gemini's live voice: browser speech plus a text model. */
export const FreeVoice: React.FC<{ place: Place; onLeave: () => void }> = ({ place, onLeave }) => {
    const { learnLanguage, nativeLanguage, level } = useLearningSettings();
    const shell = useShell();
    const [state, setState] = useState<FreeVoiceState>('thinking');
    const [log, setLog] = useState<TranscriptionEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [startedAt, setStartedAt] = useState(Date.now());
    const session = useRef<FreeVoiceSession | null>(null);

    const start = useCallback(() => {
        session.current?.stop();
        const learnLocale = localeFor(learnLanguage);
        setLog([]);
        setStartedAt(Date.now());
        setError(hasVoiceFor(learnLocale) ? null : `This browser has no ${learnLanguage} voice, so the tutor may sound wrong or stay silent. Edge and Chrome have the most voices.`);
        const next: FreeVoiceSession = new FreeVoiceSession({
            engine: engineReady('device') ? 'device' : 'cloud',
            system: freeVoicePrompt({ nativeLanguage, learnLanguage, level }, place.prompt),
            learnLocale,
            nativeLocale: localeFor(nativeLanguage),
            onState: s => { if (session.current === next) setState(s); },
            onError: m => { if (session.current === next) setError(m); },
            onTurn: (id, role, text, isFinal) => {
                if (session.current !== next) return;
                const entry: TranscriptionEntry = { id, speaker: role === 'model' ? 'Tutor' : 'You', text, isFinal };
                setLog(prev => (prev.some(e => e.id === id) ? prev.map(e => (e.id === id ? entry : e)) : [...prev, entry]));
            },
        });
        session.current = next;
        void next.start();
    }, [learnLanguage, nativeLanguage, level, place]);

    useEffect(() => {
        start();
        return () => { session.current?.stop(); session.current = null; };
    }, [start]);

    const { setVoiceActive } = shell;
    useEffect(() => {
        setVoiceActive(state !== 'ended');
        return () => setVoiceActive(false);
    }, [state, setVoiceActive]);

    return (
        <SessionView
            status={state === 'ended' ? 'ended' : 'live'}
            statusText={STATUS[state]}
            startedAt={startedAt}
            volume={0}
            tutorSpeaking={state === 'speaking'}
            log={log}
            learning={learnLanguage}
            place={place}
            error={error}
            canAskForHelp={state === 'listening'}
            onHelp={() => void session.current?.help()}
            onStop={() => session.current?.stop()}
            onRestart={start}
            onLeave={onLeave}
            onReplay={() => { }}
        />
    );
};
