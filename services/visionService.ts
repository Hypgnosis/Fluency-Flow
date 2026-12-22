import { ApiError, GoogleGenAI, ThinkingLevel } from '@google/genai';
import { VocabularyCard } from '../types';

const MODEL = 'gemini-3.8-flash';
const TIMEOUT_MS = 30_000;

/** An error whose message is written for the learner. */
export class VisionError extends Error {}

const SCHEMA = {
    type: 'object',
    properties: {
        found: { type: 'boolean', description: 'False if the photo is too dark, blurry or empty to name one thing with confidence.' },
        word: { type: 'string', description: 'The everyday word in the target language, without an article.' },
        translation: { type: 'string', description: 'The same word in the learner’s own language.' },
        pronunciation: { type: 'string', description: 'IPA without slashes. For Japanese use romaji, for Chinese pinyin with tone marks, for Korean revised romanization.' },
        exampleSentence: { type: 'string', description: 'One short, natural sentence in the target language that uses the word.' },
        partOfSpeech: { type: 'string', description: 'In lowercase, in the learner’s own language. Include the gender if the language has one, e.g. "feminine noun".' },
        difficulty: { type: 'string', enum: ['beginner', 'intermediate', 'advanced'] },
    },
    required: ['found', 'word', 'translation', 'pronunciation', 'exampleSentence', 'partOfSpeech', 'difficulty'],
};

const prompt = (target: string, native: string) => `This photo was taken by someone learning ${target}. Their own language is ${native}.
Name the single main object at the centre of the photo and make a vocabulary card for it.
- Name the object itself, not its brand, its background or any text printed on it.
- Be as specific as an ordinary speaker would be: "mug" rather than "container", "dog" rather than a rare breed name.
- If the main subject is a person, never identify them. Name something they are wearing or holding, or use the general word for a person.
- If you cannot tell what the object is, set found to false and leave the other text empty. Do not guess.`;

function toVisionError(err: unknown): VisionError {
    if (err instanceof VisionError) return err;
    if (err instanceof ApiError) {
        if (err.status === 429) return new VisionError('Too many photos right now. Wait a minute, then try again.');
        if (err.status === 401 || err.status === 403 || (err.status === 400 && /api key/i.test(err.message))) return new VisionError('The camera’s access was rejected. Check the Gemini API key setting.');
        return new VisionError('Word recognition is unavailable right now. Please try again shortly.');
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return new VisionError('You seem to be offline. Check your connection and try again.');
    return new VisionError('We couldn’t read that photo. Please try again.');
}

/** Names the object in a photo and returns a vocabulary card for it. Throws VisionError. */
export async function analyzeImageForVocabulary(
    imageDataUrl: string,
    targetLanguage: string,
    nativeLanguage: string
): Promise<VocabularyCard> {
    const apiKey = process.env.API_KEY;
    if (!apiKey) throw new VisionError('The camera isn’t set up yet: the Gemini API key is missing.');

    const image = imageDataUrl.match(/^data:(image\/[\w.+-]+);base64,(.+)$/);
    if (!image) throw new VisionError('We couldn’t read that photo. Please try again.');

    try {
        const response = await new GoogleGenAI({ apiKey }).models.generateContent({
            model: MODEL,
            contents: [{
                role: 'user',
                parts: [
                    { inlineData: { mimeType: image[1], data: image[2] } },
                    { text: prompt(targetLanguage, nativeLanguage) },
                ],
            }],
            config: {
                responseMimeType: 'application/json',
                responseJsonSchema: SCHEMA,
                thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
                abortSignal: AbortSignal.timeout(TIMEOUT_MS),
            },
        });

        const result = JSON.parse(response.text ?? '');
        if (!result.found || !result.word?.trim() || !result.translation?.trim()) {
            throw new VisionError('We couldn’t tell what that is. Move closer, find more light, and try again.');
        }

        return {
            id: `vocab_${crypto.randomUUID()}`,
            word: result.word.trim(),
            translation: result.translation.trim(),
            pronunciation: result.pronunciation?.trim().replace(/^[/[]|[/\]]$/g, '') || undefined,
            exampleSentence: result.exampleSentence?.trim() || undefined,
            partOfSpeech: result.partOfSpeech?.trim() || undefined,
            difficulty: result.difficulty,
            imageDataUrl,
            timestamp: Date.now(),
            language: targetLanguage,
        };
    } catch (err) {
        console.error('[GLOSSOS] Vision error:', err);
        throw toVisionError(err);
    }
}
