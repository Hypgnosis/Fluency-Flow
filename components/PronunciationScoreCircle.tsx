import React from 'react';

/** Accepts the API's 0-5 quality score, or a 0-1 fraction. */
const PronunciationScore: React.FC<{ score: number }> = ({ score }) => {
    const percent = Math.round(Math.min(score > 1 ? score / 5 : score, 1) * 100);
    const [tone, label] = percent < 60 ? ['bad', 'Needs work'] : percent < 80 ? ['fair', 'Getting there'] : ['good', 'Clear'];
    return <span className={`small font-semibold ${tone}`} title="Pronunciation score">{label}, {percent}%</span>;
};

export default PronunciationScore;
