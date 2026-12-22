export interface TranscriptionEntry {
  id: number;
  speaker: 'You' | 'Tutor';
  text: string;
  isFinal: boolean;
  audioUrl?: string;
  timestamp?: number;
  sceneImageUrl?: string;          // Picture of the place the tutor is describing (scene library)
  sceneImageAlt?: string;          // What that picture shows, for screen readers
  /** A line about the conversation (such as asking for help), not something said. */
  isNote?: boolean;
  attachment?: import('./services/tutorSkills/types').SkillAttachment; // Shown by a Tutor Skill
}
