export interface Language {
    name: string;
    /** What speakers call the language. */
    endonym: string;
    /** A simple hello, shown large as the learner's first word. */
    hello: string;
    /** BCP 47 tag, so browsers pick the right glyphs and screen readers the right voice. */
    tag: string;
}

export const LANGUAGES: Language[] = [
    { name: 'English', endonym: 'English', hello: 'Hello', tag: 'en' },
    { name: 'Spanish', endonym: 'Español', hello: 'Hola', tag: 'es' },
    { name: 'French', endonym: 'Français', hello: 'Bonjour', tag: 'fr' },
    { name: 'German', endonym: 'Deutsch', hello: 'Hallo', tag: 'de' },
    { name: 'Italian', endonym: 'Italiano', hello: 'Ciao', tag: 'it' },
    { name: 'Japanese', endonym: '日本語', hello: 'こんにちは', tag: 'ja' },
    { name: 'Portuguese', endonym: 'Português', hello: 'Olá', tag: 'pt' },
    { name: 'Korean', endonym: '한국어', hello: '안녕하세요', tag: 'ko' },
    { name: 'Chinese', endonym: '中文', hello: '你好', tag: 'zh' },
    { name: 'Russian', endonym: 'Русский', hello: 'Привет', tag: 'ru' },
    { name: 'Slovak', endonym: 'Slovenčina', hello: 'Ahoj', tag: 'sk' },
    { name: 'Yucatec Mayan', endonym: "Maaya t'aan", hello: 'Bix a beel', tag: 'yua' },
];

export const getLanguage = (name: string): Language =>
    LANGUAGES.find(l => l.name === name) ?? LANGUAGES[0];

/** Codes Gemini Live uses where they differ from `tag`. It does not list Yucatec Mayan at all. */
const LIVE_CODES: Record<string, string | undefined> = { zh: 'zh-Hans', pt: 'pt-BR', yua: undefined };

export const liveLanguageCode = (name: string): string | undefined => {
    const tag = LANGUAGES.find(l => l.name === name)?.tag;
    return tag && tag in LIVE_CODES ? LIVE_CODES[tag] : tag;
};

/** The languages a learner may speak in a session. Empty if any of them cannot be named to Gemini. */
export const spokenLanguageCodes = (learning: string, native: string): string[] => {
    const codes = [...new Set([learning, native])].map(liveLanguageCode);
    return codes.every((c): c is string => !!c) ? codes : [];
};

export const LEVELS = [
    { value: 'Beginner', label: 'a beginner' },
    { value: 'Intermediate', label: 'an intermediate' },
    { value: 'Advanced', label: 'an advanced' },
];

export const VOICES = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede'];
