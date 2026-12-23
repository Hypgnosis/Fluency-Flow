/**
 * Free voice conversation: the browser listens (SpeechRecognition), a text model answers (on this
 * device when one is loaded, otherwise Gemini text) and the browser's own voices speak. It never
 * opens a Gemini Live session, so it uses no voice minutes. Turn by turn: the microphone is off
 * while the tutor talks, so the tutor never hears itself.
 */

import { Dictation, pickVoice, type SpeechSegment } from './speech';
import { replySegments } from './readAloud';
import { streamReply, type EngineKind } from './textEngine';
import type { ChatTurn } from './onDevice/runtime';
import type { TutorContext } from './tutorPrompts';

/** How long the learner can pause before their turn counts as finished. */
export const PAUSE_MS = 1500;
const MAX_HISTORY_TURNS = 12;

export function freeVoicePrompt({ nativeLanguage, learnLanguage, level }: TutorContext, scene = ''): string {
    const explain = level === 'Advanced'
        ? `Use ${nativeLanguage} only if the learner asks.`
        : `When something is new or was wrong, add one short ${nativeLanguage} explanation in [square brackets].`;
    return [
        `You are GLOSSOS, a warm ${learnLanguage} tutor in a spoken conversation with a ${level.toLowerCase()} learner whose native language is ${nativeLanguage}.`,
        `Speak ${learnLanguage}. Your words are read aloud: use plain sentences, no lists, markdown or emoji. ${explain}`,
        'Say at most 2 short sentences, then ask one simple question.',
        'If the learner makes a real mistake, say the correct sentence naturally first. Their words come from speech recognition, so never mention spelling, capitals or punctuation.',
        'If their words make no sense, do not guess: ask them to say it again.',
        scene,
    ].filter(Boolean).join('\n');
}

/** Splits finished sentences off a streaming reply, never inside a [bracketed explanation]. */
export function takeSentences(buffer: string): { ready: string[]; rest: string } {
    const ready: string[] = [];
    let start = 0;
    let depth = 0;
    for (let i = 0; i < buffer.length; i++) {
        const c = buffer[i];
        if (c === '[') depth++;
        else if (c === ']') depth = Math.max(0, depth - 1);
        if (depth > 0) continue;
        const wide = /[。！？]/.test(c);
        const ends = wide || c === '\n' || (/[.!?\]]/.test(c) && /\s/.test(buffer[i + 1] ?? ''));
        if (!ends) continue;
        const sentence = buffer.slice(start, i + 1).trim();
        if (sentence) ready.push(sentence);
        start = i + 1;
    }
    return { ready, rest: buffer.slice(start) };
}

/** Speaks one piece with the browser's voice. Always settles, even if the browser never reports the end. */
function utter(segment: SpeechSegment, signal: AbortSignal): Promise<void> {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    if (!synth || signal.aborted) return Promise.resolve();
    if (synth.paused) synth.resume();
    return new Promise(resolve => {
        const u = new SpeechSynthesisUtterance(segment.text);
        u.lang = segment.locale;
        const voice = pickVoice(segment.locale);
        if (voice) u.voice = voice;
        const done = () => {
            clearTimeout(guard);
            signal.removeEventListener('abort', done);
            resolve();
        };
        const guard = setTimeout(done, 5000 + segment.text.length * 200);
        signal.addEventListener('abort', done, { once: true });
        u.onend = done;
        u.onerror = done;
        synth.speak(u);
    });
}

export type FreeVoiceState = 'thinking' | 'speaking' | 'listening' | 'ended';

export interface FreeVoiceOptions {
    engine: EngineKind;
    system: string;
    learnLocale: string;
    nativeLocale: string;
    onState: (state: FreeVoiceState) => void;
    /** Called with the growing text of a turn; `final` once it is complete. */
    onTurn: (id: number, role: ChatTurn['role'], text: string, final: boolean) => void;
    onError: (message: string) => void;
}

export class FreeVoiceSession {
    private history: ChatTurn[] = [];
    private dictation: Dictation | null = null;
    private pause: ReturnType<typeof setTimeout> | null = null;
    private abort = new AbortController();
    private turn = 0;
    private ended = false;

    constructor(private readonly o: FreeVoiceOptions) {}

    start(): Promise<void> {
        return this.reply('Greet me and start the conversation.');
    }

    /** The learner is stuck: stop listening and have the tutor offer something to say. */
    help(): Promise<void> {
        return this.reply('I am stuck. Give me one short sentence I could say now, and what it means.');
    }

    stop() {
        if (this.ended) return;
        this.ended = true;
        this.quiet();
        this.o.onState('ended');
    }

    private quiet() {
        this.abort.abort();
        if (this.pause) clearTimeout(this.pause);
        this.pause = null;
        this.dictation?.cancel();
        this.dictation = null;
        if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    }

    private async reply(message: string): Promise<void> {
        if (this.ended) return;
        this.quiet();
        const abort = this.abort = new AbortController();
        const { signal } = abort;
        const id = ++this.turn;
        this.o.onState('thinking');
        let text = '';
        let pending = '';
        let speech = Promise.resolve();
        const say = (sentence: string) => {
            for (const segment of replySegments(sentence, this.o.learnLocale, this.o.nativeLocale)) {
                speech = speech.then(() => {
                    if (signal.aborted) return;
                    this.o.onState('speaking');
                    return utter(segment, signal);
                });
            }
        };
        try {
            for await (const chunk of streamReply(this.o.engine, {
                system: this.o.system,
                history: this.history.slice(-MAX_HISTORY_TURNS),
                message,
                signal,
                fast: true,
                params: { maxOutputTokens: 256 },
            })) {
                if (signal.aborted) return;
                text += chunk;
                this.o.onTurn(id, 'model', text, false);
                const { ready, rest } = takeSentences(pending + chunk);
                pending = rest;
                ready.forEach(say);
            }
        } catch (err) {
            if (signal.aborted) return;
            this.o.onError((err as Error).message || 'The tutor could not answer.');
            this.stop();
            return;
        }
        if (signal.aborted) return;
        say(pending);
        this.o.onTurn(id, 'model', text, true);
        this.history.push({ role: 'user', text: message }, { role: 'model', text });
        await speech;
        if (!signal.aborted) this.listen();
    }

    private listen() {
        const id = ++this.turn;
        this.o.onState('listening');
        const dictation = new Dictation(this.o.learnLocale, text => {
            if (this.dictation !== dictation || !text) return;
            this.o.onTurn(id, 'user', text, false);
            if (this.pause) clearTimeout(this.pause);
            this.pause = setTimeout(() => void finish(), PAUSE_MS);
        }, message => {
            if (this.dictation !== dictation) return;
            this.o.onError(message);
            this.stop();
        });
        const finish = async () => {
            const text = (await dictation.finish()).trim();
            if (this.dictation !== dictation || !text) return;
            this.o.onTurn(id, 'user', text, true);
            void this.reply(text);
        };
        this.dictation = dictation;
        dictation.start();
    }
}
