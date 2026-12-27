import React from 'react';

export type WorkspaceNavTab = 'overview' | 'saved' | 'compare';

export interface WorkspaceHeaderProps {
  activeTab: WorkspaceNavTab;
  onLogoClick: () => void;
  onSelectTab: (tab: WorkspaceNavTab) => void;
  showStartButton?: boolean;
  onStartNewAssessment?: () => void;
  compareCount?: number;
}

/**
 * Reusable standalone workspace navigation header for Overview, Saved plans,
 * and Compare plans (outside the 9-step assessment flow, no step indicator).
 * Note: Intentionally omits a user profile control because authentication is not implemented.
 */
export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  activeTab,
  onLogoClick,
  onSelectTab,
  showStartButton = false,
  onStartNewAssessment,
  compareCount,
}) => {
  const navItems: { id: WorkspaceNavTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'saved', label: 'Saved plans' },
    { id: 'compare', label: 'Compare plans' },
  ];

  return (
    <header className="sticky top-0 z-30 w-full bg-white border-b border-[#EAEDE8]">
      <div className="max-w-[1160px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6 sm:gap-9 min-w-0">
          {/* Worthwhile logo and wordmark */}
          <button
            type="button"
            onClick={onLogoClick}
            className="flex items-center gap-2.5 shrink-0 cursor-pointer group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#163300] rounded-lg"
            aria-label="Worthwhile home"
          >
            <div className="w-8 h-8 rounded-lg bg-[#163300] text-white flex items-center justify-center font-bold text-[15px] tracking-tight group-hover:bg-[#1E4400] transition-colors">
              W
            </div>
            <span className="text-[16px] font-bold tracking-[-0.02em] text-[#162117] hidden sm:inline">
              Worthwhile
            </span>
          </button>

          {/* Horizontal workspace navigation */}
          <nav
            aria-label="Workspace navigation"
            className="flex items-center gap-1 sm:gap-6 overflow-x-auto no-scrollbar"
          >
            {navItems.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`relative py-2 px-2.5 sm:px-0 text-[13.5px] font-medium whitespace-nowrap transition-colors cursor-pointer rounded-full sm:rounded-none ${
                    isActive
                      ? 'text-[#163300] font-semibold bg-[#ECF9E0] sm:bg-transparent'
                      : 'text-[#626B60] hover:text-[#162117]'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.id === 'compare' &&
                    typeof compareCount === 'number' &&
                    compareCount > 0 && (
                      <span className="ml-1.5 text-[11px] font-semibold text-[#163300] tabular-nums">
                        ({compareCount})
                      </span>
                    )}
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="hidden sm:block absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#163300] rounded-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Optional right-side CTA (used in empty workspace view matching 10.04) */}
        {showStartButton && onStartNewAssessment && (
          <button
            type="button"
            onClick={onStartNewAssessment}
            className="px-4 py-2 rounded-full bg-[#163300] text-white text-[13px] font-semibold hover:bg-[#1E4400] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Start new assessment
          </button>
        )}
      </div>
    </header>
  );
};
