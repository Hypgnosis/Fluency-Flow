import React, { useCallback, useEffect, useState } from 'react';
import { useAuth } from './AuthModal';
import { listMistakes, listSessions, setMistakeLearned, type SavedMistake, type SavedSession } from '../services/sessionManager';
import { listSavedWords, updateSrs } from '../services/vocabStore';
import { localeFor } from '../services/languages';
import { stopSpeaking } from '../services/speech';
import type { SavedWord } from '../types/lens';
import { SpeakerButton } from './lens/VocabCardView';
import { StudyDeck } from './lens/StudyDeck';
import { MistakePractice } from './progress/MistakePractice';
import { SessionReview } from './progress/SessionReview';
import { useLearningSettings } from './shell/LearningSettings';
import { Icon, type IconName } from './ui/Icon';
import { Button, Segmented, Sheet } from './ui/primitives';

export const userInitial = (user: { isAnonymous?: boolean; displayName?: string | null; email?: string | null } | null) =>
    !user || user.isAnonymous ? 'G' : (user.displayName?.[0] || user.email?.[0] || 'U').toUpperCase();

export const userFirstName = (user: { isAnonymous?: boolean; displayName?: string | null; email?: string | null } | null) =>
    !user || user.isAnonymous ? 'Guest' : (user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'You');

export const Avatar: React.FC<{ size?: number }> = ({ size = 36 }) => {
    const { user } = useAuth();
    return (
        <span
            className="relative inline-flex shrink-0 items-center justify-center rounded-full bg-white font-semibold text-ground"
            style={{ width: size, height: size, fontSize: size * 0.4 }}
            aria-hidden="true"
        >
            {userInitial(user)}
        </span>
    );
};

type View =
    | { name: 'home' } | { name: 'sessions' } | { name: 'mistakes' } | { name: 'words' } | { name: 'study' }
    | { name: 'session'; session: SavedSession }
    | { name: 'practice'; mistakes: SavedMistake[]; back: View };

interface Progress { sessions: SavedSession[]; mistakes: SavedMistake[]; words: SavedWord[] }

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;
const row = 'flex w-full items-center gap-3 rounded-2xl bg-raised p-4 text-left';
const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => <p className="py-10 text-center text-slate-400">{children}</p>;

/** Your account and progress: look back at your conversations, correct your mistakes and study your words. */
export const ProfileSheet: React.FC<{ open: boolean; onClose: () => void }> = ({ open, onClose }) => {
    const { user, logout } = useAuth();
    const { learnLanguage } = useLearningSettings();
    const [data, setData] = useState<Progress | null>(null);
    const [failed, setFailed] = useState(false);
    const [saveError, setSaveError] = useState(false);
    const [view, setView] = useState<View>({ name: 'home' });
    const [tab, setTab] = useState<'practice' | 'learned'>('practice');

    const load = useCallback(async () => {
        if (!user) return;
        setFailed(false);
        try {
            const [sessions, mistakes, words] = await Promise.all([listSessions(user.uid), listMistakes(user.uid), listSavedWords()]);
            setData({ sessions, mistakes, words });
        } catch (err) {
            console.error('[GLOSSOS] Progress not loaded:', err);
            setFailed(true);
        }
    }, [user]);

    useEffect(() => {
        if (!open) return;
        setView({ name: 'home' });
        setSaveError(false);
        void load();
        return () => stopSpeaking();
    }, [open, load]);

    const handleLogout = async () => {
        try {
            await logout();
        } catch (error) {
            console.error('[GLOSSOS] Logout error:', error);
        } finally {
            onClose();
        }
    };

    const setLearned = async (mistake: SavedMistake, learned: boolean): Promise<boolean> => {
        if (!user) return false;
        setSaveError(false);
        try {
            await setMistakeLearned(user.uid, mistake.id, learned);
            setData(d => d && { ...d, mistakes: d.mistakes.map(m => (m.id === mistake.id ? { ...m, learned } : m)) });
            return true;
        } catch (err) {
            console.error('[GLOSSOS] Mistake not updated:', err);
            setSaveError(true);
            return false;
        }
    };

    const toPractice = data?.mistakes.filter(m => !m.learned) ?? [];
    const learned = data?.mistakes.filter(m => m.learned) ?? [];
    const shown = tab === 'practice' ? toPractice : learned;

    const cards: { icon: IconName; label: string; value: number; to: View; gold?: boolean }[] = data ? [
        { icon: 'chat', label: 'Conversations', value: data.sessions.length, to: { name: 'sessions' } },
        { icon: 'mic', label: 'Minutes speaking', value: Math.round(data.sessions.reduce((sum, s) => sum + s.duration, 0) / 60), to: { name: 'sessions' } },
        { icon: 'flame', label: 'Mistakes to practice', value: toPractice.length, to: { name: 'mistakes' }, gold: toPractice.length > 0 },
        { icon: 'book', label: 'Words saved', value: data.words.length, to: { name: 'words' } },
    ] : [];

    const titles: Record<View['name'], string> = {
        home: 'Your progress', sessions: 'Your conversations', session: view.name === 'session' ? day(view.session.at) : '',
        mistakes: 'Your mistakes', practice: 'Practice', words: 'Your words', study: 'Study',
    };
    const back: View = view.name === 'session' ? { name: 'sessions' } : view.name === 'practice' ? view.back : view.name === 'study' ? { name: 'words' } : { name: 'home' };

    return (
        <Sheet
            open={open}
            onClose={onClose}
            title={titles[view.name]}
            subtitle={view.name === 'session' ? `${view.session.language}, ${minutes(view.session.duration)}` : undefined}
            footer={view.name === 'home' ? <Button variant="ghost" icon="logout" className="w-full text-rose-300 hover:text-rose-200 hover:bg-rose-500/10" onClick={handleLogout}>Sign out</Button> : undefined}
        >
            {view.name !== 'home' && (
                <Button variant="ghost" size="sm" className="-ml-3 mb-4" onClick={() => { stopSpeaking(); setView(back); }}>
                    <Icon name="chevronRight" size={14} className="rotate-180" />Back
                </Button>
            )}
            {saveError && <p role="alert" className="mb-4 text-sm text-bad">That could not be saved. Check your connection and try again.</p>}

            {view.name === 'home' && (
                <>
                    <div className="mb-7 flex items-center gap-4 rounded-2xl bg-raised p-4">
                        <Avatar size={52} />
                        <div className="min-w-0">
                            <p className="truncate text-lg font-bold text-white">{user?.isAnonymous ? 'Guest' : (user?.displayName || user?.email || 'You')}</p>
                            <p className="truncate text-sm text-slate-400">{user?.isAnonymous ? 'Guest account on this device' : user?.email}</p>
                        </div>
                    </div>
                    {data ? (
                        <div className="grid grid-cols-2 gap-3">
                            {cards.map(c => (
                                <button
                                    key={c.label}
                                    type="button"
                                    onClick={() => setView(c.to)}
                                    className={`rounded-3xl p-5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${c.gold ? 'bg-gold-500 text-on-gold hover:bg-gold-600' : 'bg-raised text-white hover:bg-white/[0.12]'}`}
                                >
                                    <span className="flex justify-between"><Icon name={c.icon} size={18} /><Icon name="chevronRight" size={16} /></span>
                                    <span className="mt-3 block text-[28px] font-bold leading-none tabular-nums">{c.value}</span>
                                    <span className="mt-1.5 block text-sm">{c.label}</span>
                                </button>
                            ))}
                        </div>
                    ) : failed ? (
                        <div className="py-8 text-center">
                            <p className="text-slate-400">Your progress could not be loaded.</p>
                            <Button className="mt-4" onClick={() => void load()}>Try again</Button>
                        </div>
                    ) : (
                        <div className="grid grid-cols-2 gap-3" aria-label="Loading">
                            {[0, 1, 2, 3].map(i => <div key={i} className="h-[118px] animate-pulse rounded-3xl bg-raised" />)}
                        </div>
                    )}
                    {user?.isAnonymous && (
                        <p className="mt-6 text-sm leading-relaxed text-slate-400">
                            Guest progress is tied to this browser and is lost when you sign out. Create an account to keep it.
                        </p>
                    )}
                </>
            )}

            {view.name === 'sessions' && (data?.sessions.length ? (
                <div className="grid gap-2">
                    {data.sessions.map(s => (
                        <button key={s.id} type="button" className={`${row} transition-colors hover:bg-white/[0.12]`} onClick={() => setView({ name: 'session', session: s })}>
                            <span className="min-w-0 flex-1">
                                <span className="block font-semibold text-white">{day(s.at)}</span>
                                <span className="block text-sm text-slate-400">{s.language}, {minutes(s.duration)}</span>
                                <span className="speech mt-1 block truncate text-slate-300">{s.entries.find(e => e.speaker === 'You' && !e.isNote)?.text}</span>
                            </span>
                            <Icon name="chevronRight" size={16} className="shrink-0 text-slate-400" />
                        </button>
                    ))}
                </div>
            ) : <Empty>Your conversations will appear here after you talk with your tutor.</Empty>)}

            {view.name === 'session' && data && (
                <SessionReview session={view.session} mistakes={data.mistakes} onPractice={mistakes => setView({ name: 'practice', mistakes, back: view })} />
            )}

            {view.name === 'mistakes' && (
                <>
                    <Segmented<'practice' | 'learned'>
                        id="mistakes" value={tab} onChange={setTab}
                        options={[{ value: 'practice', label: `To practice (${toPractice.length})` }, { value: 'learned', label: `Learned (${learned.length})` }]}
                    />
                    {tab === 'practice' && toPractice.length > 0 && (
                        <Button variant="primary" className="mt-4 w-full" onClick={() => setView({ name: 'practice', mistakes: toPractice.slice(0, 10), back: { name: 'mistakes' } })}>
                            Practice {Math.min(10, toPractice.length)} now
                        </Button>
                    )}
                    <ul className="mt-4 grid gap-2">
                        {shown.map(m => (
                            <li key={m.id} className="rounded-2xl bg-raised p-4">
                                <p className="speech text-slate-400 line-through" lang={localeFor(m.language)}>{m.incorrect}</p>
                                <div className="mt-1 flex items-center gap-2">
                                    <p className="speech text-lg text-white" lang={localeFor(m.language)}>{m.correct}</p>
                                    <SpeakerButton text={m.correct} locale={localeFor(m.language)} label={`Hear ${m.correct}`} small />
                                </div>
                                {m.explanation && <p className="mt-1 text-sm text-slate-400">{m.explanation}</p>}
                                <div className="mt-2 flex items-center justify-between gap-3">
                                    <span className="text-sm text-slate-400">{m.language}{m.times > 1 && `, ${m.times} times`}</span>
                                    <Button size="sm" onClick={() => void setLearned(m, !m.learned)}>{m.learned ? 'Practice again' : 'I know this'}</Button>
                                </div>
                            </li>
                        ))}
                    </ul>
                    {shown.length === 0 && <Empty>{tab === 'practice' ? 'Nothing to practice. When your tutor corrects you, it appears here.' : 'Mistakes you have mastered will appear here.'}</Empty>}
                </>
            )}

            {view.name === 'practice' && (
                <MistakePractice mistakes={view.mistakes} onLearned={m => setLearned(m, true)} onDone={() => setView(view.back)} />
            )}

            {view.name === 'words' && (data?.words.length ? (
                <>
                    <Button variant="primary" className="mb-4 w-full" onClick={() => setView({ name: 'study' })}>Study with flash cards</Button>
                    <ul className="grid gap-2">
                        {data.words.map(w => (
                            <li key={w.id} className={row}>
                                <span className="min-w-0 flex-1">
                                    <span className="speech block text-lg text-white" lang={localeFor(w.learnLanguage)}>{w.word}</span>
                                    <span className="block text-sm text-slate-400">{w.meaning}</span>
                                </span>
                                <SpeakerButton text={w.word} locale={localeFor(w.learnLanguage)} label={`Hear ${w.word}`} />
                            </li>
                        ))}
                    </ul>
                </>
            ) : <Empty>Words you save in Talk, Lens and Scribe will appear here.</Empty>)}

            {view.name === 'study' && data && (
                <StudyDeck
                    words={data.words}
                    defaultLanguage={learnLanguage}
                    onReviewed={(word, srs) => {
                        setData(d => d && { ...d, words: d.words.map(w => (w.id === word.id ? { ...w, srs } : w)) });
                        updateSrs(word.id, srs).catch(() => setSaveError(true));
                    }}
                />
            )}
        </Sheet>
    );
};
