import React, { useState, useRef, useEffect } from 'react';
import { PlayIcon, StopIcon } from './icons/Icons';

interface AudioComparisonPlayerProps {
    userAudioUrl: string;
    nativeAudioUrl?: string;
    word?: string;
}

export const AudioComparisonPlayer: React.FC<AudioComparisonPlayerProps> = ({
    userAudioUrl,
    nativeAudioUrl,
    word
}) => {
    const [playing, setPlaying] = useState<'none' | 'user' | 'native'>('none');
    const [userProgress, setUserProgress] = useState(0);
    const [nativeProgress, setNativeProgress] = useState(0);

    const userAudioRef = useRef<HTMLAudioElement>(null);
    const nativeAudioRef = useRef<HTMLAudioElement>(null);

    useEffect(() => {
        const userAudio = userAudioRef.current;
        const nativeAudio = nativeAudioRef.current;

        if (!userAudio) return;

        const handleUserTimeUpdate = () => {
            const progress = (userAudio.currentTime / userAudio.duration) * 100;
            setUserProgress(progress);
        };

        const handleUserEnded = () => {
            setPlaying('none');
            setUserProgress(0);
        };

        const handleNativeTimeUpdate = () => {
            if (nativeAudio) {
                const progress = (nativeAudio.currentTime / nativeAudio.duration) * 100;
                setNativeProgress(progress);
            }
        };

        const handleNativeEnded = () => {
            setPlaying('none');
            setNativeProgress(0);
        };

        userAudio.addEventListener('timeupdate', handleUserTimeUpdate);
        userAudio.addEventListener('ended', handleUserEnded);

        if (nativeAudio) {
            nativeAudio.addEventListener('timeupdate', handleNativeTimeUpdate);
            nativeAudio.addEventListener('ended', handleNativeEnded);
        }

        return () => {
            userAudio.removeEventListener('timeupdate', handleUserTimeUpdate);
            userAudio.removeEventListener('ended', handleUserEnded);
            if (nativeAudio) {
                nativeAudio.removeEventListener('timeupdate', handleNativeTimeUpdate);
                nativeAudio.removeEventListener('ended', handleNativeEnded);
            }
        };
    }, []);

    const playUser = () => {
        const audio = userAudioRef.current;
        if (!audio) return;

        if (playing === 'native') {
            nativeAudioRef.current?.pause();
        }

        if (playing === 'user') {
            audio.pause();
            audio.currentTime = 0;
            setPlaying('none');
            setUserProgress(0);
        } else {
            audio.currentTime = 0;
            audio.play();
            setPlaying('user');
        }
    };

    const playNative = () => {
        const audio = nativeAudioRef.current;
        if (!audio) return;

        if (playing === 'user') {
            userAudioRef.current?.pause();
        }

        if (playing === 'native') {
            audio.pause();
            audio.currentTime = 0;
            setPlaying('none');
            setNativeProgress(0);
        } else {
            audio.currentTime = 0;
            audio.play();
            setPlaying('native');
        }
    };

    const playBoth = async () => {
        if (playing !== 'none') {
            userAudioRef.current?.pause();
            nativeAudioRef.current?.pause();
            setPlaying('none');
            return;
        }

        // Play user first, then native
        const userAudio = userAudioRef.current;
        const nativeAudio = nativeAudioRef.current;

        if (userAudio) {
            userAudio.currentTime = 0;
            setPlaying('user');
            await userAudio.play();

            userAudio.onended = () => {
                if (nativeAudio) {
                    nativeAudio.currentTime = 0;
                    setPlaying('native');
                    nativeAudio.play();
                } else {
                    setPlaying('none');
                }
            };
        }
    };

    const row = (label: string, active: boolean, progress: number, onClick: () => void) => (
        <div className="flex items-center gap-3">
            <button className="btn-icon" onClick={onClick} aria-label={active ? `Stop ${label.toLowerCase()}` : `Play ${label.toLowerCase()}`}>
                {active ? <StopIcon /> : <PlayIcon />}
            </button>
            <div className="flex-1">
                <p className="small font-medium mb-1">{label}</p>
                <div className="meter"><i style={{ width: `${progress || 0}%` }} /></div>
            </div>
        </div>
    );

    return (
        <div className="panel grid gap-3">
            <h3 className="text-xl">Listen back{word && <>: <span className="speech">{word}</span></>}</h3>
            <audio ref={userAudioRef} src={userAudioUrl} preload="auto" />
            {nativeAudioUrl && <audio ref={nativeAudioRef} src={nativeAudioUrl} preload="auto" />}
            {row('You', playing === 'user', userProgress, playUser)}
            {nativeAudioUrl && row('Native speaker', playing === 'native', nativeProgress, playNative)}
            {nativeAudioUrl && <button className="btn" onClick={playBoth}>{playing !== 'none' ? 'Stop' : 'Play one after the other'}</button>}
        </div>
    );
};
