import React, { useState, useEffect, Suspense, lazy } from 'react';
import Conversation, { View } from './components/Conversation';
import { AuthProvider, useAuth, AuthModal } from './components/AuthModal';
import { UserProfile } from './components/UserProfile';
import { Mark } from './components/icons/Icons';

const OnboardingPage = lazy(() => import('./components/OnboardingPage'));

const AppContent: React.FC = () => {
  const { user, loading } = useAuth();
  const [view, setView] = useState<View>('talk');
  const [talking, setTalking] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [onboarded, setOnboarded] = useState(false);
  const [savedLangs, setSavedLangs] = useState<{ native: string; learning: string } | null>(null);

  // Check onboarding status
  useEffect(() => {
    if (user && !user.isAnonymous) {
      const done = localStorage.getItem('glossos_onboarded');
      if (done === 'true') {
        setOnboarded(true);
        const native = localStorage.getItem('glossos_native_lang') || 'English';
        const learning = localStorage.getItem('glossos_learning_lang') || 'Spanish';
        setSavedLangs({ native, learning });
      }
    } else if (user && user.isAnonymous) {
      // Guest users skip onboarding
      setOnboarded(true);
    }
  }, [user]);

  const loadingScreen = <div className="loading"><span className="spinner" role="status" aria-label="Loading" /></div>;

  if (loading) return loadingScreen;
  if (!user) return <AuthModal />;

  if (!onboarded) {
    return (
      <Suspense fallback={loadingScreen}>
        <OnboardingPage onComplete={(native, learning) => {
          setSavedLangs({ native, learning });
          setOnboarded(true);
        }} />
      </Suspense>
    );
  }

  const name = user.isAnonymous ? 'Guest' : (user.displayName?.split(' ')[0] || user.email?.split('@')[0] || 'You');
  const tab = (id: View, label: string) => (
    <button aria-current={view === id ? 'page' : undefined} disabled={talking} title={talking ? 'End the conversation first' : undefined} onClick={() => setView(id)}>{label}</button>
  );

  return (
    <div className="shell">
      <header className="top">
        <div className="brand"><Mark /><span>Glossos</span></div>
        <nav className="tabs" aria-label="Main">{tab('talk', 'Talk')}{tab('words', 'Words')}</nav>
        <button className="me" onClick={() => setShowProfile(true)} aria-label="Your progress">
          <span>{name}</span><span className="avatar">{name[0]}</span>
        </button>
      </header>
      <Conversation
        view={view}
        onViewChange={setView}
        onActiveChange={setTalking}
        defaultNativeLanguage={savedLangs?.native}
        defaultLearningLanguage={savedLangs?.learning}
      />
      {showProfile && <UserProfile onClose={() => setShowProfile(false)} />}
    </div>
  );
};

const App: React.FC = () => {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
};

export default App;
