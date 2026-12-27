import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  X,
  ArrowLeft,
  ArrowRight,
  MapPin,
  Loader2,
  AlertCircle,
  MapPinPlus,
  List as ListIcon,
  Map as MapIcon,
} from 'lucide-react';
import { AssessmentHeader } from '../assessment/AssessmentHeader';
import { WorkplaceMap, ManualPinDraft } from '../assessment/WorkplaceMap';
import { WireframeScreenProps } from './wireframeTypes';
import {
  BusinessHubItem,
  getCityBusinessHubs,
  getDisplayCityName,
} from '../../data/businessHubMeta';
import {
  GeocodedPlace,
  getGeocodingErrorMessage,
  reverseGeocodeLocation,
  searchWorkplaces,
} from '../../services/geocodingService';
import { WorkplaceHub } from '../../types';

export const Screen04WorkplaceSelect: React.FC<WireframeScreenProps> = ({
  state,
  onUpdateState,
  onNavigate,
  onSelectCandidateWp,
}) => {
  const displayCityName = getDisplayCityName(state.city);
  const hubs = useMemo(() => getCityBusinessHubs(state.city), [state.city]);

  // Helper to resolve an existing confirmed workplace against the city's hubs
  const resolveInitialSelection = () => {
    if (!state.wpConfirmed || !state.wp) {
      return { hubName: null as string | null, customWp: null as WorkplaceHub | null };
    }
    const matchingHub = hubs.find((h) => h.name === state.wp!.name);
    if (matchingHub) {
      return { hubName: matchingHub.name, customWp: null };
    }
    return { hubName: null, customWp: state.wp };
  };

  const initial = resolveInitialSelection();
  const [selectedHubName, setSelectedHubName] = useState<string | null>(initial.hubName);
  const [hoveredHubName, setHoveredHubName] = useState<string | null>(null);
  const [selectedCustomWp, setSelectedCustomWp] = useState<WorkplaceHub | null>(initial.customWp);
  const [customSecondaryText, setCustomSecondaryText] = useState<string>(() =>
    initial.customWp
      ? `${initial.customWp.lat.toFixed(4)}° N, ${initial.customWp.lng.toFixed(4)}° E`
      : ''
  );

  // Search combobox state
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [remoteResults, setRemoteResults] = useState<GeocodedPlace[]>([]);
  const [activeResultIdx, setActiveResultIdx] = useState(-1);
  const [hasSearchedRemote, setHasSearchedRemote] = useState(false);

  // Manual pin-placement state
  const [isPinMode, setIsPinMode] = useState(false);
  const [pinDraft, setPinDraft] = useState<ManualPinDraft | null>(null);
  const reverseGeocodeAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);

  // Mobile view switch (list vs map)
  const [mobileView, setMobileView] = useState<'list' | 'map'>('list');

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const hubRowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Sync cleanly if destination city or journey reset changes while mounted
  useEffect(() => {
    const next = resolveInitialSelection();
    setSelectedHubName(next.hubName);
    setSelectedCustomWp(next.customWp);
    setCustomSecondaryText(
      next.customWp
        ? `${next.customWp.lat.toFixed(4)}° N, ${next.customWp.lng.toFixed(4)}° E`
        : ''
    );
    setSearchQuery('');
    setIsSearchOpen(false);
    setRemoteResults([]);
    setSearchError(null);
    setHasSearchedRemote(false);
    setIsPinMode(false);
    setPinDraft(null);
    searchAbortRef.current?.abort();
    reverseGeocodeAbortRef.current?.abort();
  }, [state.city, state.journeyStartedAt]);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(e.target as Node)
      ) {
        setIsSearchOpen(false);
        setActiveResultIdx(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Local hub matches for instant search responsiveness
  const matchingLocalHubs: GeocodedPlace[] = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return hubs
      .filter(
        (h) =>
          h.name.toLowerCase().includes(q) ||
          h.description.toLowerCase().includes(q)
      )
      .map((h) => ({
        id: h.id,
        name: h.name,
        secondaryAddress: h.description,
        lat: h.lat,
        lng: h.lng,
        source: 'hub' as const,
      }));
  }, [searchQuery, hubs]);

  // Explicit search-on-submit via OpenStreetMap Nominatim (policy compliant: no keystroke autocomplete)
  const runAddressSearch = async (rawQuery?: string) => {
    const q = (rawQuery ?? searchQuery).trim();
    if (q.length < 2) {
      setRemoteResults([]);
      setHasSearchedRemote(false);
      setSearchError(null);
      return;
    }

    searchAbortRef.current?.abort();
    const controller = new AbortController();
    searchAbortRef.current = controller;
    const reqId = ++searchSeqRef.current;

    setIsSearchOpen(true);
    setIsSearching(true);
    setSearchError(null);

    try {
      const results = await searchWorkplaces(q, state.city, controller.signal);
      if (controller.signal.aborted || reqId !== searchSeqRef.current) return;
      setRemoteResults(results);
      setHasSearchedRemote(true);
      setActiveResultIdx(-1);
    } catch (err: any) {
      if (controller.signal.aborted || err?.name === 'AbortError' || reqId !== searchSeqRef.current) {
        return;
      }
      setRemoteResults([]);
      setHasSearchedRemote(true);
      setSearchError(getGeocodingErrorMessage(err));
    } finally {
      if (!controller.signal.aborted && reqId === searchSeqRef.current) {
        setIsSearching(false);
      }
    }
  };

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      reverseGeocodeAbortRef.current?.abort();
    };
  }, []);

  // Combined deduplicated results (local verified hubs first, then geocoded addresses)
  const combinedResults: GeocodedPlace[] = useMemo(() => {
    const seenNames = new Set(matchingLocalHubs.map((h) => h.name.toLowerCase()));
    const dedupedRemote = remoteResults.filter(
      (r) => !seenNames.has(r.name.toLowerCase())
    );
    return [...matchingLocalHubs, ...dedupedRemote];
  }, [matchingLocalHubs, remoteResults]);

  // Determine the single valid selected workplace
  const selectedWorkplace: WorkplaceHub | null = useMemo(() => {
    if (selectedCustomWp) return selectedCustomWp;
    if (selectedHubName) {
      const matched = hubs.find((h) => h.name === selectedHubName);
      if (matched) {
        return { name: matched.name, lat: matched.lat, lng: matched.lng };
      }
    }
    return null;
  }, [selectedCustomWp, selectedHubName, hubs]);

  // Scroll matching hub row into view when selected from the map
  useEffect(() => {
    if (selectedHubName && hubRowRefs.current[selectedHubName]) {
      hubRowRefs.current[selectedHubName]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [selectedHubName]);

  const handleSelectHub = (hub: BusinessHubItem) => {
    setIsPinMode(false);
    setPinDraft(null);
    setSelectedCustomWp(null);
    setCustomSecondaryText('');
    setSelectedHubName(hub.name);
    setIsSearchOpen(false);
    setActiveResultIdx(-1);

    const wp: WorkplaceHub = {
      name: hub.name,
      lat: hub.lat,
      lng: hub.lng,
    };
    onSelectCandidateWp?.(wp);
  };

  const handleSelectSearchResult = (place: GeocodedPlace) => {
    setIsPinMode(false);
    setPinDraft(null);
    setSearchQuery(place.name);
    setIsSearchOpen(false);
    setActiveResultIdx(-1);

    if (place.source === 'hub') {
      setSelectedCustomWp(null);
      setCustomSecondaryText('');
      setSelectedHubName(place.name);
      onSelectCandidateWp?.({ name: place.name, lat: place.lat, lng: place.lng });
    } else {
      setSelectedHubName(null);
      const wp: WorkplaceHub = {
        name: place.name,
        lat: place.lat,
        lng: place.lng,
      };
      setSelectedCustomWp(wp);
      setCustomSecondaryText(place.secondaryAddress);
      onSelectCandidateWp?.(wp);
    }
  };

  const handleTogglePinMode = () => {
    if (isPinMode) {
      handleCancelPin();
      return;
    }
    setIsSearchOpen(false);
    setIsPinMode(true);
    setPinDraft(null);
    setMobileView('map');
  };

  const handlePlacePin = async (lat: number, lng: number) => {
    reverseGeocodeAbortRef.current?.abort();
    const controller = new AbortController();
    reverseGeocodeAbortRef.current = controller;

    const coordText = `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`;
    setPinDraft({
      lat,
      lng,
      label: 'Pinned workplace location',
      secondaryAddress: coordText,
      isGeocoding: true,
    });

    const resolved = await reverseGeocodeLocation(lat, lng, controller.signal);
    if (controller.signal.aborted) return;

    if (resolved) {
      setPinDraft({
        lat,
        lng,
        label: resolved.name,
        secondaryAddress: resolved.secondaryAddress,
        isGeocoding: false,
      });
    } else {
      setPinDraft({
        lat,
        lng,
        label: `Custom workplace (${lat.toFixed(3)}° N, ${lng.toFixed(3)}° E)`,
        secondaryAddress: coordText,
        isGeocoding: false,
      });
    }
  };

  const handleConfirmPin = () => {
    if (!pinDraft) return;
    const wp: WorkplaceHub = {
      name: pinDraft.label,
      lat: pinDraft.lat,
      lng: pinDraft.lng,
    };
    setSelectedHubName(null);
    setSelectedCustomWp(wp);
    setCustomSecondaryText(
      pinDraft.secondaryAddress ||
        `${pinDraft.lat.toFixed(4)}° N, ${pinDraft.lng.toFixed(4)}° E`
    );
    setSearchQuery('');
    setIsPinMode(false);
    setPinDraft(null);
    onSelectCandidateWp?.(wp);
  };

  const handleCancelPin = () => {
    reverseGeocodeAbortRef.current?.abort();
    setIsPinMode(false);
    setPinDraft(null);
  };

  const handleClearSelection = () => {
    setSelectedHubName(null);
    setSelectedCustomWp(null);
    setCustomSecondaryText('');
    setSearchQuery('');
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearchOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsSearchOpen(true);
      return;
    }

    if (e.key === 'Escape') {
      setIsSearchOpen(false);
      setActiveResultIdx(-1);
      return;
    }

    if (e.key === 'ArrowDown' && combinedResults.length > 0) {
      e.preventDefault();
      setActiveResultIdx((prev) => (prev + 1) % combinedResults.length);
    } else if (e.key === 'ArrowUp' && combinedResults.length > 0) {
      e.preventDefault();
      setActiveResultIdx((prev) =>
        prev <= 0 ? combinedResults.length - 1 : prev - 1
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeResultIdx >= 0 && combinedResults[activeResultIdx]) {
        handleSelectSearchResult(combinedResults[activeResultIdx]);
      } else {
        void runAddressSearch();
      }
    }
  };

  const handleBack = () => {
    // Preserve selected cities and any confirmed workplace
    onNavigate(3);
  };

  const handleContinue = () => {
    if (!selectedWorkplace) return;
    onUpdateState({
      wp: selectedWorkplace,
      wpConfirmed: true,
      flowPhase: 'recommendations',
      st: Math.max(state.st || 0, 2),
    });
    onNavigate(5);
  };

  const showDropdown = isSearchOpen && searchQuery.trim().length >= 2;

  return (
    <div className="ww-scope w-full min-h-screen md:h-screen bg-[var(--ww-bg,#FFFFFF)] text-[var(--ww-text-primary,#162117)] flex flex-col overflow-x-clip">
      <AssessmentHeader
        currentStep={2}
        totalSteps={9}
        stepLabel="Workplace location"
        onLogoClick={() => onNavigate(1)}
        onSavedPlansClick={() => onNavigate(12)}
      />

      {/* Full-width Split-Screen Workspace */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 w-full">
        {/* Left Panel: ~35% on desktop, independently scrollable with anchored footer */}
        <aside className="w-full md:w-[42%] lg:w-[35%] lg:min-w-[390px] lg:max-w-[480px] bg-white md:border-r border-[var(--ww-border,#EAEDE8)] flex flex-col min-h-0 shrink-0">
          {/* Scrollable Content */}
          <div className="flex-1 overflow-y-auto px-5 sm:px-7 lg:px-8 pt-7 sm:pt-8 pb-6">
            <h1 className="text-[28px] sm:text-[31px] font-bold tracking-[-0.028em] leading-[1.14] text-[var(--ww-forest,#163300)] [text-wrap:balance]">
              Where will you be working in {displayCityName}?
            </h1>

            <p className="mt-2.5 text-[14.5px] leading-[1.5] text-[var(--ww-text-secondary,#626B60)]">
              Search for an office or pick a business hub on the map.
            </p>

            {/* Mobile List / Map View Switcher */}
            <div
              className="mt-5 grid grid-cols-2 gap-1 p-1 rounded-[10px] bg-[var(--ww-surface-secondary,#F4F5F0)] border border-[var(--ww-border,#EAEDE8)] md:hidden"
              role="tablist"
              aria-label="View mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mobileView === 'list'}
                onClick={() => setMobileView('list')}
                className={`h-[38px] rounded-[7px] inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  mobileView === 'list'
                    ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)]'
                    : 'text-[var(--ww-text-secondary,#626B60)]'
                }`}
              >
                <ListIcon className="w-4 h-4" />
                <span>List</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileView === 'map'}
                onClick={() => setMobileView('map')}
                className={`h-[38px] rounded-[7px] inline-flex items-center justify-center gap-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                  mobileView === 'map'
                    ? 'bg-white text-[var(--ww-forest,#163300)] shadow-xs border border-[var(--ww-border,#EAEDE8)]'
                    : 'text-[var(--ww-text-secondary,#626B60)]'
                }`}
              >
                <MapIcon className="w-4 h-4" />
                <span>Map</span>
              </button>
            </div>

            {/* Searchable Office Input */}
            <div className="mt-6 relative" ref={searchContainerRef}>
              <label htmlFor="workplace-search-input" className="sr-only">
                Search office address or business park
              </label>
              <div className="relative flex items-center gap-2">
                <div className="relative flex-1 flex items-center">
                  <Search
                    className="w-[17px] h-[17px] text-[var(--ww-text-secondary,#626B60)] absolute left-3.5 pointer-events-none"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />
                  <input
                    ref={searchInputRef}
                    id="workplace-search-input"
                    type="text"
                    role="combobox"
                    aria-expanded={showDropdown}
                    aria-controls="workplace-search-listbox"
                    aria-autocomplete="list"
                    value={searchQuery}
                    onFocus={() => {
                      if (searchQuery.trim().length >= 2) {
                        setIsSearchOpen(true);
                      }
                    }}
                    onChange={(e) => {
                      const next = e.target.value;
                      setSearchQuery(next);
                      setHasSearchedRemote(false);
                      setSearchError(null);
                      setActiveResultIdx(-1);
                      if (next.trim().length < 2) {
                        searchAbortRef.current?.abort();
                        setRemoteResults([]);
                        setIsSearching(false);
                        setIsSearchOpen(false);
                      } else {
                        setIsSearchOpen(true);
                      }
                    }}
                    onKeyDown={handleSearchKeyDown}
                    placeholder="Office address or business park"
                    className="w-full h-[46px] pl-10 pr-9 rounded-[12px] bg-white border border-[#D5DBD2] text-[14px] text-[var(--ww-text-primary,#162117)] placeholder:text-[var(--ww-text-secondary,#626B60)]/85 focus:outline-none focus:border-[var(--ww-forest,#163300)] focus:ring-2 focus:ring-[var(--ww-forest,#163300)]/12 transition-colors"
                  />
                  {searchQuery && !isSearching && (
                    <button
                      type="button"
                      onClick={() => {
                        searchAbortRef.current?.abort();
                        setSearchQuery('');
                        setRemoteResults([]);
                        setSearchError(null);
                        setHasSearchedRemote(false);
                        setIsSearching(false);
                        setIsSearchOpen(false);
                        searchInputRef.current?.focus();
                      }}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ww-text-secondary,#626B60)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] absolute right-2 cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void runAddressSearch()}
                  disabled={isSearching || searchQuery.trim().length < 2}
                  className="h-[46px] px-4 rounded-[12px] bg-[var(--ww-forest,#163300)] hover:bg-[#1E4400] disabled:bg-[#E5E8E2] disabled:text-[var(--ww-text-secondary,#626B60)] text-white text-[13.5px] font-semibold shrink-0 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
                >
                  {isSearching ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <span>Search</span>
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-[11.5px] text-[var(--ww-text-secondary,#626B60)]">
                Type to filter hubs, or press Enter / Search to look up any address in {displayCityName}.
              </p>

              {/* Search Results Dropdown */}
              {showDropdown && (
                <div
                  id="workplace-search-listbox"
                  role="listbox"
                  aria-label="Workplace search results"
                  className="absolute left-0 right-0 top-[52px] z-30 bg-white border border-[#D5DBD2] rounded-[12px] shadow-[0_12px_28px_-12px_rgba(22,51,0,0.18)] overflow-hidden max-h-[280px] overflow-y-auto"
                >
                  {isSearching && combinedResults.length === 0 && (
                    <div className="px-4 py-4 flex items-center gap-2.5 text-[13px] text-[var(--ww-text-secondary,#626B60)]">
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Searching offices in {displayCityName}…</span>
                    </div>
                  )}

                  {combinedResults.length > 0 && (
                    <ul className="divide-y divide-[var(--ww-border,#EAEDE8)]">
                      {combinedResults.map((place, idx) => {
                        const isActive = idx === activeResultIdx;
                        return (
                          <li key={place.id}>
                            <button
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onMouseDown={(e) => e.preventDefault()}
                              onMouseEnter={() => setActiveResultIdx(idx)}
                              onClick={() => handleSelectSearchResult(place)}
                              className={`w-full px-4 py-3 text-left flex items-start gap-3 transition-colors cursor-pointer ${
                                isActive
                                  ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/70'
                                  : 'bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)]/70'
                              }`}
                            >
                              <MapPin
                                className="w-4 h-4 mt-0.5 shrink-0 text-[var(--ww-forest,#163300)]"
                                strokeWidth={1.75}
                              />
                              <div className="min-w-0 flex-1">
                                <span className="block text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] truncate">
                                  {place.name}
                                </span>
                                <span className="block text-[12px] text-[var(--ww-text-secondary,#626B60)] truncate mt-0.5">
                                  {place.secondaryAddress}
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {!isSearching &&
                    !hasSearchedRemote &&
                    !searchError &&
                    combinedResults.length === 0 && (
                      <div className="px-4 py-3.5 text-[12.5px] text-[var(--ww-text-secondary,#626B60)] flex items-center justify-between gap-2">
                        <span>No local hub matched “{searchQuery.trim()}”.</span>
                        <button
                          type="button"
                          onClick={() => void runAddressSearch()}
                          className="font-semibold text-[var(--ww-forest,#163300)] hover:underline whitespace-nowrap cursor-pointer"
                        >
                          Search address
                        </button>
                      </div>
                    )}

                  {!isSearching && searchError && combinedResults.length === 0 && (
                    <div className="p-4 space-y-2.5">
                      <div className="flex items-start gap-2 text-[12.5px] text-[#9A3412]">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{searchError}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void runAddressSearch()}
                          className="text-[12.5px] font-semibold text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                        >
                          Retry search
                        </button>
                        <button
                          type="button"
                          onClick={handleTogglePinMode}
                          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                        >
                          <MapPinPlus className="w-3.5 h-3.5" />
                          <span>Place pin on map</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {!isSearching &&
                    !searchError &&
                    hasSearchedRemote &&
                    combinedResults.length === 0 && (
                      <div className="p-4 space-y-2">
                        <p className="text-[13px] font-medium text-[var(--ww-text-primary,#162117)]">
                          No matching locations found in {displayCityName}
                        </p>
                        <p className="text-[12px] text-[var(--ww-text-secondary,#626B60)]">
                          Try a nearby landmark or business park, or place your exact office pin on the map.
                        </p>
                        <button
                          type="button"
                          onClick={handleTogglePinMode}
                          className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ww-forest,#163300)] hover:underline cursor-pointer"
                        >
                          <MapPinPlus className="w-3.5 h-3.5" />
                          <span>Place pin on map</span>
                        </button>
                      </div>
                    )}
                </div>
              )}
            </div>

            {/* Selected Custom Office Banner (shown when selected via search or manual pin) */}
            {selectedCustomWp && (
              <div
                className={`mt-4 rounded-[12px] border-[1.5px] border-[var(--ww-forest,#163300)] bg-[var(--ww-lime-soft,#ECF9E0)]/55 p-3.5 flex items-start justify-between gap-3 ${
                  mobileView === 'map' ? 'hidden md:flex' : 'flex'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span className="w-4 h-4 mt-0.5 rounded-full bg-[var(--ww-forest,#163300)] flex items-center justify-center shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[var(--ww-lime,#9FE870)]" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--ww-forest,#163300)]">
                      Selected office location
                    </p>
                    <p className="text-[14px] font-semibold text-[var(--ww-text-primary,#162117)] truncate mt-0.5">
                      {selectedCustomWp.name}
                    </p>
                    <p className="text-[12px] text-[var(--ww-text-secondary,#626B60)] truncate mt-0.5">
                      {customSecondaryText}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-[12px] font-medium text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] shrink-0 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}

            {/* Suggested Business Hubs List (hidden on mobile when Map tab active) */}
            <div className={`mt-6 ${mobileView === 'map' ? 'hidden md:block' : 'block'}`}>
              <div className="flex items-baseline justify-between gap-2 mb-3">
                <h2 className="text-[13.5px] font-semibold text-[var(--ww-text-primary,#162117)]">
                  Suggested business hubs
                </h2>
                <span className="text-[12px] text-[var(--ww-text-secondary,#626B60)] tabular-nums">
                  {hubs.length} {hubs.length === 1 ? 'location' : 'locations'}
                </span>
              </div>

              <div
                role="radiogroup"
                aria-label={`Suggested business hubs in ${displayCityName}`}
                className="rounded-[12px] border border-[#D5DBD2] bg-white divide-y divide-[var(--ww-border,#EAEDE8)] overflow-hidden"
              >
                {hubs.map((hub) => {
                  const isSelected = !selectedCustomWp && selectedHubName === hub.name;
                  const isHovered = !isSelected && hoveredHubName === hub.name;
                  return (
                    <button
                      key={hub.id}
                      ref={(el) => {
                        hubRowRefs.current[hub.name] = el;
                      }}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => handleSelectHub(hub)}
                      onMouseEnter={() => setHoveredHubName(hub.name)}
                      onMouseLeave={() => setHoveredHubName(null)}
                      className={`w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ww-forest,#163300)]/45 cursor-pointer ${
                        isSelected
                          ? 'bg-[var(--ww-lime-soft,#ECF9E0)]/60'
                          : isHovered
                          ? 'bg-[var(--ww-surface-secondary,#F4F5F0)]'
                          : 'bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)]/65'
                      }`}
                    >
                      <div className="min-w-0">
                        <span
                          className={`block text-[14px] leading-snug ${
                            isSelected
                              ? 'font-semibold text-[var(--ww-forest,#163300)]'
                              : 'font-medium text-[var(--ww-text-primary,#162117)]'
                          }`}
                        >
                          {hub.name}
                        </span>
                        <span className="block text-[12.5px] leading-snug text-[var(--ww-text-secondary,#626B60)] mt-0.5">
                          {hub.description}
                        </span>
                      </div>

                      <span
                        className={`w-[18px] h-[18px] rounded-full shrink-0 flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'border-[1.5px] border-[var(--ww-forest,#163300)] bg-[var(--ww-forest,#163300)]'
                            : 'border border-[#BFC7BC] bg-white'
                        }`}
                        aria-hidden="true"
                      >
                        {isSelected && (
                          <span className="w-[7px] h-[7px] rounded-full bg-[var(--ww-lime,#9FE870)]" />
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Anchored Bottom Navigation (desktop/tablet) */}
          <div className="hidden md:flex items-center justify-between gap-3 px-6 lg:px-8 py-4 border-t border-[var(--ww-border,#EAEDE8)] bg-white shrink-0">
            <button
              type="button"
              onClick={handleBack}
              className="h-[42px] px-5 rounded-full border border-[#D5DBD2] hover:border-[#9CA698] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[13.5px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-2 whitespace-nowrap transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.8} />
              <span>Back</span>
            </button>

            <button
              type="button"
              onClick={handleContinue}
              disabled={!selectedWorkplace}
              className={`h-[42px] px-6 rounded-full inline-flex items-center gap-2 text-[13.5px] font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] focus-visible:ring-offset-2 ${
                selectedWorkplace
                  ? 'bg-[var(--ww-lime,#9FE870)] hover:bg-[var(--ww-lime-hover,#8CE05A)] text-[var(--ww-forest,#163300)] cursor-pointer'
                  : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
              }`}
            >
              <span>Continue</span>
              <ArrowRight className="w-4 h-4" strokeWidth={2} />
            </button>
          </div>
        </aside>

        {/* Right Panel: Interactive MapLibre GL JS Map (~65% width on desktop) */}
        <main
          className={`flex-1 min-w-0 relative ${
            mobileView === 'list' ? 'hidden md:block' : 'block min-h-[420px] h-[58vh] md:h-auto'
          }`}
        >
          <WorkplaceMap
            city={state.city}
            hubs={hubs}
            selectedHubName={selectedHubName}
            hoveredHubName={hoveredHubName}
            selectedCustomWorkplace={selectedCustomWp}
            isPinMode={isPinMode}
            pinDraft={pinDraft}
            onSelectHub={handleSelectHub}
            onHoverHub={setHoveredHubName}
            onTogglePinMode={handleTogglePinMode}
            onPlacePin={handlePlacePin}
            onConfirmPin={handleConfirmPin}
            onCancelPin={handleCancelPin}
          />
        </main>

        {/* Sticky Mobile Bottom Navigation */}
        <div className="md:hidden sticky bottom-0 z-30 flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--ww-border,#EAEDE8)] bg-white">
          <button
            type="button"
            onClick={handleBack}
            className="h-[44px] px-5 rounded-full border border-[#D5DBD2] bg-white text-[14px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.8} />
            <span>Back</span>
          </button>

          <button
            type="button"
            onClick={handleContinue}
            disabled={!selectedWorkplace}
            className={`h-[44px] px-6 rounded-full inline-flex items-center gap-2 text-[14px] font-semibold whitespace-nowrap transition-colors ${
              selectedWorkplace
                ? 'bg-[var(--ww-lime,#9FE870)] text-[var(--ww-forest,#163300)] cursor-pointer'
                : 'bg-[#E5E8E2] text-[var(--ww-text-secondary,#626B60)] cursor-not-allowed'
            }`}
          >
            <span>Continue</span>
            <ArrowRight className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  );
};
