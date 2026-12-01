'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { VoiceConversation } from '@elevenlabs/client';
import type { MouthCue } from '../../lib/sphinx-motion';
import { sphinxMotion } from '../../lib/sphinx-motion';
import { SphinxAvatar } from './sphinx-avatar';

export type PublicPresenter = {
  name: string; accent: string; background: string; welcome: string; closing: string;
  showLogo: boolean; showName: boolean; avatar: 'sphinx' | 'sentinel' | 'custom';
  appearance: 'natural' | 'subtle' | 'bright'; logo?: string | null; model?: string | null; poster?: string | null;
};
type Motion = { conversation?: RefObject<VoiceConversation | null>; speaking?: boolean; mouth?: RefObject<MouthCue[]> };

export function Presenter({ config, ...motion }: Motion & { config?: PublicPresenter }) {
  if (!config || config.avatar === 'sphinx') return <SphinxAvatar {...motion} accent={config?.accent} appearance={config?.appearance} />;
  return <ModelPresenter config={config} {...motion} />;
}

function ModelPresenter({ config, ...motion }: Motion & { config: PublicPresenter }) {
  const mount = useRef<HTMLDivElement>(null);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const viewport = mount.current;
    if (!viewport) return;
    const target = viewport;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)');
    let cancelled = false;
    let renderGeneration = 0;
    let dispose = () => {};
    setVisible(false);
    async function create() {
      const generation = ++renderGeneration;
      if (reduce.matches) return;
      const THREE = await import('three');
      if (cancelled || generation!==renderGeneration) return;
      const scene = new THREE.Scene();
      const actor = new THREE.Group();
      let articulate = (_amount: number) => {};
      const geometry = new Set<import('three').BufferGeometry>();
      const materials = new Set<import('three').Material>();
      const textures = new Set<import('three').Texture>();
      let renderer: import('three').WebGLRenderer | undefined;
      let observer: ResizeObserver | undefined;
      let frame = 0;
      const release = () => {
        cancelAnimationFrame(frame);
        observer?.disconnect();
        renderer?.dispose();
        renderer?.domElement.remove();
        for (const item of geometry) item.dispose();
        for (const item of materials) item.dispose();
        for (const item of textures) item.dispose();
      };
      dispose = release;
      try {
        if (config.avatar === 'custom') {
          if (!config.model) return;
          const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
          const loaded = (await new GLTFLoader().loadAsync(config.model)).scene;
          const morphs: import('three').Mesh[] = [];
          loaded.traverse(node => {
            const mesh = node as import('three').Mesh;
            if (!mesh.isMesh) return;
            geometry.add(mesh.geometry);
            for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
              materials.add(material);
              for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
            }
            if (mesh.morphTargetDictionary?.jawOpen !== undefined) morphs.push(mesh);
          });
          if (cancelled || generation!==renderGeneration) { release(); return; }
          const bounds = new THREE.Box3().setFromObject(loaded);
          const center = bounds.getCenter(new THREE.Vector3());
          const size = bounds.getSize(new THREE.Vector3());
          const scale = 2.55 / Math.max(size.x,size.y,size.z,0.01);
          loaded.scale.multiplyScalar(scale);
          loaded.position.sub(center.multiplyScalar(scale));
          actor.add(loaded);
          articulate = amount => {
            for (const mesh of morphs) mesh.morphTargetInfluences![mesh.morphTargetDictionary!.jawOpen] = amount;
          };
        } else {
          const accent = new THREE.Color(config.accent);
          const skin = new THREE.MeshStandardMaterial({ color: accent, metalness: .35, roughness: .26, flatShading: true });
          const shadow = new THREE.MeshStandardMaterial({ color: 0x191b1a, roughness: .35 });
          const glow = new THREE.MeshBasicMaterial({ color: accent });
          const points = new THREE.PointsMaterial({ color: accent, size: config.appearance==='bright' ? .027 : .017, transparent: true,
            opacity: config.appearance==='subtle' ? .45 : .72 });
          [skin,shadow,glow,points].forEach(material => materials.add(material));
          function mesh(shape: import('three').BufferGeometry, material: import('three').Material, x: number,y: number,z: number,
            sx: number,sy: number,sz: number) {
            geometry.add(shape);
            const part = new THREE.Mesh(shape,material);
            part.position.set(x,y,z); part.scale.set(sx,sy,sz); actor.add(part);
            return part;
          }
          mesh(new THREE.IcosahedronGeometry(1,1),skin,0,.29,0,.86,.98,.69);
          const face = mesh(new THREE.IcosahedronGeometry(1,1),shadow,0,.05,.34,.65,.68,.44);
          face.rotation.z = Math.PI/10;
          const jaw = mesh(new THREE.IcosahedronGeometry(1,0),skin,0,-.59,.29,.57,.38,.48);
          mesh(new THREE.BoxGeometry(1,1,1),shadow,0,-.39,.68,.48,.1,.04);
          for (const side of [-1,1]) {
            const eye = mesh(new THREE.BoxGeometry(1,1,1),glow,side*.28,.17,.74,.27,.041,.05);
            eye.rotation.z = -side*.14;
            const brow = mesh(new THREE.IcosahedronGeometry(1,0),skin,side*.56,.44,.55,.24,.17,.22);
            brow.rotation.z = side*.2;
          }
          const ring = new THREE.TorusGeometry(1.42,.009,3,120);
          geometry.add(ring);
          const orbit = new THREE.Points(ring,points);
          orbit.rotation.set(.27,.32,.1); actor.add(orbit);
          articulate = amount => { jaw.position.y = -.59 - amount*.17; jaw.rotation.x = amount*.15; };
        }
        if (cancelled || generation!==renderGeneration) { release(); return; }
        actor.position.y = .08;
        scene.add(actor,new THREE.HemisphereLight(config.accent,0x262927,3));
        const key = new THREE.DirectionalLight(0xffffff,3);
        key.position.set(1,2,3); scene.add(key);
        const camera = new THREE.PerspectiveCamera(34,1,.1,50);
        camera.position.set(0,.1,5);
        renderer = new THREE.WebGLRenderer({ alpha:true,antialias:true });
        renderer.setPixelRatio(Math.min(devicePixelRatio,2));
        target.appendChild(renderer.domElement);
        renderer.domElement.addEventListener('webglcontextlost', event => { event.preventDefault(); setVisible(false); release(); }, { once:true });
        const resize = () => {
          camera.aspect = Math.max(1,target.clientWidth) / Math.max(1,target.clientHeight);
          camera.position.z = camera.aspect<.85 ? 6 : 5;
          camera.updateProjectionMatrix();
          renderer?.setSize(target.clientWidth,target.clientHeight);
        };
        resize();
        observer = new ResizeObserver(resize); observer.observe(target);
        setVisible(true);
        let level = 0;
        let prior = performance.now();
        const render = (now: number) => {
          const { conversation,speaking,mouth } = motionRef.current;
          const cue = mouth?.current.find(item => item.start<=now && item.end>now);
          let volume = 0;
          try { volume = conversation?.current?.getOutputVolume() || 0; } catch {}
          const movement = sphinxMotion(level,volume,!!speaking,false,cue,now-prior);
          level=movement.level; prior=now;
          articulate(Math.min(1,level + (cue && speaking ? cue.open*.35 : 0)));
          actor.rotation.y = Math.sin(now*.00067)*.12;
          actor.rotation.x = Math.sin(now*.00049)*.035;
          renderer?.render(scene,camera);
          frame=requestAnimationFrame(render);
        };
        frame=requestAnimationFrame(render);
      } catch {
        release();
        if (!cancelled && generation===renderGeneration) setVisible(false);
      }
    }
    const change = () => { renderGeneration++; dispose(); setVisible(false); if (!reduce.matches) void create(); };
    reduce.addEventListener('change',change);
    void create();
    return () => { cancelled=true; dispose(); reduce.removeEventListener('change',change); };
  },[config.avatar,config.model,config.accent,config.appearance]);

  return <div className="presenter-stage" aria-hidden="true">
    <div className="presenter-viewport" ref={mount} />
    {!visible && (config.poster ? <img src={config.poster} className="presenter-poster" alt="" /> :
      <div className="presenter-sentinel-fallback"><i/><i/></div>)}
  </div>;
}
