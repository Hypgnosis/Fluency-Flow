import React, { useState, useRef, useCallback, useEffect } from 'react';
import { MicResampler } from '../utils/micResampler';
import { startLiveSession, LIVE_BUSY_MESSAGE, createBlob, prefetchLiveConnection, kickoffPrompt } from '../services/geminiService';
import { decode, decodeAudioData, encodeWAV } from '../utils/audioUtils';
import { TranscriptionEntry } from '../types';
import { upsertEntry } from '../utils/transcript';
import { relisten, showableWords, UNCLEAR_NOTE } from '../services/heardText';
import { useAuth } from './AuthModal';
import { saveSession, loadUserContext, parseProfileMistakes } from '../services/sessionManager';
import { createMockPhoneticAnalysis } from '../services/phoneticAnalysis';
import { pickScene, type SceneId } from '../services/imageGenerationService';
import { useMobileResilience, resumeAudioContextsIfSuspended } from '../hooks/useMobileResilience';
import { useWebSocketSession, MAX_RECONNECT_ATTEMPTS } from '../hooks/useWebSocketSession';
import { glossosLog, glossosWarn, glossosError, mobileLog } from '../utils/debugLog';
import {
    buildFunctionDeclarations, buildSkillsInstruction, enabledSkills, executeToolCalls, newReviewMemory, runTurnReview,
} from '../services/tutorSkills/registry';
import { defaultSkillServices, describeAttachment } from '../services/tutorSkills/services';
import type { LiveFunctionCall, SkillAttachment, SkillContext, TutorSkill } from '../services/tutorSkills/types';
import { useLearningSettings } from './shell/LearningSettings';
import { PLACES, type Place } from './shell/places';
import { useShell } from './shell/shellContext';
import { SessionView } from './SessionView';
import { TalkHome } from './TalkHome';

type ConnectionState = 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';

/** Audio buffer size for ScriptProcessor/WorkletNode (lower = less latency) */
const AUDIO_BUFFER_SIZE = 2048;
/** Output AudioContext sample rate — matches Gemini's 24kHz output */
const OUTPUT_SAMPLE_RATE = 24000;
/** How long to wait for first AI response before showing a hint (ms) */
const CONNECTION_TIMEOUT_MS = 15000;

/** Talk: real-time voice conversation with the tutor (Gemini Live). */
const Conversation: React.FC = () => {
    const { user } = useAuth();
    const shell = useShell();
    const {
        learnLanguage: selectedLanguage, nativeLanguage, level: proficiencyLevel, voice: selectedVoice,
        sceneImages: sceneImagesEnabled, skillPrefs,
    } = useLearningSettings();
    const [connectionState, setConnectionState] = useState<ConnectionState>('IDLE');
    const [transcriptionLog, setTranscriptionLog] = useState<TranscriptionEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [volume, setVolume] = useState<number>(0);
    const [tutorSpeaking, setTutorSpeaking] = useState(false);
    const [place, setPlace] = useState<Place>(PLACES[0]);
    const [sessionStartTime, setSessionStartTime] = useState<number>(0);

    // Tutor Skills (port of Google AI Edge Gallery's Agent Skills onto Live API function calling)
    const activeSkillsRef = useRef<{ skills: TutorSkill[]; ctx: SkillContext } | null>(null);
    /** The place already pictured, so it is not shown twice in a row. */
    const lastSceneRef = useRef<SceneId | null>(null);
    const reviewMemoryRef = useRef(newReviewMemory());
    /** The tutor's last finished turn: context for repairing misheard words in the reply to it. */
    const lastTutorTextRef = useRef('');
    const profileMistakesRef = useRef<{ incorrect: string; correct: string }[]>([]);
    // Timestamped trace of the session start-up and turns (dev builds only; stripped in production).
    const addDebugLog = useCallback((msg: string) => { glossosLog(`+${Math.round(performance.now())}ms ${msg}`); }, []);

    // ─── WebSocket session hook (keepalive, reconnect, session params) ───
    const {
        sessionPromiseRef,
        isIntentionalStopRef,
        reconnectAttemptsRef,
        lastStartParamsRef,
        startKeepalive,
        stopKeepalive,
        storeSessionParams,
        markIntentionalStop,
        createOnCloseHandler,
    } = useWebSocketSession();

    const inputAudioContextRef = useRef<AudioContext | null>(null);
    const outputAudioContextRef = useRef<AudioContext | null>(null);
    const scriptProcessorRef = useRef<ScriptProcessorNode | AudioWorkletNode | null>(null);
    const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
    const userMediaStreamRef = useRef<MediaStream | null>(null);
    const nextStartTimeRef = useRef<number>(0);
    const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
    const outputAnalyserRef = useRef<AnalyserNode | null>(null);
    const connectionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const recognitionRef = useRef<any>(null);

    // Transcript entry ids come from a counter: Date.now() ids collided when your words and the
    // tutor's reply arrived in the same millisecond, which merged the reply into your bubble.
    const entryIdRef = useRef(0);
    const turnAudioLoggedRef = useRef(false);
    const micChunksRef = useRef(0);
    const micPeakRef = useRef(0);
    const nextEntryId = () => ++entryIdRef.current;
    const currentInputTranscriptionRef = useRef({ id: -1, text: '' });
    const currentOutputTranscriptionRef = useRef({ id: -1, text: '' });
    const currentAudioChunksRef = useRef<Float32Array[]>([]);
    const latestTranscriptionLogRef = useRef<TranscriptionEntry[]>([]);
    const sessionStartTimeRef = useRef<number>(0);
    const isSavingRef = useRef<boolean>(false);
    const playbackAudioRef = useRef<HTMLAudioElement | null>(null);

    useEffect(() => { latestTranscriptionLogRef.current = transcriptionLog; }, [transcriptionLog]);

    // Warm up the slow parts of starting a conversation as soon as the Talk page opens.
    const userContextCacheRef = useRef<{ uid: string; value: Promise<string> } | null>(null);
    const loadUserContextQuickly = useCallback((uid: string): Promise<string> => {
        if (userContextCacheRef.current?.uid !== uid) {
            const value = loadUserContext(uid).catch(() => '');
            userContextCacheRef.current = { uid, value };
        }
        // Never hold up the conversation for the profile: give it 1.5 s, then start without it.
        return Promise.race([
            userContextCacheRef.current.value,
            new Promise<string>(resolve => setTimeout(() => resolve(''), 1500)),
        ]);
    }, []);
    useEffect(() => {
        if (!user) return;
        prefetchLiveConnection();
        void loadUserContextQuickly(user.uid);
    }, [user, loadUserContextQuickly]);

    // ─── MOBILE RESILIENCE: Visibility resume + Wake Lock (extracted to hook) ───
    useMobileResilience({
        connectionState,
        inputAudioContextRef,
        outputAudioContextRef,
        nextStartTimeRef,
        addDebugLog,
    });

    /** Recordings stay playable after a conversation ends; they are freed when its transcript goes. */
    const releaseRecordings = useCallback(() => {
        latestTranscriptionLogRef.current.forEach(entry => {
            if (entry.audioUrl) URL.revokeObjectURL(entry.audioUrl);
        });
    }, []);

    const cleanupResources = useCallback(() => {
        // Stop any playback audio
        if (playbackAudioRef.current) {
            playbackAudioRef.current.pause();
            playbackAudioRef.current = null;
        }

        if (recognitionRef.current) {
            recognitionRef.current.onend = null;
            try { recognitionRef.current.stop(); } catch(e) { glossosError('Recognition stop failed:', e); }
            recognitionRef.current = null;
        }

        // ─── MOBILE RESILIENCE: Clear keepalive interval ───
        stopKeepalive();

        if (userMediaStreamRef.current) {
            userMediaStreamRef.current.getTracks().forEach(track => track.stop());
            userMediaStreamRef.current = null;
        }

        if (scriptProcessorRef.current) {
            scriptProcessorRef.current.disconnect();
            scriptProcessorRef.current = null;
        }
        if (mediaStreamSourceRef.current) {
            mediaStreamSourceRef.current.disconnect();
            mediaStreamSourceRef.current = null;
        }

        if (inputAudioContextRef.current && inputAudioContextRef.current.state !== 'closed') {
            inputAudioContextRef.current.close().catch(e => glossosError('Failed to close input AudioContext:', e));
            inputAudioContextRef.current = null;
        }
        if (outputAnalyserRef.current) {
            outputAnalyserRef.current.disconnect();
            outputAnalyserRef.current = null;
        }
        if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
            outputAudioContextRef.current.close().catch(e => glossosError('Failed to close output AudioContext:', e));
            outputAudioContextRef.current = null;
        }

        outputSourcesRef.current.forEach(source => source.stop());
        outputSourcesRef.current.clear();
        nextStartTimeRef.current = 0;
        setVolume(0);
        setTutorSpeaking(false);

    }, []); // No state dependencies — uses refs only

    const stopConversation = useCallback(async () => {
        // Mark as intentional stop so onClose doesn't also try to save
        markIntentionalStop();

        if (sessionPromiseRef.current) {
            sessionPromiseRef.current.then((session) => {
                session.close();
            }).catch(console.error);
            sessionPromiseRef.current = null;
        }

        // Save session if user is authenticated and there are transcriptions
        // Use refs to avoid stale closure — state values captured by useCallback may be outdated
        const currentTranscriptions = latestTranscriptionLogRef.current;
        const currentStartTime = sessionStartTimeRef.current;
        if (user && currentTranscriptions.length > 0 && currentStartTime > 0 && !isSavingRef.current) {
            isSavingRef.current = true;
            const duration = Math.floor((Date.now() - currentStartTime) / 1000); // seconds
            glossosLog(`Saving session: ${currentTranscriptions.length} entries, ${duration}s`);
            try {
                const docId = await saveSession(currentTranscriptions, selectedLanguage, duration);
                if (docId) {
                    glossosLog(`Session saved: ${docId}`);
                } else {
                    glossosWarn('Session save returned null (Firebase not configured or user not authenticated)');
                }
            } catch (saveError) {
                glossosError('Session save failed:', saveError);
                setError('Failed to save session progress. Your conversation was not saved.');
            } finally {
                isSavingRef.current = false;
            }
        } else {
            glossosLog(`Session not saved — user: ${!!user}, entries: ${currentTranscriptions.length}, startTime: ${currentStartTime}, alreadySaving: ${isSavingRef.current}`);
        }

        cleanupResources();
        setConnectionState('IDLE');
        // Refresh your profile (new mistakes from this session) and the next connection token in the background.
        if (user) {
            userContextCacheRef.current = null;
            void loadUserContextQuickly(user.uid);
            prefetchLiveConnection();
        }
        setSessionStartTime(0);
        sessionStartTimeRef.current = 0;
        // The "intentional" mark stays until the next start: the socket reports its close a moment after this.
    }, [cleanupResources, user, selectedLanguage, markIntentionalStop, loadUserContextQuickly]);

    // Help Me functionality
    const handleHelpMe = useCallback(() => {
        if (sessionPromiseRef.current) {
            addDebugLog('Help requested');

            // Show immediate feedback in the UI
            const newId = nextEntryId();
            setTranscriptionLog(prev => [
                ...prev,
                {
                    id: newId,
                    speaker: 'You',
                    text: 'You asked for help',
                    isNote: true,
                    isFinal: true,
                    timestamp: Date.now()
                }
            ]);

            const helpPrompt = `(I'm stuck. In ${nativeLanguage}, briefly explain what you just said. Then give me one simple reply I can say in ${selectedLanguage}, and wait for me to try it.)`;
            sessionPromiseRef.current.then(session => {
                session.sendText(helpPrompt);
            });
        }
    }, [addDebugLog, proficiencyLevel, selectedLanguage, nativeLanguage]);

    // When the tutor names a place, show its picture from the library (instant, free).
    const showScene = useCallback((entryId: number, tutorText: string) => {
        if (!sceneImagesEnabled) return;
        const scene = pickScene(tutorText, lastSceneRef.current);
        if (!scene) return;
        lastSceneRef.current = scene.id;
        setTranscriptionLog(prev => prev.map(entry =>
            entry.id === entryId ? { ...entry, sceneImageUrl: scene.src, sceneImageAlt: scene.alt } : entry
        ));
    }, [sceneImagesEnabled]);

    /** Adds what a skill showed (mistake noted, word saved, card...) to the conversation. */
    const appendAttachments = useCallback((attachments: SkillAttachment[]) => {
        if (attachments.length === 0) return;
        const now = Date.now();
        setTranscriptionLog(prev => [
            ...prev,
            ...attachments.map(attachment => ({
                id: nextEntryId(),
                speaker: 'Tutor' as const,
                text: describeAttachment(attachment),
                isFinal: true,
                timestamp: now,
                attachment,
            })),
        ]);
    }, []);

    /** Runs the tutor's live tool calls (e.g. Wikipedia), answers them, and shows their results. */
    const handleToolCall = useCallback(async (calls: LiveFunctionCall[]) => {
        const active = activeSkillsRef.current;
        if (!active || calls.length === 0) return;
        addDebugLog(`Tool call: ${calls.map(c => c.name).join(', ')}`);
        const liveSkills = active.skills.filter(s => s.mode === 'live');
        const { responses, attachments } = await executeToolCalls(calls, liveSkills, active.ctx);
        sessionPromiseRef.current?.then(session => session.sendToolResponse(responses)).catch(glossosError);
        appendAttachments(attachments);
    }, [addDebugLog, appendAttachments]);

    const handleMessage = useCallback(async (message: any) => {
        try {
            // Log all messages for debugging
            const msgKeys = Object.keys(message);
            // Don't flood the UI log with every message, just non-content ones or errors
            if (!message.serverContent) {
                addDebugLog(`Msg: ${msgKeys.join(', ')}`);
            } else if (message.serverContent?.modelTurn && !turnAudioLoggedRef.current) {
                turnAudioLoggedRef.current = true;
                addDebugLog('First tutor audio of the turn');
            }
            if (message.serverContent?.turnComplete) turnAudioLoggedRef.current = false;

            // Handle setup complete
            if ((message as any).setupComplete) {
                addDebugLog('Setup Complete! Session Ready');
                glossosLog('Setup complete — session is ready');
                return;
            }

            if (message.toolCall) {
                handleToolCall(message.toolCall.functionCalls ?? []);
                return;
            }
            if (message.toolCallCancellation) {
                glossosLog('Tool calls cancelled:', message.toolCallCancellation.ids);
                return;
            }

            if (message.serverContent) {
                // Clear connection timeout on first message — we're getting responses
                if (connectionTimeoutRef.current) {
                    clearTimeout(connectionTimeoutRef.current);
                    connectionTimeoutRef.current = null;
                }

                const inChunk: string | undefined = message.serverContent.inputTranscription?.text;
                if (inChunk) {
                    if (currentInputTranscriptionRef.current.id === -1) {
                        addDebugLog(`Learner words: ${inChunk}`);
                        currentInputTranscriptionRef.current = { id: nextEntryId(), text: '' };
                    }
                    const entry = currentInputTranscriptionRef.current;
                    entry.text += inChunk;
                    // Newer Live models send your words late, after the reply has started:
                    // keep your bubble above the reply it belongs to.
                    const replyId = currentOutputTranscriptionRef.current.id;
                    // Never show words in an alphabet the learner is not using; "…" until they are clear.
                    const shown = showableWords(entry.text, [selectedLanguage, nativeLanguage]) || '…';
                    const update = { id: entry.id, speaker: 'You' as const, text: shown, isFinal: false };
                    setTranscriptionLog(prev => upsertEntry(prev, update, replyId));
                }

                const outChunk: string | undefined = message.serverContent.outputTranscription?.text;
                if (outChunk) {
                    if (currentOutputTranscriptionRef.current.id === -1) {
                        addDebugLog(`Tutor words: ${outChunk}`);
                        currentOutputTranscriptionRef.current = { id: nextEntryId(), text: '' };
                    }
                    const entry = currentOutputTranscriptionRef.current;
                    entry.text += outChunk;
                    const update = { id: entry.id, speaker: 'Tutor' as const, text: entry.text, isFinal: false };
                    setTranscriptionLog(prev => upsertEntry(prev, update, -1));
                }

                if (message.serverContent.turnComplete) {
                    glossosLog('Turn complete');
                    const inputId = currentInputTranscriptionRef.current.id;
                    const outputId = currentOutputTranscriptionRef.current.id;
                    // Cast turnComplete to any to access runtime properties
                    const score = (message.serverContent?.turnComplete as any)?.inputTranscription?.pronunciationFeedback?.qualityScore;

                    const learnerWords = showableWords(currentInputTranscriptionRef.current.text, [selectedLanguage, nativeLanguage]);

                    let audioUrl: string | undefined = undefined;
                    let secondListen: Promise<string> = Promise.resolve('');
                    if (inputId !== -1 && currentAudioChunksRef.current.length > 0 && inputAudioContextRef.current) {
                        const sampleRate = inputAudioContextRef.current.sampleRate;
                        const totalLength = currentAudioChunksRef.current.reduce((sum, chunk) => sum + chunk.length, 0);
                        const combined = new Float32Array(totalLength);
                        let offset = 0;
                        for (const chunk of currentAudioChunksRef.current) {
                            combined.set(chunk, offset);
                            offset += chunk.length;
                        }
                        const wavBlob = encodeWAV(combined, sampleRate, 1);
                        audioUrl = URL.createObjectURL(wavBlob);
                        if (!learnerWords) secondListen = relisten(combined, sampleRate, selectedLanguage, nativeLanguage);
                    }
                    currentAudioChunksRef.current = [];

                    // Generate mock phonetic analysis (Phase 4)
                    // In production, this would be parsed from AI response
                    const phoneticAnalysis = score && score < 4 ? createMockPhoneticAnalysis() : undefined;

                    setTranscriptionLog(prev =>
                        prev.map(entry => {
                            if (entry.id === inputId) {
                                return {
                                    ...entry,
                                    isFinal: true,
                                    pronunciationScore: score,
                                    audioUrl,
                                    phoneticAnalysis,
                                    timestamp: Date.now()
                                };
                            }
                            if (entry.id === outputId) {
                                return { ...entry, isFinal: true };
                            }
                            return entry;
                        })
                    );

                    // The live transcript was unusable: listen once more, or say so honestly.
                    if (inputId !== -1 && !learnerWords) {
                        secondListen.then(words => setTranscriptionLog(prev => prev.map(entry =>
                            entry.id === inputId ? { ...entry, text: words || UNCLEAR_NOTE, isNote: !words } : entry
                        )));
                    }

                    // Show a picture when the tutor names a new place
                    const outputText = currentOutputTranscriptionRef.current.text;
                    const outputEntryId = currentOutputTranscriptionRef.current.id;
                    if (outputText && outputEntryId !== -1) {
                        showScene(outputEntryId, outputText);
                    }

                    // Tutor Skills: review the finished exchange in the background
                    // (mistake memory, saved words, phrase cards, progress tracking).
                    const active = activeSkillsRef.current;
                    if (active && outputText) {
                        runTurnReview({
                            learnerText: learnerWords, // empty (no review) when the words were unclear
                            tutorText: outputText,
                            previousTutorText: lastTutorTextRef.current,
                            onHeard: text => setTranscriptionLog(prev => prev.map(e => e.id === inputId ? { ...e, text } : e)),
                            skills: active.skills,
                            ctx: active.ctx,
                            profileMistakes: profileMistakesRef.current,
                            memory: reviewMemoryRef.current,
                        }).then(appendAttachments);
                    }

                    if (outputText) lastTutorTextRef.current = outputText;
                    currentInputTranscriptionRef.current = { id: -1, text: '' };
                    currentOutputTranscriptionRef.current = { id: -1, text: '' };
                }

                if (message.serverContent?.modelTurn) {
                    const modelTurn = message.serverContent.modelTurn;
                    if (modelTurn.parts && modelTurn.parts.length > 0) {
                        for (const part of modelTurn.parts) {
                            // NOTE: We intentionally do NOT render part.text here.
                            // modelTurn text contains the AI's raw thinking/processing/instructions
                            // which should not appear in the chat. The actual spoken words are
                            // captured via outputTranscription above — that's what the user sees.

                            // Extract and play audio part only
                            const audioData = part?.inlineData?.data;
                            if (audioData && outputAudioContextRef.current) {
                                try {
                                    // ─── MOBILE RESILIENCE: Resume both AudioContexts ───
                                    await resumeAudioContextsIfSuspended(inputAudioContextRef, outputAudioContextRef, nextStartTimeRef);

                                    const audioBytes = decode(audioData);
                                    const audioBuffer = await decodeAudioData(audioBytes, outputAudioContextRef.current, 24000, 1);

                                    const now = outputAudioContextRef.current.currentTime;
                                    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, now);

                                    const source = outputAudioContextRef.current.createBufferSource();
                                    source.buffer = audioBuffer;
                                    if (outputAnalyserRef.current) {
                                        source.connect(outputAnalyserRef.current);
                                    } else {
                                        source.connect(outputAudioContextRef.current.destination);
                                    }

                                    source.onended = () => {
                                        outputSourcesRef.current.delete(source);
                                        if (outputSourcesRef.current.size === 0) setTutorSpeaking(false);
                                    };

                                    source.start(nextStartTimeRef.current);
                                    nextStartTimeRef.current += audioBuffer.duration;
                                    outputSourcesRef.current.add(source);
                                    setTutorSpeaking(true);
                                } catch (audioErr) {
                                    glossosError('Audio playback error:', audioErr);
                                }
                            }
                        }
                    }
                }

                if (message.serverContent?.interrupted) {
                    glossosLog('Interrupted');
                    outputSourcesRef.current.forEach(source => source.stop());
                    outputSourcesRef.current.clear();
                    nextStartTimeRef.current = 0;
                    setTutorSpeaking(false);
                    // You talked over the tutor: close its bubble so your words appear after it.
                    const cutId = currentOutputTranscriptionRef.current.id;
                    if (cutId !== -1) {
                        setTranscriptionLog(prev => prev.map(e => e.id === cutId ? { ...e, isFinal: true } : e));
                        currentOutputTranscriptionRef.current = { id: -1, text: '' };
                    }
                }
            }
        } catch (msgErr) {
            glossosError('Error handling server message:', msgErr);
        }
    }, [addDebugLog, showScene, handleToolCall, appendAttachments, selectedLanguage, nativeLanguage]);

    const startConversation = async () => {
        addDebugLog('Start clicked');
        // Check authentication
        if (!user) {
            setError('Please sign in to start a conversation.');
            return;
        }

        setConnectionState('CONNECTING');
        setError(null);
        addDebugLog('Resources cleanup...');

        // IMPORTANT: Clean up old resources FIRST (this closes old AudioContexts)
        cleanupResources();

        releaseRecordings();
        setTranscriptionLog([]);
        currentInputTranscriptionRef.current = { id: -1, text: '' };
        currentOutputTranscriptionRef.current = { id: -1, text: '' };
        lastTutorTextRef.current = '';
        const now = Date.now();
        setSessionStartTime(now);
        sessionStartTimeRef.current = now;

        // NOW create fresh AudioContexts synchronously — still within the user gesture
        // This MUST happen after cleanup (which nulls the refs) and before any await
        try {
            const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
            inputAudioContextRef.current = new AudioContextClass();
            outputAudioContextRef.current = new AudioContextClass({ sampleRate: OUTPUT_SAMPLE_RATE });

            // ─── AI OUTPUT ANALYSER: for real-time orb frequency visualization ───
            outputAnalyserRef.current = outputAudioContextRef.current.createAnalyser();
            outputAnalyserRef.current.fftSize = 256;
            outputAnalyserRef.current.smoothingTimeConstant = 0.7;
            outputAnalyserRef.current.connect(outputAudioContextRef.current.destination);

            addDebugLog(`AudioContexts created (In: ${inputAudioContextRef.current.state}, Out: ${outputAudioContextRef.current.state})`);
        } catch (e) {
            glossosError('Failed to create AudioContext:', e);
            setError('Failed to initialize audio. Please try again.');
            setConnectionState('ERROR');
            return;
        }

        // Clear any existing timeout
        if (connectionTimeoutRef.current) {
            clearTimeout(connectionTimeoutRef.current);
            connectionTimeoutRef.current = null;
        }

        try {
            // Check for secure context (getUserMedia requires HTTPS or localhost)
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('Microphone access needs a secure (https) connection.');
            }

            // Everything the session needs, fetched at the same time instead of one after another:
            // the connection token, the microphone, the audio worklet and your learning profile.
            prefetchLiveConnection();
            const workletReady = inputAudioContextRef.current!.audioWorklet
                ? inputAudioContextRef.current!.audioWorklet.addModule('/audio-processor-worklet.js').then(() => true, () => false)
                : Promise.resolve(false);
            const [learnerProfile, stream] = await Promise.all([
                loadUserContextQuickly(user.uid).then(v => { addDebugLog(`Profile ready (${v.length} chars)`); return v; }),
                navigator.mediaDevices.getUserMedia({
                    audio: {
                        // Full quality on purpose: MicResampler does the 16 kHz conversion.
                        channelCount: 1,
                        // Without echo cancellation the tutor hears itself through the speakers and keeps interrupting itself.
                        echoCancellation: true,
                        noiseSuppression: true,
                        autoGainControl: true,
                    },
                }).then(s => { addDebugLog('getUserMedia resolved'); return s; }).catch(() => {
                    throw new Error('Microphone access was blocked. Allow the microphone for this site in your browser settings, then try again.');
                }),
            ]);
            lastSceneRef.current = place.scene ?? null; // its picture is already beside the conversation
            const userContext = [learnerProfile, place.prompt].filter(Boolean).join('\n\n');
            addDebugLog('Microphone acquired');
            userMediaStreamRef.current = stream;

            // Resume contexts (they were created synchronously above, they should still be valid)
            await inputAudioContextRef.current!.resume();
            await outputAudioContextRef.current!.resume();
            addDebugLog(`AudioContexts resumed (In: ${inputAudioContextRef.current!.state}, Out: ${outputAudioContextRef.current!.state})`);

            mediaStreamSourceRef.current = inputAudioContextRef.current.createMediaStreamSource(stream);

            const resampler = new MicResampler(inputAudioContextRef.current.sampleRate);

            // ─── Shared audio processing callback ───
            const processAudioChunk = (inputData: Float32Array) => {
                // Calculate volume for visualizer
                let sum = 0;
                for (let i = 0; i < inputData.length; i++) {
                    sum += inputData[i] * inputData[i];
                }
                const rms = Math.sqrt(sum / inputData.length);
                setVolume(prev => prev * 0.8 + Math.min(rms * 15, 1.5) * 0.2);

                micChunksRef.current += 1;
                micPeakRef.current = Math.max(micPeakRef.current, rms);
                if (micChunksRef.current % 50 === 0) {
                    addDebugLog(`Mic chunks ${micChunksRef.current}, peak level ${micPeakRef.current.toFixed(3)}`);
                    micPeakRef.current = 0;
                }

                // Keep raw float data for local playback recording
                currentAudioChunksRef.current.push(new Float32Array(inputData));

                if (inputAudioContextRef.current) {
                    const currentSampleRate = inputAudioContextRef.current.sampleRate;
                    const pcmBlob = createBlob(inputData, currentSampleRate, resampler);
                    sessionPromiseRef.current?.then((session) => {
                        try {
                            session.sendRealtimeInput({ media: pcmBlob });
                        } catch (sendErr) {
                            glossosError('Error sending audio:', sendErr);
                        }
                    }).catch((sessionErr) => {
                        glossosError('Session promise rejected:', sessionErr);
                    });
                }
            };

            // ─── AudioWorklet (preferred) — processes audio off the main thread ───
            // Falls back to ScriptProcessorNode for browsers without AudioWorklet support
            let audioNodeConnected = false;
            if (await workletReady) {
                try {
                    const workletNode = new AudioWorkletNode(inputAudioContextRef.current, 'audio-capture-processor');
                    workletNode.port.onmessage = (event) => {
                        if (event.data.type === 'audio') {
                            processAudioChunk(event.data.buffer);
                        }
                    };
                    mediaStreamSourceRef.current.connect(workletNode);
                    // AudioWorkletNode doesn't need a destination connection to stay alive
                    workletNode.connect(inputAudioContextRef.current.destination);
                    scriptProcessorRef.current = workletNode;
                    audioNodeConnected = true;
                    mobileLog('Using AudioWorkletNode (off main thread)');
                    addDebugLog('Audio: WorkletNode (off-thread)');
                } catch (workletErr) {
                    mobileLog('AudioWorklet failed, falling back to ScriptProcessor:', workletErr);
                }
            }

            // ─── Fallback: ScriptProcessorNode (deprecated but universally supported) ───
            if (!audioNodeConnected) {
                const scriptNode = inputAudioContextRef.current.createScriptProcessor(AUDIO_BUFFER_SIZE, 1, 1);
                scriptNode.onaudioprocess = (audioProcessingEvent) => {
                    processAudioChunk(audioProcessingEvent.inputBuffer.getChannelData(0));
                };
                mediaStreamSourceRef.current.connect(scriptNode);
                const silentGain = inputAudioContextRef.current.createGain();
                silentGain.gain.value = 0;
                scriptNode.connect(silentGain);
                silentGain.connect(inputAudioContextRef.current.destination);
                scriptProcessorRef.current = scriptNode;
                mobileLog('Using ScriptProcessorNode (fallback)');
                addDebugLog('Audio: ScriptProcessor (fallback)');
            }

            addDebugLog('Connecting to Gemini...');
            // ─── MOBILE RESILIENCE: Store params for auto-reconnect ───
            // ─── Tutor Skills: declare the enabled tools for this session ───
            const skills = enabledSkills(skillPrefs);
            reviewMemoryRef.current = newReviewMemory();
            profileMistakesRef.current = parseProfileMistakes(learnerProfile || '');
            activeSkillsRef.current = {
                skills,
                ctx: { nativeLanguage, learnLanguage: selectedLanguage, level: proficiencyLevel, services: defaultSkillServices },
            };
            const tools = skills.length
                ? { functionDeclarations: buildFunctionDeclarations(skills), instructions: buildSkillsInstruction(skills) }
                : undefined;
            storeSessionParams({ language: selectedLanguage, userContext: userContext || '', proficiencyLevel, nativeLanguage, voiceName: selectedVoice, tools });

            // ─── Create onClose handler with reconnection logic (from hook) ───
            const handleWsClose = createOnCloseHandler({
                addDebugLog,
                setConnectionState,
                setError,
                handleMessage,
                cleanupResources,
                inputAudioContextRef,
                outputAudioContextRef,
                outputSourcesRef,
                nextStartTimeRef,
                onFinalDisconnect: (eventCode: number) => {
                    // You ended it yourself: stopConversation has already saved and cleaned up.
                    if (isIntentionalStopRef.current) return;
                    if (eventCode !== 1000 && reconnectAttemptsRef.current >= MAX_RECONNECT_ATTEMPTS) {
                        setError('Connection lost. Please restart the session.');
                    }

                    // Save on abnormal disconnects (stopConversation handles intentional saves)
                    if (!isSavingRef.current && user && latestTranscriptionLogRef.current.length > 0 && sessionStartTimeRef.current > 0) {
                        glossosLog('Abnormal disconnect — saving session from onClose');
                        isSavingRef.current = true;
                        const duration = Math.floor((Date.now() - sessionStartTimeRef.current) / 1000);
                        saveSession(latestTranscriptionLogRef.current, selectedLanguage, duration)
                            .catch(glossosError)
                            .finally(() => { isSavingRef.current = false; });
                    } else {
                        glossosLog(`onClose: skipping save (saving=${isSavingRef.current})`);
                    }

                    setConnectionState('DISCONNECTED');
                    cleanupResources();
                    setSessionStartTime(0);
                    sessionStartTimeRef.current = 0;
                    reconnectAttemptsRef.current = 0;
                },
            });

            isIntentionalStopRef.current = false;
            reconnectAttemptsRef.current = 0;
            sessionPromiseRef.current = startLiveSession({
                onOpen: () => {
                    addDebugLog('WebSocket OPEN');
                    glossosLog('WebSocket onOpen fired');
                    glossosLog('Input AudioContext state:', inputAudioContextRef.current?.state);
                    glossosLog('Output AudioContext state:', outputAudioContextRef.current?.state);
                    setConnectionState('CONNECTED');
                    reconnectAttemptsRef.current = 0;

                    // The tutor speaks first, so the session never sits in silence waiting for you.
                    const kickoff = kickoffPrompt(selectedLanguage, nativeLanguage, proficiencyLevel);
                    sessionPromiseRef.current?.then(session => session.sendText(kickoff)).catch(glossosError);

                    // ─── MOBILE RESILIENCE: Start keepalive (deduplicated via hook) ───
                    startKeepalive();

                    // Set a timeout — if no AI response within 15s of CONNECTED, show a hint
                    connectionTimeoutRef.current = setTimeout(() => {
                        if (latestTranscriptionLogRef.current.length === 0) {
                            setError('No response from the AI tutor yet. Try speaking louder or check your microphone. The AI should respond within a few seconds.');
                        }
                        connectionTimeoutRef.current = null;
                    }, CONNECTION_TIMEOUT_MS);
                },
                onMessage: handleMessage,
                onError: (e: ErrorEvent) => {
                    addDebugLog(`Socket Error: ${e.message}`);
                    glossosError('Session error:', e);
                    const errorMsg = e.message || 'Unknown connection error';
                    if (errorMsg === LIVE_BUSY_MESSAGE) {
                        setError(errorMsg);
                    } else if (errorMsg.includes('API key') || errorMsg.includes('401') || errorMsg.includes('403')) {
                        setError('Invalid API Key or authorization error. Please check your credentials.');
                    } else if (errorMsg.includes('model') || errorMsg.includes('404')) {
                        setError('The selected AI model is currently unavailable. Please try again later.');
                    } else {
                        setError(`Connection error: ${errorMsg}`);
                    }
                    setConnectionState('ERROR');
                    cleanupResources();
                },
                onClose: handleWsClose,
            }, selectedLanguage, userContext, proficiencyLevel, nativeLanguage, selectedVoice, tools);

            // Handle session promise for audio sending
            const opening = sessionPromiseRef.current;
            opening.then(() => {
                addDebugLog('Session Promise Resolved');
            }).catch((err) => {
                addDebugLog(`Session Promise Rejected: ${err.message}`);
                // Never opened (signed out, out of minutes, no network): say so instead of waiting on "Connecting".
                if (sessionPromiseRef.current !== opening) return;
                sessionPromiseRef.current = null;
                setError(prev => prev ?? `Could not start the conversation. ${err.message}`);
                setConnectionState('ERROR');
                cleanupResources();
            });

        } catch (err) {
            glossosError('Failed to start session:', err);
            addDebugLog(`Start Error: ${(err as Error).message}`);
            const message = err instanceof Error ? err.message : 'An unknown error occurred.';
            setError(`Failed to start conversation. ${message}`);
            setConnectionState('ERROR');
            cleanupResources();
        }
    };

    // Cleanup on unmount ONLY
    useEffect(() => {
        return () => {
            releaseRecordings();
            // Directly clean up resources using refs to avoid dependency on closures/state
            if (sessionPromiseRef.current) {
                sessionPromiseRef.current.then(session => session.close()).catch(console.error);
                sessionPromiseRef.current = null;
            }
            if (inputAudioContextRef.current) {
                inputAudioContextRef.current.close().catch(console.error);
            }
            if (outputAudioContextRef.current) {
                outputAudioContextRef.current.close().catch(console.error);
            }
            if (scriptProcessorRef.current) {
                scriptProcessorRef.current.disconnect();
            }
            if (mediaStreamSourceRef.current) {
                mediaStreamSourceRef.current.disconnect();
            }
            if (userMediaStreamRef.current) {
                userMediaStreamRef.current.getTracks().forEach(track => track.stop());
            }
            if (connectionTimeoutRef.current) {
                clearTimeout(connectionTimeoutRef.current);
            }
        };
    }, []); // Empty dependency array ensures this ONLY runs on unmount

    const isConversationActive = connectionState === 'CONNECTED' || connectionState === 'CONNECTING';

    // Let the shell lock navigation and language settings while a conversation runs.
    const { setVoiceActive } = shell;
    useEffect(() => { setVoiceActive(isConversationActive); }, [isConversationActive, setVoiceActive]);
    useEffect(() => () => setVoiceActive(false), [setVoiceActive]);

    const replay = useCallback((url: string) => {
        if (playbackAudioRef.current) {
            playbackAudioRef.current.pause();
            playbackAudioRef.current.currentTime = 0;
        }
        const audio = new Audio(url);
        playbackAudioRef.current = audio;
        audio.onended = () => { playbackAudioRef.current = null; };
        audio.play().catch(console.error);
    }, []);

    /** Clears the finished conversation and its recordings, back to choosing a place. */
    const leave = useCallback(() => {
        releaseRecordings();
        setTranscriptionLog([]);
        setError(null);
        setConnectionState('IDLE');
    }, [releaseRecordings]);

    if (!isConversationActive && transcriptionLog.length === 0) {
        const on = new Set(enabledSkills(skillPrefs).map(s => s.name));
        const perks = [
            on.has('log_mistake') && 'Remembers your mistakes',
            on.has('save_vocabulary') && 'saves new words',
            on.has('show_card') && 'shows phrase cards',
            on.has('lookup_wikipedia') && 'looks things up',
            sceneImagesEnabled && 'illustrates the scene',
        ].filter((p): p is string => !!p);
        if (perks.length) perks[0] = perks[0][0].toUpperCase() + perks[0].slice(1);
        return <TalkHome place={place} onPlace={setPlace} perks={perks} error={error} onStart={startConversation} onSettings={shell.openSettings} />;
    }

    return (
        <SessionView
            status={connectionState === 'CONNECTING' ? 'connecting' : connectionState === 'CONNECTED' ? 'live' : 'ended'}
            startedAt={sessionStartTime}
            volume={volume}
            tutorSpeaking={tutorSpeaking}
            log={transcriptionLog}
            learning={selectedLanguage}
            place={place}
            error={error}
            canAskForHelp={proficiencyLevel !== 'Advanced'}
            onHelp={handleHelpMe}
            onStop={stopConversation}
            onRestart={startConversation}
            onLeave={leave}
            onReplay={replay}
        />
    );
};

export default Conversation;
