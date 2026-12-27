import React, { useState } from 'react';
import { Menu, X } from 'lucide-react';

interface LandingNavProps {
  onLogoClick: () => void;
  onScrollTo: (sectionId: string) => void;
  onSavedPlansClick: () => void;
  onStartAssessment: () => void;
}

export const LandingNav: React.FC<LandingNavProps> = ({
  onLogoClick,
  onScrollTo,
  onSavedPlansClick,
  onStartAssessment,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleAnchor = (sectionId: string) => {
    setMobileMenuOpen(false);
    onScrollTo(sectionId);
  };

  return (
    <header className="w-full bg-[var(--ww-lime,#9FE870)] sticky top-0 z-40">
      <div className="max-w-[1200px] mx-auto px-5 sm:px-8 h-[72px] flex items-center justify-between gap-4">
        {/* Left: Brand + Primary Anchor Navigation */}
        <div className="flex items-center gap-8 lg:gap-10 min-w-0">
          <button
            type="button"
            onClick={() => {
              setMobileMenuOpen(false);
              onLogoClick();
            }}
            className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/50 cursor-pointer"
            aria-label="Worthwhile home"
          >
            <span
              className="w-7 h-7 rounded-[7px] bg-[var(--ww-forest,#163300)] text-white flex items-center justify-center text-[13px] font-bold tracking-tight shrink-0"
              aria-hidden="true"
            >
              W
            </span>
            <span className="text-[16px] font-bold tracking-[-0.02em] text-[var(--ww-forest,#163300)]">
              Worthwhile
            </span>
          </button>

          <nav
            className="hidden md:flex items-center gap-6 lg:gap-7"
            aria-label="Landing page sections"
          >
            <button
              type="button"
              onClick={() => handleAnchor('how-it-works')}
              className="text-[13.5px] font-medium text-[var(--ww-forest,#163300)]/85 hover:text-[var(--ww-forest,#163300)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => handleAnchor('explore-cities')}
              className="text-[13.5px] font-medium text-[var(--ww-forest,#163300)]/85 hover:text-[var(--ww-forest,#163300)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
            >
              Explore cities
            </button>
            <button
              type="button"
              onClick={() => handleAnchor('about')}
              className="text-[13.5px] font-medium text-[var(--ww-forest,#163300)]/85 hover:text-[var(--ww-forest,#163300)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
            >
              About
            </button>
          </nav>
        </div>

        {/* Right: Saved plans + Primary Pill CTA */}
        <div className="hidden md:flex items-center gap-5 shrink-0">
          <button
            type="button"
            onClick={onSavedPlansClick}
            className="text-[13.5px] font-medium text-[var(--ww-forest,#163300)]/85 hover:text-[var(--ww-forest,#163300)] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded px-1.5 py-1"
          >
            Saved plans
          </button>

          <button
            type="button"
            onClick={onStartAssessment}
            className="h-[38px] px-5 rounded-full bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white text-[13.5px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ww-lime,#9FE870)]"
          >
            Start assessment
          </button>
        </div>

        {/* Mobile Actions */}
        <div className="flex md:hidden items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onStartAssessment}
            className="h-[34px] px-3.5 rounded-full bg-[var(--ww-forest,#163300)] text-white text-[12.5px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Start
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--ww-forest,#163300)] hover:bg-[var(--ww-forest,#163300)]/10 transition-colors cursor-pointer"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? (
              <X className="w-5 h-5" strokeWidth={2} />
            ) : (
              <Menu className="w-5 h-5" strokeWidth={2} />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Dropdown Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-[var(--ww-forest,#163300)]/12 bg-[var(--ww-lime,#9FE870)] px-5 py-4 space-y-1">
          <button
            type="button"
            onClick={() => handleAnchor('how-it-works')}
            className="w-full text-left py-2.5 text-[15px] font-medium text-[var(--ww-forest,#163300)] cursor-pointer"
          >
            How it works
          </button>
          <button
            type="button"
            onClick={() => handleAnchor('explore-cities')}
            className="w-full text-left py-2.5 text-[15px] font-medium text-[var(--ww-forest,#163300)] cursor-pointer"
          >
            Explore cities
          </button>
          <button
            type="button"
            onClick={() => handleAnchor('about')}
            className="w-full text-left py-2.5 text-[15px] font-medium text-[var(--ww-forest,#163300)] cursor-pointer"
          >
            About
          </button>
          <div className="pt-2 mt-2 border-t border-[var(--ww-forest,#163300)]/12">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onSavedPlansClick();
              }}
              className="w-full text-left py-2.5 text-[15px] font-semibold text-[var(--ww-forest,#163300)] cursor-pointer"
            >
              Saved plans
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
