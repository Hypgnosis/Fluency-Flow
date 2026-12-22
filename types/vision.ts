export interface VocabularyCard {
    id: string;
    word: string;                    // Target language word
    translation: string;             // In the learner's own language
    pronunciation?: string;          // IPA or phonetic guide
    exampleSentence?: string;       // Usage example
    imageDataUrl?: string;          // Captured photo of object
    partOfSpeech?: string;          // noun, verb, adjective, etc.
    difficulty?: 'beginner' | 'intermediate' | 'advanced';
    timestamp: number;
    language: string;
}

export interface CameraState {
    isActive: boolean;
    hasPermission: boolean;
    error: string | null;
    facingMode: 'user' | 'environment';
}
