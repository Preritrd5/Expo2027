import React, { createContext, useContext, useEffect, useState } from 'react';
import { THEME_OPTIONS, type ThemeId, type ThemeOption } from '../shared/types.ts';

interface ThemeContextValue {
  theme: ThemeId;
  option: ThemeOption;
  setTheme: (id: ThemeId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    const saved = typeof window !== 'undefined' ? localStorage.getItem('innovnexus_theme') : null;
    if (saved && THEME_OPTIONS.some((t) => t.id === saved)) return saved as ThemeId;
    return 'midnight';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('innovnexus_theme', theme);
  }, [theme]);

  const option = THEME_OPTIONS.find((t) => t.id === theme) ?? THEME_OPTIONS[0];

  return (
    <ThemeContext.Provider value={{ theme, option, setTheme: setThemeState }}>
      {children}
    </ThemeContext.Provider>
  );
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}

export const ThemeSwitcher: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { theme, setTheme } = useTheme();
  return (
    <div className="inline-flex items-center gap-1.5" role="group" aria-label="Color theme">
      {THEME_OPTIONS.map((t) => {
        const active = t.id === theme;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => setTheme(t.id)}
            title={t.name}
            aria-label={`Switch to ${t.name} theme`}
            className={`rounded-full transition-transform cursor-pointer ${
              compact ? 'w-4 h-4' : 'w-5 h-5'
            } ${active ? 'ring-2 ring-white ring-offset-2 ring-offset-[#070B14] scale-110' : 'opacity-70 hover:opacity-100'}`}
            style={{ backgroundColor: t.swatch }}
          />
        );
      })}
    </div>
  );
};
