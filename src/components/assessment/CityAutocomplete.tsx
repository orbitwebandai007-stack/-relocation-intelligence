import React, { useState, useRef, useEffect, useMemo, useId } from 'react';
import { Search, X } from 'lucide-react';
import {
  OriginCityOption,
  searchIndianCities,
  findOriginCityByName,
} from '../../data/indianCities';

interface CityAutocompleteProps {
  value: string;
  selectedCity: OriginCityOption | null;
  onInputChange: (nextValue: string) => void;
  onSelectCity: (city: OriginCityOption) => void;
  onClear: () => void;
  placeholder?: string;
  label?: string;
  error?: string;
}

export const CityAutocomplete: React.FC<CityAutocompleteProps> = ({
  value,
  selectedCity,
  onInputChange,
  onSelectCity,
  onClear,
  placeholder = 'Search your current city…',
  label = 'Current city',
  error,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [touchedInvalid, setTouchedInvalid] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const inputId = useId();
  const listboxId = useId();
  const errorId = useId();

  const matches = useMemo(() => searchIndianCities(value, 8), [value]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        if (value.trim() && !selectedCity) {
          const exact = findOriginCityByName(value);
          if (exact) {
            onSelectCity(exact);
            setTouchedInvalid(false);
          } else {
            setTouchedInvalid(true);
          }
        }
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [value, selectedCity, onSelectCity]);

  // Reset highlighted index when query changes
  useEffect(() => {
    setActiveIndex(0);
  }, [value]);

  // Keep highlighted option visible when navigating via keyboard
  useEffect(() => {
    if (isOpen && optionRefs.current[activeIndex]) {
      optionRefs.current[activeIndex]?.scrollIntoView({
        block: 'nearest',
      });
    }
  }, [activeIndex, isOpen]);

  const handleSelect = (city: OriginCityOption) => {
    onSelectCity(city);
    setTouchedInvalid(false);
    setIsOpen(false);
    setActiveIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(0);
      } else if (matches.length > 0) {
        setActiveIndex((prev) => (prev + 1) % matches.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(Math.max(0, matches.length - 1));
      } else if (matches.length > 0) {
        setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
      }
    } else if (e.key === 'Enter') {
      if (isOpen && matches.length > 0 && matches[activeIndex]) {
        e.preventDefault();
        handleSelect(matches[activeIndex]);
      } else if (value.trim()) {
        const exact = findOriginCityByName(value);
        if (exact) {
          e.preventDefault();
          handleSelect(exact);
        } else {
          setTouchedInvalid(true);
        }
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const showInvalidMessage =
    !isOpen &&
    (error || (touchedInvalid && value.trim().length > 0 && !selectedCity));
  const resolvedErrorText =
    error ||
    (touchedInvalid && value.trim().length > 0 && !selectedCity
      ? 'Select a matching city from the list to continue.'
      : '');

  return (
    <div ref={containerRef} className="w-full relative">
      <label
        htmlFor={inputId}
        className="block text-[14px] font-medium text-[var(--ww-text-primary,#162117)] mb-2.5"
      >
        {label}
      </label>

      <div className="relative">
        <Search
          className={`w-[18px] h-[18px] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
            isOpen || selectedCity
              ? 'text-[var(--ww-text-primary,#162117)]'
              : 'text-[var(--ww-text-secondary,#626B60)]'
          }`}
          strokeWidth={1.75}
          aria-hidden="true"
        />

        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-activedescendant={
            isOpen && matches[activeIndex]
              ? `${listboxId}-opt-${matches[activeIndex].id}`
              : undefined
          }
          aria-invalid={Boolean(showInvalidMessage)}
          aria-describedby={showInvalidMessage ? errorId : undefined}
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setIsOpen(true);
            setTouchedInvalid(false);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onInputChange(nextVal);
            setIsOpen(true);
            if (!nextVal.trim()) {
              setTouchedInvalid(false);
            }
          }}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            // Defer slightly so option clicks complete before blur evaluation
            window.setTimeout(() => {
              if (
                containerRef.current &&
                !containerRef.current.contains(document.activeElement)
              ) {
                setIsOpen(false);
                if (value.trim() && !selectedCity) {
                  const exact = findOriginCityByName(value);
                  if (!exact) {
                    setTouchedInvalid(true);
                  }
                }
              }
            }, 120);
          }}
          className={`w-full h-[52px] pl-11 pr-10 rounded-[12px] bg-[var(--ww-bg,#FFFFFF)] text-[15px] text-[var(--ww-text-primary,#162117)] placeholder:text-[var(--ww-text-secondary,#626B60)] transition-colors focus:outline-none ${
            isOpen
              ? 'border-[1.5px] border-[var(--ww-forest,#163300)] ring-2 ring-[var(--ww-lime,#9FE870)]/30'
              : showInvalidMessage
              ? 'border-[1.5px] border-[#B45309] focus:border-[#B45309]'
              : 'border border-[#D5DBD2] hover:border-[#A9B2A5]'
          }`}
        />

        {value && (
          <button
            type="button"
            onClick={() => {
              onClear();
              setTouchedInvalid(false);
              setIsOpen(true);
              inputRef.current?.focus();
            }}
            className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--ww-text-secondary,#626B60)] hover:text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)]/40 cursor-pointer"
            aria-label="Clear current city"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        )}
      </div>

      {/* Floating Autocomplete Dropdown */}
      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Matching Indian cities"
          className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 bg-[var(--ww-bg,#FFFFFF)] border border-[var(--ww-forest,#163300)]/85 rounded-[12px] overflow-hidden shadow-[0_12px_28px_-10px_rgba(22,51,0,0.14)]"
        >
          {matches.length > 0 ? (
            <ul className="max-h-[264px] overflow-y-auto py-1 divide-y divide-[var(--ww-border,#EAEDE8)]/70">
              {matches.map((city, index) => {
                const isActive = index === activeIndex;
                const isSelected = selectedCity?.id === city.id;
                const regionInfo = city.baselineNote
                  ? `${city.tier} · ${city.baselineNote}`
                  : city.tier;

                return (
                  <li key={city.id} role="presentation">
                    <button
                      ref={(el) => {
                        optionRefs.current[index] = el;
                      }}
                      id={`${listboxId}-opt-${city.id}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(index)}
                      onMouseDown={(e) => {
                        // Prevent input blur before click fires
                        e.preventDefault();
                      }}
                      onClick={() => handleSelect(city)}
                      className={`w-full px-4 py-3 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer focus:outline-none ${
                        isActive
                          ? 'bg-[var(--ww-lime-soft,#ECF9E0)]'
                          : isSelected
                          ? 'bg-[var(--ww-surface-secondary,#F4F5F0)]'
                          : 'bg-[var(--ww-bg,#FFFFFF)] hover:bg-[var(--ww-lime-soft,#ECF9E0)]/70'
                      }`}
                    >
                      <span className="text-[14px] font-medium text-[var(--ww-text-primary,#162117)] truncate">
                        {city.name}, {city.state}
                      </span>
                      <span
                        className={`text-[12.5px] shrink-0 whitespace-nowrap tabular-nums ${
                          isActive
                            ? 'text-[#314A22] font-medium'
                            : 'text-[var(--ww-text-secondary,#626B60)]'
                        }`}
                      >
                        {regionInfo}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="px-4 py-5 text-center">
              <p className="text-[14px] font-medium text-[var(--ww-text-primary,#162117)]">
                No cities found for &ldquo;{value.trim()}&rdquo;
              </p>
              <p className="text-[13px] text-[var(--ww-text-secondary,#626B60)] mt-1">
                Try searching another Indian city or state name.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Accessible Validation Message */}
      {showInvalidMessage && resolvedErrorText && (
        <p
          id={errorId}
          role="alert"
          className="mt-2 text-[13px] text-[#9A3412] font-medium"
        >
          {resolvedErrorText}
        </p>
      )}
    </div>
  );
};
