import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../services/firebase', () => ({ auth: null, db: null, isFirebaseConfigured: false }));
const generate = vi.hoisted(() => vi.fn());
vi.mock('../services/genaiClient', async orig => ({ ...(await orig() as object), generateWithFallback: generate }));

import { reviewTurn, safeRepair } from '../services/tutorSkills/turnReview';
import { cleanHeard, relisten, relistenPrompt, showableWords } from '../services/heardText';

const ES_EN = ['Spanish', 'English'];

describe('what the learner sees as their own words', () => {
    it('keeps their words, mistakes included', () => {
        expect(showableWords('¿Yo tener dos hermanos? Café, 2 pesos…', ES_EN)).toBe('¿Yo tener dos hermanos? Café, 2 pesos…');
    });

    it.each(['वा न्यू', 'こんにちは', '안녕', 'Привет', '你好', 'Hola مرحبا'])('hides %s from a Spanish learner', text => {
        expect(showableWords(text, ES_EN)).toBe('');
    });

    it.each([
        ['コーヒーをください', 'Japanese'], ['你好！你今天怎么样？', 'Chinese'], ['안녕하세요! 잘 지내요?', 'Korean'],
        ['Привет! Как дела?', 'Russian'], ['Ahoj! Ako sa máš?', 'Slovak'], ['Ba’ax ka wa’alik', 'Yucatec Mayan'],
    ])('shows %s to someone learning %s', (text, language) => {
        expect(showableWords(text, [language, 'English'])).toBe(text);
        expect(showableWords('Thank you', [language, 'English'])).toBe('Thank you');
    });

    it('drops recogniser noise marks', () => {
        expect(cleanHeard(' <noise>')).toBe('');
        expect(cleanHeard(' .')).toBe('');
        expect(cleanHeard('Hola <noise> amigo')).toBe('Hola amigo');
    });
});

describe('second listen', () => {
    beforeEach(() => generate.mockReset());
    const listen = () => relisten(new Float32Array(1600), 16_000, 'Spanish', 'English');

    it('uses clear words, and gives up on anything else', async () => {
        generate.mockResolvedValueOnce('Sí, me gusta.');
        expect(await listen()).toBe('Sí, me gusta.');
        generate.mockResolvedValueOnce('वा न्यू');
        expect(await listen()).toBe('');
        generate.mockResolvedValueOnce('Quiero [inaudible]');
        expect(await listen()).toBe('');
        generate.mockRejectedValueOnce(new Error('429'));
        expect(await listen()).toBe('');
    });

    it('names only the two languages', () => {
        expect(relistenPrompt('Spanish', 'English')).toContain('only Spanish or English');
    });
});

describe('repairing misheard words', () => {
    it.each([['I me gusta.', 'Sí, me gusta.'], ['Moi bien, gracias.', 'Muy bien, gracias.']])('%s becomes %s', (said, heard) => {
        expect(safeRepair(said, heard)).toBe(heard);
    });

    it.each([
        ['Yo tener dos hermanos.', 'Yo tengo dos hermanos.'], // verb form
        ['Quiero un manzana.', 'Quiero una manzana.'], // article
        ['Hola', 'Hola, muy bien, gracias.'], // invented words
        ['Me gusta mucho', 'Quiero beber agua fría'], // another sentence
        ['Yo tener hambre', 'yo tener hambre'], // nothing changed
    ])('never turns "%s" into "%s"', (said, heard) => {
        expect(safeRepair(said, heard)).toBe('');
    });

    it('leaves a word the review calls a mistake', () => {
        const mistakes = [{ incorrect: 'I go', correct: 'I went', category: 'grammar', explanation: '' }];
        expect(safeRepair('Yesterday I go home', 'Yesterday I went home', mistakes)).toBe('');
    });

    it('comes back with the review', async () => {
        const review = await reviewTurn({
            learnerText: 'I me gusta.', tutorText: '¡Bien!', previousTutorText: '¿Te gusta?', nativeLanguage: 'English', learnLanguage: 'Spanish', level: 'Beginner',
            profileMistakes: [], knownWords: [], shownCards: [], wants: { mistakes: true, fixed: false, words: false, card: false },
        }, async () => JSON.stringify({ heard: 'Sí, me gusta.', mistakes: [] }));
        expect(review.heard).toBe('Sí, me gusta.');
    });
});
