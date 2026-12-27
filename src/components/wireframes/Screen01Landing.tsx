import React, { useState } from 'react';
import { X } from 'lucide-react';
import { WireframeScreenProps } from './wireframeTypes';
import { LandingNav } from '../landing/LandingNav';
import {
  HeroAssessmentCard,
  ProblemComparisonBars,
  NeighbourhoodDiscoveryPreview,
  FinancialComparisonPreview,
  WhatIfScenarioPreview,
} from '../landing/LandingPreviews';
import {
  LANDING_CITIES,
  HOW_IT_WORKS_STEPS,
  PRODUCT_PRINCIPLES,
  PROBLEM_SECTION_VISUAL,
  ILLUSTRATIVE_MOVE,
} from '../landing/landingData';
import { CITIES } from '../../data/relocationData';
import { CityKey } from '../../types';

type FooterNoticeKey = 'privacy' | 'terms' | 'contact' | null;

const FOOTER_NOTICES: Record<Exclude<FooterNoticeKey, null>, { title: string; body: string }> = {
  privacy: {
    title: 'Privacy policy',
    body: 'A dedicated Privacy Policy document has not been published for this preview yet. Assessment inputs entered in Worthwhile are stored locally in your browser storage.',
  },
  terms: {
    title: 'Terms',
    body: 'Dedicated Terms of Use have not been published for this preview yet. All salary, rent, deposit, and commute outputs are indicative planning estimates.',
  },
  contact: {
    title: 'Contact',
    body: 'Contact details are not yet configured for this preview.',
  },
};

export const Screen01Landing: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  onResumePlan,
  onSelectDestination,
}) => {
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [footerNotice, setFooterNotice] = useState<FooterNoticeKey>(null);

  const hasUnfinishedPlan = Boolean(
    state.originSelected ||
      state.destinationSelected ||
      state.wpConfirmed ||
      state.st > 0 ||
      (state.sel && state.sel.length > 0)
  );

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Routes directly to existing Step 01 (Destination Selection) without duplicating it
  const handleOpenAssessment = () => {
    onNavigate(3);
  };

  const handleResumeAssessment = () => {
    if (state.wpConfirmed || state.st > 0 || (state.sel && state.sel.length > 0)) {
      if (onResumePlan) {
        onResumePlan();
      } else {
        onNavigate(2);
      }
    } else {
      onNavigate(3);
    }
  };

  const handleSelectCityCard = (cityKey: CityKey) => {
    if (onSelectDestination) {
      onSelectDestination(cityKey);
      return;
    }
    const cityData = CITIES[cityKey] || CITIES.blr;
    const defaultHub = cityData.hubs[0];
    onUpdateState({
      city: cityKey,
      destinationSelected: true,
      originSelected: false,
      wp: {
        name: defaultHub[0],
        lat: defaultHub[1],
        lng: defaultHub[2],
      },
      wpConfirmed: false,
      st: 0,
      sel: [],
      flowPhase: 'onboarding',
      journeyStartedAt: Date.now(),
      depositMonthsOverride: undefined,
      brokerageOverride: undefined,
    });
    onNavigate(3);
  };

  const currentPlanLabel =
    state.originSelected && state.destinationSelected && state.from && CITIES[state.city]
      ? `${state.from} → ${CITIES[state.city].name}`
      : state.destinationSelected && CITIES[state.city]
      ? `${CITIES[state.city].name} plan`
      : 'your assessment';

  return (
    <div className="ww-landing w-full min-h-screen bg-white text-[var(--ww-text-primary,#162117)] overflow-x-clip">
      {/* 1. Navigation */}
      <LandingNav
        onLogoClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        onScrollTo={scrollToSection}
        onSavedPlansClick={() => onNavigate(12)}
        onStartAssessment={handleOpenAssessment}
      />

      {/* 2. Hero Section (#9FE870) + Overlapping Preview Card */}
      <section className="relative w-full">
        <div className="w-full bg-[var(--ww-lime,#9FE870)] pt-12 sm:pt-16 lg:pt-20 pb-36 sm:pb-44 px-5 sm:px-8">
          <div className="max-w-[920px] mx-auto text-center">
            <h1 className="ww-display text-[48px] sm:text-[64px] lg:text-[76px] text-[var(--ww-forest,#163300)] tracking-[-0.015em] leading-[0.94]">
              <span className="block">Is your next opportunity</span>
              <span className="block">worth the move?</span>
            </h1>

            <p className="mt-5 sm:mt-6 text-[15.5px] sm:text-[17px] leading-[1.55] text-[var(--ww-forest,#163300)]/85 max-w-[54ch] mx-auto">
              A higher salary doesn’t always mean a better life. Understand what you’ll actually earn, spend and save before relocating for your next job.
            </p>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
              <button
                type="button"
                onClick={handleOpenAssessment}
                className="h-[46px] px-7 rounded-full bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] text-white text-[14.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--ww-lime,#9FE870)]"
              >
                Assess your move
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('how-it-works')}
                className="h-[46px] px-7 rounded-full border border-[var(--ww-forest,#163300)]/55 hover:border-[var(--ww-forest,#163300)] hover:bg-[var(--ww-forest,#163300)]/8 text-[var(--ww-forest,#163300)] text-[14.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]"
              >
                See how it works
              </button>
            </div>

            {hasUnfinishedPlan && (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={handleResumeAssessment}
                  className="text-[13.5px] font-medium text-[var(--ww-forest,#163300)] underline underline-offset-4 decoration-[var(--ww-forest,#163300)]/45 hover:decoration-[var(--ww-forest,#163300)] transition-colors cursor-pointer"
                >
                  Resume {currentPlanLabel}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Overlapping Hero Assessment Preview Card */}
        <div className="relative z-10 -mt-28 sm:-mt-32 px-5 sm:px-8">
          <HeroAssessmentCard />
        </div>
      </section>

      {/* 3. Problem Framing Section (#FFFFFF) */}
      <section className="w-full bg-white py-20 sm:py-24 lg:py-28 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          <div className="lg:col-span-6">
            <h2 className="ww-display text-[38px] sm:text-[46px] lg:text-[52px] text-[var(--ww-forest,#163300)]">
              <span className="block">A bigger salary is</span>
              <span className="block">only half the story.</span>
            </h2>
            <p className="mt-5 text-[15.5px] sm:text-[16px] leading-[1.6] text-[var(--ww-text-secondary,#626B60)] max-w-[46ch]">
              Moving from {ILLUSTRATIVE_MOVE.origin} to {ILLUSTRATIVE_MOVE.destination} for a higher CTC looks straightforward on an offer letter. In reality, higher rent, eight-month security deposits, daily commuting and everyday city costs can quietly absorb most of the raise.
            </p>
            <ProblemComparisonBars />
          </div>

          <div className="lg:col-span-6">
            <figure className="w-full">
              <div className="w-full aspect-[4/3] rounded-[18px] overflow-hidden bg-[#EEF4EE] border border-[var(--ww-border,#EAEDE8)]">
                <img
                  src={PROBLEM_SECTION_VISUAL}
                  alt="Illustration of a professional evaluating salary take-home, rent and deposit, peak commute and monthly savings"
                  className="w-full h-full object-cover"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              </div>
              <figcaption className="mt-3 text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                Evaluating neighbourhood rent, deposits and commute before signing an offer.
              </figcaption>
            </figure>
          </div>
        </div>
      </section>

      {/* 4. Neighbourhood Discovery Section (#F4F5F0) */}
      <section className="w-full bg-[var(--ww-surface-secondary,#F4F5F0)] py-20 sm:py-24 lg:py-28 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          <div className="lg:col-span-7 order-2 lg:order-1">
            <NeighbourhoodDiscoveryPreview />
          </div>

          <div className="lg:col-span-5 order-1 lg:order-2">
            <h2 className="ww-display text-[38px] sm:text-[46px] lg:text-[50px] text-[var(--ww-forest,#163300)]">
              <span className="block">Find a place that</span>
              <span className="block">works for your life.</span>
            </h2>
            <p className="mt-5 text-[15.5px] leading-[1.6] text-[var(--ww-text-secondary,#626B60)]">
              Discover neighbourhoods matched to your workplace, housing type and maximum commute. Expand any area to inspect security deposits, brokerage, road distance and projected monthly savings.
            </p>
            <button
              type="button"
              onClick={handleOpenAssessment}
              className="mt-7 h-[42px] px-6 rounded-full border border-[var(--ww-forest,#163300)]/45 hover:border-[var(--ww-forest,#163300)] hover:bg-[var(--ww-forest,#163300)] hover:text-white text-[var(--ww-forest,#163300)] text-[13.5px] font-semibold transition-colors whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]"
            >
              Explore neighbourhood discovery
            </button>
          </div>
        </div>
      </section>

      {/* 5. Financial Comparison Section (#FFFFFF) */}
      <section className="w-full bg-white py-20 sm:py-24 lg:py-28 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          <div className="lg:col-span-5">
            <h2 className="ww-display text-[38px] sm:text-[46px] lg:text-[50px] text-[var(--ww-forest,#163300)]">
              <span className="block">Know what you’ll</span>
              <span className="block">actually keep.</span>
            </h2>
            <p className="mt-5 text-[15.5px] leading-[1.6] text-[var(--ww-text-secondary,#626B60)] max-w-[38ch]">
              See your current city baseline next to your destination projection — from post-tax monthly take-home pay and living expenses to savings growth and upfront relocation cash.
            </p>
          </div>

          <div className="lg:col-span-7">
            <FinancialComparisonPreview />
          </div>
        </div>
      </section>

      {/* 6. What-If Scenarios Section (#F4F5F0) */}
      <section className="w-full bg-[var(--ww-surface-secondary,#F4F5F0)] py-20 sm:py-24 lg:py-28 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
          <div className="lg:col-span-7 order-2 lg:order-1">
            <WhatIfScenarioPreview />
          </div>

          <div className="lg:col-span-5 order-1 lg:order-2">
            <h2 className="ww-display text-[38px] sm:text-[46px] lg:text-[50px] text-[var(--ww-forest,#163300)]">
              <span className="block">Plan for the</span>
              <span className="block">what-ifs.</span>
            </h2>
            <p className="mt-5 text-[15.5px] leading-[1.6] text-[var(--ww-text-secondary,#626B60)]">
              Test how switching to shared accommodation, returning to the office five days a week, or facing higher annual rent increases changes your monthly and three-year savings.
            </p>
          </div>
        </div>
      </section>

      {/* 7. How It Works Section (#FFFFFF) */}
      <section
        id="how-it-works"
        className="w-full bg-white py-20 sm:py-24 lg:py-28 px-5 sm:px-8 scroll-mt-16"
      >
        <div className="max-w-[1080px] mx-auto">
          <h2 className="ww-display text-[36px] sm:text-[44px] lg:text-[48px] text-[var(--ww-forest,#163300)] text-center">
            Make your next move in three steps.
          </h2>

          <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-5">
            {HOW_IT_WORKS_STEPS.map((step) => (
              <div
                key={step.number}
                className="rounded-[18px] bg-white border border-[var(--ww-border,#EAEDE8)] p-6 sm:p-7"
              >
                <span className="ww-display block text-[30px] text-[var(--ww-forest,#163300)] leading-none tabular-nums">
                  {step.number}
                </span>
                <h3 className="mt-4 text-[16.5px] font-semibold leading-[1.3] text-[var(--ww-text-primary,#162117)]">
                  {step.title}
                </h3>
                <p className="mt-2.5 text-[13.5px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
                  {step.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 8. Supported Cities Section (#FFFFFF, 3x2 Photographic Grid) */}
      <section
        id="explore-cities"
        className="w-full bg-white pt-4 pb-20 sm:pb-24 lg:pb-28 px-5 sm:px-8 scroll-mt-16"
      >
        <div className="max-w-[1080px] mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <h2 className="ww-display text-[36px] sm:text-[44px] lg:text-[48px] text-[var(--ww-forest,#163300)]">
              <span className="block">Built for India’s</span>
              <span className="block">major career hubs.</span>
            </h2>
            <p className="text-[13.5px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)] max-w-[34ch]">
              Neighbourhood rent, deposit norms and commute corridors calibrated for six metropolitan regions.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-8">
            {LANDING_CITIES.map((city) => {
              const imgFailed = failedImages[city.key];
              return (
                <button
                  key={city.key}
                  type="button"
                  onClick={() => handleSelectCityCard(city.key)}
                  className="group text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-4 rounded-[14px] cursor-pointer"
                >
                  <div
                    className="w-full aspect-[4/3] rounded-[14px] overflow-hidden border border-[var(--ww-border,#EAEDE8)]"
                    style={{ backgroundColor: city.fallbackTint }}
                  >
                    {!imgFailed ? (
                      <img
                        src={city.image}
                        alt={city.alt}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [city.key]: true }))
                        }
                        className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[var(--ww-forest,#163300)]/70 text-[15px] font-semibold">
                        {city.name}
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-baseline justify-between gap-3">
                    <span className="text-[15.5px] font-semibold text-[var(--ww-text-primary,#162117)] group-hover:text-[var(--ww-forest,#163300)] transition-colors">
                      {city.name}
                    </span>
                    <span className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] truncate">
                      {city.corridors}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 9. Product Principles Section (#163300) */}
      <section
        id="about"
        className="w-full bg-[var(--ww-forest,#163300)] py-20 sm:py-24 lg:py-28 px-5 sm:px-8 scroll-mt-16"
      >
        <div className="max-w-[1080px] mx-auto">
          <h2 className="ww-display text-[38px] sm:text-[48px] lg:text-[56px] text-[var(--ww-lime,#9FE870)]">
            <span className="block">Big decisions deserve</span>
            <span className="block">better information.</span>
          </h2>
          <p className="mt-4 text-[15.5px] sm:text-[16px] leading-[1.6] text-white/78 max-w-[46ch]">
            Worthwhile is built to help you reason clearly about your own numbers — never to push you toward a move.
          </p>

          <div className="mt-12 pt-8 border-t border-white/14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
            {PRODUCT_PRINCIPLES.map((principle) => (
              <div key={principle.title}>
                <h3 className="text-[15px] font-semibold text-[var(--ww-lime,#9FE870)] leading-snug">
                  {principle.title}
                </h3>
                <p className="mt-2.5 text-[13.5px] leading-[1.55] text-white/75">
                  {principle.description}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 10. Final CTA Section (#FFFFFF) */}
      <section className="w-full bg-white py-20 sm:py-24 px-5 sm:px-8 text-center">
        <div className="max-w-[760px] mx-auto">
          <h2 className="ww-display text-[38px] sm:text-[48px] lg:text-[54px] text-[var(--ww-forest,#163300)]">
            Make your next move worthwhile.
          </h2>
          <button
            type="button"
            onClick={handleOpenAssessment}
            className="mt-7 h-[46px] px-8 rounded-full bg-[var(--ww-lime,#9FE870)] hover:bg-[var(--ww-lime-hover,#8CE05A)] text-[var(--ww-forest,#163300)] text-[14.5px] font-semibold whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2"
          >
            Start your assessment
          </button>
        </div>
      </section>

      {/* 11. Minimal Footer (#F4F5F0) */}
      <footer className="w-full bg-[var(--ww-surface-secondary,#F4F5F0)] border-t border-[var(--ww-border,#EAEDE8)] py-10 px-5 sm:px-8">
        <div className="max-w-[1080px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="max-w-[360px]">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="inline-flex items-center gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 rounded"
            >
              <span
                className="w-6 h-6 rounded-[6px] bg-[var(--ww-forest,#163300)] text-white flex items-center justify-center text-[11px] font-bold shrink-0"
                aria-hidden="true"
              >
                W
              </span>
              <span className="text-[14.5px] font-bold tracking-[-0.02em] text-[var(--ww-forest,#163300)]">
                Worthwhile
              </span>
            </button>
            <p className="mt-2.5 text-[11.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
              Relocation intelligence for Indian professionals. All financial, rent and commute figures are indicative estimates for planning purposes.
            </p>
          </div>

          <nav
            className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] font-medium text-[var(--ww-text-secondary,#626B60)]"
            aria-label="Footer"
          >
            <button
              type="button"
              onClick={() => scrollToSection('how-it-works')}
              className="hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer whitespace-nowrap"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('explore-cities')}
              className="hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer whitespace-nowrap"
            >
              Explore cities
            </button>
            <button
              type="button"
              onClick={() => setFooterNotice('privacy')}
              className="hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer whitespace-nowrap"
            >
              Privacy policy
            </button>
            <button
              type="button"
              onClick={() => setFooterNotice('terms')}
              className="hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer whitespace-nowrap"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => setFooterNotice('contact')}
              className="hover:text-[var(--ww-text-primary,#162117)] transition-colors cursor-pointer whitespace-nowrap"
            >
              Contact
            </button>
          </nav>
        </div>
      </footer>

      {/* Honest lightweight disclosure modal for unconfigured footer pages */}
      {footerNotice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="footer-notice-title"
          onClick={() => setFooterNotice(null)}
        >
          <div
            className="w-full max-w-[420px] rounded-[16px] bg-white border border-[var(--ww-border,#EAEDE8)] p-6 shadow-[0_20px_50px_-20px_rgba(22,51,0,0.28)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <h3
                id="footer-notice-title"
                className="text-[16px] font-semibold text-[var(--ww-forest,#163300)]"
              >
                {FOOTER_NOTICES[footerNotice].title}
              </h3>
              <button
                type="button"
                onClick={() => setFooterNotice(null)}
                className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ww-text-secondary,#626B60)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer"
                aria-label="Close dialog"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-3 text-[13.5px] leading-[1.55] text-[var(--ww-text-secondary,#626B60)]">
              {FOOTER_NOTICES[footerNotice].body}
            </p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setFooterNotice(null)}
                className="h-[36px] px-4 rounded-full bg-[var(--ww-forest,#163300)] text-white text-[13px] font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
