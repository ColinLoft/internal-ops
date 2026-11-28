import React from 'react';
import { HARDWARE_SECTIONS, type HardwareSection, navigate } from './hardwareModel';

export function HardwareWorkspaceNav({ section }: { section: HardwareSection }) {
  return <nav aria-label="Hardware modules" className="mt-4 flex gap-6 overflow-x-auto border-b border-slate-800">
    {HARDWARE_SECTIONS.map((item) => {
      const active = section === item.id;
      return <button
        key={item.id}
        type="button"
        aria-current={active ? 'page' : undefined}
        onClick={() => navigate(item.path)}
        className={`relative -mb-px min-h-11 shrink-0 border-b-2 px-0 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 ${active ? 'border-brand-400 text-white' : 'border-transparent text-slate-300 hover:text-white'}`}
      >
        {item.label}
      </button>;
    })}
  </nav>;
}
