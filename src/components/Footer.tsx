// Import React and state hook for analytics opt-out toggle
import React, { useState } from 'react';
// Import Lucide icons for device badges and GitHub repository link
import { Smartphone, Monitor, Github, ExternalLink, ShieldCheck } from 'lucide-react';
import { isAnalyticsOptedOut, setAnalyticsOptedOut } from '../utils/uxAnalytics';

// Global footer component displaying brand summary, supported devices, privacy notice, and repository link
export const Footer: React.FC = () => {
  const [optedOut, setOptedOut] = useState<boolean>(() => isAnalyticsOptedOut());

  const handleToggleOptOut = () => {
    const next = !optedOut;
    setAnalyticsOptedOut(next);
    setOptedOut(next);
  };

  return (
    // Footer landmark hidden when printing physical resource sheets
    <footer className="civic-footer print:hidden">
      <div className="civic-container space-y-4">
        <div className="civic-footer-inner flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Site title and service area description */}
          <div>
            <strong className="text-white font-serif text-base block">CivicBridge</strong>
            <span className="text-xs text-stone-300">Community Resource Directory · Forsyth County, Georgia</span>
          </div>

          {/* Device compatibility badges showing verified screen targets */}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-stone-400 font-mono text-[11px] uppercase mr-1">Responsive on:</span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-stone-800 text-stone-200 border border-stone-700 font-medium">
              <Smartphone className="w-3.5 h-3.5 text-amber-400" />
              <span>iPhone</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-stone-800 text-stone-200 border border-stone-700 font-medium">
              <Monitor className="w-3.5 h-3.5 text-amber-400" />
              <span>PC Browser</span>
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-stone-800 text-stone-200 border border-stone-700 font-medium">
              <Smartphone className="w-3.5 h-3.5 text-amber-400" />
              <span>Mobile Phone</span>
            </span>
          </div>

          {/* External link to the open-source GitHub project repository */}
          <div>
            <a
              href="https://github.com/robogoli/Website-Design-Project"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-stone-800 hover:bg-stone-700 text-stone-100 hover:text-white rounded-lg text-xs font-mono font-medium transition-colors border border-stone-700 shadow-xs"
            >
              <Github className="w-4 h-4 text-stone-300" />
              <span>GitHub: robogoli/Website-Design-Project</span>
              <ExternalLink className="w-3.5 h-3.5 text-stone-400" />
            </a>
          </div>
        </div>

        {/* Privacy-preserving anonymous usability analytics notice */}
        <div className="pt-3 border-t border-stone-800/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-stone-400">
          <div className="flex items-start sm:items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
            <span>
              Privacy-first usability metrics: CivicBridge measures anonymous navigation, search quality, and page speed only—never names, emails, keystrokes, or precise location.
            </span>
          </div>
          <button
            type="button"
            onClick={handleToggleOptOut}
            className="text-stone-300 hover:text-white underline text-[11px] font-medium whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            {optedOut ? 'Anonymous analytics paused (Resume)' : 'Pause anonymous analytics'}
          </button>
        </div>

        {/* Bottom copyright line with dynamic year and technology attribution */}
        <div className="pt-3 border-t border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between text-xs text-stone-400 gap-2">
          <div>
            &copy; {new Date().getFullYear()} CivicBridge · Serving Cumming and Forsyth County residents · Dedicated to equitable community wayfinding
          </div>
          <div>
            Built with Semantic HTML5, Handcrafted CSS3 &amp; React 19
          </div>
        </div>
      </div>
    </footer>
  );
};

