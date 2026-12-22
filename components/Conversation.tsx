import React, { useState, useRef, useCallback, useEffect } from 'react';
import { startLiveSession, createBlob } from '../services/geminiService';
import { MicResampler } from '../utils/micResampler';
import { decode, decodeAudioData, encodeWAV } from '../utils/audioUtils';
import { TranscriptionEntry, VocabularyCard } from '../types';
import { useAuth, AuthModal } from './AuthModal';
import { saveSession, loadUserContext } from '../services/sessionManager';
import { createMockPhoneticAnalysis } from '../services/phoneticAnalysis';
import { VisionError, analyzeImageForVocabulary } from '../services/visionService';
import { shouldGenerateImage, generateSceneImage } from '../services/imageGenerationService';
import { PLACES, Place } from '../data/places';
import { CameraCapture } from './CameraCapture';
import { TalkHome } from './TalkHome';
import { SessionView } from './SessionView';
import { WordsView } from './WordsView';

type ConnectionState = 'IDLE' | 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
export type View = 'talk' | 'words';

// Date.now() alone collides when both speakers' first words arrive in the same millisecond.
let lastEntryId = 0;
const nextEntryId = () => (lastEntryId = Math.max(Date.now(), lastEntryId + 1));

const getDefaultLanguage = () => {
    if (typeof navigator === 'undefined') return 'English';
    const navLanguage = navigator.language || (navigator as any).userLanguage || "en";
    if (navLanguage.startsWith("es")) return "Spanish";
    if (navLanguage.startsWith("fr")) return "French";
    if (navLanguage.startsWith("de")) return "German";
    if (navLanguage.startsWith("it")) return "Italian";
    if (navLanguage.startsWith("ja")) return "Japanese";
    if (navLanguage.startsWith("pt")) return "Portuguese";
    if (navLanguage.startsWith("ko")) return "Korean";
    if (navLanguage.startsWith("zh")) return "Chinese";
    if (navLanguage.startsWith("ru")) return "Russian";
    if (navLanguage.startsWith("sk")) return "Slovak";
    return "English";
};

interface ConversationProps {
    view: View;
    onViewChange: (view: View) => void;
    onActiveChange: (active: boolean) => void;
    defaultNativeLanguage?: string;
    defaultLearningLanguage?: string;
}

const Conversation: React.FC<ConversationProps> = ({ view, onViewChange, onActiveChange, defaultNativeLanguage, defaultLearningLanguage }) => {
    const { user } = useAuth();
    const [connectionState, setConnectionState] = useState<ConnectionState>('IDLE');
    const [selectedLanguage, setSelectedLanguage] = useState<string>(defaultLearningLanguage || 'Spanish');
    const [nativeLanguage, setNativeLanguage] = useState<string>(defaultNativeLanguage || getDefaultLanguage());
    const [proficiencyLevel, setProficiencyLevel] = useState<string>('Beginner');
    const [selectedVoice, setSelectedVoice] = useState<string>('Puck');
    const [transcriptionLog, setTranscriptionLog] = useState<TranscriptionEntry[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [volume, setVolume] = useState<number>(0);
    const [showAuthModal, setShowAuthModal] = useState(false);
    const [sessionStartTime, setSessionStartTime] = useState<number>(0);

    // Vision Mode (Phase 5)
    const [showCamera, setShowCamera] = useState(false);
    const [vocabularyCards, setVocabularyCards] = useState<VocabularyCard[]>([]);
    const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);
    const [place, setPlace] = useState<Place>(PLACES[0]);
    const [practiceWord, setPracticeWord] = useState<string | null>(null);
    const [tutorSpeaking, setTutorSpeaking] = useState(false);

    const addDebugLog = useCallback((msg: string) => console.debug('[GLOSSOS]', msg), []);

    const sessionPromiseRef = useRef<ReturnType<typeof startLiveSession> | null>(null);
    const inputAudioContextRef = useRef<AudioContext | null>(null);
    const outputAudioContextRef = useRef<AudioContext | null>(null);
    const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
    const mediaStreamSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
    const userMediaStreamRef = useRef<MediaStream | null>(null);
    const nextStartTimeRef = useRef<number>(0);
    const outputSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
    const connectionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const recognitionRef = useRef<any>(null);

    const currentInputTranscriptionRef = useRef({ id: -1, text: '' });
    const currentOutputTranscriptionRef = useRef({ id: -1, text: '' });
    const currentAudioChunksRef = useRef<Float32Array[]>([]);

    const latestLogRef = useRef<TranscriptionEntry[]>([]);
    useEffect(() => { latestLogRef.current = transcriptionLog; }, [transcriptionLog]);

    // Recordings outlive the session so they can be replayed afterwards; freed when the log is cleared.
    const clearLog = useCallback(() => {
        transcriptionLog.forEach(entry => entry.audioUrl && URL.revokeObjectURL(entry.audioUrl));
        setTranscriptionLog([]);
    }, [transcriptionLog]);

    const cleanupResources = useCallback(() => {
        if (recognitionRef.current) {
            recognitionRef.current.onend = null;
            try { recognitionRef.current.stop(); } catch(e) {}
            recognitionRef.current = null;
        }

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
            inputAudioContextRef.current.close().catch(console.error);
            inputAudioContextRef.current = null;
        }
        if (outputAudioContextRef.current && outputAudioContextRef.current.state !== 'closed') {
            outputAudioContextRef.current.close().catch(console.error);
            outputAudioContextRef.current = null;
        }

        outputSourcesRef.current.forEach(source => source.stop());
        outputSourcesRef.current.clear();
        nextStartTimeRef.current = 0;
        setVolume(0);
        setTutorSpeaking(false);
        if (connectionTimeoutRef.current) {
            clearTimeout(connectionTimeoutRef.current);
            connectionTimeoutRef.current = null;
        }
    }, []);

    const stopConversation = useCallback(async () => {
        if (sessionPromiseRef.current) {
            sessionPromiseRef.current.then((session) => {
                session.close();
            }).catch(console.error);
            sessionPromiseRef.current = null;
        }

        // Save session if user is authenticated and there are transcriptions
        if (user && transcriptionLog.length > 0 && sessionStartTime > 0) {
            const duration = Math.floor((Date.now() - sessionStartTime) / 1000); // seconds
            await saveSession(transcriptionLog, selectedLanguage, duration);
        }

        cleanupResources();
        setConnectionState('IDLE');
        setSessionStartTime(0);
    }, [cleanupResources, user, transcriptionLog, selectedLanguage, sessionStartTime]);

    // Vision Mode Handlers (Phase 5)
    const handleCameraCapture = useCallback(async (imageDataUrl: string) => {
        setShowCamera(false);
        setIsAnalyzingImage(true);
        setError(null);

        try {
            const card = await analyzeImageForVocabulary(imageDataUrl, selectedLanguage, nativeLanguage);
            setVocabularyCards(prev => [card, ...prev]);
        } catch (err) {
            setError(err instanceof VisionError ? err.message : 'We couldn’t read that photo. Please try again.');
        } finally {
            setIsAnalyzingImage(false);
        }
    }, [selectedLanguage, nativeLanguage]);

    const handlePracticeCard = useCallback((cardId: string) => {
        const card = vocabularyCards.find(c => c.id === cardId);
        if (!card) return;

        setPracticeWord(card.word);
        setSelectedLanguage(card.language);
        clearLog();
        onViewChange('talk');
    }, [vocabularyCards, clearLog, onViewChange]);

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

            const helpPrompt = `I am a ${proficiencyLevel} level learner and I am stuck. Please provide a TEXT-ONLY explanation in ${nativeLanguage} of what you just said (do NOT speak the ${nativeLanguage} part out loud). Then, SPEAK a suggested simple response in ${selectedLanguage} suitable for my level.`;
            sessionPromiseRef.current.then(session => {
                session.sendText(helpPrompt);
            });
        }
    }, [addDebugLog, proficiencyLevel, selectedLanguage, nativeLanguage]);

    // Nano Banana Pro Scene Image Generation
    const handleGenerateSceneImage = useCallback(async (entryId: number, tutorText: string) => {
        // The chosen place is already on screen; only illustrate free conversation.
        if (place.image) return;
        if (!shouldGenerateImage(tutorText)) return;

        // Mark entry as generating
        setTranscriptionLog(prev =>
            prev.map(entry =>
                entry.id === entryId
                    ? { ...entry, isGeneratingImage: true }
                    : entry
            )
        );

        try {
            const result = await generateSceneImage(tutorText, selectedLanguage);
            setTranscriptionLog(prev =>
                prev.map(entry =>
                    entry.id === entryId
                        ? {
                            ...entry,
                            sceneImageUrl: result.imageDataUrl,
                            isGeneratingImage: false,
                        }
                        : entry
                )
            );
        } catch (err) {
            console.error('Scene image generation failed:', err);
            setTranscriptionLog(prev =>
                prev.map(entry =>
                    entry.id === entryId
                        ? { ...entry, isGeneratingImage: false }
                        : entry
                )
            );
        }
    }, [place, selectedLanguage]);

    const handleDeleteCard = useCallback((cardId: string) => {
        setVocabularyCards(prev => prev.filter(c => c.id !== cardId));
    }, []);


    const handleMessage = useCallback(async (message: any) => {
        try {
            // Log all messages for debugging
            const msgKeys = Object.keys(message);
            console.log('[GLOSSOS] Message received:', msgKeys.join(', '), message);
            if (!message.serverContent) {
                addDebugLog(`Msg: ${msgKeys.join(', ')}`);
            } else if (message.serverContent?.modelTurn) {
                addDebugLog('Audio received');
            }

            // Handle setup complete
            if ((message as any).setupComplete) {
                addDebugLog('Setup Complete! Session Ready');
                console.log('[GLOSSOS] ✅ Setup complete — session is ready');
                return;
            }

            if (message.serverContent) {
                // Clear connection timeout on first message — we're getting responses
                if (connectionTimeoutRef.current) {
                    clearTimeout(connectionTimeoutRef.current);
                    connectionTimeoutRef.current = null;
                }
                setError(null);

                if (message.serverContent.inputTranscription) {
                    const { text } = message.serverContent.inputTranscription;
                    console.log('[GLOSSOS] 🎤 Input transcription:', text);
                    setTranscriptionLog(prev => {
                        const existingEntryIndex = prev.findIndex(e => e.id === currentInputTranscriptionRef.current.id);
                        if (existingEntryIndex === -1 && text) {
                            const newId = nextEntryId();
                            currentInputTranscriptionRef.current = { id: newId, text };
                            return [...prev, { id: newId, speaker: 'You', text, isFinal: false }];
                        } else if (existingEntryIndex !== -1) {
                            const newLog = [...prev];
                            newLog[existingEntryIndex] = { ...newLog[existingEntryIndex], text: text };
                            currentInputTranscriptionRef.current.text = text;
                            return newLog;
                        }
                        return prev;
                    });
                }

                if (message.serverContent.outputTranscription) {
                    const { text } = message.serverContent.outputTranscription;
                    console.log('[GLOSSOS] 🤖 Output transcription:', text);
                    setTranscriptionLog(prev => {
                        const existingEntryIndex = prev.findIndex(e => e.id === currentOutputTranscriptionRef.current.id);
                        if (existingEntryIndex === -1 && text) {
                            const newId = nextEntryId();
                            currentOutputTranscriptionRef.current = { id: newId, text };
                            return [...prev, { id: newId, speaker: 'Tutor', text, isFinal: false }];
                        } else if (existingEntryIndex !== -1) {
                            const newLog = [...prev];
                            const newText = newLog[existingEntryIndex].text + text;
                            newLog[existingEntryIndex] = { ...newLog[existingEntryIndex], text: newText };
                            currentOutputTranscriptionRef.current.text = newText;
                            return newLog;
                        }
                        return prev;
                    });
                }

                if (message.serverContent.turnComplete) {
                    console.log('[GLOSSOS] ✅ Turn complete');
                    const inputId = currentInputTranscriptionRef.current.id;
                    const outputId = currentOutputTranscriptionRef.current.id;
                    // Cast turnComplete to any to access runtime properties
                    const score = (message.serverContent?.turnComplete as any)?.inputTranscription?.pronunciationFeedback?.qualityScore;

                    let audioUrl: string | undefined = undefined;
                    if (currentAudioChunksRef.current.length > 0 && inputAudioContextRef.current) {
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

                    // Trigger Nano Banana Pro scene image generation for tutor messages
                    const outputText = currentOutputTranscriptionRef.current.text;
                    const outputEntryId = currentOutputTranscriptionRef.current.id;
                    if (outputText && outputEntryId !== -1) {
                        handleGenerateSceneImage(outputEntryId, outputText);
                    }

                    currentInputTranscriptionRef.current = { id: -1, text: '' };
                    currentOutputTranscriptionRef.current = { id: -1, text: '' };
                }

                if (message.serverContent?.modelTurn) {
                    const modelTurn = message.serverContent.modelTurn;
                    if (modelTurn.parts && modelTurn.parts.length > 0) {
                        for (const part of modelTurn.parts) {
                            // Extract text part if present
                            if (part.text) {
                                const text = part.text;
                                setTranscriptionLog(prev => {
                                    const existingEntryIndex = prev.findIndex(e => e.id === currentOutputTranscriptionRef.current.id);
                                    if (existingEntryIndex === -1 && text) {
                                        const newId = nextEntryId();
                                        currentOutputTranscriptionRef.current = { id: newId, text };
                                        return [...prev, { id: newId, speaker: 'Tutor', text, isFinal: false }];
                                    } else if (existingEntryIndex !== -1) {
                                        const newLog = [...prev];
                                        const newText = newLog[existingEntryIndex].text + text;
                                        newLog[existingEntryIndex] = { ...newLog[existingEntryIndex], text: newText };
                                        currentOutputTranscriptionRef.current.text = newText;
                                        return newLog;
                                    }
                                    return prev;
                                });
                            }

                            // Extract and play audio part if present
                            const audioData = part?.inlineData?.data;
                            if (audioData && outputAudioContextRef.current) {
                                try {
                                    if (outputAudioContextRef.current.state === 'suspended') {
                                        await outputAudioContextRef.current.resume();
                                    }

                                    const audioBytes = decode(audioData);
                                    const audioBuffer = await decodeAudioData(audioBytes, outputAudioContextRef.current, 24000, 1);

                                    const now = outputAudioContextRef.current.currentTime;
                                    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, now);

                                    const source = outputAudioContextRef.current.createBufferSource();
                                    source.buffer = audioBuffer;
                                    source.connect(outputAudioContextRef.current.destination);

                                    source.onended = () => {
                                        outputSourcesRef.current.delete(source);
                                        if (outputSourcesRef.current.size === 0) setTutorSpeaking(false);
                                    };

                                    source.start(nextStartTimeRef.current);
                                    nextStartTimeRef.current += audioBuffer.duration;
                                    setTutorSpeaking(true);
                                    outputSourcesRef.current.add(source);
                                } catch (audioErr) {
                                    console.error('[GLOSSOS] Audio playback error:', audioErr);
                                }
                            }
                        }
                    }
                }

                if (message.serverContent?.interrupted) {
                    console.log('[GLOSSOS] ⚠️ Interrupted');
                    outputSourcesRef.current.forEach(source => source.stop());
                    outputSourcesRef.current.clear();
                    nextStartTimeRef.current = 0;
                }
            }
        } catch (msgErr) {
            console.error('[GLOSSOS] Error handling server message:', msgErr);
        }
    }, [addDebugLog, handleGenerateSceneImage]);

    const startConversation = async () => {
        addDebugLog('Start clicked');
        // Check authentication
        if (!user) {
            addDebugLog('User not logged in');
            setShowAuthModal(true);
            return;
        }

        setConnectionState('CONNECTING');
        setError(null);
        addDebugLog('Resources cleanup...');

        // IMPORTANT: Clean up old resources FIRST (this closes old AudioContexts)
        cleanupResources();

        clearLog();
        currentInputTranscriptionRef.current = { id: -1, text: '' };
        currentOutputTranscriptionRef.current = { id: -1, text: '' };
        const startedAt = Date.now();
        setSessionStartTime(startedAt);

        // NOW create fresh AudioContexts synchronously — still within the user gesture
        // This MUST happen after cleanup (which nulls the refs) and before any await
        try {
            const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
            inputAudioContextRef.current = new AudioContextClass();
            outputAudioContextRef.current = new AudioContextClass({ sampleRate: 24000 });
            addDebugLog(`AudioContexts created (In: ${inputAudioContextRef.current.state}, Out: ${outputAudioContextRef.current.state})`);
        } catch (e) {
            console.error('[GLOSSOS] Failed to create AudioContext:', e);
            setError('Audio couldn’t start in this browser. Reload the page and try again.');
            setConnectionState('ERROR');
            return;
        }

        // Clear any existing timeout
        if (connectionTimeoutRef.current) {
            clearTimeout(connectionTimeoutRef.current);
            connectionTimeoutRef.current = null;
        }

        try {
            // Load user context for personalization
            const userContext = [
                await loadUserContext(user.uid),
                place.prompt,
                practiceWord && `FOCUS WORD: The learner wants to practice "${practiceWord}". Work it into the conversation early and get them to use it several times.`,
            ].filter(Boolean).join('\n\n');

            const stream = await navigator.mediaDevices.getUserMedia({
                audio: {
                    // Full quality on purpose: MicResampler does the 16 kHz conversion.
                    channelCount: 1,
                    // Without this the tutor hears itself through the speakers.
                    echoCancellation: true,
                    noiseSuppression: true,
                    autoGainControl: true,
                },
            }).catch((micErr) => {
                throw new Error('Glossos needs your microphone. Allow it in your browser settings, then try again.');
            });
            addDebugLog('Microphone acquired');
            userMediaStreamRef.current = stream;

            // Resume contexts (they were created synchronously above, they should still be valid)
            await inputAudioContextRef.current!.resume();
            await outputAudioContextRef.current!.resume();
            addDebugLog(`AudioContexts resumed (In: ${inputAudioContextRef.current!.state}, Out: ${outputAudioContextRef.current!.state})`);

            mediaStreamSourceRef.current = inputAudioContextRef.current.createMediaStreamSource(stream);
            const resampler = new MicResampler(inputAudioContextRef.current.sampleRate);
            // Reduced buffer size to 2048 for lower latency (approx 40-50ms at 48k)
            scriptProcessorRef.current = inputAudioContextRef.current.createScriptProcessor(2048, 1, 1);

            scriptProcessorRef.current.onaudioprocess = (audioProcessingEvent) => {
                const inputData = audioProcessingEvent.inputBuffer.getChannelData(0);

                // Calculate volume for visualizer
                let sum = 0;
                for (let i = 0; i < inputData.length; i++) {
                    sum += inputData[i] * inputData[i];
                }
                const rms = Math.sqrt(sum / inputData.length);
                setVolume(prev => prev * 0.8 + Math.min(rms * 15, 1.5) * 0.2);

                // Keep raw float data for local playback recording
                currentAudioChunksRef.current.push(new Float32Array(inputData));

                if (inputAudioContextRef.current) {
                    // Pass actual sample rate so createBlob can downsample to 16k if needed
                    const currentSampleRate = inputAudioContextRef.current.sampleRate;
                    const pcmBlob = createBlob(inputData, currentSampleRate, resampler);
                    sessionPromiseRef.current?.then((session) => {
                        try {
                            session.sendRealtimeInput({ media: pcmBlob });
                        } catch (sendErr) {
                            console.error('[GLOSSOS] Error sending audio:', sendErr);
                        }
                    }).catch((sessionErr) => {
                        console.error('[GLOSSOS] Session promise rejected:', sessionErr);
                    });
                }
            };

            mediaStreamSourceRef.current.connect(scriptProcessorRef.current);

            const silentGain = inputAudioContextRef.current.createGain();
            silentGain.gain.value = 0;
            scriptProcessorRef.current.connect(silentGain);
            silentGain.connect(inputAudioContextRef.current.destination);

            addDebugLog('Connecting to Gemini...');
            sessionPromiseRef.current = startLiveSession({
                onOpen: () => {
                    addDebugLog('WebSocket OPEN');
                    console.log('[GLOSSOS] ✅ WebSocket onOpen fired');
                    console.log('[GLOSSOS] Input AudioContext state:', inputAudioContextRef.current?.state);
                    console.log('[GLOSSOS] Output AudioContext state:', outputAudioContextRef.current?.state);
                    setConnectionState('CONNECTED');
                    // Set a timeout — if no AI response within 15s of CONNECTED, show a hint
                    connectionTimeoutRef.current = setTimeout(() => {
                        setError('We haven’t heard anything yet. Say hello, or check that your microphone is on.');
                        connectionTimeoutRef.current = null;
                    }, 15000);

                    // Initialize Speech Recognition for User Transcription
                    try {
                        const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
                        if (SpeechRecognition) {
                            recognitionRef.current = new SpeechRecognition();
                            recognitionRef.current.continuous = true;
                            recognitionRef.current.interimResults = true;
                            
                            const langMap: Record<string, string> = {
                                'English': 'en-US', 'Spanish': 'es-ES', 'French': 'fr-FR', 'German': 'de-DE', 
                                'Italian': 'it-IT', 'Japanese': 'ja-JP', 'Portuguese': 'pt-BR', 
                                'Korean': 'ko-KR', 'Chinese': 'zh-CN', 'Russian': 'ru-RU', 'Slovak': 'sk-SK', 
                                'Yucatec Mayan': 'es-MX'
                            };
                            recognitionRef.current.lang = langMap[selectedLanguage] || 'en-US';

                            recognitionRef.current.onresult = (event: any) => {
                                let interim = '';
                                let isFinal = false;
                                for (let i = event.resultIndex; i < event.results.length; ++i) {
                                    if (event.results[i].isFinal) {
                                        interim += event.results[i][0].transcript;
                                        isFinal = true;
                                    } else {
                                        interim += event.results[i][0].transcript;
                                    }
                                }

                                if (!interim) return;

                                setTranscriptionLog(prev => {
                                    const existingIndex = prev.findIndex(e => e.id === currentInputTranscriptionRef.current.id);
                                    if (existingIndex === -1) {
                                        const newId = nextEntryId();
                                        currentInputTranscriptionRef.current = { id: newId, text: interim };
                                        return [...prev, { id: newId, speaker: 'You', text: interim, isFinal: false }];
                                    } else {
                                        const newLog = [...prev];
                                        newLog[existingIndex] = { ...newLog[existingIndex], text: interim, isFinal };
                                        currentInputTranscriptionRef.current.text = interim;
                                        if (isFinal) {
                                            currentInputTranscriptionRef.current = { id: -1, text: '' };
                                        }
                                        return newLog;
                                    }
                                });
                            };

                            recognitionRef.current.onend = () => {
                                // Restart if it stops abruptly but we are still connected
                                if (sessionPromiseRef.current) {
                                    try { recognitionRef.current?.start(); } catch(e) {}
                                }
                            };

                            recognitionRef.current.start();
                        }
                    } catch (err) {
                        console.warn('SpeechRecognition not supported or failed to start:', err);
                    }
                },
                onMessage: handleMessage,
                onError: (e: ErrorEvent) => {
                    addDebugLog(`Socket Error: ${e.message}`);
                    console.error('Session error:', e);
                    const errorMsg = e.message || 'Unknown connection error';
                    if (errorMsg.includes('API key') || errorMsg.includes('401') || errorMsg.includes('403')) {
                        setError('The tutor’s access key was rejected. Check the API key setting.');
                    } else if (errorMsg.includes('model') || errorMsg.includes('404')) {
                        setError('The tutor is unavailable right now. Please try again later.');
                    } else {
                        setError('The connection dropped. Check your internet, then try again.');
                    }
                    setConnectionState('ERROR');
                    cleanupResources();
                },
                onClose: (event: CloseEvent) => {
                    addDebugLog(`Socket Closed: ${event.code}`);
                    console.log('Session closed:', event);
                    // stopConversation clears this ref first, so if it is still set the learner didn't end it.
                    if (sessionPromiseRef.current) {
                        sessionPromiseRef.current = null;
                        setError(prev => prev ?? 'The connection dropped. Check your internet, then try again.');
                        if (latestLogRef.current.length > 0) {
                            saveSession(latestLogRef.current, selectedLanguage, Math.floor((Date.now() - startedAt) / 1000));
                        }
                    }
                    setConnectionState('DISCONNECTED');
                    cleanupResources();
                },
            }, selectedLanguage, userContext, proficiencyLevel, nativeLanguage, selectedVoice);

            // Handle session promise for audio sending
            sessionPromiseRef.current.then(() => {
                addDebugLog('Session Promise Resolved');
            }).catch((err) => {
                addDebugLog(`Session Promise Rejected: ${err.message}`);
            });

        } catch (err) {
            console.error('Failed to start session:', err);
            addDebugLog(`Start Error: ${(err as Error).message}`);
            const message = err instanceof Error ? err.message : 'An unknown error occurred.';
            setError(message.includes('API_KEY') ? 'The tutor isn’t set up yet: the Gemini API key is missing.' : message);
            setConnectionState('ERROR');
            cleanupResources();
        }
    };

    // Cleanup on unmount ONLY
    useEffect(() => {
        return () => {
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

    useEffect(() => { onActiveChange(isConversationActive); }, [isConversationActive, onActiveChange]);
    useEffect(() => { setError(null); }, [view]);

    const chooseLearning = (language: string) => {
        setSelectedLanguage(language);
        setPracticeWord(null);
    };

    return (
        <div className="view">
            {view === 'words' ? (
                <WordsView
                    cards={vocabularyCards}
                    learning={selectedLanguage}
                    analyzing={isAnalyzingImage}
                    error={error}
                    onOpenCamera={() => setShowCamera(true)}
                    onPractice={handlePracticeCard}
                    onDelete={handleDeleteCard}
                />
            ) : isConversationActive || transcriptionLog.length > 0 ? (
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
                    onLeave={() => { clearLog(); setError(null); }}
                />
            ) : (
                <TalkHome
                    learning={selectedLanguage} onLearning={chooseLearning}
                    native={nativeLanguage} onNative={setNativeLanguage}
                    level={proficiencyLevel} onLevel={setProficiencyLevel}
                    voice={selectedVoice} onVoice={setSelectedVoice}
                    place={place} onPlace={setPlace}
                    practiceWord={practiceWord} onClearPractice={() => setPracticeWord(null)}
                    error={error}
                    onStart={startConversation}
                />
            )}

            {showAuthModal && <AuthModal onClose={() => setShowAuthModal(false)} />}
            {showCamera && <CameraCapture isActive onCapture={handleCameraCapture} onClose={() => setShowCamera(false)} />}
        </div>
    );
};

export default Conversation;
