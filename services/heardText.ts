/**
 * Decides whether a transcript of the learner's voice is fit to show, and listens again if not.
 *
 * Gemini Live writes down what it hears with a separate recogniser. When speech is quiet, cut off or
 * noisy, that recogniser can answer in another language's alphabet, or with "<noise>". Showing that as
 * "your words" is worse than showing nothing, so such text never reaches the screen.
 */
import { encode, encodeWAV } from '../utils/audioUtils';
import { TRANSCRIBE_MODELS, toMono16k } from './audioScribe';
import { generateWithFallback } from './genaiClient';
import { getLanguageInfo } from './languages';

export const UNCLEAR_NOTE = 'Glossos could not make out those words. Try saying them again.';

/** Alphabets besides Latin, which every language here may use for names and loanwords. */
const EXTRA_SCRIPTS: Record<string, string> = {
    ja: '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}',
    zh: '\\p{Script=Han}\\p{Script=Bopomofo}',
    ko: '\\p{Script=Hangul}\\p{Script=Han}',
    ru: '\\p{Script=Cyrillic}',
};

/** Removes recogniser tags such as "<noise>"; empty if no words are left. */
export function cleanHeard(text: string): string {
    const words = text.replace(/<[^<>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    return /[\p{L}\p{N}]/u.test(words) ? words : '';
}

/** Whether every letter belongs to an alphabet used by one of the learner's two languages. */
export function fitsLanguages(text: string, languages: string[]): boolean {
    const extra = languages.map(l => EXTRA_SCRIPTS[getLanguageInfo(l).code] ?? '').join('');
    const allowed = new RegExp(`^[\\p{Script=Latin}\\p{Script=Common}\\p{Script=Inherited}${extra}]*$`, 'u');
    return allowed.test(text);
}

/** The words to show for a transcript, or '' if it cannot be what the learner said. */
export function showableWords(text: string, languages: string[]): string {
    const words = cleanHeard(text);
    return words && fitsLanguages(words, languages) ? words : '';
}

/**
 * The prompt deliberately leaves out what the tutor just said: given that context, models invented a
 * likely answer for recordings that held only noise.
 */
export function relistenPrompt(learning: string, native: string): string {
    const spoken = learning === native ? learning : `${learning} or ${native}`;
    return `A person learning ${learning}, whose own language is ${native}, is speaking with an accent. Write down exactly what they said. `
        + `They speak only ${spoken}, so never use any other language or alphabet. Keep their grammar and word mistakes, but spell every word correctly. `
        + 'Mark words you cannot make out as [inaudible]. Reply with their words only, or with nothing if there is no speech.';
}

/** Second listen, used only when the live transcript was unusable. Returns '' if it is still unclear. */
export async function relisten(samples: Float32Array, sampleRate: number, learning: string, native: string): Promise<string> {
    const audio = toMono16k([samples], sampleRate);
    if (audio.length === 0) return '';
    const data = encode(new Uint8Array(await encodeWAV(audio, 16_000, 1).arrayBuffer()));
    try {
        const text = await generateWithFallback(TRANSCRIBE_MODELS, model => ({
            model,
            contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data } }, { text: relistenPrompt(learning, native) }] }],
            generationConfig: {
                temperature: 0,
                maxOutputTokens: 512,
                ...(/^gemini-2\.5/.test(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
            },
            timeoutMs: 10_000,
        }));
        return /\[inaudible\]/i.test(text) ? '' : showableWords(text, [learning, native]);
    } catch {
        return '';
    }
}
