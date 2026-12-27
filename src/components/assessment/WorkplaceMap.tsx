import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  MapPinPlus,
  Plus,
  Minus,
  Crosshair,
  Check,
  X,
  Loader2,
} from 'lucide-react';
import { CityKey, WorkplaceHub } from '../../types';
import { CITIES } from '../../data/relocationData';
import { BusinessHubItem } from '../../data/businessHubMeta';
import {
  WORTHWHILE_MAP_STYLE_URL,
  WORTHWHILE_RASTER_FALLBACK_STYLE,
  applyWorthwhileMapTheme,
} from '../../services/mapStyle';

export interface ManualPinDraft {
  lat: number;
  lng: number;
  label: string;
  secondaryAddress: string;
  isGeocoding: boolean;
}

interface WorkplaceMapProps {
  city: CityKey;
  hubs: BusinessHubItem[];
  selectedHubName: string | null;
  hoveredHubName?: string | null;
  selectedCustomWorkplace: WorkplaceHub | null;
  isPinMode: boolean;
  pinDraft: ManualPinDraft | null;
  onSelectHub: (hub: BusinessHubItem) => void;
  onTogglePinMode: () => void;
  onPlacePin: (lat: number, lng: number) => void;
  onConfirmPin: () => void;
  onCancelPin: () => void;
}

export const WorkplaceMap: React.FC<WorkplaceMapProps> = ({
  city,
  hubs,
  selectedHubName,
  hoveredHubName = null,
  selectedCustomWorkplace,
  isPinMode,
  pinDraft,
  onSelectHub,
  onTogglePinMode,
  onPlacePin,
  onConfirmPin,
  onCancelPin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const hubMarkersRef = useRef<maplibregl.Marker[]>([]);
  const customMarkerRef = useRef<maplibregl.Marker | null>(null);
  const draftMarkerRef = useRef<maplibregl.Marker | null>(null);
  const [mapReady, setMapReady] = useState(false);

  // Keep latest callbacks/mode accessible inside MapLibre click listener without re-binding map
  const isPinModeRef = useRef(isPinMode);
  const onPlacePinRef = useRef(onPlacePin);
  isPinModeRef.current = isPinMode;
  onPlacePinRef.current = onPlacePin;

  const fitCityHubs = (map: maplibregl.Map, cityKey: CityKey, hubList: BusinessHubItem[], animate = true) => {
    if (hubList.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      hubList.forEach((h) => bounds.extend([h.lng, h.lat]));
      map.fitBounds(bounds, {
        padding: { top: 88, bottom: 72, left: 72, right: 80 },
        maxZoom: 12.6,
        duration: animate ? 650 : 0,
      });
    } else {
      const c = CITIES[cityKey] || CITIES.blr;
      map.flyTo({
        center: [c.center[1], c.center[0]],
        zoom: 11.5,
        duration: animate ? 650 : 0,
      });
    }
  };

  // Initialize MapLibre GL JS map once per destination city change
  useEffect(() => {
    if (!containerRef.current) return;
    setMapReady(false);

    if (typeof window !== 'undefined') {
      maplibregl.config.WORKER_URL = '/maplibre-gl-worker.mjs';
    }

    let usedFallback = false;
    const cityData = CITIES[city] || CITIES.blr;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: WORTHWHILE_MAP_STYLE_URL,
      center: [cityData.center[1], cityData.center[0]],
      zoom: 11.4,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      'bottom-left'
    );

    map.on('style.load', () => {
      if (!usedFallback) {
        applyWorthwhileMapTheme(map);
      }
    });

    map.on('load', () => {
      fitCityHubs(map, city, hubs, false);
      setMapReady(true);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (isPinModeRef.current) {
        onPlacePinRef.current(e.lngLat.lat, e.lngLat.lng);
      }
    });

    map.on('error', (e: any) => {
      const msg = String(e?.error?.message || '');
      if (
        !usedFallback &&
        (msg.includes('openfreemap') || msg.includes('Failed to fetch') || msg.includes('style'))
      ) {
        usedFallback = true;
        map.setStyle(WORTHWHILE_RASTER_FALLBACK_STYLE);
        return;
      }
      if (msg && !msg.includes('abort')) {
        console.warn('WorkplaceMap event:', msg);
      }
    });

    mapRef.current = map;

    const handleResize = () => map.resize();
    window.addEventListener('resize', handleResize);
    const resizeTimer = window.setTimeout(() => map.resize(), 180);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        if (containerRef.current && containerRef.current.offsetWidth > 0) {
          map.resize();
        }
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      window.removeEventListener('resize', handleResize);
      window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      hubMarkersRef.current.forEach((m) => m.remove());
      hubMarkersRef.current = [];
      customMarkerRef.current?.remove();
      customMarkerRef.current = null;
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [city]);

  // Update map cursor for manual pin-placement mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = isPinMode ? 'crosshair' : 'grab';
  }, [isPinMode, mapReady]);

  // Render minimal pill markers for suggested business hubs
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    hubMarkersRef.current.forEach((m) => m.remove());
    hubMarkersRef.current = [];

    hubs.forEach((hub) => {
      const isSelected = !selectedCustomWorkplace && selectedHubName === hub.name;
      const isHovered = !isSelected && hoveredHubName === hub.name;

      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `Select ${hub.name}`);
      el.style.display = 'inline-flex';
      el.style.alignItems = 'center';
      el.style.gap = '7px';
      el.style.padding = isSelected ? '6px 12px 6px 8px' : '5px 11px 5px 8px';
      el.style.borderRadius = '9999px';
      el.style.fontFamily = 'Inter, sans-serif';
      el.style.fontSize = '12px';
      el.style.fontWeight = isSelected || isHovered ? '600' : '500';
      el.style.lineHeight = '1';
      el.style.whiteSpace = 'nowrap';
      el.style.cursor = 'pointer';
      el.style.transition = 'background-color 150ms ease, border-color 150ms ease, box-shadow 150ms ease, transform 150ms ease';
      el.style.border = isSelected
        ? '1.5px solid #163300'
        : isHovered
        ? '1.5px solid #163300'
        : '1px solid #D5DBD2';
      el.style.backgroundColor = isSelected ? '#163300' : '#FFFFFF';
      el.style.color = isSelected ? '#FFFFFF' : '#162117';
      el.style.boxShadow = isSelected
        ? '0 0 0 4px rgba(159, 232, 112, 0.48), 0 6px 18px -4px rgba(22, 51, 0, 0.36)'
        : isHovered
        ? '0 0 0 3px rgba(159, 232, 112, 0.42), 0 4px 14px rgba(22, 51, 0, 0.2)'
        : '0 2px 8px rgba(22, 33, 23, 0.14), 0 1px 2px rgba(22, 33, 23, 0.08)';
      el.style.transform = isHovered ? 'translateY(-1px) scale(1.03)' : 'none';
      el.style.zIndex = isSelected ? '20' : isHovered ? '18' : '5';

      const dot = document.createElement('span');
      dot.style.width = isSelected || isHovered ? '8px' : '6.5px';
      dot.style.height = isSelected || isHovered ? '8px' : '6.5px';
      dot.style.borderRadius = '9999px';
      dot.style.flexShrink = '0';
      dot.style.backgroundColor = isSelected
        ? '#9FE870'
        : isHovered
        ? '#163300'
        : '#4E5B4B';

      const label = document.createElement('span');
      label.textContent = hub.shortLabel;

      el.appendChild(dot);
      el.appendChild(label);

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isPinModeRef.current) {
          onPlacePinRef.current(hub.lat, hub.lng);
          return;
        }
        onSelectHub(hub);
      });

      el.addEventListener('mouseenter', () => {
        if (!isSelected) {
          el.style.borderColor = '#163300';
          el.style.boxShadow =
            '0 0 0 3px rgba(159, 232, 112, 0.42), 0 4px 14px rgba(22, 51, 0, 0.2)';
          el.style.zIndex = '18';
        }
      });
      el.addEventListener('mouseleave', () => {
        if (!isSelected && hoveredHubName !== hub.name) {
          el.style.borderColor = '#D5DBD2';
          el.style.boxShadow =
            '0 2px 8px rgba(22, 33, 23, 0.14), 0 1px 2px rgba(22, 33, 23, 0.08)';
          el.style.zIndex = '5';
        }
      });

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([hub.lng, hub.lat])
        .addTo(map);

      if (isSelected) {
        marker.getElement().style.zIndex = '20';
      } else if (isHovered) {
        marker.getElement().style.zIndex = '18';
      }

      hubMarkersRef.current.push(marker);
    });
  }, [hubs, selectedHubName, hoveredHubName, selectedCustomWorkplace, mapReady, onSelectHub]);

  // Render confirmed custom/search workplace marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    customMarkerRef.current?.remove();
    customMarkerRef.current = null;

    if (!selectedCustomWorkplace || isPinMode) return;

    const el = document.createElement('div');
    el.style.display = 'inline-flex';
    el.style.alignItems = 'center';
    el.style.gap = '7px';
    el.style.padding = '6px 12px 6px 8px';
    el.style.borderRadius = '9999px';
    el.style.backgroundColor = '#163300';
    el.style.color = '#FFFFFF';
    el.style.border = '1.5px solid #163300';
    el.style.boxShadow =
      '0 0 0 4px rgba(159, 232, 112, 0.45), 0 8px 18px -6px rgba(22, 51, 0, 0.4)';
    el.style.fontFamily = 'Inter, sans-serif';
    el.style.fontSize = '12px';
    el.style.fontWeight = '600';
    el.style.lineHeight = '1';
    el.style.whiteSpace = 'nowrap';
    el.style.zIndex = '30';

    const dot = document.createElement('span');
    dot.style.width = '8px';
    dot.style.height = '8px';
    dot.style.borderRadius = '9999px';
    dot.style.backgroundColor = '#9FE870';
    dot.style.flexShrink = '0';

    const shortText =
      selectedCustomWorkplace.name.length > 28
        ? selectedCustomWorkplace.name.slice(0, 27) + '…'
        : selectedCustomWorkplace.name;

    const label = document.createElement('span');
    label.textContent = shortText;

    el.appendChild(dot);
    el.appendChild(label);

    customMarkerRef.current = new maplibregl.Marker({ element: el, anchor: 'center' })
      .setLngLat([selectedCustomWorkplace.lng, selectedCustomWorkplace.lat])
      .addTo(map);
  }, [selectedCustomWorkplace, isPinMode, mapReady]);

  // Render draggable manual pin draft marker during pin-placement mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    draftMarkerRef.current?.remove();
    draftMarkerRef.current = null;

    if (!isPinMode || !pinDraft) return;

    const wrapper = document.createElement('div');
    wrapper.style.display = 'flex';
    wrapper.style.flexDirection = 'column';
    wrapper.style.alignItems = 'center';
    wrapper.style.cursor = 'grab';

    const head = document.createElement('div');
    head.style.width = '28px';
    head.style.height = '28px';
    head.style.borderRadius = '9999px';
    head.style.backgroundColor = '#163300';
    head.style.border = '3px solid #9FE870';
    head.style.boxShadow = '0 6px 18px rgba(22, 51, 0, 0.35)';
    head.style.display = 'flex';
    head.style.alignItems = 'center';
    head.style.justifyContent = 'center';

    const core = document.createElement('span');
    core.style.width = '7px';
    core.style.height = '7px';
    core.style.borderRadius = '9999px';
    core.style.backgroundColor = '#FFFFFF';
    head.appendChild(core);

    const stem = document.createElement('div');
    stem.style.width = '2.5px';
    stem.style.height = '10px';
    stem.style.backgroundColor = '#163300';

    wrapper.appendChild(head);
    wrapper.appendChild(stem);

    const marker = new maplibregl.Marker({
      element: wrapper,
      anchor: 'bottom',
      draggable: true,
    })
      .setLngLat([pinDraft.lng, pinDraft.lat])
      .addTo(map);

    marker.on('dragend', () => {
      const lngLat = marker.getLngLat();
      onPlacePinRef.current(lngLat.lat, lngLat.lng);
    });

    draftMarkerRef.current = marker;
  }, [isPinMode, pinDraft?.lat, pinDraft?.lng, mapReady]);

  // Smoothly focus map when a suggested hub or search workplace is selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || isPinMode) return;

    if (selectedCustomWorkplace) {
      map.flyTo({
        center: [selectedCustomWorkplace.lng, selectedCustomWorkplace.lat],
        zoom: Math.max(map.getZoom(), 13.4),
        duration: 650,
      });
      return;
    }

    if (selectedHubName) {
      const matched = hubs.find((h) => h.name === selectedHubName);
      if (matched) {
        map.flyTo({
          center: [matched.lng, matched.lat],
          zoom: Math.max(map.getZoom(), 12.6),
          duration: 650,
        });
      }
    }
  }, [selectedHubName, selectedCustomWorkplace?.lat, selectedCustomWorkplace?.lng, mapReady, isPinMode]);

  const handleZoomIn = () => {
    mapRef.current?.zoomIn({ duration: 220 });
  };

  const handleZoomOut = () => {
    mapRef.current?.zoomOut({ duration: 220 });
  };

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedCustomWorkplace) {
      map.flyTo({
        center: [selectedCustomWorkplace.lng, selectedCustomWorkplace.lat],
        zoom: 13.2,
        duration: 500,
      });
      return;
    }
    fitCityHubs(map, city, hubs, true);
  };

  return (
    <div className="relative w-full h-full bg-[#F4F5F0] overflow-hidden">
      {/* Live MapLibre GL JS Canvas */}
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label={`Interactive map showing business hubs in ${(CITIES[city] || CITIES.blr).name}`}
      />

      {/* Top-Left Control: Place pin on map */}
      <div className="absolute top-4 left-4 right-4 sm:right-auto z-20 flex flex-wrap items-center gap-2.5 pointer-events-none">
        <button
          type="button"
          onClick={onTogglePinMode}
          aria-pressed={isPinMode}
          className={`pointer-events-auto h-[40px] px-4 rounded-full inline-flex items-center gap-2 text-[13px] font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] cursor-pointer ${
            isPinMode
              ? 'bg-[var(--ww-forest,#163300)] text-white border border-[var(--ww-forest,#163300)] shadow-sm'
              : 'bg-white text-[var(--ww-text-primary,#162117)] border border-[#D5DBD2] hover:border-[#9CA698] shadow-[0_2px_8px_rgba(22,33,23,0.06)]'
          }`}
        >
          <MapPinPlus
            className={`w-4 h-4 ${isPinMode ? 'text-[var(--ww-lime,#9FE870)]' : 'text-[var(--ww-forest,#163300)]'}`}
            strokeWidth={1.8}
          />
          <span>{isPinMode ? 'Placing pin on map' : 'Place pin on map'}</span>
        </button>

        {isPinMode && !pinDraft && (
          <div className="pointer-events-auto px-3.5 py-2 rounded-full bg-white/95 border border-[#D5DBD2] text-[12.5px] text-[var(--ww-text-primary,#162117)] shadow-sm">
            Click anywhere on the map to place your workplace pin
          </div>
        )}
      </div>

      {/* Manual Pin Confirmation Bar (Bottom-Center of Map) */}
      {isPinMode && (
        <div className="absolute bottom-4 left-4 right-16 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-20 w-auto sm:w-[390px] max-w-[calc(100%-5rem)]">
          <div className="bg-white border border-[#D5DBD2] rounded-[14px] p-3.5 shadow-[0_10px_28px_-10px_rgba(22,51,0,0.2)]">
            {pinDraft ? (
              <>
                <div className="flex items-start gap-2.5">
                  <span className="w-2.5 h-2.5 mt-1.5 rounded-full bg-[var(--ww-lime,#9FE870)] ring-2 ring-[var(--ww-forest,#163300)] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-[var(--ww-text-primary,#162117)] truncate">
                      {pinDraft.isGeocoding ? 'Looking up address…' : pinDraft.label}
                    </p>
                    <p className="text-[11.5px] text-[var(--ww-text-secondary,#626B60)] mt-0.5 truncate">
                      {pinDraft.secondaryAddress ||
                        `${pinDraft.lat.toFixed(4)}° N, ${pinDraft.lng.toFixed(4)}° E`}
                    </p>
                  </div>
                  {pinDraft.isGeocoding && (
                    <Loader2 className="w-4 h-4 animate-spin text-[var(--ww-text-secondary,#626B60)] shrink-0 mt-0.5" />
                  )}
                </div>

                <div className="mt-3 pt-2.5 border-t border-[var(--ww-border,#EAEDE8)] flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--ww-text-secondary,#626B60)]">
                    Click map or drag pin to adjust
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={onCancelPin}
                      className="h-[34px] px-3 rounded-full border border-[#D5DBD2] bg-white hover:bg-[var(--ww-surface-secondary,#F4F5F0)] text-[12px] font-medium text-[var(--ww-text-primary,#162117)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Cancel</span>
                    </button>
                    <button
                      type="button"
                      onClick={onConfirmPin}
                      disabled={pinDraft.isGeocoding}
                      className="h-[34px] px-3.5 rounded-full bg-[var(--ww-lime,#9FE870)] hover:bg-[var(--ww-lime-hover,#8CE05A)] disabled:opacity-60 text-[12px] font-semibold text-[var(--ww-forest,#163300)] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                      <span>Confirm location</span>
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-center justify-between gap-3">
                <p className="text-[12.5px] text-[var(--ww-text-secondary,#626B60)]">
                  Tap or click on the map to drop a workplace pin.
                </p>
                <button
                  type="button"
                  onClick={onCancelPin}
                  className="h-[32px] px-3 rounded-full border border-[#D5DBD2] bg-white text-[12px] font-medium text-[var(--ww-text-primary,#162117)] shrink-0 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom-Right Map Controls: Zoom In, Zoom Out, Recenter */}
      <div className="absolute bottom-4 right-4 z-20 flex flex-col bg-white border border-[#D5DBD2] rounded-[12px] overflow-hidden shadow-[0_2px_10px_rgba(22,33,23,0.08)]">
        <button
          type="button"
          onClick={handleZoomIn}
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors border-b border-[var(--ww-border,#EAEDE8)] cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
          aria-label="Zoom in"
        >
          <Plus className="w-4 h-4" strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors border-b border-[var(--ww-border,#EAEDE8)] cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
          aria-label="Zoom out"
        >
          <Minus className="w-4 h-4" strokeWidth={1.8} />
        </button>
        <button
          type="button"
          onClick={handleRecenter}
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
          aria-label="Recenter map"
        >
          <Crosshair className="w-4 h-4" strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
};
