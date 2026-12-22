export interface TranscriptionEntry {
  id: number;
  speaker: 'You' | 'Tutor';
  text: string;
  isFinal: boolean;
  pronunciationScore?: number;
  audioUrl?: string;
  phoneticAnalysis?: import('./types/phonetics').PronunciationAnalysis;
  timestamp?: number;
  sceneImageUrl?: string;          // Picture of the place the tutor is describing (scene library)
  sceneImageAlt?: string;          // What that picture shows, for screen readers
  /** A line about the conversation (such as asking for help), not something said. */
  isNote?: boolean;
  attachment?: import('./services/tutorSkills/types').SkillAttachment; // Shown by a Tutor Skill
}

// Re-export phonetic types
export type { PhoneticFeedback, PronunciationAnalysis, PhonemeGuide } from './types/phonetics';

// Re-export vision types
export type { VocabularyCard, VisionAnalysisResult, CameraState } from './types/vision';
