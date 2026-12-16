import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { Download, RotateCcw } from 'lucide-react';
import type { ModelBlock, ModelPart } from './agentTypes';
import { download, fileName } from './agentExport';
import { modelDimensions } from './agentModel';

const PALETTE = ['#8fb4ff', '#c7d2e3', '#6f8db8', '#e3e8f0', '#5a7bb5'];

function geometryFor(part: ModelPart): THREE.BufferGeometry {
  const [x, y, z] = part.size;
  switch (part.shape) {
    case 'cylinder': return new THREE.CylinderGeometry(x / 2, x / 2, y, 64);
    case 'cone': return new THREE.ConeGeometry(x / 2, y, 64);
    case 'sphere': return new THREE.SphereGeometry(x / 2, 48, 32);
    case 'torus': {
      const tube = Math.min(y, x) / 2;
      return new THREE.TorusGeometry(Math.max(tube, x / 2 - tube), tube, 32, 96);
    }
    default: return new THREE.BoxGeometry(x, y, z);
  }
}

export function buildModelGroup(block: ModelBlock): THREE.Group {
  const group = new THREE.Group();
  block.parts.forEach((part, index) => {
    const material = new THREE.MeshStandardMaterial({ color: part.color || PALETTE[index % PALETTE.length], roughness: 0.55, metalness: 0.15 });
    const mesh = new THREE.Mesh(geometryFor(part), material);
    mesh.name = part.name || `${part.shape} ${index + 1}`;
    mesh.position.set(part.position[0], part.position[1], part.position[2]);
    mesh.rotation.set(...part.rotation.map((deg) => THREE.MathUtils.degToRad(deg)) as [number, number, number]);
    group.add(mesh);
  });
  return group;
}

export function exportStl(block: ModelBlock) {
  const group = buildModelGroup(block);
  group.updateMatrixWorld(true);
  const data = new STLExporter().parse(group, { binary: true }) as DataView;
  download(fileName(block.title, 'stl'), data.buffer as ArrayBuffer, 'model/stl');
}

/** Interactive WebGL view: drag to orbit, scroll or pinch to zoom. */
export default function AgentModelViewer({ block }: { block: ModelBlock }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const resetRef = useRef<() => void>(() => undefined);
  const [failed, setFailed] = useState(false);
  const dims = React.useMemo(() => modelDimensions(block), [block]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return undefined;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setFailed(true);
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    host.append(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100000);
    scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f2a, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 1.4, 0.8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8fb4ff, 0.8);
    rim.position.set(-1, 0.6, -1);
    scene.add(rim);
    const model = buildModelGroup(block);
    scene.add(model);
    const box = new THREE.Box3().setFromObject(model);
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
    const grid = new THREE.GridHelper(radius * 4, 20, 0x3a4558, 0x232a36);
    grid.position.y = box.min.y;
    scene.add(grid);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.copy(center);
    const reset = () => {
      camera.position.set(center.x + radius * 1.9, center.y + radius * 1.3, center.z + radius * 2.2);
      camera.near = radius / 100;
      camera.far = radius * 100;
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      controls.update();
    };
    resetRef.current = reset;
    reset();
    const resize = () => {
      const { clientWidth, clientHeight } = host;
      renderer.setSize(clientWidth, clientHeight, false);
      camera.aspect = clientWidth / Math.max(clientHeight, 1);
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);
    let frame = 0;
    const loop = () => {
      controls.update();
      renderer.render(scene, camera);
      frame = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      model.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
      grid.geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [block]);

  return <div className="agent-model">
    {failed
      ? <p className="agent-model-fallback">This browser could not open the 3D view. You can still download the STL.</p>
      : <div ref={hostRef} className="agent-model-canvas" role="img" aria-label={`${block.title}, interactive 3D model. Drag to rotate.`} />}
    <div className="agent-model-bar">
      <span>{dims.x} × {dims.y} × {dims.z} {block.units} · {block.parts.length} {block.parts.length === 1 ? 'part' : 'parts'}</span>
      <span className="agent-model-actions">
        {!failed && <button type="button" className="agent-ghost" onClick={() => resetRef.current()}><RotateCcw aria-hidden="true" />Reset view</button>}
        <button type="button" className="agent-ghost" onClick={() => exportStl(block)}><Download aria-hidden="true" />STL</button>
      </span>
    </div>
  </div>;
}
