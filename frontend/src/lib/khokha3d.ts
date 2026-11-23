import * as THREE from "three";
import type { KhokhaMood } from "./khokha.ts";

export type Khokha3DRig = {
    root: THREE.Group;
    body: THREE.Group;
    eyes: THREE.Group[];
    pupils: THREE.Group[];
    brows: THREE.Group[];
    rightArm: THREE.Group;
    leftArm: THREE.Group;
    leaves: THREE.Group[];
    mouth: THREE.Group;
    smile: THREE.Mesh;
    clips: THREE.AnimationClip[];
};

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Original procedural mesh, not a billboard, image atlas or licensed face model. */
export function createKhokha3D({ textures = true } = {}): Khokha3DRig {
    const root = new THREE.Group(); root.name = "Khokha";
    root.userData = { author: "OralIQ", version: 1, kind: "original-peach-companion", rig: "hierarchical transform nodes" };
    const body = new THREE.Group(); body.name = "Khokha_Body"; root.add(body);
    const sphere = new THREE.SphereGeometry(1, 36, 28);
    const noise = textures ? fuzzTexture() : null;
    const skin = new THREE.MeshPhysicalMaterial({ color: "#ffab7a", roughness: .82, sheen: .8, sheenColor: "#ffd0ac", sheenRoughness: .9, bumpMap: noise, bumpScale: .009 });
    const peach = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .83, sheen: .9, sheenColor: "#ffd4ae", sheenRoughness: .85, bumpMap: noise, bumpScale: .012 });
    const cocoa = new THREE.MeshStandardMaterial({ color: "#6e422b", roughness: .76, bumpMap: noise, bumpScale: .006 });
    const browMaterial = new THREE.MeshStandardMaterial({ color: "#65331e", roughness: .76 });
    const ivory = new THREE.MeshPhysicalMaterial({ color: "#fff8e8", roughness: .24, clearcoat: .28, clearcoatRoughness: .2 });
    const iris = new THREE.MeshPhysicalMaterial({ color: "#764125", roughness: .21, clearcoat: 1, clearcoatRoughness: .12 });
    const pupil = new THREE.MeshPhysicalMaterial({ color: "#271209", roughness: .12, clearcoat: 1 });
    const glint = new THREE.MeshBasicMaterial({ color: "#fff8eb" });
    function ball(name: string, parent: THREE.Object3D, material: THREE.Material, at: THREE.Vector3, scale: THREE.Vector3) {
        const mesh = new THREE.Mesh(sphere, material); mesh.name = name; mesh.position.copy(at); mesh.scale.copy(scale);
        mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
    }
    function tube(name: string, parent: THREE.Object3D, material: THREE.Material, points: THREE.Vector3[], radius: number, segments = 32) {
        const curve = new THREE.CatmullRomCurve3(points);
        const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, segments, radius, 10, false), material);
        mesh.name = name; mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); return mesh;
    }
    // A deformed, closed sphere: broad peach shoulders, top cleft and tapered base.
    const geometry = new THREE.SphereGeometry(1, 112, 88);
    const positions = geometry.getAttribute("position");
    const colours: number[] = [];
    const apricot = new THREE.Color("#ffb17b"), coral = new THREE.Color("#ef786b");
    for (let i = 0; i < positions.count; ++i) {
        const sx = positions.getX(i), sy = positions.getY(i), sz = positions.getZ(i);
        const width = .96 + .19 * sy;
        const x = sx * 1.06 * width;
        let y = 1.54 + sy * 1.09;
        y -= .19 * Math.exp(-((x / .19) ** 2)) * Math.max(0, sy) ** 3;
        let z = sz * .74 * (.98 + .08 * sy);
        z -= .024 * Math.exp(-((x / .06) ** 2)) * Math.max(0, sz) * (.3 + Math.max(0, sy));
        positions.setXYZ(i, x, y, z);
        const blush = Math.min(.9, Math.abs(sx) ** 1.25 * .73 + Math.max(0, sy) * .18 + Math.max(0, -sz) * .25);
        const colour = apricot.clone().lerp(coral, blush);
        colours.push(colour.r, colour.g, colour.b);
    }
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3)); geometry.computeVertexNormals();
    const peachMesh = new THREE.Mesh(geometry, peach); peachMesh.name = "Khokha_Peach";
    peachMesh.castShadow = true; peachMesh.receiveShadow = true; body.add(peachMesh);

    const eyes: THREE.Group[] = [], pupils: THREE.Group[] = [], brows: THREE.Group[] = [];
    for (const [index, side] of [-1, 1].entries()) {
        const suffix = side < 0 ? "Left" : "Right";
        const eye = new THREE.Group(); eye.name = `Khokha_Eye_${suffix}`;
        eye.position.set(side * .405, 1.87 + index * .035, .615); eye.rotation.y = side * .16;
        body.add(eye); eyes.push(eye);
        ball(`EyeWhite_${suffix}`, eye, ivory, V(0, 0, 0), V(.287, .333, .135));
        const gaze = new THREE.Group(); gaze.name = `Khokha_Gaze_${suffix}`; gaze.position.set(.018, -.004, .123); eye.add(gaze); pupils.push(gaze);
        ball(`Iris_${suffix}`, gaze, iris, V(0, 0, 0), V(.183, .239, .055));
        ball(`Pupil_${suffix}`, gaze, pupil, V(.01, .006, .042), V(.115, .174, .024));
        ball(`Catchlight_${suffix}`, gaze, glint, V(-.064, .104, .064), V(.041, .05, .009));
        ball(`CatchlightSmall_${suffix}`, gaze, glint, V(.076, -.11, .058), V(.014, .019, .006));
        tube(`UpperLid_${suffix}`, eye, browMaterial, [V(-.276, .07, .03), V(-.19, .265, .065), V(0, .334, .055), V(.19, .266, .065), V(.275, .07, .03)], .025);
        const lashX = side * .265;
        tube(`Lash_${suffix}`, eye, browMaterial, [V(lashX, .092, .04), V(lashX + side * .06, .12, .035), V(lashX + side * .085, .175, .025)], .019, 14);
        const brow = new THREE.Group(); brow.name = `Khokha_Brow_${suffix}`; brow.position.set(side * .405, 2.28 + index * .025, .58);
        body.add(brow); brows.push(brow);
        tube(`BrowHair_${suffix}`, brow, browMaterial, [V(-.20, -.025, -.01), V(-.10, .052, .025), V(.055, .068, .035), V(.18, .015, .002)], .031);
    }

    const mouth = new THREE.Group(); mouth.name = "Khokha_Mouth"; mouth.position.set(0, 1.365, .752); body.add(mouth);
    const mouthShape = new THREE.Shape(); mouthShape.moveTo(-.211, .075);
    mouthShape.quadraticCurveTo(.01, -.035, .211, .084);
    mouthShape.bezierCurveTo(.198, -.24, -.183, -.25, -.211, .075);
    const inside = new THREE.MeshStandardMaterial({ color: "#63291f", roughness: .9 });
    const cavity = new THREE.Mesh(new THREE.ExtrudeGeometry(mouthShape, { depth: .012, bevelEnabled: true, bevelSegments: 3, steps: 1, bevelSize: .008, bevelThickness: .007, curveSegments: 28 }), inside);
    cavity.name = "MouthCavity"; mouth.add(cavity);
    ball("Tongue", mouth, new THREE.MeshStandardMaterial({ color: "#e8877d", roughness: .6 }), V(0, -.108, .025), V(.115, .054, .015));
    const smile = tube("Khokha_Smile", body, browMaterial, [V(-.185, .012, 0), V(-.09, -.05, .012), V(.055, -.045, .012), V(.178, .03, .002)], .014);
    smile.position.set(0, 1.4, .753);
    smile.visible = false;

    const leftArm = new THREE.Group(); leftArm.name = "Khokha_Arm_Left"; leftArm.position.set(-.89, 1.47, .03); body.add(leftArm);
    tube("ArmSkin_Left", leftArm, skin, [V(0, 0, 0), V(-.18, -.08, .04), V(-.19, -.28, .20), V(-.02, -.32, .39)], .084);
    ball("Palm_Left", leftArm, cocoa, V(-.005, -.33, .41), V(.115, .133, .075));
    ball("Thumb_Left", leftArm, cocoa, V(.065, -.265, .46), V(.055, .085, .051));
    for (let i = 0; i < 3; ++i) ball(`Finger_Left_${i}`, leftArm, cocoa, V(-.07 + i * .06, -.39, .452), V(.044, .061, .03));

    const rightArm = new THREE.Group(); rightArm.name = "Khokha_Arm_Right"; rightArm.position.set(.87, 1.43, .04); body.add(rightArm);
    tube("ArmSkin_Right", rightArm, skin, [V(0, 0, 0), V(.23, -.08, .025), V(.39, .08, .085), V(.46, .31, .15)], .08);
    ball("Palm_Right", rightArm, cocoa, V(.46, .38, .15), V(.127, .142, .075));
    ball("Thumb_Right", rightArm, cocoa, V(.345, .415, .185), V(.056, .094, .052)).rotation.z = -.45;
    for (let i = 0; i < 3; ++i) {
        const x = .397 + i * .068, y = .51 - Math.abs(1 - i) * .02;
        ball(`Finger_Right_${i}`, rightArm, cocoa, V(x, y, .15), V(.041, .096, .05)).rotation.z = -.22 + i * .20;
    }
    for (const side of [-1, 1]) {
        ball(`Ankle_${side}`, root, cocoa, V(side * .28, .31, .025), V(.102, .21, .11));
        ball(`Foot_${side}`, root, cocoa, V(side * .31, .135, .13), V(.198, .127, .267)).rotation.y = side * -.18;
    }
    tube("Khokha_Stem", body, cocoa, [V(.005, 2.44, -.025), V(.015, 2.75, -.04), V(.09, 3.02, -.025), V(.215, 3.07, -.015)], .066);
    ball("StemTip", body, cocoa, V(.215, 3.07, -.015), V(.08, .075, .07));
    const leaves: THREE.Group[] = [];
    const leafMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .8, bumpMap: noise, bumpScale: .004 });
    for (const side of [-1, 1]) {
        const leaf = new THREE.Group(); leaf.name = `Khokha_Leaf_${side < 0 ? "Large" : "Small"}`;
        leaf.position.set(.03, side < 0 ? 2.78 : 2.83, -.03); if (side > 0) leaf.scale.setScalar(.66);
        body.add(leaf); leaves.push(leaf);
        const vertices: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
        const rows = 32, cols = 12;
        const leafPoint = (u: number, v: number) => V(side * (.06 + u * .99), .08 + .31 * Math.sin(Math.PI * u) - .06 * u + v * .245 * Math.sin(Math.PI * u), .12 * Math.sin(Math.PI * u) - .10 * v * v * Math.sin(Math.PI * u));
        for (let row = 0; row <= rows; ++row) for (let col = 0; col <= cols; ++col) {
            const u = row / rows, v = col / cols * 2 - 1; const p = leafPoint(u, v); vertices.push(p.x, p.y, p.z); uvs.push(u, (v + 1) / 2);
            const color = new THREE.Color("#83904d").lerp(new THREE.Color("#b4bd78"), .3 + .4 * (1 - Math.abs(v)) + .15 * u); colors.push(color.r, color.g, color.b);
            if (row < rows && col < cols) { const a = row * (cols + 1) + col, b = a + cols + 1; indices.push(a, b, a + 1, a + 1, b, b + 1); }
        }
        const meshGeometry = new THREE.BufferGeometry(); meshGeometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3)); meshGeometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3)); meshGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); meshGeometry.setIndex(indices); meshGeometry.computeVertexNormals();
        const mesh = new THREE.Mesh(meshGeometry, leafMaterial); mesh.name = `LeafSurface_${side}`; mesh.castShadow = true; mesh.receiveShadow = true; leaf.add(mesh);
        const veinMaterial = new THREE.MeshStandardMaterial({ color: "#c1c98b", roughness: .9 });
        tube(`LeafVein_${side}`, leaf, veinMaterial, Array.from({ length: 12 }, (_, i) => leafPoint(i / 12, 0).add(V(0, 0, .007))), .007, 24);
        for (let i = 2; i < 6; ++i) for (const direction of [-1, 1]) {
            const start = leafPoint(i / 7, 0).add(V(0, 0, .006));
            tube(`LeafRib_${side}_${i}_${direction}`, leaf, veinMaterial, [start, leafPoint(i / 7 + .07, direction * .5).add(V(0, 0, .006)), leafPoint(i / 7 + .11, direction * .85).add(V(0, 0, .006))], .0027, 8);
        }
    }
    const clips = [
        new THREE.AnimationClip("WelcomeWave", 2, [new THREE.QuaternionKeyframeTrack("Khokha_Arm_Right.quaternion", [0, .25, .5, .75, 1, 1.5, 2], [0, .15, -.15, .15, -.15, .1, 0].flatMap(angle => new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), angle).toArray()))]),
        new THREE.AnimationClip("Blink", 4.8, eyes.map(eye => new THREE.VectorKeyframeTrack(`${eye.name}.scale`, [0, 3.9, 4.02, 4.15, 4.8], [1, 1, 1, 1, 1, 1, 1, .05, 1, 1, 1, 1, 1, 1, 1]))),
        new THREE.AnimationClip("TalkPreview", 1, [new THREE.VectorKeyframeTrack("Khokha_Mouth.scale", [0, .13, .25, .4, .56, .72, .86, 1], [1, .3, 1, 1, 1, 1, 1, .5, 1, 1, .85, 1, 1, .25, 1, 1, .7, 1, 1, .9, 1, 1, .3, 1])]),
    ];
    root.updateMatrixWorld(true);
    return { root, body, eyes, pupils, brows, rightArm, leftArm, leaves, mouth, smile, clips };
}

function fuzzTexture() {
    const size = 128, data = new Uint8Array(size * size * 4); let seed = 902117;
    for (let i = 0; i < size * size; ++i) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        const value = 96 + ((seed >>> 24) >> 1); data.set([value, value, value, 255], i * 4);
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); texture.name = "PeachMicroSurface";
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(7, 7); texture.magFilter = THREE.LinearFilter; texture.needsUpdate = true; return texture;
}

const damp = THREE.MathUtils.damp;
/** Pose demo only. No student data, camera inference, microphone or voice service. */
export function poseKhokha3D(rig: Khokha3DRig, time: number, dt: number, mood: KhokhaMood, speaking: boolean, gaze: { x: number; y: number }, reducedMotion = false) {
    const t = reducedMotion ? 0 : time;
    rig.body.position.y = Math.sin(t * 1.4) * .012;
    rig.body.rotation.z = damp(rig.body.rotation.z, mood === "listening" ? -.045 : mood === "asking" ? .035 : 0, 7, dt);
    const cycle = t % 5.3;
    const blink = cycle > 4.25 && cycle < 4.5 ? 1 - .96 * Math.sin((cycle - 4.25) / .25 * Math.PI) : 1;
    rig.eyes.forEach(eye => { eye.scale.y = blink * (mood === "grumpy" ? .87 : 1); });
    rig.pupils.forEach(pupil => {
        pupil.position.x = damp(pupil.position.x, .018 + gaze.x * .045 + Math.sin(t * .5) * .006, 9, dt);
        pupil.position.y = damp(pupil.position.y, -.004 + gaze.y * .036, 9, dt);
    });
    rig.brows.forEach((brow, i) => {
        const side = i === 0 ? -1 : 1;
        const tilt = mood === "grumpy" ? side * -.32 : mood === "asking" ? side * .17 : mood === "reminder" ? side * .2 : side * .03;
        brow.rotation.z = damp(brow.rotation.z, tilt, 9, dt);
        brow.position.y = damp(brow.position.y, 2.28 + i * .025 + (mood === "asking" ? .04 : mood === "grumpy" ? -.04 : 0), 8, dt);
    });
    const talking = speaking && !reducedMotion;
    const open = talking ? .35 + .62 * Math.abs(Math.sin(t * 10.8) * Math.cos(t * 4.7)) : mood === "welcome" ? .62 : .01;
    rig.mouth.scale.y = damp(rig.mouth.scale.y, open, 18, dt); rig.mouth.visible = open > .05;
    rig.smile.visible = !rig.mouth.visible;
    rig.smile.rotation.z = damp(rig.smile.rotation.z, mood === "grumpy" ? Math.PI : 0, 12, dt);
    const wave = mood === "welcome" && !reducedMotion ? Math.sin(t * 4.3) * .13 : 0;
    rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, mood === "grumpy" ? -.92 : mood === "listening" ? -.38 : wave, 7, dt);
    rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, mood === "grumpy" ? -.08 : 0, 7, dt);
    rig.leaves.forEach((leaf, i) => { leaf.rotation.x = Math.sin(t * 1.3 + i) * .025; leaf.rotation.z = Math.sin(t * .8 + i) * .022; });
}

export function disposeKhokha3D(root: THREE.Object3D) {
    const geometries = new Set<THREE.BufferGeometry>(), materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
    root.traverse(object => {
        if (!(object instanceof THREE.Mesh)) return;
        geometries.add(object.geometry);
        (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => materials.add(material));
    });
    materials.forEach(material => { if ("bumpMap" in material && material.bumpMap instanceof THREE.Texture) textures.add(material.bumpMap); material.dispose(); });
    geometries.forEach(geometry => geometry.dispose()); textures.forEach(texture => texture.dispose());
}
