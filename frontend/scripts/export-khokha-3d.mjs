import { writeFile, mkdir } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { createKhokha3D, disposeKhokha3D } from '../src/lib/khokha3d.ts';

// GLTFExporter only needs ArrayBuffer FileReader support for this texture-free GLB.
globalThis.FileReader = class {
    result = null;
    readAsArrayBuffer(blob) { blob.arrayBuffer().then(value => { this.result = value; this.onloadend?.(); }); }
};
const rig = createKhokha3D({ textures: false });
let meshCount = 0, triangles = 0;
rig.root.traverse(object => {
    if (!object.isMesh) return;
    ++meshCount;
    const vertices = object.geometry.attributes.position;
    if (!vertices || !Array.from(vertices.array).every(Number.isFinite)) throw new Error(`Invalid vertices: ${object.name}`);
    const index = object.geometry.index;
    if (index && Array.from(index.array).some(i => i >= vertices.count)) throw new Error(`Invalid indices: ${object.name}`);
    triangles += (index ? index.count : vertices.count) / 3;
});
const data = await new GLTFExporter().parseAsync(rig.root, { binary: true, animations: rig.clips, onlyVisible: true });
if (!(data instanceof ArrayBuffer)) throw new Error('Expected binary glTF');
const decoded = await new GLTFLoader().parseAsync(data, '');
const bounds = new THREE.Box3().setFromObject(decoded.scene).getSize(new THREE.Vector3());
if (decoded.animations.length !== 3 || bounds.y < 2.8 || bounds.z < .8) throw new Error('Model/animation roundtrip failed');
for (const node of ['Khokha_Peach', 'Khokha_Eye_Left', 'Khokha_Gaze_Right', 'Khokha_Mouth', 'Khokha_Arm_Right']) {
    if (!decoded.scene.getObjectByName(node)) throw new Error(`Missing rig part: ${node}`);
}
await mkdir(new URL('../src/assets/khokha/', import.meta.url), { recursive: true });
await writeFile(new URL('../src/assets/khokha/khokha-v1.glb', import.meta.url), new Uint8Array(data));
console.log(JSON.stringify({ meshCount, triangles, bytes: data.byteLength, bounds: bounds.toArray(), animations: decoded.animations.map(clip => clip.name), roundtrip: 'passed' }));
disposeKhokha3D(rig.root); disposeKhokha3D(decoded.scene);
