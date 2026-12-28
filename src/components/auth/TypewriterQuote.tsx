import { useEffect, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const QUOTES = [
  'Organized by Innovedge Club for Project Expo 2027.',
  'From registration and QR check-in to evaluation and certificates.',
  'Present. Review. Celebrate.',
  'One connected portal for every role at the expo.',
];

export default function TypewriterQuote() {
  const [text, setText] = useState(QUOTES[0]);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const desktop = window.matchMedia('(min-width: 960px)');

    let quoteIndex = 0;
    let characterIndex = QUOTES[0].length;
    let deleting = false;
    let timer: ReturnType<typeof setTimeout>;

    const tick = () => {
      const currentQuote = QUOTES[quoteIndex];

      if (!deleting && characterIndex === currentQuote.length) {
        deleting = true;
        timer = setTimeout(tick, 3500);
        return;
      }

      if (deleting && characterIndex === 0) {
        deleting = false;
        quoteIndex = (quoteIndex + 1) % QUOTES.length;
        timer = setTimeout(tick, 350);
        return;
      }

      characterIndex += deleting ? -1 : 1;
      setText(QUOTES[quoteIndex].slice(0, characterIndex));
      timer = setTimeout(tick, deleting ? 24 : 48);
    };

    const synchronize = () => {
      clearTimeout(timer);

      if (paused || motion.matches || !desktop.matches || document.hidden) {
        if (motion.matches || !desktop.matches) {
          quoteIndex = 0;
          characterIndex = QUOTES[0].length;
          deleting = false;
          setText(QUOTES[0]);
        }
        return;
      }

      tick();
    };

    synchronize();

    motion.addEventListener('change', synchronize);
    desktop.addEventListener('change', synchronize);
    document.addEventListener('visibilitychange', synchronize);

    return () => {
      clearTimeout(timer);
      motion.removeEventListener('change', synchronize);
      desktop.removeEventListener('change', synchronize);
      document.removeEventListener('visibilitychange', synchronize);
    };
  }, [paused]);

  return (
    <div className="auth-quote">
      <p aria-hidden="true">
        “{text}
        {!paused && <span className="auth-cursor">|</span>}”
      </p>

      <span className="auth-visually-hidden">{QUOTES[0]}</span>

      <div className="auth-quote-meta">
        <div className="auth-quote-footer">INNOVEDGE × PROJECT EXPO 2027</div>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-pressed={paused}
          aria-label={paused ? 'Resume quotation animation' : 'Pause quotation animation'}
          className="auth-quote-pause"
        >
          {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
