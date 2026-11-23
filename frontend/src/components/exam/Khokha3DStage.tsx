import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { createKhokha3D, disposeKhokha3D, poseKhokha3D } from "../../lib/khokha3d";
import type { KhokhaMood } from "../../lib/khokha";

export type KhokhaStageStatus = "loading" | "ready" | "error";
type Props = { mood: KhokhaMood; speaking: boolean; turn: { angle: number }; autoRotate: boolean; onStatus: (status: KhokhaStageStatus) => void };

/** Isolated visual studio. It owns and releases its WebGL resources. */
export default function Khokha3DStage({ mood, speaking, turn, autoRotate, onStatus }: Props) {
    const host = useRef<HTMLDivElement>(null), mount = useRef<HTMLDivElement>(null);
    const settings = useRef({ mood, speaking, autoRotate });
    const navigation = useRef<((angle: number) => void) | null>(null);
    const [unavailable, setUnavailable] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => { settings.current = { mood, speaking, autoRotate }; }, [mood, speaking, autoRotate]);
    useEffect(() => {
        const element = host.current, holder = mount.current;
        if (!element || !holder) return;
        // StrictMode replays setup/cleanup. A force-lost WebGL context cannot be
        // synchronously reused on the same canvas: each setup owns a fresh one.
        const surface = document.createElement("canvas");
        surface.setAttribute("aria-label", "مجسم خوخة ثلاثي الأبعاد؛ اسحب لتدويره أو استخدم أزرار الاتجاه");
        holder.appendChild(surface);
        let disposed = false, frame = 0, visible = true, previous = 0, elapsed = 0;
        const cleanup: Array<() => void> = [() => surface.remove()];
        const fail = () => { if (!disposed) { cancelAnimationFrame(frame); setUnavailable(true); onStatus("error"); } };
        queueMicrotask(() => { if (!disposed) { setUnavailable(false); onStatus("loading"); } });
        try {
            const renderer = new THREE.WebGLRenderer({ canvas: surface, antialias: true, alpha: false, powerPreference: "low-power" });
            cleanup.push(() => { renderer.dispose(); renderer.forceContextLoss(); });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
            renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
            renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
            const scene = new THREE.Scene(); scene.background = new THREE.Color("#eee7dc");
            const camera = new THREE.PerspectiveCamera(35, 1, .1, 35); camera.position.set(.24, 1.88, 7.15);
            const controls = new OrbitControls(camera, surface); controls.target.set(0, 1.67, 0);
            controls.enableDamping = true; controls.dampingFactor = .075; controls.enablePan = false;
            controls.minDistance = 4.8; controls.maxDistance = 9; controls.minPolarAngle = .70; controls.maxPolarAngle = 1.78;
            controls.autoRotateSpeed = .8; controls.update(); cleanup.push(() => controls.dispose());
            navigation.current = degrees => {
                const angle = degrees * Math.PI / 180, distance = camera.position.distanceTo(controls.target);
                camera.position.set(Math.sin(angle) * distance, 1.88, Math.cos(angle) * distance);
                controls.update();
            };
            const environment = new RoomEnvironment(), pmrem = new THREE.PMREMGenerator(renderer);
            const environmentMap = pmrem.fromScene(environment, .04);
            scene.environment = environmentMap.texture; scene.environmentIntensity = .62;
            environment.dispose(); pmrem.dispose(); cleanup.push(() => environmentMap.dispose());
            scene.add(new THREE.HemisphereLight("#fff2dd", "#8e705b", .8));
            const key = new THREE.DirectionalLight("#fff0d8", 2.4); key.position.set(-3.6, 5.4, 5.2); key.castShadow = true;
            key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = -3; key.shadow.camera.right = 3;
            key.shadow.camera.top = 4; key.shadow.camera.bottom = -1; key.shadow.normalBias = .025; key.shadow.bias = -.0002; key.shadow.radius = 4;
            scene.add(key); cleanup.push(() => key.shadow.dispose());
            const rim = new THREE.DirectionalLight("#ffe6c5", 1.6); rim.position.set(3, 3.8, -2); scene.add(rim);
            const rig = createKhokha3D(); scene.add(rig.root); cleanup.push(() => disposeKhokha3D(rig.root));
            const floorGeometry = new THREE.PlaneGeometry(200, 200), floorMaterial = new THREE.MeshBasicMaterial({ color: "#eee7dc", toneMapped: false });
            const floor = new THREE.Mesh(floorGeometry, floorMaterial); floor.rotation.x = -Math.PI / 2; floor.position.y = -.006; floor.receiveShadow = true; scene.add(floor);
            cleanup.push(() => { floorGeometry.dispose(); floorMaterial.dispose(); });
            const catcherMaterial = new THREE.ShadowMaterial({ color: "#60412f", opacity: .12 });
            const catcher = new THREE.Mesh(floorGeometry, catcherMaterial); catcher.rotation.x = -Math.PI / 2; catcher.position.y = -.004; catcher.receiveShadow = true; scene.add(catcher);
            cleanup.push(() => catcherMaterial.dispose());
            const shadowGeometry = new THREE.PlaneGeometry(2.5, 1.8), shadowTexture = contactShadow();
            const shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false, opacity: .32 });
            const shadow = new THREE.Mesh(shadowGeometry, shadowMaterial); shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, .001, .04); scene.add(shadow);
            cleanup.push(() => { shadowGeometry.dispose(); shadowMaterial.dispose(); shadowTexture.dispose(); });
            const gaze = { x: 0, y: 0 };
            const pointer = (event: PointerEvent) => { const bounds = surface.getBoundingClientRect(); gaze.x = THREE.MathUtils.clamp((event.clientX - bounds.left) / bounds.width * 2 - 1, -1, 1); gaze.y = THREE.MathUtils.clamp(1 - (event.clientY - bounds.top) / bounds.height * 2, -1, 1); };
            const leave = () => { gaze.x = gaze.y = 0; };
            surface.addEventListener("pointermove", pointer); surface.addEventListener("pointerleave", leave);
            cleanup.push(() => { surface.removeEventListener("pointermove", pointer); surface.removeEventListener("pointerleave", leave); });
            const media = window.matchMedia("(prefers-reduced-motion: reduce)");
            const resize = new ResizeObserver(() => {
                if (disposed) return;
                const { width, height } = element.getBoundingClientRect(); if (!width || !height) return;
                renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
            }); resize.observe(element); cleanup.push(() => resize.disconnect());
            const observer = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? false; }); observer.observe(element); cleanup.push(() => observer.disconnect());
            const lost = (event: Event) => { event.preventDefault(); fail(); };
            surface.addEventListener("webglcontextlost", lost); cleanup.push(() => surface.removeEventListener("webglcontextlost", lost));
            const render = (now: number) => {
                if (disposed) return;
                frame = requestAnimationFrame(render);
                if (!visible || document.hidden) { previous = now; return; }
                const dt = Math.min(.05, Math.max(.001, (now - (previous || now)) / 1000)); previous = now; elapsed += dt;
                poseKhokha3D(rig, elapsed, dt, settings.current.mood, settings.current.speaking, gaze, media.matches);
                try {
                    controls.autoRotate = settings.current.autoRotate && !media.matches; controls.update(dt); renderer.render(scene, camera);
                    if (surface.dataset.ready !== "true") { surface.dataset.ready = "true"; setUnavailable(false); onStatus("ready"); }
                } catch { fail(); }
            }; frame = requestAnimationFrame(render);
        } catch { queueMicrotask(fail); }
        return () => { disposed = true; cancelAnimationFrame(frame); navigation.current = null; cleanup.reverse().forEach(release => release()); };
    }, [attempt, onStatus]);
    useEffect(() => { navigation.current?.(turn.angle); }, [turn]);
    return <div ref={host} className="khokha-studio__viewport">
        <div ref={mount} className="khokha-studio__surface" />
        {unavailable && <div className="khokha-studio__fallback" role="alert"><p>تعذّر تشغيل المجسم التفاعلي. جرّب إعادة تشغيله؛ صورة التصميم موجودة في تبويب «تصميم الخامة».</p><button type="button" onClick={() => setAttempt(value => value + 1)}>إعادة تشغيل المجسم</button></div>}
    </div>;
}

function contactShadow() {
    const size = 128, pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; ++y) for (let x = 0; x < size; ++x) {
        const radius = ((x - size / 2) / (size / 2)) ** 2 + ((y - size / 2) / (size / 2)) ** 2;
        const index = (y * size + x) * 4; pixels[index] = 78; pixels[index + 1] = 45; pixels[index + 2] = 28; pixels[index + 3] = Math.round(130 * Math.exp(-radius * 4.8));
    }
    const texture = new THREE.DataTexture(pixels, size, size, THREE.RGBAFormat); texture.needsUpdate = true; texture.magFilter = THREE.LinearFilter; return texture;
}
