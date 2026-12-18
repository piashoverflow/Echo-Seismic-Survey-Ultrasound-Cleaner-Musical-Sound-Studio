import { useState } from 'react';
import { Globe, RotateCcw } from 'lucide-react';
import { Language, ModuleId } from './types';
import { getText } from './i18n';
import { Module1Echo } from './components/Module1Echo';
import { Module2Applications } from './components/Module2Applications';
import { Module3MusicalSound } from './components/Module3MusicalSound';

export default function App() {
  const [lang, setLang] = useState<Language>('bn');
  const [activeModule, setActiveModule] = useState<ModuleId>('echo');
  const [resetSignal, setResetSignal] = useState<number>(0);

  const t = getText(lang);

  const toggleLanguage = () => {
    setLang((prev) => (prev === 'bn' ? 'en' : 'bn'));
  };

  const handleReset = () => {
    setResetSignal((n) => n + 1);
  };

  const tabs: { id: ModuleId; label: string }[] = [
    { id: 'echo', label: t.tab1 },
    { id: 'applications', label: t.tab2 },
    { id: 'musical', label: t.tab3 },
  ];

  return (
    <div className="min-h-screen bg-sky-50 text-slate-950 flex flex-col">
      {/* Top Navigation & Branding Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-sky-200 shadow-2xs">
        <div className="max-w-[1920px] mx-auto px-3 lg:px-5 py-2 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          {/* Left: Dynamic Studio Title */}
          <div className="min-w-0 flex items-center">
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-950 truncate max-w-[300px] sm:max-w-[400px] xl:max-w-[380px]">
              {t.studioTitle}
            </h1>
          </div>

          {/* Center: 3 Interactive Lab Mode Tabs (Pill Navigation) */}
          <nav
            aria-label="Lab Modules"
            className="order-3 xl:order-2 w-full xl:w-auto flex items-center justify-start xl:justify-center gap-1 p-1 bg-sky-50 border border-sky-200 rounded-full overflow-x-auto"
          >
            {tabs.map((tab) => {
              const isActive = activeModule === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveModule(tab.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-700 hover:text-slate-950 hover:bg-white/80'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Right: Language Switcher, Reset Button & Bold Red Institution Badge */}
          <div className="order-2 xl:order-3 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleLanguage}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-sky-50 hover:bg-sky-100 border border-sky-200 text-xs font-bold text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t.langToggle}</span>
            </button>

            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-slate-50 border border-sky-200 text-xs font-bold text-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-sky-700" />
              <span>{t.reset}</span>
            </button>

            <span className="bg-rose-50 border border-rose-300 text-rose-600 font-extrabold px-3 py-1 rounded-full text-sm whitespace-nowrap shrink-0">
              উদ্ভাস
            </span>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="flex-1 w-full max-w-[1920px] mx-auto px-3 lg:px-5 py-3 flex flex-col">
        {activeModule === 'echo' && <Module1Echo lang={lang} resetSignal={resetSignal} />}
        {activeModule === 'applications' && (
          <Module2Applications lang={lang} resetSignal={resetSignal} />
        )}
        {activeModule === 'musical' && (
          <Module3MusicalSound lang={lang} resetSignal={resetSignal} />
        )}
      </main>
    </div>
  );
}
