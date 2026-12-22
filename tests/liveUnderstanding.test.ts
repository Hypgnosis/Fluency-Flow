import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../services/firebase', () => ({ auth: null, db: null, isFirebaseConfigured: false }));

import { _setLiveConfig, buildTutorInstruction, startLiveSession } from '../services/geminiService';
import { spokenLanguageCodes } from '../services/languages';

/** Answers each setup with whatever `reply` decides: ready, or closed with a code. */
let reply: (setup: any) => number | 'ready';
let setups: any[] = [];
class FakeWebSocket {
    static OPEN = 1;
    readyState = 1;
    binaryType = 'blob';
    onopen: any; onmessage: any; onerror: any; onclose: any;
    constructor() { setTimeout(() => this.onopen?.(), 0); }
    send(data: string) {
        const { setup } = JSON.parse(data);
        setups.push(setup);
        const r = reply(setup);
        setTimeout(() => r === 'ready'
            ? this.onmessage?.({ data: '{"setupComplete":{}}' })
            : this.onclose?.({ code: r, reason: 'languageCodes is not implemented' }), 0);
    }
    close() { /* noop */ }
}
const start = (learning: string, model = 'gemini-3.8-live') => {
    _setLiveConfig({ proxyUrl: '', devApiKey: 'dev-key', model });
    return startLiveSession({ onOpen: vi.fn(), onMessage: vi.fn(), onError: vi.fn(), onClose: vi.fn() }, learning, '', 'Beginner', 'English', 'Puck');
};

describe('understanding the learner', () => {
    beforeEach(() => { setups = []; reply = () => 'ready'; vi.stubGlobal('WebSocket', FakeWebSocket); });
    afterEach(() => vi.unstubAllGlobals());

    it('tells Gemini which languages it will hear and speak', async () => {
        await start('Slovak');
        expect(setups[0].inputAudioTranscription).toEqual({ languageCodes: ['sk', 'en'] });
        expect(setups[0].generationConfig.speechConfig.languageCode).toBe('sk');
    });

    it('does not send a voice language to 2.5 models', async () => {
        await start('Slovak', 'gemini-2.5-flash-native-audio-latest');
        expect(setups[0].generationConfig.speechConfig.languageCode).toBeUndefined();
    });

    it.each([1007, 1008])('retries the same model without hints if it refuses them (%i)', async code => {
        reply = s => (s.inputAudioTranscription.languageCodes ? code : 'ready');
        await start('Slovak');
        expect(setups.map(s => [s.model, s.inputAudioTranscription])).toEqual([
            ['models/gemini-3.8-live', { languageCodes: ['sk', 'en'] }],
            ['models/gemini-3.8-live', {}],
        ]);
    });

    it('moves on to the next model for any other failure', async () => {
        reply = s => (s.model === 'models/gemini-3.8-live' ? 1011 : 'ready');
        await start('Slovak');
        expect(setups.map(s => s.model)).toEqual(['models/gemini-3.8-live', 'models/gemini-3.1-flash-live-preview']);
    });

    it('leaves Yucatec Mayan to automatic detection instead of naming only English', () => {
        expect(spokenLanguageCodes('Yucatec Mayan', 'English')).toEqual([]);
    });

    it('asks again instead of guessing', () => {
        expect(buildTutorInstruction('Slovak', 'English', 'Beginner')).toMatch(/not sure what they said, ask them to say it again/);
    });
});
