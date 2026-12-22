import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Mark } from './icons/Icons';

interface VoiceMarkProps {
    /** 0 to about 1.5; the two halves of the ring open with it, like a mouth. */
    volume?: number;
    /** The tutor is talking: the mark moves on its own. */
    speaking?: boolean;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const EXTRUDE = { depth: 0.34, bevelEnabled: true, bevelSize: 0.035, bevelThickness: 0.05, bevelSegments: 6, curveSegments: 72 };
const OUTER = 1.47;
const INNER = 1.15;

/** One side of the ring, cut vertically at x = `cut` so it clears the centre bar. */
function halfRing(cutTop: number, cutBottom: number) {
    const s = new THREE.Shape();
    s.absarc(0, 0, OUTER, -Math.acos(cutBottom / OUTER), Math.acos(cutTop / OUTER), false);
    s.absarc(0, 0, INNER, Math.acos(cutTop / INNER), -Math.acos(cutBottom / INNER), true);
    s.closePath();
    return new THREE.ExtrudeGeometry(s, EXTRUDE);
}

function bar() {
    const s = new THREE.Shape();
    s.moveTo(0, 1.84); s.lineTo(0.16, 1.68); s.lineTo(0.16, -1.68);
    s.lineTo(0, -1.84); s.lineTo(-0.16, -1.68); s.lineTo(-0.16, 1.68);
    s.closePath();
    return new THREE.ExtrudeGeometry(s, EXTRUDE);
}

function Environment() {
    const { gl, scene } = useThree();
    useEffect(() => {
        const pmrem = new THREE.PMREMGenerator(gl);
        const target = pmrem.fromScene(new RoomEnvironment(), 0.03);
        scene.environment = target.texture;
        return () => { scene.environment = null; target.dispose(); pmrem.dispose(); };
    }, [gl, scene]);
    return null;
}

function Scene({ volume = 0, speaking = false }: VoiceMarkProps) {
    const group = useRef<THREE.Group>(null!);
    const left = useRef<THREE.Mesh>(null!);
    const right = useRef<THREE.Mesh>(null!);
    const open = useRef(0);
    const still = useMemo(reducedMotion, []);

    const [rightGeo, leftGeo, barGeo] = useMemo(() => {
        const l = halfRing(0.28, 0.28);
        l.rotateZ(Math.PI);
        return [halfRing(0.28, 0.16), l, bar()];
    }, []);
    useEffect(() => () => { rightGeo.dispose(); leftGeo.dispose(); barGeo.dispose(); }, [rightGeo, leftGeo, barGeo]);

    useFrame(({ clock, pointer }, delta) => {
        const t = clock.elapsedTime;
        const talk = speaking ? 0.35 + 0.3 * Math.abs(Math.sin(t * 7.1) * Math.sin(t * 3.3)) : 0;
        const ease = 1 - Math.exp(-delta * 12);
        open.current += (Math.min(Math.max(volume, talk), 1) - open.current) * ease;
        left.current.position.x = -open.current * 0.38;
        right.current.position.x = open.current * 0.38;
        if (still) return;
        const slow = 1 - Math.exp(-delta * 3);
        group.current.rotation.y += (-0.42 + Math.sin(t * 0.5) * 0.28 + pointer.x * 0.45 - group.current.rotation.y) * slow;
        group.current.rotation.x += (0.1 + Math.sin(t * 0.37) * 0.07 - pointer.y * 0.25 - group.current.rotation.x) * slow;
        group.current.position.y = Math.sin(t * 0.8) * 0.05;
    });

    const material = <meshPhysicalMaterial color="#1d1710" roughness={0.24} metalness={0.35} clearcoat={1} clearcoatRoughness={0.08} envMapIntensity={1.1} />;

    return (
        <>
            <Environment />
            <directionalLight position={[-3, 5, 5]} intensity={2.4} color="#fff3d6" />
            <group ref={group} rotation={[0.1, -0.42, 0]}>
                <mesh ref={left} geometry={leftGeo}>{material}</mesh>
                <mesh ref={right} geometry={rightGeo}>{material}</mesh>
                <mesh geometry={barGeo}>{material}</mesh>
            </group>
        </>
    );
}

/** Falls back to the flat mark where WebGL is unavailable. */
class Fallback extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
    declare props: { children: React.ReactNode };
    state = { failed: false };
    static getDerivedStateFromError() { return { failed: true }; }
    render() { return this.state.failed ? <Mark className="voice-mark-flat" /> : this.props.children; }
}

const VoiceMark: React.FC<VoiceMarkProps> = (props) => (
    <div className="voice-mark" aria-hidden="true">
        <Fallback>
            <Canvas camera={{ position: [0, 0, 7], fov: 36 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
                <Scene {...props} />
            </Canvas>
        </Fallback>
    </div>
);

export default VoiceMark;
