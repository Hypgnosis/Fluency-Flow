vi.mock('../services/firebase', () => ({ auth: null, db: null, isFirebaseConfigured: false }));

import { _setLiveConfig } from '../services/geminiService';
import {
    ConversationListener, LISTENERS, buildHelpPrompt, getAssistHelp, matchesSuggestion, parseHelp,
} from '../services/conversationAssist';

class FakeWebSocket {
    static OPEN = 1;
    static all: FakeWebSocket[] = [];
    readyState = 1;
    binaryType = 'blob';
    sent: any[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onerror: ((ev: unknown) => void) | null = null;
    onclose: ((ev: unknown) => void) | null = null;
    constructor(public url: string) { FakeWebSocket.all.push(this); setTimeout(() => this.onopen?.(), 0); }
    send(data: string) { this.sent.push(JSON.parse(data)); }
    close() { this.readyState = 3; }
    addEventListener() { /* lease bookkeeping; not needed here */ }
    server(msg: unknown) { this.onmessage?.({ data: JSON.stringify(msg) }); }
}

const context = { nativeLanguage: 'English', learnLanguage: 'Spanish', level: 'Beginner', history: [], lastReplies: [] as string[] };

describe('conversation listener', () => {
    beforeEach(() => {
        FakeWebSocket.all = [];
        vi.stubGlobal('WebSocket', FakeWebSocket);
        _setLiveConfig({ devApiKey: 'dev-key' });
    });
    afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

    const connected = async (cb: any) => {
        const listener = new ConversationListener(cb, 'Yucatec Mayan', 'English');
        const ready = (listener as any).connect();
        await vi.waitFor(() => expect(FakeWebSocket.all[0]?.sent.length).toBe(1));
        const ws = FakeWebSocket.all[0];
        ws.server({ setupComplete: {} });
        await ready;
        return { listener, ws };
    };

    it('asks a silent Live model for live transcription only', async () => {
        const { ws } = await connected({ onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() });
        const setup = ws.sent[0].setup;
        expect(setup.model).toBe(`models/${LISTENERS[0].model}`);
        expect(setup.inputAudioTranscription).toEqual({});
        expect(setup.systemInstruction.parts[0].text).toMatch(/never speak/i);
    });

    it('names the languages it will hear, and drops the hint if it is refused', async () => {
        const listener = new ConversationListener({ onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() }, 'Spanish', 'English');
        const ready = (listener as any).connect();
        await vi.waitFor(() => expect(FakeWebSocket.all[0]?.sent.length).toBe(1));
        expect(FakeWebSocket.all[0].sent[0].setup.inputAudioTranscription).toEqual({ languageCodes: ['es', 'en'] });
        FakeWebSocket.all[0].onclose!({ code: 1007 });
        await vi.waitFor(() => expect(FakeWebSocket.all[1]?.sent.length).toBe(1));
        expect(FakeWebSocket.all[1].sent[0].setup.inputAudioTranscription).toEqual({});
        FakeWebSocket.all[1].server({ setupComplete: {} });
        await ready;
    });

    it('shows words as they come and finishes a sentence when the speaker pauses', async () => {
        const cb = { onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() };
        const { ws } = await connected(cb);
        vi.useFakeTimers();
        ws.server({ serverContent: { inputTranscription: { text: '¿Quieres ' } } });
        ws.server({ serverContent: { inputTranscription: { text: 'algo de beber?' } } });
        expect(cb.onPartial).toHaveBeenLastCalledWith('¿Quieres algo de beber?');
        expect(cb.onSentence).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1300);
        expect(cb.onSentence).toHaveBeenCalledWith('¿Quieres algo de beber?');
    });

    it('falls back to the older listener, with its own sensitivity, when the first cannot start', async () => {
        const listener = new ConversationListener({ onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() }, 'Spanish', 'English');
        const ready = (listener as any).connect();
        for (let i = 0; i < LISTENERS.length; i++) {
            await vi.waitFor(() => expect(FakeWebSocket.all[i]?.sent.length).toBe(1));
            const { setup } = FakeWebSocket.all[i].sent[0];
            expect(setup.model).toBe(`models/${LISTENERS[i].model}`);
            expect(setup.realtimeInputConfig.automaticActivityDetection.startOfSpeechSensitivity).toBe(LISTENERS[i].startOfSpeechSensitivity);
            FakeWebSocket.all[i].onclose!({ code: 1011 });
        }
        await expect(ready).rejects.toThrow('Could not start listening');
    });

    it('uses the sensitivity measured for the model', async () => {
        const { ws } = await connected({ onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() });
        expect(ws.sent[0].setup.realtimeInputConfig.automaticActivityDetection.startOfSpeechSensitivity).toBe('START_SENSITIVITY_HIGH');
    });

    it.each(['<noise>', ' .', 'こんにちは'])('never reports %s as something said', async text => {
        const cb = { onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() };
        const { ws } = await connected(cb);
        ws.server({ serverContent: { inputTranscription: { text } } });
        ws.server({ serverContent: { turnComplete: true } });
        expect(cb.onSentence).not.toHaveBeenCalled();
        expect(cb.onPartial).toHaveBeenLastCalledWith('');
    });

    it('finishes a sentence at the end of a turn', async () => {
        const cb = { onPartial: vi.fn(), onSentence: vi.fn(), onError: vi.fn() };
        const { ws } = await connected(cb);
        ws.server({ serverContent: { inputTranscription: { text: 'Son cinco euros.' } } });
        ws.server({ serverContent: { turnComplete: true } });
        expect(cb.onSentence).toHaveBeenCalledWith('Son cinco euros.');
    });
});

describe('reply help', () => {
    it('recognizes when the learner says one of the suggested replies', () => {
        const replies = ['Sí, un café, por favor.', 'No, gracias.', '¿Qué me recomienda?'];
        expect(matchesSuggestion('si un cafe por favor', replies)).toBe(true);
        expect(matchesSuggestion('No gracias', replies)).toBe(true);
        expect(matchesSuggestion('¿Quieres algo de beber?', replies)).toBe(false);
    });

    it('parses the model answer and keeps at most three replies', () => {
        const help = parseHelp(JSON.stringify({
            speaker: 'them', translation: 'Do you want something to drink?',
            replies: [{ text: 'Sí, un café.', meaning: 'Yes, a coffee.', sounds: 'see, oon kah-FEH' }, { text: 'No, gracias.', meaning: 'No, thanks.' }, { text: 'Agua, por favor.', meaning: 'Water, please.' }, { text: 'x', meaning: 'y' }],
        }));
        expect(help.speaker).toBe('them');
        expect(help.replies).toHaveLength(3);
        expect(help.replies[0].sounds).toBe('see, oon kah-FEH');
    });

    it('marks a sentence as yours when it matches a suggestion, whatever the model guessed', async () => {
        const generate = vi.fn().mockResolvedValue(JSON.stringify({ speaker: 'them', translation: 'Yes, a coffee please.', replies: [{ text: 'a', meaning: 'b' }] }));
        const help = await getAssistHelp('Sí, un café, por favor', { ...context, lastReplies: ['Sí, un café, por favor.'] }, generate);
        expect(help.speaker).toBe('me');
        expect(help.replies).toEqual([]);
    });

    const reply = (o: object) => vi.fn().mockResolvedValue(JSON.stringify({ kind: 'conversation', speaker: 'them', translation: 't', replies: [{ text: 'a', meaning: 'b' }], ...o }));

    it('puts one misheard word right, but never shows an invented sentence', async () => {
        const fixed = await getAssistHelp('¿Quiere algo de oler?', context, reply({ meant: '¿Quiere algo de beber?' }));
        expect(fixed.meant).toBe('¿Quiere algo de beber?');
        const invented = await getAssistHelp('Es usted.', context, reply({ meant: '¿De dónde es usted? Habla muy bien español.' }));
        expect(invented).toMatchObject({ kind: 'unclear', translation: '', replies: [] });
        expect(invented.meant).toBeUndefined();
    });

    it('sets background sound aside, unless the learner says it matters', async () => {
        const lyrics = reply({ kind: 'background', meant: '' });
        expect(await getAssistHelp('Hold me tonight', context, lyrics)).toMatchObject({ kind: 'background', replies: [] });
        const used = await getAssistHelp('Hold me tonight', { ...context, confirmed: true }, lyrics);
        expect(used.kind).toBe('conversation');
        expect(used.replies).toHaveLength(1);
    });

    it('asks for simple replies with pronunciation for beginners', () => {
        const prompt = buildHelpPrompt('¿Quieres algo de beber?', context);
        expect(prompt).toMatch(/2 to 6 words/);
        expect(prompt).toMatch(/"sounds"/);
        expect(buildHelpPrompt('x', { ...context, level: 'Advanced' })).not.toMatch(/"sounds"/);
    });
});

describe('reply help timing', () => {
    const answer = (replies: string[]) => JSON.stringify({ speaker: 'them', translation: 't', replies: replies.map(text => ({ text, meaning: 'm' })) });

    it('prefers the better model when it answers in time', async () => {
        const generate = vi.fn((models: string[]) => Promise.resolve(answer([models[0] === 'gemini-helium' ? 'Un agua, por favor.' : 'Una agua, por favor.'])));
        const help = await getAssistHelp('¿Quiere algo de beber?', context, generate as any, 200);
        expect(help.replies[0].text).toBe('Un agua, por favor.');
    });

    it('uses the fast model when the better one is too slow', async () => {
        const generate = vi.fn((models: string[]) => models[0] === 'gemini-helium'
            ? new Promise(r => setTimeout(() => r(answer(["slow"])), 4000))
            : Promise.resolve(answer(['fast'])));
        const started = Date.now();
        const help = await getAssistHelp('¿Quiere algo de beber?', context, generate as any, 100);
        expect(help.replies[0].text).toBe('fast');
        expect(Date.now() - started).toBeLessThan(2500);
    });

    it('fails only when both models fail', async () => {
        const generate = vi.fn(() => Promise.reject(new Error('down')));
        await expect(getAssistHelp('hola', context, generate as any, 50)).rejects.toThrow('down');
    });
});
