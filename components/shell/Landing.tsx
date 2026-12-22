import React, { Suspense, lazy } from 'react';
import { AuthModal } from '../AuthModal';
import { Wordmark } from '../ui/Logo';

const VoiceMark = lazy(() => import('../VoiceMark'));

/** Signed-out home: what Glossos is, plus sign-in. */
export const Landing: React.FC = () => (
    <div className="auth">
        <section className="auth-hero">
            <Wordmark />
            <div className="art"><Suspense fallback={null}><VoiceMark /></Suspense></div>
            <h1>Learn a language by talking.</h1>
            <p className="mt-4 max-w-[30em] text-lg max-lg:hidden">Real conversations with a tutor who listens, answers and gently corrects you. Then learn the words around you, and polish your writing.</p>
        </section>
        <main className="auth-form">
            <AuthModal />
            <p className="mute small mt-6">© {new Date().getFullYear()} Glossos. For adults 18 and over.</p>
        </main>
    </div>
);
