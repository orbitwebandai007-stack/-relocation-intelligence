import React, { useState, useEffect } from 'react';
import {
  ArrowRight,
  ReceiptText,
  MapPin,
  PiggyBank,
  AlertCircle,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { CityAutocomplete } from '../assessment/CityAutocomplete';
import { WireframeScreenProps } from './wireframeTypes';
import { CITIES } from '../../data/relocationData';
import {
  DESTINATION_OPTIONS,
  OriginCityOption,
  findOriginCityByName,
  getDestinationLabel,
} from '../../data/indianCities';
import { CityKey } from '../../types';

export const Screen03CitySelect: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
}) => {
  // Determine whether the user is resuming previously entered assessment data vs starting fresh
  const hasExistingAssessment = Boolean(
    state.wpConfirmed ||
      state.st > 0 ||
      (state.sel && state.sel.length > 0) ||
      state.isCompleted
  );

  const shouldPrefillOrigin = Boolean(state.originSelected || hasExistingAssessment);
  const shouldPrefillDest = Boolean(
    (state.destinationSelected || hasExistingAssessment) &&
      state.city &&
      CITIES[state.city]
  );

  const [originQuery, setOriginQuery] = useState<string>(() =>
    shouldPrefillOrigin ? state.from || '' : ''
  );
  const [selectedOrigin, setSelectedOrigin] = useState<OriginCityOption | null>(() =>
    shouldPrefillOrigin ? findOriginCityByName(state.from || '') : null
  );
  const [selectedDest, setSelectedDest] = useState<CityKey | ''>(() =>
    shouldPrefillDest ? state.city : ''
  );

  // Sync cleanly when a fresh plan is created or a saved plan is loaded while mounted
  useEffect(() => {
    const resumeOrigin = Boolean(
      state.originSelected ||
        state.wpConfirmed ||
        state.st > 0 ||
        (state.sel && state.sel.length > 0) ||
        state.isCompleted
    );
    const resumeDest = Boolean(
      (state.destinationSelected ||
        state.wpConfirmed ||
        state.st > 0 ||
        (state.sel && state.sel.length > 0) ||
        state.isCompleted) &&
        state.city &&
        CITIES[state.city]
    );

    if (resumeOrigin && state.from) {
      setOriginQuery(state.from);
      setSelectedOrigin(findOriginCityByName(state.from));
    } else if (!state.originSelected && !state.wpConfirmed && state.st === 0) {
      setOriginQuery('');
      setSelectedOrigin(null);
    }

    if (resumeDest && state.city && CITIES[state.city]) {
      setSelectedDest(state.city);
    } else if (!state.destinationSelected && !state.wpConfirmed && state.st === 0) {
      setSelectedDest('');
    }
  }, [state.journeyStartedAt]);

  const selectedDestLabel = getDestinationLabel(selectedDest);

  // Detect identical origin and destination (e.g., Bengaluru -> Bengaluru, Gurugram/Noida -> Delhi NCR, Mumbai -> Mumbai)
  const isSameCity = Boolean(
    selectedOrigin &&
      selectedDest &&
      ((selectedOrigin.destinationKey &&
        selectedOrigin.destinationKey === selectedDest) ||
        selectedOrigin.name.trim().toLowerCase() ===
          selectedDestLabel.trim().toLowerCase())
  );

  const canContinue = Boolean(selectedOrigin && selectedDest && !isSameCity);

  const handleOriginInputChange = (nextValue: string) => {
    setOriginQuery(nextValue);
    if (
      selectedOrigin &&
      nextValue.trim().toLowerCase() !== selectedOrigin.name.toLowerCase()
    ) {
      setSelectedOrigin(null);
      onUpdateState({ originSelected: false, from: '' });
    } else if (!nextValue.trim()) {
      setSelectedOrigin(null);
      onUpdateState({ originSelected: false, from: '' });
    }
  };

  const handleSelectOrigin = (city: OriginCityOption) => {
    setOriginQuery(city.name);
    setSelectedOrigin(city);
    onUpdateState({
      from: city.name,
      originSelected: true,
    });
  };

  const handleClearOrigin = () => {
    setOriginQuery('');
    setSelectedOrigin(null);
    onUpdateState({ originSelected: false, from: '' });
  };

  const handleSelectDestination = (destKey: CityKey) => {
    setSelectedDest(destKey);
    const cityChanged = state.city !== destKey;

    if (cityChanged) {
      const chosenCityData = CITIES[destKey] || CITIES.blr;
      const defaultHub = chosenCityData.hubs[0];
      onUpdateState({
        city: destKey,
        destinationSelected: true,
        wp: {
          name: defaultHub[0],
          lat: defaultHub[1],
          lng: defaultHub[2],
        },
        wpConfirmed: false,
        sel: [],
        depositMonthsOverride: undefined,
        brokerageOverride: undefined,
      });
    } else {
      onUpdateState({
        city: destKey,
        destinationSelected: true,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canContinue || !selectedOrigin || !selectedDest) return;

    const chosenCityData = CITIES[selectedDest] || CITIES.blr;
    const isSwitchingCity = state.city !== selectedDest;

    if (isSwitchingCity || !state.wp) {
      const defaultHub = chosenCityData.hubs[0];
      onUpdateState({
        from: selectedOrigin.name,
        city: selectedDest,
        originSelected: true,
        destinationSelected: true,
        wp: {
          name: defaultHub[0],
          lat: defaultHub[1],
          lng: defaultHub[2],
        },
        wpConfirmed: false,
        flowPhase: 'workplace_select',
        sel: [],
        depositMonthsOverride: undefined,
        brokerageOverride: undefined,
      });
    } else {
      onUpdateState({
        from: selectedOrigin.name,
        city: selectedDest,
        originSelected: true,
        destinationSelected: true,
        flowPhase: 'workplace_select',
      });
    }

    onNavigate(4); // Advance to existing next step (Workplace Selection)
  };

  return (
    <div className="ww-scope w-full min-h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col">
      <AssessmentHeader
        currentStep={1}
        totalSteps={9}
        stepLabel="Start your plan"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      <main className="flex-1 w-full flex items-start lg:items-center justify-center px-5 sm:px-8 lg:px-12 py-10 sm:py-14 lg:py-16">
        <div className="w-full max-w-[1080px] grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-0 items-start">
          {/* Left Column: Interactive Form */}
          <section className="lg:col-span-6 lg:pr-14 xl:pr-16">
            <form onSubmit={handleSubmit} noValidate className="w-full max-w-[520px]">
              <h1 className="text-[32px] sm:text-[38px] lg:text-[42px] font-bold tracking-[-0.03em] leading-[1.12] text-[var(--ww-forest,#163300)] [text-wrap:balance]">
                Is your next opportunity worth the move?
              </h1>

              <p className="mt-4 text-[15px] sm:text-[16px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)] max-w-[44ch]">
                See what your salary actually leaves you with after rent, deposits, and daily living costs in a new city.
              </p>

              {/* Current City Autocomplete */}
              <div className="mt-9">
                <CityAutocomplete
                  label="Current city"
                  value={originQuery}
                  selectedCity={selectedOrigin}
                  onInputChange={handleOriginInputChange}
                  onSelectCity={handleSelectOrigin}
                  onClear={handleClearOrigin}
                  placeholder="Search your current city…"
                />
              </div>

              {/* Destination 2×3 Grid */}
              <fieldset className="mt-8">
                <legend className="block text-[14px] font-medium text-[var(--ww-text-primary,#162117)] mb-3">
                  Where is the new job?
                </legend>

                <div
                  role="radiogroup"
                  aria-label="Destination city"
                  className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                >
                  {DESTINATION_OPTIONS.map((city, idx) => {
                    const isSelected = selectedDest === city.key;
                    const isIdenticalMatch =
                      isSelected && isSameCity;

                    return (
                      <button
                        key={city.key}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => handleSelectDestination(city.key)}
                        onKeyDown={(e) => {
                          let nextIdx: number | null = null;
                          if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                            nextIdx = (idx + 1) % DESTINATION_OPTIONS.length;
                          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                            nextIdx =
                              (idx - 1 + DESTINATION_OPTIONS.length) %
                              DESTINATION_OPTIONS.length;
                          }
                          if (nextIdx !== null) {
                            e.preventDefault();
                            const nextCity = DESTINATION_OPTIONS[nextIdx];
                            handleSelectDestination(nextCity.key);
                            const container = e.currentTarget.parentElement;
                            const nextBtn = container?.querySelectorAll<HTMLButtonElement>(
                              '[role="radio"]'
                            )[nextIdx];
                            nextBtn?.focus();
                          }
                        }}
                        className={`w-full h-[52px] px-4 rounded-[12px] flex items-center justify-between gap-3 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/45 cursor-pointer ${
                          isIdenticalMatch
                            ? 'bg-[#FFF8F1] border-[1.5px] border-[#B45309]'
                            : isSelected
                            ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/55 border-[1.5px] border-[var(--ww-forest,#163300)]'
                            : 'bg-[var(--ww-bg,#FFFFFF)] border border-[#D5DBD2] hover:border-[#9CA698] hover:bg-[var(--ww-surface-secondary,#F4F5F0)]/55'
                        }`}
                      >
                        <span
                          className={`text-[15px] leading-none whitespace-nowrap ${
                            isSelected
                              ? 'font-semibold text-[var(--ww-forest,#163300)]'
                              : 'font-medium text-[var(--ww-text-primary,#162117)]'
                          }`}
                        >
                          {city.label}
                        </span>

                        <span
                          className={`w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center transition-colors ${
                            isIdenticalMatch
                              ? 'border-[1.5px] border-[#B45309] bg-white'
                              : isSelected
                              ? 'border-[1.5px] border-[var(--ww-forest,#163300)] bg-[var(--ww-forest,#163300)]'
                              : 'border border-[#C9D0C6] bg-white'
                          }`}
                          aria-hidden="true"
                        >
                          {isSelected && (
                            <span
                              className={`w-[7px] h-[7px] rounded-full ${
                                isIdenticalMatch
                                  ? 'bg-[#B45309]'
                                  : 'bg-[var(--ww-lime,#9FE870)]'
                              }`}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Identical origin/destination inline warning */}
                {isSameCity && (
                  <div
                    role="alert"
                    className="mt-3 flex items-start gap-2 text-[13px] leading-[1.45] text-[#9A3412]"
                  >
                    <AlertCircle
                      className="w-4 h-4 shrink-0 mt-0.5"
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    <span>
                      Your current city and destination are the same ({selectedDestLabel}). Choose a different destination city to compare a move.
                    </span>
                  </div>
                )}
              </fieldset>

              {/* Primary Action Row */}
              <div className="mt-9 flex flex-wrap items-center gap-x-5 gap-y-3">
                <button
                  type="submit"
                  disabled={!canContinue}
                  className={`h-[48px] px-6 rounded-[12px] inline-flex items-center justify-center gap-2.5 text-[14.5px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 ${
                    canContinue
                      ? 'bg-[var(--ww-lime,#9FE870)] hover:bg-[var(--ww-lime-hover,#8CE05A)] text-[var(--ww-forest,#163300)] cursor-pointer'
                      : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
                  }`}
                >
                  <span>Start my relocation plan</span>
                  <ArrowRight className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
                </button>

                <span className="text-[13.5px] text-[var(--ww-text-secondary,#626B60)] whitespace-nowrap">
                  Takes about 3 minutes
                </span>
              </div>
            </form>
          </section>

          {/* Right Column: Contextual Overview */}
          <aside className="lg:col-span-6 lg:border-l lg:border-[var(--ww-border,#EAEDE8)] pt-10 border-t border-[var(--ww-border,#EAEDE8)] lg:border-t-0 lg:pt-2 lg:pl-14 xl:pl-16">
            <div className="w-full max-w-[440px]">
              <h2 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.025em] leading-[1.2] text-[var(--ww-forest,#163300)]">
                Make your move with clarity.
              </h2>

              <p className="mt-2.5 text-[14.5px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
                Your relocation plan compares your life today with what awaits you in a new city.
              </p>

              {/* Dynamic Origin → Destination Indicator */}
              <div
                className="mt-8 py-6 border-y border-[var(--ww-border,#EAEDE8)] flex items-center gap-4"
                aria-live="polite"
              >
                <div className="min-w-0 shrink-0 max-w-[38%]">
                  <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)] mb-1">
                    From
                  </span>
                  <span
                    className={`block text-[15px] sm:text-[16px] leading-snug truncate ${
                      selectedOrigin
                        ? 'font-semibold text-[var(--ww-text-primary,#162117)]'
                        : 'font-normal text-[var(--ww-text-secondary,#626B60)]'
                    }`}
                  >
                    {selectedOrigin ? selectedOrigin.name : 'Select a city'}
                  </span>
                </div>

                {/* Connector Line */}
                <div
                  className="flex-1 flex items-center gap-2 min-w-[64px] pt-4"
                  aria-hidden="true"
                >
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 transition-colors ${
                      selectedOrigin
                        ? 'bg-[var(--ww-forest,#163300)]'
                        : 'border border-[#BAC2B7] bg-white'
                    }`}
                  />
                  <span
                    className={`flex-1 h-px transition-colors ${
                      selectedOrigin && selectedDest
                        ? 'bg-[var(--ww-forest,#163300)]/45'
                        : 'bg-[var(--ww-border-strong,#D5DBD2)]'
                    }`}
                  />
                  <ArrowRight
                    className={`w-3.5 h-3.5 shrink-0 transition-colors ${
                      canContinue
                        ? 'text-[var(--ww-forest,#163300)]'
                        : 'text-[var(--ww-text-secondary,#626B60)]'
                    }`}
                    strokeWidth={1.75}
                  />
                  <span
                    className={`flex-1 h-px transition-colors ${
                      selectedDest
                        ? 'bg-[var(--ww-forest,#163300)]/45'
                        : 'bg-[var(--ww-border-strong,#D5DBD2)]'
                    }`}
                  />
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 transition-colors ${
                      selectedDest
                        ? isSameCity
                          ? 'border-[1.5px] border-[#B45309] bg-[#B45309]'
                          : 'border-[1.5px] border-[var(--ww-forest,#163300)] bg-[var(--ww-lime,#9FE870)]'
                        : 'border-[1.5px] border-[var(--ww-forest,#163300)] bg-white'
                    }`}
                  />
                </div>

                <div className="min-w-0 shrink-0 max-w-[38%] text-right">
                  <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)] mb-1">
                    To
                  </span>
                  <span
                    className={`block text-[15px] sm:text-[16px] leading-snug truncate ${
                      selectedDestLabel
                        ? isSameCity
                          ? 'font-semibold text-[#9A3412]'
                          : 'font-semibold text-[var(--ww-text-primary,#162117)]'
                        : 'font-normal text-[var(--ww-text-secondary,#626B60)]'
                    }`}
                  >
                    {selectedDestLabel || 'Choose a city'}
                  </span>
                </div>
              </div>

              {/* Three Informational Sections */}
              <ul className="mt-8 space-y-6">
                <li className="flex items-start gap-3.5">
                  <ReceiptText
                    className="w-[18px] h-[18px] text-[var(--ww-text-primary,#162117)] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-[15px] font-medium text-[var(--ww-text-primary,#162117)] leading-snug">
                      Understand your new expenses
                    </h3>
                    <p className="mt-1 text-[13.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
                      See how rent, upfront security deposits, and daily living costs affect your take-home pay.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3.5">
                  <MapPin
                    className="w-[18px] h-[18px] text-[var(--ww-text-primary,#162117)] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-[15px] font-medium text-[var(--ww-text-primary,#162117)] leading-snug">
                      Find suitable neighbourhoods
                    </h3>
                    <p className="mt-1 text-[13.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
                      Discover areas near your workplace that fit your budget and commute preferences.
                    </p>
                  </div>
                </li>

                <li className="flex items-start gap-3.5">
                  <PiggyBank
                    className="w-[18px] h-[18px] text-[var(--ww-text-primary,#162117)] shrink-0 mt-0.5"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                  <div>
                    <h3 className="text-[15px] font-medium text-[var(--ww-text-primary,#162117)] leading-snug">
                      Compare your potential savings
                    </h3>
                    <p className="mt-1 text-[13.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
                      Know whether the new offer genuinely increases what you save each month.
                    </p>
                  </div>
                </li>
              </ul>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
