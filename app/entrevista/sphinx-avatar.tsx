'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { VoiceConversation } from '@elevenlabs/client';
import { sphinxMotion } from '../../lib/sphinx-motion';

// The visual is decorative; the adjacent status text conveys who is speaking.
export function SphinxAvatar({ conversation, speaking }: {
  conversation?: RefObject<VoiceConversation | null>; speaking: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const live = useRef({ conversation, speaking });
  const [fallback, setFallback] = useState(false);
  live.current = { conversation, speaking };

  useEffect(() => {
    let disposed = false;
    let cleanup: (() => void) | undefined;
    void (async () => {
      try {
        const [THREE, { createSphinx }] = await Promise.all([import('three'), import('./sphinx-scene')]);
        if (disposed || !container.current) return;
        const host = container.current;
        const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
        renderer.debug.onShaderError = () => { if (!disposed) setFallback(true); };
        renderer.setClearColor(0x000000, 0);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.setAttribute('aria-hidden', 'true');
        host.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1.7, 1.7, 1.7, -1.7, .1, 20);
        camera.position.set(0, 0, 6);
        const sphinx = createSphinx();
        scene.add(sphinx.root);
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = true;
        let level = 0;
        let frame = 0;
        const resize = () => {
          const size = Math.max(1, Math.floor(host.clientWidth));
          renderer.setSize(size, size, false);
          sphinx.material.uniforms.pointSize.value = Math.max(.8, size / 430 * 1.15) * renderer.getPixelRatio();
        };
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);
        const visibilityObserver = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? true; });
        visibilityObserver.observe(host);
        const lost = (event: Event) => { event.preventDefault(); if (!disposed) setFallback(true); };
        renderer.domElement.addEventListener('webglcontextlost', lost);
        resize();
        const animate = (time: number) => {
          frame = requestAnimationFrame(animate);
          if (!visible || document.hidden) return;
          let volume = 0;
          try { if (live.current.speaking) volume = live.current.conversation?.current?.getOutputVolume() || 0; } catch {}
          const motion = sphinxMotion(level, volume, live.current.speaking, reduced.matches);
          level = motion.level;
          sphinx.jaw.position.y = motion.jawY;
          sphinx.mouth.scale.y = motion.mouthScale;
          sphinx.mouth.position.y = motion.mouthY;
          sphinx.root.rotation.y = reduced.matches ? 0 : Math.sin(time * .00035) * .15;
          sphinx.root.rotation.x = reduced.matches ? 0 : Math.sin(time * .0004) * .018;
          renderer.render(scene, camera);
        };
        frame = requestAnimationFrame(animate);
        cleanup = () => {
          cancelAnimationFrame(frame);
          resizeObserver.disconnect();
          visibilityObserver.disconnect();
          renderer.domElement.removeEventListener('webglcontextlost', lost);
          scene.traverse(object => {
            if (object instanceof THREE.Points || object instanceof THREE.Mesh) object.geometry.dispose();
          });
          sphinx.material.dispose();
          (sphinx.mouth.material as import('three').Material).dispose();
          renderer.dispose();
          renderer.domElement.remove();
        };
      } catch {
        if (!disposed) setFallback(true);
      }
    })();
    return () => { disposed = true; cleanup?.(); };
  }, []);

  return <div className="sphinx-avatar" aria-hidden="true">
    <div className="sphinx-aura" />
    <div className="sphinx-canvas" ref={container} />
    {fallback && <svg className="sphinx-fallback" viewBox="0 0 240 240" fill="none">
      <path d="M53 186 65 75Q71 26 120 24q49 2 55 51l12 111-27-16-8-42c-4 36-15 59-32 66-17-7-28-30-32-66l-8 42-27 16Z" stroke="currentColor" strokeWidth="2" strokeDasharray="1 4" />
      <path d="M81 78q39-16 78 0M88 111q10-7 20 0m24 0q10-7 20 0m-38 21 6 5 6-5m-18 20q12 6 24 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 3" />
    </svg>}
  </div>;
}
