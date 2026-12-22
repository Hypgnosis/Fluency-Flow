import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../services/firebase', () => ({ auth: null, db: null, isFirebaseConfigured: false }));
const user = vi.hoisted(() => ({ uid: 'u1', email: 'a@example.com' }));
vi.mock('../components/AuthModal', () => ({ useAuth: () => ({ user, logout: vi.fn() }) }));
const store = vi.hoisted(() => ({ listSessions: vi.fn(), listMistakes: vi.fn(), setMistakeLearned: vi.fn() }));
vi.mock('../services/sessionManager', () => store);
vi.mock('../services/vocabStore', () => ({ listSavedWords: async () => [], updateSrs: vi.fn() }));

import { ProfileSheet } from '../components/UserProfile';
import { LearningSettingsProvider, VOICES, useLearningSettings } from '../components/shell/LearningSettings';
import { checkAnswer } from '../services/practice';

const mistake = { id: 'm1', incorrect: 'Yo tener dos hermanos', correct: 'Yo tengo dos hermanos', category: 'grammar', language: 'Spanish', times: 2, learned: false, at: 1 };
const session = {
    id: 's1', at: Date.UTC(2026, 11, 20), language: 'Spanish', duration: 120,
    entries: [
        { id: 1, speaker: 'Tutor', text: '¿Tienes hermanos?', isFinal: true },
        { id: 2, speaker: 'You', text: 'Yo tener dos hermanos', isFinal: true },
        { id: 3, speaker: 'Tutor', text: '', isFinal: true, attachment: { kind: 'mistake', incorrect: mistake.incorrect, correct: mistake.correct, category: 'grammar' } },
    ],
};
const open = () => render(<LearningSettingsProvider><ProfileSheet open onClose={() => undefined} /></LearningSettingsProvider>);

describe('checking an answer', () => {
    it.each([
        ['yo tengo dos hermanos.', 'right'], ['Yo tener dos hermanos', 'wrong'], ['', 'wrong'],
    ])('%s is %s', (answer, result) => expect(checkAnswer(answer, mistake.correct)).toBe(result));
    it('points out missing accents', () => expect(checkAnswer('el esta aqui', 'Él está aquí')).toBe('accents'));
    it('does not let a wrong article pass', () => expect(checkAnswer('un manzana', 'una manzana')).toBe('wrong'));
});

describe('progress window', () => {
    beforeEach(() => {
        localStorage.clear();
        store.listSessions.mockResolvedValue([session]);
        store.listMistakes.mockResolvedValue([mistake]);
        store.setMistakeLearned.mockReset().mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('opens a past conversation and practices its mistake', async () => {
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Conversations/ }));
        fireEvent.click(screen.getByRole('button', { name: /Yo tener dos hermanos/ }));
        expect(screen.getByText('¿Tienes hermanos?')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: /Practice this mistake/ }));
        fireEvent.change(screen.getByRole('textbox'), { target: { value: 'yo tengo dos hermanos' } });
        fireEvent.click(screen.getByRole('button', { name: 'Check' }));
        expect(screen.getByText('That’s right!')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'I know this' }));
        expect(await screen.findByText('1 of 1 right')).toBeInTheDocument();
        expect(store.setMistakeLearned).toHaveBeenCalledWith('u1', 'm1', true);
    });

    it('keeps a mistake in practice when saving fails', async () => {
        store.setMistakeLearned.mockRejectedValue(new Error('offline'));
        open();
        fireEvent.click(await screen.findByRole('button', { name: /Mistakes to practice/ }));
        fireEvent.click(screen.getByRole('button', { name: 'I know this' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('could not be saved');
        expect(screen.getByText(mistake.incorrect)).toBeInTheDocument();
    });

    it('says when progress cannot be loaded, and tries again', async () => {
        store.listSessions.mockRejectedValueOnce(new Error('offline'));
        open();
        fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
        await waitFor(() => expect(screen.getByRole('button', { name: /Conversations/ })).toBeInTheDocument());
    });
});

describe('tutor voices', () => {
    it('moves anyone on the removed voice to one that is still offered', () => {
        localStorage.setItem('glossos_voice', 'Puck');
        const Show = () => <p>{useLearningSettings().voice}</p>;
        render(<LearningSettingsProvider><Show /></LearningSettingsProvider>);
        expect(screen.getByText('Kore')).toBeInTheDocument();
        expect(VOICES.map(v => v.id)).not.toContain('Puck');
        cleanup();
    });
});
