import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Icon } from '../ui/Icon';
import { LogoMark, Wordmark } from '../ui/Logo';
import { IconButton, LangBadge, Spinner } from '../ui/primitives';
import { Avatar, ProfileSheet } from '../UserProfile';
import { confirmedAdultHere, useAuth } from '../AuthModal';
import { LEVELS, languageMeta, useLearningSettings } from './LearningSettings';
import { SettingsSheet } from './SettingsSheet';
import { NAV, PRIMARY_NAV, isAppMode, navItem, type AppMode } from './nav';
import Conversation from '../Conversation';
import { ShellCtx, type ShellApi } from './shellContext';
import { naturalVoice } from '../../services/naturalVoice';
import { MinutesChip, PlansSheet } from '../billing/PlansSheet';
import { AgeGate } from '../billing/AgeGate';
import {
    cachedBillingStatus, confirmAdult, onAgeCheck, onBillingStatus, onPaywall, refreshBillingStatus,
    type BillingStatus, type PaywallRequest,
} from '../../services/billing';
import { PLANS } from '../../services/billing/plans';

export { useShell } from './shellContext';

const LensTeacher = lazy(() => import('../lens/LensTeacher'));
const ChatTutor = lazy(() => import('../chat/ChatTutor').then(m => ({ default: m.ChatTutor })));
const WritingLab = lazy(() => import('../lab/WritingLab').then(m => ({ default: m.WritingLab })));
const OfflinePanel = lazy(() => import('../offline/OfflinePanel'));
const AudioScribe = lazy(() => import('../scribe/AudioScribe'));
const ConversationAssist = lazy(() => import('../assist/ConversationAssist'));

const initialMode = (): AppMode => {
    // Dev-only: ?ui-preview&mode=lens opens a page directly for screen reviews.
    const requested = process.env.GLOSSOS_DEV_PREVIEW ? new URLSearchParams(window.location.search).get('mode') : null;
    return isAppMode(requested) ? requested : 'voice';
};

/** Language pair + level, the one control every page shares. Opens the settings sheet. */
const LanguageChip: React.FC<{ onClick: () => void; compact?: boolean }> = ({ onClick, compact }) => {
    const { learnLanguage, nativeLanguage, level } = useLearningSettings();
    const learn = languageMeta(learnLanguage);
    const native = languageMeta(nativeLanguage);
    const levelLabel = LEVELS.find(l => l.id === level)?.label ?? level;
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={`Learning ${learn.name} from ${native.name}, ${levelLabel}. Change settings`}
            className="flex h-11 items-center gap-2 rounded-full bg-raised pl-2 pr-3 text-[15px] transition-colors hover:bg-white/[0.12]"
        >
            <LangBadge code={learn.code} tone="gold" />
            {!compact && (
                <span className="whitespace-nowrap">
                    <b className="font-semibold">{learn.native}</b>{learn.beta && ' (beta)'}<span className="mute">, {levelLabel.toLowerCase()}</span>
                </span>
            )}
            <Icon name="chevronDown" size={14} className="mute" />
        </button>
    );
};

const PageFallback = () => (
    <div className="flex h-full items-center justify-center text-white"><Spinner size={28} /></div>
);

/** The signed-in app: tabs across the top on desktop, a tab bar on phones, one page at a time. */
export const AppShell: React.FC = () => {
    const { user, logout } = useAuth();
    const settings = useLearningSettings();
    const [mode, setMode] = useState<AppMode>(initialMode);
    const [voiceActive, setVoiceActive] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [profileOpen, setProfileOpen] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);
    const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

    const flash = useCallback((text: string, ms = 2800) => {
        setNotice(text);
        if (noticeTimer.current) clearTimeout(noticeTimer.current);
        noticeTimer.current = setTimeout(() => setNotice(null), ms);
    }, []);
    useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

    const navigate = useCallback((next: AppMode) => {
        if (voiceActive && next !== 'voice') {
            flash('End your conversation first, then switch.');
            return;
        }
        setMode(next);
    }, [voiceActive, flash]);

    const api = useMemo<ShellApi>(() => ({ navigate, openSettings: () => setSettingsOpen(true), setVoiceActive }), [navigate]);

    // ── Plans and AI minutes ──
    const [billing, setBilling] = useState<BillingStatus | null>(cachedBillingStatus);
    const [plansOpen, setPlansOpen] = useState(false);
    const [paywall, setPaywall] = useState<PaywallRequest | null>(null);
    useEffect(() => {
        const offStatus = onBillingStatus(setBilling);
        const offPaywall = onPaywall(req => { setPaywall(req); setPlansOpen(true); });
        const onFocus = () => { if (document.visibilityState === 'visible') void refreshBillingStatus(); };
        document.addEventListener('visibilitychange', onFocus);
        void refreshBillingStatus();
        return () => { offStatus(); offPaywall(); document.removeEventListener('visibilitychange', onFocus); };
    }, []);
    // Back from Stripe Checkout: the webhook can take a few seconds, so check a few times.
    useEffect(() => {
        const params = new URLSearchParams(window.location.search);
        const result = params.get('checkout');
        if (!result) return;
        params.delete('checkout');
        const query = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
        if (result !== 'success' && result !== 'pass') return;
        // Paying once with OXXO: the plan starts when the store payment is confirmed, not now.
        flash(result === 'pass'
            ? 'Thank you! Paid by card? Your plan starts in a moment. Paying at OXXO? It starts once OXXO confirms your payment, usually within a day.'
            : 'Payment received. Setting up your plan…', result === 'pass' ? 9000 : 2800);
        let tries = 0;
        let timer: ReturnType<typeof setTimeout>;
        const check = async () => {
            const s = await refreshBillingStatus();
            if (s && s.plan !== 'free') { flash(`Welcome to ${PLANS[s.plan].name}! Your minutes are ready.`, 4000); return; }
            if (s?.upcoming) { flash(`Done. Your ${PLANS[s.upcoming.plan].name} subscription starts when your current plan ends.`, 5000); return; }
            if (++tries < 8) timer = setTimeout(check, 2000);
        };
        void check();
        return () => clearTimeout(timer);
    }, [flash]);
    const openPlans = useCallback(() => { setPaywall(null); setPlansOpen(true); }, []);

    // ── 18+ check (Google's Gemini terms). Ticked at sign-in on this device? Save it silently. ──
    const [ageOpen, setAgeOpen] = useState(false);
    useEffect(() => onAgeCheck(() => setAgeOpen(true)), []);
    const needsAge = billing?.adult === false;
    useEffect(() => {
        if (!needsAge) return;
        if (confirmedAdultHere(user?.uid)) void confirmAdult().catch(() => setAgeOpen(true));
        else setAgeOpen(true);
    }, [needsAge, user?.uid]);

    // Lens, Chat read-aloud and word buttons speak with the tutor's natural Gemini voice.
    useEffect(() => { naturalVoice.configure({ enabled: true, voice: settings.voice }); }, [settings.voice]);
    useEffect(() => () => naturalVoice.configure({ enabled: false }), []);
    useEffect(() => { if (mode === 'lens') naturalVoice.warmUp(); }, [mode]);
    const page = navItem(mode);
    const { nativeLanguage, learnLanguage, level } = settings;

    return (
        <ShellCtx.Provider value={api}>
            <div className="shell">
                <header className="top">
                    <div className="flex items-center">
                        <span className="hidden sm:block"><Wordmark /></span>
                        <span className="sm:hidden"><LogoMark size={30} /></span>
                    </div>
                    <nav aria-label="Main" className="tabs">
                        {NAV.map(item => (
                            <button
                                key={item.id}
                                type="button"
                                onClick={() => navigate(item.id)}
                                aria-current={item.id === mode ? 'page' : undefined}
                                aria-disabled={(voiceActive && item.id !== 'voice') || undefined}
                            >
                                {item.label}
                            </button>
                        ))}
                    </nav>
                    <div className="flex items-center gap-1.5 justify-self-end sm:gap-2">
                        <span className="hidden sm:block"><MinutesChip status={billing} onClick={openPlans} /></span>
                        <span className="sm:hidden"><MinutesChip compact status={billing} onClick={openPlans} /></span>
                        {mode !== 'voice' && (
                            <>
                                <span className="hidden sm:block"><LanguageChip onClick={() => setSettingsOpen(true)} /></span>
                                <span className="sm:hidden"><LanguageChip compact onClick={() => setSettingsOpen(true)} /></span>
                            </>
                        )}
                        <IconButton
                            icon="chip"
                            label="Offline mode"
                            active={mode === 'offline'}
                            className="min-[1201px]:hidden"
                            onClick={() => navigate('offline')}
                        />
                        <IconButton icon="settings" label="Learning settings" onClick={() => setSettingsOpen(true)} className={mode === 'voice' ? '' : 'hidden'} />
                        <button type="button" onClick={() => setProfileOpen(true)} aria-label="Your progress and account" className="rounded-full">
                            <Avatar size={40} />
                        </button>
                    </div>
                </header>

                <main className="relative min-h-0 flex-1">
                    <AnimatePresence mode="wait" initial={false}>
                        <motion.div
                            key={mode}
                            className="absolute inset-0 flex flex-col"
                            initial={{ opacity: 0, y: 14 }}
                            animate={{ opacity: 1, y: 0, transitionEnd: { transform: 'none' } }}
                            exit={{ opacity: 0, y: -10 }}
                            transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                        >
                            {mode !== 'voice' && (
                                <div className="page-head"><div>
                                    <h1>{page.title}</h1>
                                    <p className="mute">{page.subtitle}</p>
                                </div></div>
                            )}
                            <Suspense fallback={<PageFallback />}>
                                {mode === 'voice' && <Conversation />}
                                {mode === 'lens' && <LensTeacher nativeLanguage={nativeLanguage} learnLanguage={learnLanguage} level={level} />}
                                {mode === 'assist' && <ConversationAssist nativeLanguage={nativeLanguage} learnLanguage={learnLanguage} level={level} />}
                                {mode === 'chat' && <ChatTutor nativeLanguage={nativeLanguage} learnLanguage={learnLanguage} level={level} onManageModels={() => navigate('offline')} />}
                                {mode === 'lab' && (
                                    <div className="min-h-0 flex-1 overflow-y-auto">
                                        <WritingLab nativeLanguage={nativeLanguage} learnLanguage={learnLanguage} level={level} onManageModels={() => navigate('offline')} />
                                    </div>
                                )}
                                {mode === 'scribe' && (
                                    <div className="min-h-0 flex-1 overflow-y-auto">
                                        <AudioScribe nativeLanguage={nativeLanguage} learnLanguage={learnLanguage} level={level} />
                                    </div>
                                )}
                                {mode === 'offline' && (
                                    <div className="min-h-0 flex-1 overflow-y-auto">
                                        <OfflinePanel />
                                    </div>
                                )}
                            </Suspense>
                        </motion.div>
                    </AnimatePresence>

                    <AnimatePresence>
                        {notice && (
                            <motion.div
                                role="status"
                                className="pointer-events-none absolute inset-x-0 top-2 z-30 flex justify-center px-4"
                                initial={{ opacity: 0, y: -8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8 }}
                            >
                                <span className="scheme-dark rounded-full bg-raised px-5 py-3 text-[15px] font-medium text-white shadow-xl">
                                    {notice}
                                </span>
                            </motion.div>
                        )}
                    </AnimatePresence>
                </main>

                <nav aria-label="Main" className="tabbar">
                    {PRIMARY_NAV.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            onClick={() => navigate(item.id)}
                            aria-current={item.id === mode ? 'page' : undefined}
                            aria-disabled={(voiceActive && item.id !== 'voice') || undefined}
                        >
                            <i><Icon name={item.icon} size={21} /></i>{item.label}
                        </button>
                    ))}
                </nav>
            </div>

            <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} locked={voiceActive} onOpenOffline={() => navigate('offline')} />
            <ProfileSheet open={profileOpen} onClose={() => setProfileOpen(false)} />
            <PlansSheet open={plansOpen} onClose={() => setPlansOpen(false)} status={billing} reason={paywall} />
            <AgeGate open={ageOpen} onDone={() => setAgeOpen(false)} onSignOut={() => { setAgeOpen(false); void logout(); }} />
        </ShellCtx.Provider>
    );
};

export default AppShell;
