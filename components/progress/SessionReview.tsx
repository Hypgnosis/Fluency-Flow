import React from 'react';
import type { SavedMistake, SavedSession } from '../../services/sessionManager';
import { mistakesIn } from '../../services/practice';
import { localeFor } from '../../services/languages';
import { SpeakerButton } from '../lens/VocabCardView';
import { SkillAttachmentView } from '../skills/SkillAttachmentView';
import { Button } from '../ui/primitives';

/** A past conversation, with the corrections beside what you said. */
export const SessionReview: React.FC<{ session: SavedSession; mistakes: SavedMistake[]; onPractice: (m: SavedMistake[]) => void }> = ({ session, mistakes, onPractice }) => {
    const locale = localeFor(session.language);
    const noted = mistakesIn(session, mistakes);
    return (
        <>
            {noted.length > 0 && (
                <Button variant="primary" className="mb-6 w-full" onClick={() => onPractice(noted)}>
                    Practice {noted.length === 1 ? 'this mistake' : `these ${noted.length} mistakes`}
                </Button>
            )}
            <div className="flex flex-col gap-4">
                {session.entries.map((e, i) => {
                    if (e.attachment) return <SkillAttachmentView key={i} attachment={e.attachment} learnLanguage={session.language} />;
                    if (e.isNote) return <p key={i} className="self-center text-center text-sm text-slate-400">{e.text}</p>;
                    const mine = e.speaker === 'You';
                    return (
                        <div key={i} className={`flex max-w-[90%] items-center gap-2 ${mine ? 'self-end' : 'self-start'}`}>
                            <div className={mine ? 'rounded-3xl bg-raised px-4 py-2.5' : ''}>
                                <span className="sr-only">{mine ? 'You: ' : 'Tutor: '}</span>
                                <p className="speech text-[17px] text-white" lang={locale}>{e.text}</p>
                            </div>
                            {!mine && <SpeakerButton text={e.text} locale={locale} label="Hear this line" small />}
                        </div>
                    );
                })}
            </div>
        </>
    );
};
