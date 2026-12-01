'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import type { VoiceConversation } from '@elevenlabs/client';
import { sphinxMotion, type MouthCue } from '../../lib/sphinx-motion';
import './sphinx-avatar.css';

export function SphinxAvatar({ conversation, speaking = false, mouth, portrait = false, accent, appearance = 'natural' }: {
  conversation?: RefObject<VoiceConversation | null>; speaking?: boolean; mouth?: RefObject<MouthCue[]>; portrait?: boolean; accent?: string; appearance?: 'natural'|'subtle'|'bright';
}) {
  const container = useRef<HTMLDivElement>(null);
  const live = useRef({ conversation, speaking, mouth });
  const [fallback, setFallback] = useState(false);
  live.current = { conversation, speaking, mouth };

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
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.4));
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.domElement.setAttribute('aria-hidden', 'true');
        host.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.OrthographicCamera(-1.7, 1.7, 1.7, -1.7, .1, 20);
        camera.position.set(0, 0, 6);
        const sphinx = createSphinx();
        sphinx.atmosphere.visible = !portrait;
        if (accent) {
          const tint = new THREE.Color(accent);
          sphinx.root.traverse(object => {
            if (!(object instanceof THREE.Points)) return;
            const colors = object.geometry.getAttribute('color');
            if (!colors) return;
            const intensity = appearance==='subtle' ? .17 : appearance==='bright' ? .58 : .35;
            for (let index=0;index<colors.count;index++) {
              colors.setXYZ(index,colors.getX(index)*(1-intensity+intensity*tint.r),
                colors.getY(index)*(1-intensity+intensity*tint.g),colors.getZ(index)*(1-intensity+intensity*tint.b));
            }
            colors.needsUpdate=true;
          });
        }
        scene.add(sphinx.atmosphere, sphinx.root);
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
        let visible = true;
        let level = 0;
        let round = 0;
        let frame = 0;
        let previousTime = 0;
        let clock = 0;
        let blinkAt = 1800;
        let blinkStart = -1000;
        let pointerX = 0;
        let pointerY = 0;
        const resize = () => {
          const width = Math.max(1, host.clientWidth);
          const height = Math.max(1, host.clientHeight);
          const aspect = width / height;
          const halfHeight = portrait ? Math.max(1.58, 1.23 / aspect) : Math.max(1.25, .73 / aspect);
          camera.top = halfHeight;
          camera.bottom = -halfHeight;
          camera.left = -halfHeight * aspect;
          camera.right = halfHeight * aspect;
          camera.updateProjectionMatrix();
          sphinx.root.position.y = portrait ? -.095 : .37;
          renderer.setSize(width, height, false);
          sphinx.material.uniforms.pointSize.value = (width < 600 ? 1.28 : 1.72) * renderer.getPixelRatio();
        };
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(host);
        const visibilityObserver = new IntersectionObserver(entries => { visible = entries[0]?.isIntersecting ?? true; });
        visibilityObserver.observe(host);
        const followPointer = (event: PointerEvent) => {
          pointerX = 2 * event.clientX / host.clientWidth - 1;
          pointerY = 2 * event.clientY / host.clientHeight - 1;
        };
        const centerGaze = () => { pointerX = 0; pointerY = 0; };
        if (portrait) {
          host.addEventListener('pointermove', followPointer);
          host.addEventListener('pointerleave', centerGaze);
        }
        const lost = (event: Event) => { event.preventDefault(); if (!disposed) setFallback(true); };
        renderer.domElement.addEventListener('webglcontextlost', lost);
        resize();
        const animate = (time: number) => {
          frame = requestAnimationFrame(animate);
          if (!visible || document.hidden) return;
          let volume = 0;
          try { if (live.current.speaking) volume = live.current.conversation?.current?.getOutputVolume() || 0; } catch {}
          const elapsed = Math.min(60, time - (previousTime || time));
          if (time - previousTime < 25) return;
          previousTime = time;
          clock += elapsed;
          const cue = live.current.mouth?.current.find(item => item.start <= time && time < item.end);
          const motion = sphinxMotion(level, volume, live.current.speaking && (!accent || !reduced.matches), reduced.matches, cue, elapsed);
          level = motion.level;
          round += (motion.round - round) * .3;
          sphinx.material.uniforms.jawDrop.value = motion.jawY;
          sphinx.material.uniforms.rounding.value = round;
          sphinx.mouth.scale.set(.188 * (1 - .35 * round), motion.mouthScale, 1);
          sphinx.mouth.position.y = motion.mouthY;
          if (clock >= blinkAt) {
            blinkStart = clock;
            blinkAt = clock + 3100 + Math.random() * 2800;
          }
          const blink = reduced.matches ? 0 : Math.sin(Math.PI * Math.min(1, (clock - blinkStart) / 190)) ** 2;
          const gaze = reduced.matches ? 0 : portrait ? pointerX * .022 : Math.sin(clock * .0013) * .024;
          for (const eye of sphinx.eyes) {
            eye.lid.scale.y = 1 - .94 * blink;
            eye.pupil.position.x = portrait ? THREE.MathUtils.lerp(eye.pupil.position.x, gaze, .14) : gaze;
          }
          if (portrait) {
            const yaw = reduced.matches ? 0 : pointerX * .12;
            const pitch = reduced.matches ? 0 : pointerY * .07;
            sphinx.root.rotation.y = THREE.MathUtils.lerp(sphinx.root.rotation.y, yaw, .10);
            sphinx.root.rotation.x = THREE.MathUtils.lerp(sphinx.root.rotation.x, pitch, .10);
          } else {
            sphinx.root.rotation.y = reduced.matches ? 0 : Math.sin(clock * .00059) * (.10 + .04 * level);
            sphinx.root.rotation.x = reduced.matches ? 0 : Math.sin(clock * .00093) * .034 - .032 * level;
            sphinx.atmosphere.rotation.z = reduced.matches ? 0 : Math.sin(clock * .00020) * .13;
            sphinx.atmosphere.position.x = reduced.matches ? 0 : Math.sin(clock * .00035) * .16;
          }
          renderer.render(scene, camera);
        };
        frame = requestAnimationFrame(animate);
        cleanup = () => {
          cancelAnimationFrame(frame);
          resizeObserver.disconnect();
          visibilityObserver.disconnect();
          if (portrait) {
            host.removeEventListener('pointermove', followPointer);
            host.removeEventListener('pointerleave', centerGaze);
          }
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
  }, [portrait,accent,appearance]);

  return <div className={portrait ? 'sphinx-avatar sphinx-avatar-portrait' : 'sphinx-avatar'} aria-hidden="true">
    <div className="sphinx-aura" />
    <div className="sphinx-canvas" ref={container} />
    {fallback && <svg className="sphinx-fallback" viewBox="0 0 240 240" fill="none">
      <path d="M53 186 65 75Q71 26 120 24q49 2 55 51l12 111-27-16-8-42c-4 36-15 59-32 66-17-7-28-30-32-66l-8 42-27 16Z" stroke="currentColor" strokeWidth="2" strokeDasharray="1 4" />
      <path d="M81 78q39-16 78 0M88 111q10-7 20 0m24 0q10-7 20 0m-38 21 6 5 6-5m-18 20q12 6 24 0" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeDasharray="1 3" />
    </svg>}
  </div>;
}
