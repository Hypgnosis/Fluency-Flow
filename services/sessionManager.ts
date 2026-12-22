import {
    collection,
    addDoc,
    doc,
    getDocs,
    query,
    where,
    orderBy,
    limit,
    Timestamp,
    updateDoc,
    increment
} from 'firebase/firestore';
import { db, auth } from './firebase';
import { TranscriptionEntry } from '../types';

export interface SessionData {
    timestamp: Timestamp;
    language: string;
    duration: number;
    transcriptionSummary: string;
    transcriptions: TranscriptionEntry[];
    totalUtterances: number;
}

export interface MistakeData {
    word: string;
    incorrectForm: string;
    correctForm: string;
    category: 'pronunciation' | 'grammar' | 'vocabulary';
    timestamp: Timestamp;
    timesRepeated: number;
    resolved: boolean;
    language: string;
    /** Why it is wrong, in the learner's own language. */
    explanation?: string;
}

/**
 * Saves a conversation session to Firestore
 */
export async function saveSession(
    transcriptions: TranscriptionEntry[],
    language: string,
    duration: number
): Promise<string | null> {
    if (!auth || !db) {
        console.warn('[GLOSSOS-DB] Firebase not configured, session not saved');
        return null;
    }
    const userId = auth.currentUser?.uid;
    if (!userId) {
        console.warn('[GLOSSOS-DB] No authenticated user, session not saved');
        return null;
    }

    console.log(`[GLOSSOS-DB] Saving session: ${transcriptions.length} entries, ${duration}s, language=${language}`);

    try {
        // Strip non-serializable, oversized, and undefined fields from transcriptions.
        // Firestore rejects ANY field with value `undefined`.
        // - audioUrl: blob URLs are not valid after page unload
        // - sceneImageUrl, sceneImageAlt: decoration, not part of what was said
        const cleanTranscriptions = transcriptions.map(t => {
            const { audioUrl, sceneImageUrl, sceneImageAlt, ...rest } = t as any;
            // JSON round-trip strips all `undefined` values (Firestore requirement)
            return JSON.parse(JSON.stringify(rest));
        });

        const sessionData: SessionData = {
            timestamp: Timestamp.now(),
            language,
            duration,
            transcriptionSummary: transcriptions
                .map(t => `${t.speaker}: ${t.text}`)
                .join('\n'),
            transcriptions: cleanTranscriptions,
            totalUtterances: transcriptions.filter(t => t.speaker === 'You').length
        };

        console.log(`[GLOSSOS-DB] Document payload size: ~${JSON.stringify(sessionData).length} bytes`);

        const docRef = await addDoc(
            collection(db, `users/${userId}/sessions`),
            sessionData
        );

        console.log(`[GLOSSOS-DB] [OK] Session saved: ${docRef.id}`);
        return docRef.id;
    } catch (error) {
        console.error('[GLOSSOS-DB] [ERROR] Error saving session:', error);
        // Re-throw so the caller can surface the error to the user
        throw error;
    }
}

/**
 * Logs a mistake made by the user. Resolves to true when it was written.
 */
export async function logMistake(
    word: string,
    incorrectForm: string,
    correctForm: string,
    category: MistakeData['category'],
    language: string,
    explanation?: string
): Promise<boolean> {
    if (!auth || !db) return false;
    const userId = auth.currentUser?.uid;
    if (!userId) return false;

    try {
        // Check if this mistake already exists
        const mistakesQuery = query(
            collection(db, `users/${userId}/mistakes`),
            where('word', '==', word),
            where('language', '==', language),
            where('resolved', '==', false)
        );

        const existing = await getDocs(mistakesQuery);

        if (!existing.empty) {
            // Increment the count on existing mistake
            const mistakeDoc = existing.docs[0];
            await updateDoc(mistakeDoc.ref, {
                timesRepeated: increment(1),
                timestamp: Timestamp.now()
            });
        } else {
            // Create new mistake entry
            await addDoc(collection(db, `users/${userId}/mistakes`), {
                word,
                incorrectForm,
                correctForm,
                category,
                timestamp: Timestamp.now(),
                timesRepeated: 1,
                resolved: false,
                language,
                ...(explanation ? { explanation } : {})
            });
        }
        return true;
    } catch (error) {
        console.error('Error logging mistake:', error);
        return false;
    }
}

/**
 * Marks the unresolved mistakes with this incorrect form as resolved (used by the tutor's
 * mark_mistake_fixed skill). Resolves to true when at least one was found.
 */
export async function resolveMistakeByForm(incorrectForm: string, language: string): Promise<boolean> {
    if (!auth || !db) return false;
    const userId = auth.currentUser?.uid;
    if (!userId) return false;

    try {
        const matches = await getDocs(query(
            collection(db, `users/${userId}/mistakes`),
            where('incorrectForm', '==', incorrectForm),
            where('language', '==', language),
            where('resolved', '==', false)
        ));
        await Promise.all(matches.docs.map(d => updateDoc(d.ref, { resolved: true })));
        return !matches.empty;
    } catch (error) {
        console.error('Error resolving mistake:', error);
        return false;
    }
}

/**
 * Loads user context including unresolved mistakes and recent progress
 */
export async function loadUserContext(userId: string): Promise<string> {
    if (!db) return '';
    try {
        console.log(`[GLOSSOS-DB] Loading user context for ${userId}`);

        let mistakesSnapshot;
        try {
            // Primary query: requires composite index (resolved + timesRepeated)
            const mistakesQuery = query(
                collection(db, `users/${userId}/mistakes`),
                where('resolved', '==', false),
                orderBy('timesRepeated', 'desc'),
                limit(10)
            );
            mistakesSnapshot = await getDocs(mistakesQuery);
        } catch (indexError: any) {
            // Fallback: if composite index is missing, query without orderBy
            console.warn('[GLOSSOS-DB] Composite index missing, falling back to unordered query:', indexError?.message);
            const fallbackQuery = query(
                collection(db, `users/${userId}/mistakes`),
                where('resolved', '==', false),
                limit(10)
            );
            mistakesSnapshot = await getDocs(fallbackQuery);
        }

        const mistakes = mistakesSnapshot.docs.map(doc => doc.data() as MistakeData);

        if (mistakes.length === 0) {
            console.log('[GLOSSOS-DB] No unresolved mistakes found');
            return '';
        }

        console.log(`[GLOSSOS-DB] Loaded ${mistakes.length} unresolved mistakes`);

        // Format context string
        const mistakesList = mistakes
            .map(m => `- "${m.incorrectForm}" → "${m.correctForm}" (${m.category}, repeated ${m.timesRepeated}x)`)
            .join('\n');

        return `
LEARNER PROFILE - Areas needing improvement:
${mistakesList}

Please adapt your teaching to address these recurring mistakes naturally during conversation.
    `.trim();
    } catch (error) {
        console.error('[GLOSSOS-DB] Error loading user context:', error);
        return '';
    }
}

/**
 * Reads the mistakes back out of the LEARNER PROFILE text built by loadUserContext().
 */
export function parseProfileMistakes(context: string): { incorrect: string; correct: string }[] {
    return [...context.matchAll(/^- "(.+?)" → "(.+?)" \(/gm)].map(m => ({ incorrect: m[1], correct: m[2] }));
}

// ─── Progress window ──────────────────────────────────────────────────────

export interface SavedSession {
    id: string;
    at: number;
    language: string;
    /** Seconds. */
    duration: number;
    entries: TranscriptionEntry[];
}

export interface SavedMistake {
    id: string;
    incorrect: string;
    correct: string;
    category: MistakeData['category'];
    language: string;
    explanation?: string;
    times: number;
    learned: boolean;
    at: number;
}

const millis = (t: unknown): number => (t as Timestamp | undefined)?.toMillis?.() ?? 0;

/** Every saved conversation, newest first. */
export async function listSessions(userId: string): Promise<SavedSession[]> {
    if (!db) return [];
    const snap = await getDocs(collection(db, `users/${userId}/sessions`));
    return snap.docs.map(d => {
        const s = d.data() as SessionData;
        return { id: d.id, at: millis(s.timestamp), language: s.language, duration: s.duration || 0, entries: s.transcriptions ?? [] };
    }).sort((a, b) => b.at - a.at);
}

/** Every mistake the tutor noted, most repeated first. */
export async function listMistakes(userId: string): Promise<SavedMistake[]> {
    if (!db) return [];
    const snap = await getDocs(collection(db, `users/${userId}/mistakes`));
    return snap.docs.map(d => {
        const m = d.data() as MistakeData;
        return {
            id: d.id, incorrect: m.incorrectForm, correct: m.correctForm, category: m.category, language: m.language,
            explanation: m.explanation, times: m.timesRepeated || 1, learned: !!m.resolved, at: millis(m.timestamp),
        };
    }).filter(m => m.incorrect && m.correct).sort((a, b) => b.times - a.times || b.at - a.at);
}

/** Marks a mistake as learned (the tutor stops bringing it up), or puts it back in practice. */
export async function setMistakeLearned(userId: string, mistakeId: string, learned: boolean): Promise<void> {
    if (!db) return;
    await updateDoc(doc(db, `users/${userId}/mistakes/${mistakeId}`), { resolved: learned });
}
