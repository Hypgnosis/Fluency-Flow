import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Icon } from './ui/Icon';

/** A picture of the place the tutor is describing, shown under its message. */
export const SceneImage: React.FC<{ src: string; alt: string }> = ({ src, alt }) => {
    const [loaded, setLoaded] = useState(false);

    return (
        <motion.figure
            className="mt-3 w-full max-w-md overflow-hidden rounded-2xl border border-white/[0.08] bg-ink-850 shadow-[var(--shadow-card)]"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        >
            <div className="relative aspect-[4/3] w-full overflow-hidden">
                {!loaded && <div className="absolute inset-0 animate-pulse bg-white/[0.04]" />}
                <img
                    src={src}
                    alt={alt}
                    width={960}
                    height={720}
                    decoding="async"
                    onLoad={() => setLoaded(true)}
                    className={`h-full w-full object-cover transition-all duration-700 ${loaded ? 'scale-100 opacity-100' : 'scale-105 opacity-0'}`}
                />
            </div>
            <figcaption className="flex items-center gap-2 border-t border-white/[0.05] px-3.5 py-2.5 text-xs text-slate-400">
                <Icon name="image" size={14} className="text-fair" />
                The scene you are talking about
            </figcaption>
        </motion.figure>
    );
};
