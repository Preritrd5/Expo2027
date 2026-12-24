import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface Props {
  onUnsupported?: () => void;
}

const GOLD_METALLIC = 0xd4a64e;
const GOLD_DEEP = 0x85500e;
const GOLD_HIGHLIGHT = 0xe9c77c;
const GOLD_DECORATIVE = 0xc79537;
const CHARCOAL = 0x241f19;

export const HeroScene3D: React.FC<Props> = ({ onUnsupported }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas').getContext('webgl2');
        if (!probe) return true;
        const ext = probe.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
        const gpu = String(probe.getParameter(param));
        probe.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      onUnsupported?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const isMobileViewport = window.innerWidth < 768;
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const maxDpr = isMobileViewport ? 1.5 : 2;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, maxDpr));

    const initW = container.clientWidth || 500;
    const initH = Math.max(1, container.clientHeight || 440);
    renderer.setSize(initW, initH);
    renderer.domElement.style.pointerEvents = 'none';
    renderer.domElement.setAttribute('aria-hidden', 'true');
    renderer.domElement.tabIndex = -1;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, initW / initH, 0.1, 60);
    camera.position.set(0, 0.25, initW < 420 ? 9.2 : 8.2);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 2.3);
    keyLight.position.set(5, 7, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(GOLD_HIGHLIGHT, 10, 24);
    rimLight.position.set(-4.5, -2.5, 4);
    scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0xfffdf8, GOLD_DECORATIVE, 1.25);
    scene.add(hemiLight);

    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Primary brushed metallic gold geometric core
    const coreGeo = new THREE.IcosahedronGeometry(1.14, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: GOLD_METALLIC,
      metalness: 0.88,
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      emissive: GOLD_DEEP,
      emissiveIntensity: 0.08,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    rig.add(coreMesh);

    // 2. Architectural bronze wireframe cage
    const cageGeo = new THREE.IcosahedronGeometry(1.6, 1);
    const cageEdges = new THREE.EdgesGeometry(cageGeo);
    const cageMat = new THREE.LineBasicMaterial({
      color: GOLD_DEEP,
      transparent: true,
      opacity: 0.3,
    });
    const cageMesh = new THREE.LineSegments(cageEdges, cageMat);
    rig.add(cageMesh);

    // 3. Machined highlight gold inner collar
    const collarGeo = new THREE.TorusGeometry(1.42, 0.032, 16, 84);
    const collarMat = new THREE.MeshStandardMaterial({
      color: GOLD_HIGHLIGHT,
      metalness: 0.92,
      roughness: 0.18,
    });
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.rotation.x = Math.PI * 0.42;
    rig.add(collarMesh);

    // 4. Precision gyroscope outer ring 1 (Metallic Gold)
    const ring1Geo = new THREE.TorusGeometry(2.28, 0.034, 16, 96);
    const ring1Mat = new THREE.MeshStandardMaterial({
      color: GOLD_DECORATIVE,
      metalness: 0.9,
      roughness: 0.2,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.x = Math.PI * 0.36;
    ring1.rotation.y = Math.PI * 0.15;
    rig.add(ring1);

    // 5. Calibrated dark-charcoal secondary gimbal ring
    const ring2Geo = new THREE.TorusGeometry(2.74, 0.024, 16, 96);
    const ring2Mat = new THREE.MeshStandardMaterial({
      color: CHARCOAL,
      metalness: 0.72,
      roughness: 0.28,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.x = -Math.PI * 0.31;
    ring2.rotation.y = -Math.PI * 0.22;
    rig.add(ring2);

    // 6. Soft recessed base shadow / contact disc
    const shadowGeo = new THREE.RingGeometry(0.9, 2.3, 64);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0xcdbb9d,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = -2.45;
    scene.add(contactShadow);

    // 7. Four precision satellite nodes
    const satGeo = new THREE.OctahedronGeometry(0.16, 0);
    const satMat = new THREE.MeshStandardMaterial({
      color: CHARCOAL,
      metalness: 0.85,
      roughness: 0.2,
      emissive: GOLD_DEEP,
      emissiveIntensity: 0.12,
    });
    const satellites: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(satGeo, satMat);
      rig.add(m);
      satellites.push(m);
    }

    // 8. Fine engraved degree markers (replaces neon particle cloud)
    const tickCount = isMobileViewport ? 20 : 36;
    const tickGeo = new THREE.SphereGeometry(0.026, 6, 6);
    const tickMat = new THREE.MeshBasicMaterial({
      color: GOLD_DEEP,
      transparent: true,
      opacity: 0.38,
    });
    const ticks = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const angle = (i / tickCount) * Math.PI * 2;
      const radius = 3.12;
      dummy.position.set(
        Math.cos(angle) * radius,
        Math.sin(angle * 2) * 0.24,
        Math.sin(angle) * radius,
      );
      dummy.scale.setScalar(i % 3 === 0 ? 1.35 : 0.85);
      dummy.updateMatrix();
      ticks.setMatrixAt(i, dummy.matrix);
    }
    ticks.computeBoundingSphere();
    rig.add(ticks);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const pointer = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      if (isCoarsePointer || e.pointerType === 'touch') return;
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width - 0.5) * 2));
      pointer.y = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height - 0.5) * 2));
    };
    const resetPointer = () => {
      pointer.x = 0;
      pointer.y = 0;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', resetPointer);
    window.addEventListener('blur', resetPointer);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.position.z = w < 420 ? 9.2 : 8.2;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => onResize())
        : null;
    resizeObserver?.observe(container);

    let frameId = 0;
    let disposed = false;
    let inViewport = true;
    let tabActive = document.visibilityState !== 'hidden';
    let lastTime = performance.now();
    const reducedMq =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    let reducedMotion = reducedMq?.matches ?? false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed || !inViewport || !tabActive) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const scheduleNext = () => {
      if (disposed || reducedMotion || !inViewport || !tabActive) return;
      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    function tick(now: number) {
      if (disposed || (!reducedMotion && (!inViewport || !tabActive))) return;
      const dt = Math.min(0.12, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      if (!reducedMotion) {
        rig.rotation.y = THREE.MathUtils.damp(rig.rotation.y, t * 0.16 + pointer.x * 0.34, 3.2, dt);
        rig.rotation.x = THREE.MathUtils.damp(rig.rotation.x, 0.14 + pointer.y * 0.22, 3.2, dt);
        rig.position.y = Math.sin(t * 0.95) * 0.06;

        coreMesh.rotation.y -= dt * 0.22;
        coreMesh.rotation.x += dt * 0.12;
        cageMesh.rotation.y += dt * 0.08;
        ring1.rotation.z += dt * 0.18;
        ring2.rotation.z -= dt * 0.14;
        collarMesh.rotation.z += dt * 0.24;

        for (let i = 0; i < satellites.length; i++) {
          const angle = t * 0.42 + (i * Math.PI) / 2;
          satellites[i].position.set(
            Math.cos(angle) * 2.52,
            Math.sin(angle * 1.5) * 0.44,
            Math.sin(angle) * 2.52,
          );
          satellites[i].rotation.y += dt * 0.9;
        }
      } else {
        for (let i = 0; i < satellites.length; i++) {
          const angle = (i * Math.PI) / 2;
          satellites[i].position.set(
            Math.cos(angle) * 2.52,
            Math.sin(angle * 1.5) * 0.44,
            Math.sin(angle) * 2.52,
          );
        }
      }

      renderer.render(scene, camera);
      scheduleNext();
    }

    const resumeLoop = () => {
      if (disposed || reducedMotion || !inViewport || !tabActive) return;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      lastTime = performance.now();
      frameId = requestAnimationFrame(tick);
    };

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              const visible = entries[0]?.isIntersecting ?? true;
              inViewport = visible;
              if (visible) resumeLoop();
            },
            { threshold: 0.05 },
          )
        : null;
    observer?.observe(container);

    const onVisibility = () => {
      tabActive = document.visibilityState !== 'hidden';
      if (tabActive) resumeLoop();
    };
    const onReducedMotionChange = () => {
      reducedMotion = reducedMq?.matches ?? false;
      if (reducedMotion) {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        rig.rotation.set(0.14, 0, 0);
        rig.position.y = 0;
        renderer.render(scene, camera);
      } else {
        resumeLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    reducedMq?.addEventListener('change', onReducedMotionChange);

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      observer?.disconnect();
      resizeObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMq?.removeEventListener('change', onReducedMotionChange);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', resetPointer);
      window.removeEventListener('blur', resetPointer);
      window.removeEventListener('resize', onResize);
      coreGeo.dispose();
      coreMat.dispose();
      cageGeo.dispose();
      cageEdges.dispose();
      cageMat.dispose();
      collarGeo.dispose();
      collarMat.dispose();
      ring1Geo.dispose();
      ring1Mat.dispose();
      ring2Geo.dispose();
      ring2Mat.dispose();
      shadowGeo.dispose();
      shadowMat.dispose();
      satGeo.dispose();
      satMat.dispose();
      tickGeo.dispose();
      tickMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [onUnsupported]);

  return (
    <div
      ref={mountRef}
      className="w-full max-w-full h-full min-h-[260px] sm:min-h-[360px] lg:min-h-[460px] overflow-hidden"
    />
  );
};
