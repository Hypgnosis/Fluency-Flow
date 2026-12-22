/** Checking a learner's own answers in the progress window. No AI involved, so it is free and instant. */
import { normalizeForMatch } from './speechMatch';
import type { SavedMistake, SavedSession } from './sessionManager';

export type AnswerCheck = 'right' | 'accents' | 'wrong';

const plain = (text: string) => text.normalize('NFC').toLocaleLowerCase().replace(/[\p{P}\p{S}]+/gu, ' ').replace(/\s+/g, ' ').trim();

/** Compares an answer with the correct phrase. Capitals and punctuation never count; accents are pointed out. */
export function checkAnswer(answer: string, correct: string): AnswerCheck {
    if (!answer.trim()) return 'wrong';
    if (plain(answer) === plain(correct)) return 'right';
    return normalizeForMatch(answer) === normalizeForMatch(correct) ? 'accents' : 'wrong';
}

/** The saved mistakes that were noted during one conversation. */
export function mistakesIn(session: SavedSession, mistakes: SavedMistake[]): SavedMistake[] {
    const noted = new Set(session.entries.flatMap(e => (e.attachment?.kind === 'mistake' ? [e.attachment.correct.toLowerCase()] : [])));
    return mistakes.filter(m => m.language === session.language && noted.has(m.correct.toLowerCase()));
}
