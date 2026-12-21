import React, { useState, useEffect } from 'react';
import { useAuth } from './AuthModal';
import { Modal } from './Modal';
import { getUserStats } from '../services/sessionManager';

interface UserStats {
    totalSessions: number;
    totalMinutes: number;
    averagePronunciationScore: number;
    unresolvedMistakes: number;
}

export const UserProfile: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const { user, logout } = useAuth();
    const [stats, setStats] = useState<UserStats | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (user) {
            loadStats();
        }
    }, [user]);

    const loadStats = async () => {
        if (!user) return;
        setLoading(true);
        try {
            const userStats = await getUserStats(user.uid);
            setStats(userStats);
        } catch (error) {
            console.error('Error loading stats:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleLogout = async () => {
        await logout();
        onClose();
    };

    const name = user?.isAnonymous ? 'Guest' : (user?.displayName || user?.email || 'You');
    const figures: [string | number, string][] = stats ? [
        [stats.totalSessions, stats.totalSessions === 1 ? 'conversation' : 'conversations'],
        [stats.totalMinutes, stats.totalMinutes === 1 ? 'minute spoken' : 'minutes spoken'],
        [stats.averagePronunciationScore ? `${stats.averagePronunciationScore}/5` : 'None', 'pronunciation score'],
        [stats.unresolvedMistakes, stats.unresolvedMistakes === 1 ? 'mistake to revisit' : 'mistakes to revisit'],
    ] : [];

    return (
        <Modal title="Your progress" onClose={onClose}>
            <div className="flex items-center gap-3 min-w-0">
                <span className="avatar">{name[0]}</span>
                <div className="min-w-0">
                    <p className="font-semibold truncate">{name}</p>
                    <p className="mute small break-words">{user?.isAnonymous ? 'Create an account to keep your progress' : user?.email}</p>
                </div>
            </div>
            {loading
                ? <div className="grid place-items-center h-48"><span className="spinner" /></div>
                : stats && <div className="stats">{figures.map(([value, label]) => <div key={label}><b>{value}</b><span>{label}</span></div>)}</div>}
            <button className="btn btn-wide" onClick={handleLogout}>Log out</button>
        </Modal>
    );
};
