const streamReply = vi.fn();
vi.mock('../services/textEngine', () => ({ streamReply: (...a: unknown[]) => streamReply(...a) }));

const speech = vi.hoisted(() => ({ dictations: [] as any[] }));
vi.mock('../services/speech', () => ({
    pickVoice: () => undefined,
    Dictation: class {
        text = '';
        cancelled = false;
        constructor(public locale: string, public onTranscript: (t: string) => void, public onError: (m: string) => void) { speech.dictations.push(this); }
        start() { /* waits for the test */ }
        hear(t: string) { this.text = t; this.onTranscript(t); }
        finish() { return Promise.resolve(this.text); }
        cancel() { this.cancelled = true; }
    },
}));

import { FreeVoiceSession, PAUSE_MS, freeVoicePrompt, takeSentences } from '../services/freeVoice';

describe('takeSentences', () => {
    it('returns finished sentences and keeps the unfinished one', () => {
        expect(takeSentences('¡Hola! ¿Cómo estás? Yo est')).toEqual({ ready: ['¡Hola!', '¿Cómo estás?'], rest: ' Yo est' });
    });
    it('never splits inside a bracketed explanation', () => {
        expect(takeSentences('Muy bien. [Use it. Like')).toEqual({ ready: ['Muy bien.'], rest: ' [Use it. Like' });
        expect(takeSentences('[Use it. Like this.] ¿Y').ready).toEqual(['[Use it. Like this.]']);
    });
    it('waits for more text after a final dot, which may be a number', () => {
        expect(takeSentences('Cuesta 3.')).toEqual({ ready: [], rest: 'Cuesta 3.' });
    });
});

it('asks for spoken replies and includes the scene', () => {
    const p = freeVoicePrompt({ nativeLanguage: 'English', learnLanguage: 'Spanish', level: 'Beginner' }, 'SCENE X');
    expect(p).toContain('read aloud');
    expect(p).toContain('SCENE X');
});

describe('FreeVoiceSession', () => {
    let spoken: { text: string; lang: string }[];
    let hold: boolean;
    beforeEach(() => {
        vi.useFakeTimers();
        spoken = [];
        hold = false;
        speech.dictations.length = 0;
        streamReply.mockReset();
        streamReply.mockImplementation(async function* () { yield '¡Hola! [It means '; yield 'hello.] ¿Qué tal?'; });
        vi.stubGlobal('SpeechSynthesisUtterance', class { lang = ''; onend?: () => void; constructor(public text: string) { } });
        (window as any).speechSynthesis = {
            paused: false, cancel: vi.fn(),
            speak: (u: any) => { spoken.push({ text: u.text, lang: u.lang }); if (!hold) Promise.resolve().then(() => u.onend()); },
        };
    });
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); delete (window as any).speechSynthesis; });

    const make = () => {
        const states: string[] = [];
        const turns: [number, string, string, boolean][] = [];
        const errors: string[] = [];
        const session = new FreeVoiceSession({
            engine: 'device', system: 'S', learnLocale: 'es-MX', nativeLocale: 'en-US',
            onState: s => states.push(s), onTurn: (...t) => turns.push(t), onError: e => errors.push(e),
        });
        return { session, states, turns, errors };
    };

    it('greets with matching voices, then listens only after speaking', async () => {
        const { session, states } = make();
        await session.start();
        expect(spoken).toEqual([
            { text: '¡Hola!', lang: 'es-MX' }, { text: 'It means hello.', lang: 'en-US' }, { text: '¿Qué tal?', lang: 'es-MX' },
        ]);
        expect(states[0]).toBe('thinking');
        expect(states.at(-1)).toBe('listening');
        expect(speech.dictations).toHaveLength(1);
    });

    it('answers once the learner pauses, not in the middle of a sentence', async () => {
        const { session, turns } = make();
        await session.start();
        const d = speech.dictations[0];
        d.hear('Quiero');
        await vi.advanceTimersByTimeAsync(PAUSE_MS - 100);
        d.hear('Quiero un café');
        await vi.advanceTimersByTimeAsync(PAUSE_MS - 100);
        expect(streamReply).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(200);
        expect(streamReply).toHaveBeenCalledTimes(2);
        expect(streamReply.mock.calls[1][1].message).toBe('Quiero un café');
        expect(streamReply.mock.calls[1][1].history).toHaveLength(2);
        expect(turns.some(t => t[1] === 'user' && t[2] === 'Quiero un café' && t[3])).toBe(true);
        expect(speech.dictations).toHaveLength(2);
    });

    it('stops at once while speaking and never starts listening', async () => {
        hold = true;
        const { session, states } = make();
        const run = session.start();
        await vi.advanceTimersByTimeAsync(10);
        expect(states.at(-1)).toBe('speaking');
        session.stop();
        await run;
        expect(states.at(-1)).toBe('ended');
        expect(spoken).toHaveLength(1);
        expect(speech.dictations).toHaveLength(0);
    });

    it('moves on if the browser never says it finished speaking', async () => {
        hold = true;
        const { session, states } = make();
        void session.start();
        await vi.advanceTimersByTimeAsync(60_000);
        expect(states.at(-1)).toBe('listening');
    });

    it('shows the problem and ends when the model or microphone fails', async () => {
        streamReply.mockImplementationOnce(async function* () { throw new Error('busy'); });
        const a = make();
        await a.session.start();
        expect(a.errors).toEqual(['busy']);
        expect(a.states.at(-1)).toBe('ended');
        const b = make();
        await b.session.start();
        speech.dictations[0].onError('blocked');
        expect(b.errors).toEqual(['blocked']);
        expect(b.states.at(-1)).toBe('ended');
    });
});
