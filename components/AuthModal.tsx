import React, { useState, useEffect } from 'react';
import { describeAuthError } from '../utils/authErrors';
import {
    signInAnonymously,
    signInWithPopup,
    signOut,
    GoogleAuthProvider,
    User,
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
} from 'firebase/auth';
import { Icon } from './ui/Icon';
import { auth, isFirebaseConfigured } from '../services/firebase';

interface AuthContextType {
    user: User | null;
    loading: boolean;
    /** Resolve to the signed-in user's id. */
    signInWithGoogle: () => Promise<string | undefined>;
    signInAsGuest: () => Promise<string | undefined>;
    logout: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextType>({
    user: null,
    loading: true,
    signInWithGoogle: async () => undefined,
    signInAsGuest: async () => undefined,
    logout: async () => { }
});

export const useAuth = () => React.useContext(AuthContext);

/**
 * Google's Gemini API terms require users to be 18 or older. The sign-in card asks for that, and
 * remembers which account confirmed it, so the app can record it on the account right after.
 */
const ADULT_KEY = 'glossos_adult_uid';
export function rememberAdult(uid: string | undefined) {
    if (!uid) return;
    try { localStorage.setItem(ADULT_KEY, uid); } catch { /* storage unavailable */ }
}
export function confirmedAdultHere(uid: string | undefined): boolean {
    try { return !!uid && localStorage.getItem(ADULT_KEY) === uid; } catch { return false; }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Local development only (stripped from production builds): ?ui-preview shows the signed-in
        // app with a stand-in user, so screens can be reviewed without signing in.
        if (process.env.GLOSSOS_DEV_PREVIEW && new URLSearchParams(window.location.search).has('ui-preview')) {
            const params = new URLSearchParams(window.location.search);
            if (params.has('onboarding')) localStorage.removeItem('glossos_onboarded');
            else localStorage.setItem('glossos_onboarded', 'true');
            setUser(params.has('signed-out') ? null : ({
                uid: 'ui-preview', isAnonymous: false, displayName: 'Alex Rivera', email: 'alex@example.com',
            } as any as User));
            setLoading(false);
            return;
        }
        if (!isFirebaseConfigured || !auth) {
            // Firebase not configured — create a mock guest user so the app works
            console.warn('Firebase not configured, using mock guest user');
            setUser({
                uid: 'local-guest-' + Date.now(),
                isAnonymous: true,
                displayName: 'Guest',
                email: null,
            } as any as User);
            setLoading(false);
            return;
        }

        const unsubscribe = onAuthStateChanged(auth, (user) => {
            setUser(user);
            setLoading(false);
        });

        return unsubscribe;
    }, []);

    const signInWithGoogle = async () => {
        if (!auth) {
            throw new Error('Firebase is not configured. Please set FIREBASE_* environment variables.');
        }
        try {
            const provider = new GoogleAuthProvider();
            return (await signInWithPopup(auth, provider)).user.uid;
        } catch (error) {
            console.error('Error signing in with Google:', error);
            throw error;
        }
    };

    const signInAsGuest = async () => {
        if (!auth) {
            throw new Error('Firebase is not configured. Please set FIREBASE_* environment variables.');
        }
        try {
            return (await signInAnonymously(auth)).user.uid;
        } catch (error) {
            console.error('Error signing in anonymously:', error);
            throw error;
        }
    };

    const logout = async () => {
        if (!auth) {
            console.warn('Firebase not configured, clearing local user state');
            setUser(null);
            return;
        }
        try {
            await signOut(auth);
        } catch (error) {
            console.error('Error signing out:', error);
            throw error;
        }
    };

    return (
        <AuthContext.Provider value={{ user, loading, signInWithGoogle, signInAsGuest, logout }}>
            {children}
        </AuthContext.Provider>
    );
};

export const AuthModal: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
    const { signInWithGoogle, signInAsGuest } = useAuth();
    const [isRegistering, setIsRegistering] = useState(false);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [adult, setAdult] = useState(false);
    const [ageMissing, setAgeMissing] = useState(false);

    /** Every way in needs the 18+ box ticked first. */
    const needsAge = () => {
        if (adult) return false;
        setAgeMissing(true);
        setError('Please confirm you are 18 or older to continue.');
        return true;
    };

    const handleGoogleSignIn = async () => {
        if (needsAge()) return;
        setLoading(true);
        setError(null);
        try {
            rememberAdult(await signInWithGoogle());
            onClose?.();
        } catch (err) {
            setError(describeAuthError(err, 'google'));
        } finally {
            setLoading(false);
        }
    };

    const handleGuestSignIn = async () => {
        if (needsAge()) return;
        setLoading(true);
        setError(null);
        try {
            rememberAdult(await signInAsGuest());
            onClose?.();
        } catch (err) {
            setError(describeAuthError(err, 'guest'));
        } finally {
            setLoading(false);
        }
    };

    const handleEmailAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!auth) {
            setError('Firebase is not configured.');
            return;
        }
        if (!email || !password) {
            setError('Please enter both email and password.');
            return;
        }
        if (needsAge()) return;

        setLoading(true);
        setError(null);

        try {
            const cred = isRegistering
                ? await createUserWithEmailAndPassword(auth, email, password)
                : await signInWithEmailAndPassword(auth, email, password);
            rememberAdult(cred.user.uid);
            onClose?.();
        } catch (err: any) {
            console.error('Email auth error:', err);
            setError(describeAuthError(err, isRegistering ? 'email-sign-up' : 'email-sign-in'));
        } finally {
            setLoading(false);
        }
    };

    const title = isRegistering ? 'Create your account' : 'Log in';
    const card = (
        <div className="relative w-full max-w-[380px]">
            <h2>{title}</h2>
            {error && <div role="alert" className="notice mb-4 text-sm">{error}</div>}

            <label className="adult" data-missing={ageMissing && !adult}>
                <input
                    type="checkbox"
                    checked={adult}
                    onChange={(e) => { setAdult(e.target.checked); if (e.target.checked) { setAgeMissing(false); setError(null); } }}
                />
                <span>
                    <b className="font-semibold">I am 18 or older.</b>{' '}
                    <span className="mute">Glossos uses Google’s Gemini AI, which is only for adults.</span>
                </span>
            </label>

            <form onSubmit={handleEmailAuth}>
                <label className="field"><span>Email</span>
                    <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </label>
                <label className="field"><span>Password{isRegistering ? ' (6 or more characters)' : ''}</span>
                    <input type="password" autoComplete={isRegistering ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
                </label>
                <button type="submit" disabled={loading} className="btn btn-gold btn-wide mt-2">
                    {loading ? 'One moment…' : isRegistering ? 'Create account' : 'Log in'}
                </button>
            </form>

            <div className="or">or</div>
            <div className="grid gap-3">
                <button type="button" onClick={handleGoogleSignIn} disabled={loading} className="btn btn-wide">
                    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                        <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                        <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                        <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                    Continue with Google
                </button>
                <button type="button" onClick={handleGuestSignIn} disabled={loading} className="btn btn-wide">Continue as guest</button>
            </div>

            <p className="mute mt-5 text-center">
                {isRegistering ? 'Already have an account?' : 'New here?'}{' '}
                <button type="button" onClick={() => { setIsRegistering(!isRegistering); setError(null); }} className="link min-h-11 text-white">
                    {isRegistering ? 'Log in' : 'Create an account'}
                </button>
            </p>
        </div>
    );

    if (!onClose) return card;
    return (
        <div className="auth-form fixed inset-0 z-50 overflow-y-auto bg-ground">
            <button type="button" onClick={onClose} aria-label="Close" className="btn-icon absolute right-4 top-4"><Icon name="x" /></button>
            {card}
        </div>
    );
};
