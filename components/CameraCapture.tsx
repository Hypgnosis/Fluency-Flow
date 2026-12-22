import React, { useState, useRef, useEffect } from 'react';
import { CameraState } from '../types';
import { CloseIcon, FlipIcon } from './icons/Icons';

interface CameraCaptureProps {
    onCapture: (imageDataUrl: string) => void;
    onClose: () => void;
    isActive: boolean;
}

export const CameraCapture: React.FC<CameraCaptureProps> = ({ onCapture, onClose, isActive }) => {
    const [cameraState, setCameraState] = useState<CameraState>({
        isActive: false,
        hasPermission: false,
        error: null,
        facingMode: 'environment'
    });
    const [captureFlash, setCaptureFlash] = useState(false);

    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const streamRef = useRef<MediaStream | null>(null);

    useEffect(() => {
        // Each start can be superseded (camera switched, view closed) while it is still opening.
        const attempt = { cancelled: false };
        if (isActive) startCamera(attempt);

        return () => {
            attempt.cancelled = true;
            stopCamera();
        };
    }, [isActive, cameraState.facingMode]);

    const startCamera = async (attempt: { cancelled: boolean }) => {
        try {
            const constraints = {
                video: {
                    facingMode: cameraState.facingMode,
                    width: { ideal: 1280 },
                    height: { ideal: 720 }
                }
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);
            if (attempt.cancelled) {
                stream.getTracks().forEach(track => track.stop());
                return;
            }
            streamRef.current = stream;

            if (videoRef.current) {
                videoRef.current.srcObject = stream;
                await videoRef.current.play();
            }

            setCameraState(prev => ({
                ...prev,
                isActive: true,
                hasPermission: true,
                error: null
            }));
        } catch (err) {
            if (attempt.cancelled) return;
            console.error('Camera access error:', err);
            const errorMessage = err instanceof Error
                ? err.message.includes('Permission denied')
                    ? 'Camera permission denied. Please allow camera access in your browser settings.'
                    : err.message
                : 'Failed to access camera';

            setCameraState(prev => ({
                ...prev,
                isActive: false,
                hasPermission: false,
                error: errorMessage
            }));
        }
    };

    const stopCamera = () => {
        if (streamRef.current) {
            streamRef.current.getTracks().forEach(track => track.stop());
            streamRef.current = null;
        }

        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }

        setCameraState(prev => ({
            ...prev,
            isActive: false
        }));
    };

    const captureFrame = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;

        if (!video || !canvas || !video.videoWidth) return;

        // The preview is cropped to fill the screen, so take the centre square the learner
        // actually sees around the frame. 1024px is plenty to recognize an object.
        const scale = Math.max(video.clientWidth / video.videoWidth, video.clientHeight / video.videoHeight);
        const side = Math.min(video.clientWidth, video.clientHeight) / scale;
        canvas.width = canvas.height = Math.min(1024, Math.round(side));

        // Draw current video frame to canvas
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, canvas.width, canvas.height);

        // Get image data as base64
        const imageDataUrl = canvas.toDataURL('image/jpeg', 0.9);

        // Flash effect
        setCaptureFlash(true);
        setTimeout(() => setCaptureFlash(false), 200);

        // Callback with captured image
        onCapture(imageDataUrl);
    };

    const toggleCamera = () => {
        setCameraState(prev => ({
            ...prev,
            facingMode: prev.facingMode === 'user' ? 'environment' : 'user'
        }));
    };

    if (!isActive) return null;

    return (
        <div className="camera" role="dialog" aria-modal="true" aria-label="Camera">
            {captureFlash && <div className="absolute inset-0 bg-white pointer-events-none z-10" />}
            <div className="camera-view">
                {cameraState.error ? (
                    <div className="text-center p-8 max-w-md">
                        <h2 className="text-2xl mb-2">The camera isn’t available</h2>
                        <p className="mb-6">{cameraState.error}</p>
                        <button onClick={onClose} className="btn btn-gold">Close</button>
                    </div>
                ) : (
                    <>
                        <video ref={videoRef} playsInline muted />
                        <div className="reticle" />
                        <p className="camera-hint">Put one thing in the frame</p>
                    </>
                )}
            </div>
            <canvas ref={canvasRef} className="hidden" />
            {!cameraState.error && (
                <div className="camera-bar">
                    <button onClick={onClose} className="btn-icon" aria-label="Close camera"><CloseIcon /></button>
                    <button onClick={captureFrame} className="shutter" aria-label="Take photo" />
                    <button onClick={toggleCamera} className="btn-icon" aria-label="Switch camera"><FlipIcon /></button>
                </div>
            )}
        </div>
    );
};
