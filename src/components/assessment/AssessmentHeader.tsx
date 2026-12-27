import React from 'react';

interface AssessmentHeaderProps {
  currentStep?: number;
  totalSteps?: number;
  stepLabel?: string;
  onLogoClick?: () => void;
  onSavedPlansClick?: () => void;
}

export const AssessmentHeader: React.FC<AssessmentHeaderProps> = ({
  currentStep = 1,
  totalSteps = 9,
  stepLabel = 'Start your plan',
  onLogoClick,
  onSavedPlansClick,
}) => {
  const safeTotal = Math.max(1, totalSteps);
  const clampedStep = Math.min(Math.max(1, currentStep), safeTotal);
  const progressPercent = Math.round((clampedStep / safeTotal) * 100);

  return (
    <header className="w-full bg-[var(--ww-bg,#FFFFFF)] border-b border-[var(--ww-border,#EAEDE8)] sticky top-0 z-40">
      <div className="max-w-[1440px] mx-auto px-5 sm:px-8 lg:px-12 h-16 flex items-center justify-between gap-4">
        {/* Left: Worthwhile Logo & Wordmark */}
        <button
          type="button"
          onClick={onLogoClick}
          className="inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 cursor-pointer"
          aria-label="Worthwhile home"
        >
          <span
            className="w-8 h-8 rounded-[8px] bg-[var(--ww-forest,#163300)] text-white flex items-center justify-center text-sm font-semibold tracking-tight shrink-0"
            aria-hidden="true"
          >
            W
          </span>
          <span className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ww-text-primary,#162117)]">
            Worthwhile
          </span>
        </button>

        {/* Center: Step Progress Indicator (desktop & tablet) */}
        <div
          className="hidden sm:flex flex-col items-center justify-center gap-2 min-w-[200px] md:min-w-[260px]"
          aria-label={`Step ${clampedStep} of ${safeTotal}: ${stepLabel}`}
        >
          <div className="flex items-center gap-2 text-[13px] leading-none whitespace-nowrap">
            <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
              Step {clampedStep} of {safeTotal}
            </span>
            <span className="text-[#B8BFB5]" aria-hidden="true">
              ·
            </span>
            <span className="text-[var(--ww-text-secondary,#626B60)] font-normal">
              {stepLabel}
            </span>
          </div>

          <div
            className="w-full max-w-[260px] h-[5px] rounded-full bg-[var(--ww-border,#EAEDE8)] overflow-hidden"
            role="progressbar"
            aria-valuenow={clampedStep}
            aria-valuemin={1}
            aria-valuemax={safeTotal}
          >
            <div
              className="h-full rounded-full bg-[var(--ww-forest,#163300)] transition-transform duration-300 ease-out origin-left"
              style={{ transform: `scaleX(${progressPercent / 100})` }}
            />
          </div>
        </div>

        {/* Right: Saved plans link */}
        <button
          type="button"
          onClick={onSavedPlansClick}
          className="text-[14px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] transition-colors whitespace-nowrap shrink-0 rounded-md px-2 py-1.5 -mr-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 cursor-pointer"
        >
          Saved plans
        </button>
      </div>

      {/* Compact Step Progress Row for Mobile */}
      <div className="sm:hidden px-5 pb-3 pt-0.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[12px] leading-none">
          <span className="font-semibold text-[var(--ww-text-primary,#162117)] tabular-nums">
            Step {clampedStep} of {safeTotal}
          </span>
          <span className="text-[var(--ww-text-secondary,#626B60)]">
            {stepLabel}
          </span>
        </div>
        <div
          className="w-full h-1 rounded-full bg-[var(--ww-border,#EAEDE8)] overflow-hidden"
          role="progressbar"
          aria-valuenow={clampedStep}
          aria-valuemin={1}
          aria-valuemax={safeTotal}
        >
          <div
            className="h-full rounded-full bg-[var(--ww-forest,#163300)] transition-transform duration-300 ease-out origin-left"
            style={{ transform: `scaleX(${progressPercent / 100})` }}
          />
        </div>
      </div>
    </header>
  );
};
