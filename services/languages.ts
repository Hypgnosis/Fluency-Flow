/**
 * Language metadata shared by the speech services and Lens Teacher.
 * Keys are the English display names used across Glossos (see LANGUAGES in Conversation.tsx).
 */

export interface LanguageInfo {
    /** BCP-47 tag used for speech recognition and synthesis. */
    locale: string;
    /** ISO 639 code. */
    code: string;
    /** Whether the browser is likely to have a speech voice / recognizer for it. */
    speechSupported: boolean;
}

const LANGUAGE_INFO: Record<string, LanguageInfo> = {
    english: { locale: 'en-US', code: 'en', speechSupported: true },
    spanish: { locale: 'es-MX', code: 'es', speechSupported: true },
    french: { locale: 'fr-FR', code: 'fr', speechSupported: true },
    german: { locale: 'de-DE', code: 'de', speechSupported: true },
    italian: { locale: 'it-IT', code: 'it', speechSupported: true },
    japanese: { locale: 'ja-JP', code: 'ja', speechSupported: true },
    portuguese: { locale: 'pt-BR', code: 'pt', speechSupported: true },
    korean: { locale: 'ko-KR', code: 'ko', speechSupported: true },
    chinese: { locale: 'zh-CN', code: 'zh', speechSupported: true },
    russian: { locale: 'ru-RU', code: 'ru', speechSupported: true },
    slovak: { locale: 'sk-SK', code: 'sk', speechSupported: true },
    'yucatec mayan': { locale: 'yua', code: 'yua', speechSupported: false },
};

export function getLanguageInfo(name: string): LanguageInfo {
    return LANGUAGE_INFO[name.trim().toLowerCase()] ?? { locale: 'en-US', code: 'en', speechSupported: false };
}

/** Gemini Live names a few languages differently, and does not list Yucatec Mayan at all. */
const LIVE_CODES: Record<string, string | undefined> = { zh: 'zh-Hans', pt: 'pt-BR', yua: undefined };

/** Language code for a Gemini Live session, or undefined if Gemini has to work it out by itself. */
export function liveLanguageCode(name: string): string | undefined {
    const info = LANGUAGE_INFO[name.trim().toLowerCase()];
    if (!info) return undefined;
    return info.code in LIVE_CODES ? LIVE_CODES[info.code] : info.code;
}

/** The languages a learner may speak in a session. Empty if any of them cannot be named to Gemini. */
export function spokenLanguageCodes(learning: string, native: string): string[] {
    const codes = [...new Set([learning, native])].map(liveLanguageCode);
    return codes.every((c): c is string => !!c) ? codes : [];
}

export function localeFor(name: string): string {
    return getLanguageInfo(name).locale;
}

/** English name of the language a locale belongs to ("es-MX" -> "Spanish"), if Glossos knows it. */
export function languageNameForLocale(locale: string): string | undefined {
    const code = locale.toLowerCase().split(/[-_]/)[0];
    const key = Object.keys(LANGUAGE_INFO).find(k => LANGUAGE_INFO[k].code === code);
    return key?.replace(/\b\w/g, c => c.toUpperCase());
}

export function languageCode(name: string): string {
    return getLanguageInfo(name).code;
}
