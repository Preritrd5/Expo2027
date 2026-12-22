import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

interface Props {
  accentHex: number;
  secondaryHex: number;
}

export const HeroScene3D: React.FC<Props> = ({ accentHex, secondaryHex }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const colorsRef = useRef({ accentHex, secondaryHex });

  useEffect(() => {
    colorsRef.current = { accentHex, secondaryHex };
  }, [accentHex, secondaryHex]);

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
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth || 500, container.clientHeight || 420);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      40,
      (container.clientWidth || 500) / Math.max(1, container.clientHeight || 420),
      0.1,
      60,
    );
    camera.position.set(0, 0.25, 8.2);

    // Studio environment reflections
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Warm/cool 3-point lighting rig
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.1);
    keyLight.position.set(5, 6, 5);
    scene.add(keyLight);

    const rimLight = new THREE.PointLight(accentHex, 14, 24);
    rimLight.position.set(-4.5, -2.5, 4);
    scene.add(rimLight);

    const hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x0a1020, 0.9);
    scene.add(hemiLight);

    // Composite multi-part hero sculpture representing Innovnexus & 4 roles
    const rig = new THREE.Group();
    scene.add(rig);

    // 1. Primary faceted crystal core
    const coreGeo = new THREE.IcosahedronGeometry(1.18, 0);
    const coreMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(accentHex),
      metalness: 0.25,
      roughness: 0.16,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      emissive: new THREE.Color(secondaryHex),
      emissiveIntensity: 0.25,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    rig.add(coreMesh);

    // 2. Outer wireframe harmonic cage
    const cageGeo = new THREE.IcosahedronGeometry(1.62, 1);
    const cageEdges = new THREE.EdgesGeometry(cageGeo);
    const cageMat = new THREE.LineBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.38,
    });
    const cageMesh = new THREE.LineSegments(cageEdges, cageMat);
    rig.add(cageMesh);

    // 3. Inner metallic ring accent (machined collar)
    const collarGeo = new THREE.TorusGeometry(1.38, 0.032, 16, 80);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0xd8e4f2,
      metalness: 0.92,
      roughness: 0.18,
    });
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.rotation.x = Math.PI * 0.42;
    rig.add(collarMesh);

    // 4. Outer tilted orbital gimbal ring 1
    const ring1Geo = new THREE.TorusGeometry(2.28, 0.028, 16, 100);
    const ring1Mat = new THREE.MeshStandardMaterial({
      color: accentHex,
      metalness: 0.78,
      roughness: 0.22,
      emissive: accentHex,
      emissiveIntensity: 0.35,
    });
    const ring1 = new THREE.Mesh(ring1Geo, ring1Mat);
    ring1.rotation.x = Math.PI * 0.36;
    ring1.rotation.y = Math.PI * 0.15;
    rig.add(ring1);

    // 5. Outer tilted orbital gimbal ring 2
    const ring2Geo = new THREE.TorusGeometry(2.72, 0.02, 16, 100);
    const ring2Mat = new THREE.MeshStandardMaterial({
      color: secondaryHex,
      metalness: 0.7,
      roughness: 0.28,
      emissive: secondaryHex,
      emissiveIntensity: 0.28,
    });
    const ring2 = new THREE.Mesh(ring2Geo, ring2Mat);
    ring2.rotation.x = -Math.PI * 0.31;
    ring2.rotation.y = -Math.PI * 0.22;
    rig.add(ring2);

    // 6. Four orbiting satellite nodes (Student, Volunteer, Judge, Admin)
    const satGeo = new THREE.OctahedronGeometry(0.18, 0);
    const satMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.85,
      roughness: 0.15,
      emissive: accentHex,
      emissiveIntensity: 0.5,
    });
    const satellites: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(satGeo, satMat);
      rig.add(m);
      satellites.push(m);
    }

    // 7. Instanced constellation particles
    const starCount = 72;
    const starGeo = new THREE.SphereGeometry(0.032, 6, 6);
    const starMat = new THREE.MeshBasicMaterial({
      color: accentHex,
      transparent: true,
      opacity: 0.55,
    });
    const stars = new THREE.InstancedMesh(starGeo, starMat, starCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < starCount; i++) {
      const radius = 3.2 + (i % 7) * 0.34;
      const theta = (i / starCount) * Math.PI * 2 * 3;
      const phi = Math.acos(1 - 2 * ((i + 0.5) / starCount));
      dummy.position.set(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi) * 0.72,
        radius * Math.sin(phi) * Math.sin(theta),
      );
      const s = 0.6 + (i % 4) * 0.28;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      stars.setMatrixAt(i, dummy.matrix);
    }
    stars.computeBoundingSphere();
    scene.add(stars);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const pointer = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      pointer.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 500;
      const h = Math.max(1, container.clientHeight || 420);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    const targetColor = new THREE.Color();
    const targetSec = new THREE.Color();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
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

    function tick(now: number) {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const t = now * 0.001;

      // Smoothly lerp theme colors
      targetColor.setHex(colorsRef.current.accentHex);
      targetSec.setHex(colorsRef.current.secondaryHex);
      coreMat.color.lerp(targetColor, 0.08);
      coreMat.emissive.lerp(targetSec, 0.08);
      cageMat.color.lerp(targetColor, 0.08);
      ring1Mat.color.lerp(targetColor, 0.08);
      ring1Mat.emissive.lerp(targetColor, 0.08);
      ring2Mat.color.lerp(targetSec, 0.08);
      ring2Mat.emissive.lerp(targetSec, 0.08);
      satMat.emissive.lerp(targetColor, 0.08);
      starMat.color.lerp(targetColor, 0.08);
      rimLight.color.lerp(targetColor, 0.08);

      // Gentle alive rotations + damped mouse parallax
      rig.rotation.y = THREE.MathUtils.damp(rig.rotation.y, t * 0.22 + pointer.x * 0.45, 3.5, dt);
      rig.rotation.x = THREE.MathUtils.damp(rig.rotation.x, 0.14 + pointer.y * 0.28, 3.5, dt);
      rig.position.y = Math.sin(t * 1.1) * 0.1;

      coreMesh.rotation.y -= dt * 0.28;
      coreMesh.rotation.x += dt * 0.16;
      cageMesh.rotation.y += dt * 0.12;
      ring1.rotation.z += dt * 0.24;
      ring2.rotation.z -= dt * 0.18;
      collarMesh.rotation.z += dt * 0.35;
      stars.rotation.y += dt * 0.03;

      for (let i = 0; i < satellites.length; i++) {
        const angle = t * 0.55 + (i * Math.PI) / 2;
        satellites[i].position.set(
          Math.cos(angle) * 2.5,
          Math.sin(angle * 1.5) * 0.55,
          Math.sin(angle) * 2.5,
        );
        satellites[i].rotation.y += dt * 1.2;
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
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
      satGeo.dispose();
      satMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="w-full h-full min-h-[340px] lg:min-h-[460px]" />;
};
