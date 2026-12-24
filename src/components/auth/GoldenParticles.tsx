import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  size: number;
  speed: number;
  drift: number;
  opacity: number;
  phase: number;
}

export default function GoldenParticles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const context = canvas.getContext('2d');
    if (!context) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    let width = 0;
    let height = 0;
    let animationFrame = 0;
    let previousTime = 0;
    let visible = true;
    let particles: Particle[] = [];

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;

      if (!width || !height) {
        particles = [];
        return;
      }

      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);

      const count = Math.min(65, Math.max(20, Math.floor((width * height) / 16000)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        size: Math.random() * 1.8 + 0.6,
        speed: Math.random() * 12 + 4,
        drift: Math.random() * 8 - 4,
        opacity: Math.random() * 0.45 + 0.15,
        phase: Math.random() * Math.PI * 2,
      }));
    };

    const draw = (time: number, delta: number) => {
      context.clearRect(0, 0, width, height);

      for (const particle of particles) {
        particle.y -= particle.speed * delta;
        particle.x += particle.drift * delta;

        if (particle.y < -10) {
          particle.y = height + 10;
          particle.x = Math.random() * width;
        }
        if (particle.x < -10) {
          particle.x = width + 10;
        }
        if (particle.x > width + 10) {
          particle.x = -10;
        }

        const opacity =
          particle.opacity * (0.75 + Math.sin(time * 0.001 + particle.phase) * 0.25);

        context.beginPath();
        context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        context.fillStyle = `rgba(233, 199, 124, ${opacity})`;
        context.shadowColor = 'rgba(212, 166, 78, 0.55)';
        context.shadowBlur = 6;
        context.fill();
      }

      context.shadowBlur = 0;
    };

    const animate = (time: number) => {
      const delta = previousTime ? Math.min((time - previousTime) / 1000, 0.05) : 0;
      previousTime = time;
      draw(time, delta);
      animationFrame = requestAnimationFrame(animate);
    };

    const synchronize = () => {
      cancelAnimationFrame(animationFrame);
      previousTime = 0;

      if (!visible || document.hidden || !width || !height) {
        return;
      }

      if (reducedMotion.matches) {
        draw(0, 0);
        return;
      }

      animationFrame = requestAnimationFrame(animate);
    };

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            resize();
            synchronize();
          })
        : null;

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([entry]) => {
            visible = entry.isIntersecting;
            synchronize();
          })
        : null;

    resizeObserver?.observe(canvas);
    intersectionObserver?.observe(canvas);
    document.addEventListener('visibilitychange', synchronize);
    reducedMotion.addEventListener('change', synchronize);

    resize();
    synchronize();

    return () => {
      cancelAnimationFrame(animationFrame);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
      document.removeEventListener('visibilitychange', synchronize);
      reducedMotion.removeEventListener('change', synchronize);
    };
  }, []);

  return <canvas ref={canvasRef} className="auth-particles" aria-hidden="true" />;
}
