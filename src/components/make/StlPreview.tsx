import { useEffect, useRef, useState } from 'react';
import { Box3, Color, GridHelper, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, Vector3, WebGLRenderer, DirectionalLight } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

const previewLimit = 12 * 1024 * 1024;
export default function StlPreview({ url }: { url: string }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [dimensions,setDimensions] = useState('');
  const [error,setError] = useState('');
  const [grid,setGrid] = useState(true);
  const setGridVisible = useRef<(visible: boolean) => void>();
  useEffect(() => { setGridVisible.current?.(grid); }, [grid]);
  useEffect(() => {
    const host = viewport.current;
    if (!host) return;
    const abort = new AbortController();
    let cleanup = () => {};
    let released = false;
    async function render() {
      try {
        const response = await fetch(url,{ signal:abort.signal, credentials:'omit', referrerPolicy:'no-referrer' });
        if (!response.ok) throw new Error('The model could not be downloaded.');
        const expected = Number(response.headers.get('content-length'));
        if (expected > previewLimit || !response.body) throw new Error('The STL preview is limited to 12 MB.');
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
          for (;;) {
            const next = await reader.read();
            if (next.done) break;
            length += next.value.byteLength;
            if (length > previewLimit) { await reader.cancel(); throw new Error('The STL preview is limited to 12 MB.'); }
            chunks.push(next.value);
          }
        } finally { reader.releaseLock(); }
        if (released) return;
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
        const ascii = new TextDecoder().decode(bytes.subarray(0,8)).startsWith('solid');
        const validBinary = length >= 84 && 84 + 50 * new DataView(bytes.buffer).getUint32(80,true) === length;
        if (!validBinary && !ascii) throw new Error('Invalid STL format.');
        if (ascii && !validBinary && bytes.includes(0)) throw new Error('Invalid binary STL length.');
        const geometry = new STLLoader().parse(bytes.buffer);
        const material = new MeshStandardMaterial({ color:0x9caecc, roughness:0.72 });
        cleanup = () => { geometry.dispose(); material.dispose(); };
        const mesh = new Mesh(geometry,material);
        const bounds = new Box3().setFromObject(mesh);
        const size = bounds.getSize(new Vector3());
        const span = Math.max(size.x,size.y,size.z);
        if (!Number.isFinite(span) || span <= 0) throw new Error('This STL has no usable geometry.');
        mesh.position.copy(bounds.getCenter(new Vector3()).negate());
        const scene = new Scene();
        scene.background = new Color(0x191c23);
        const helper = new GridHelper(span * 2,12,0x596373,0x333b47);
        helper.position.y = -size.y / 2;
        const light = new DirectionalLight(0xffffff,2);
        light.position.set(1,2,3);
        scene.add(mesh,helper,light,new HemisphereLight(0xffffff,0x52617b,2));
        const renderer = new WebGLRenderer({ antialias:true });
        const camera = new PerspectiveCamera(38,1,span/1000,span*100);
        const draw = () => renderer.render(scene,camera);
        const controls = new OrbitControls(camera,renderer.domElement);
        const releaseRenderer = () => {
          controls.dispose(); renderer.dispose(); renderer.domElement.remove();
          helper.dispose(); geometry.dispose(); material.dispose(); setGridVisible.current = undefined;
        };
        cleanup = releaseRenderer;
        camera.position.set(span * 1.65,span * 1.25,span * 1.65);
        controls.minDistance = span * 0.25;
        controls.maxDistance = span * 12;
        controls.addEventListener('change',draw);
        controls.update();
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,2));
        if (!host) return;
        host.append(renderer.domElement);
        const resize = () => {
          const width = Math.max(host.clientWidth,1);
          const height = Math.max(host.clientHeight,1);
          renderer.setSize(width,height);
          camera.aspect = width / height; camera.updateProjectionMatrix(); draw();
        };
        const observer = new ResizeObserver(resize);
        cleanup = () => { observer.disconnect(); releaseRenderer(); };
        observer.observe(host); resize();
        setGridVisible.current = visible => { helper.visible = visible; draw(); };
        setDimensions([size.x,size.y,size.z].map(value => value.toLocaleString(undefined,{ maximumFractionDigits:3 })).join(' × '));
      } catch (failure) {
        if (!released) { cleanup(); cleanup = () => {}; setError(failure instanceof Error ? failure.message : 'The STL preview failed.'); }
      }
    }
    void render();
    return () => { released = true; abort.abort(); cleanup(); };
  }, [url]);
  return <div className="mk-stack">
    {error ? <p role="alert" className="mk-error">{error}</p> : <p>{dimensions ? `Bounds: ${dimensions} (STL does not encode units). Drag to rotate; right-drag to pan; scroll to zoom.` : 'Loading STL…'}</p>}
    <div ref={viewport} className="mk-model" hidden={!!error} aria-label="Interactive STL model" />
    {!error && <label><input type="checkbox" checked={grid} disabled={!dimensions} onChange={event => setGrid(event.target.checked)} /> Show grid</label>}
  </div>;
}
