import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  MapPinPlus,
  Plus,
  Minus,
  Crosshair,
  Building2,
  Check,
  X,
  Loader2,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { CityKey, WorkplaceHub } from '../../types';
import { CITIES } from '../../data/relocationData';
import { BusinessHubItem } from '../../data/businessHubMeta';
import {
  WORTHWHILE_MAP_STYLE_URL,
  WORTHWHILE_RASTER_FALLBACK_STYLE,
  applyWorthwhileMapTheme,
} from '../../services/mapStyle';
import { isValidLatLng, isWebGLAvailable } from '../../services/mapUtils';
import {
  EMPTY_FEATURE_COLLECTION,
  MAP_LAYER_IDS,
  MAP_SOURCE_IDS,
  SimpleFeatureCollection,
  buildHubsGeoJson,
  buildWorkplaceGeoJson,
  ensurePillIcon,
  ensureWorkplaceMapLayers,
  setGeoJsonSourceData,
} from '../../services/mapLayers';
import {
  GeographicDiagnosticSnapshot,
  buildDiagnosticPointsGeoJson,
  captureGeographicDiagnostics,
  isMapDiagnosticEnabled,
  registerDiagnosticMapInstance,
  unregisterDiagnosticMapInstance,
} from '../../services/mapDiagnostics';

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
  onHoverHub?: (hubName: string | null) => void;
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
  onHoverHub,
  onTogglePinMode,
  onPlacePin,
  onConfirmPin,
  onCancelPin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const removedRef = useRef(false);
  // Standard native draggable MapLibre DOM Marker used ONLY during active manual pin placement
  const draftMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hoveredHubNumericIdRef = useRef<number | null>(null);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const mapInstanceIdRef = useRef<string>(`wp-${Math.random().toString(36).slice(2, 7)}`);
  const lastFocusedKeyRef = useRef<string>('');
  const latestGeoRef = useRef<{
    hubs: SimpleFeatureCollection<any, any>;
    workplace: SimpleFeatureCollection<any, any>;
    diagPoints: SimpleFeatureCollection<any, any>;
  }>({
    hubs: EMPTY_FEATURE_COLLECTION,
    workplace: EMPTY_FEATURE_COLLECTION,
    diagPoints: EMPTY_FEATURE_COLLECTION,
  });

  const [mapReady, setMapReady] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [tileNotice, setTileNotice] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [diagSnapshot, setDiagSnapshot] = useState<GeographicDiagnosticSnapshot | null>(null);
  const debugEnabled = isMapDiagnosticEnabled();

  const hubsRef = useRef(hubs);
  const selectedHubNameRef = useRef(selectedHubName);
  const selectedCustomWorkplaceRef = useRef(selectedCustomWorkplace);
  const isPinModeRef = useRef(isPinMode);
  const onSelectHubRef = useRef(onSelectHub);
  const onHoverHubRef = useRef(onHoverHub);
  const onPlacePinRef = useRef(onPlacePin);

  hubsRef.current = hubs;
  selectedHubNameRef.current = selectedHubName;
  selectedCustomWorkplaceRef.current = selectedCustomWorkplace;
  isPinModeRef.current = isPinMode;
  onSelectHubRef.current = onSelectHub;
  onHoverHubRef.current = onHoverHub;
  onPlacePinRef.current = onPlacePin;

  useEffect(() => {
    const goOnline = () => {
      setIsOffline(false);
      setTileNotice(null);
    };
    const goOffline = () => setIsOffline(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const updateDiagnosticState = (map: maplibregl.Map) => {
    if (!debugEnabled || removedRef.current || !containerRef.current) return;
    const customWp = selectedCustomWorkplaceRef.current;
    const matchedHub = !customWp
      ? hubsRef.current.find((h) => h.name === selectedHubNameRef.current)
      : undefined;
    const activeWp: [number, number] | null = customWp && isValidLatLng(customWp.lat, customWp.lng)
      ? [customWp.lng, customWp.lat]
      : matchedHub && isValidLatLng(matchedHub.lat, matchedHub.lng)
      ? [matchedHub.lng, matchedHub.lat]
      : null;

    const diagGeo = buildDiagnosticPointsGeoJson({
      workplace: activeWp,
      area: null,
      routeStart: null,
      routeEnd: null,
    });
    latestGeoRef.current.diagPoints = diagGeo;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.diagPoints, diagGeo);

    setDiagSnapshot(
      captureGeographicDiagnostics({
        map,
        container: containerRef.current,
        mapInstanceId: mapInstanceIdRef.current,
        workplace: activeWp,
        area: null,
        areaName: null,
        route: null,
        routeStatus: 'idle',
      })
    );
  };

  const restoreNativeLayers = (map: maplibregl.Map) => {
    const hubsGeo = buildHubsGeoJson({
      hubs: hubsRef.current,
      selectedHubName: selectedHubNameRef.current,
      hasCustomWorkplace: Boolean(selectedCustomWorkplaceRef.current),
      map,
    });
    const wpGeo = buildWorkplaceGeoJson(selectedCustomWorkplaceRef.current);
    latestGeoRef.current.hubs = hubsGeo;
    latestGeoRef.current.workplace = wpGeo;

    ensureWorkplaceMapLayers(map);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.hubs, hubsGeo);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.workplace, wpGeo);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.diagPoints, latestGeoRef.current.diagPoints);
  };

  const fitCityHubs = (map: maplibregl.Map, cityKey: CityKey, hubList: BusinessHubItem[]) => {
    const validHubs = hubList.filter((h) => isValidLatLng(h.lat, h.lng));
    if (validHubs.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      validHubs.forEach((h) => bounds.extend([h.lng, h.lat]));
      map.fitBounds(bounds, {
        padding: { top: 88, bottom: 78, left: 72, right: 80 },
        maxZoom: 12.6,
        duration: 0,
      });
    } else {
      const c = CITIES[cityKey] || CITIES.blr;
      map.jumpTo({ center: [c.center[1], c.center[0]], zoom: 11.5 });
    }
  };

  const applyHubHoverVisual = (map: maplibregl.Map, hubName: string | null) => {
    if (removedRef.current || !map.getSource(MAP_SOURCE_IDS.hubs)) return;
    if (hoveredHubNumericIdRef.current !== null) {
      try {
        map.setFeatureState(
          { source: MAP_SOURCE_IDS.hubs, id: hoveredHubNumericIdRef.current },
          { hover: false }
        );
      } catch {
        // Ignore stale feature ID
      }
      hoveredHubNumericIdRef.current = null;
    }

    if (!hubName) {
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.hubHover, EMPTY_FEATURE_COLLECTION);
      return;
    }

    const idx = hubsRef.current.findIndex((h) => h.name === hubName);
    const hub = idx >= 0 ? hubsRef.current[idx] : null;
    if (!hub || !isValidLatLng(hub.lat, hub.lng)) {
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.hubHover, EMPTY_FEATURE_COLLECTION);
      return;
    }

    const numericId = idx + 1;
    hoveredHubNumericIdRef.current = numericId;
    try {
      map.setFeatureState({ source: MAP_SOURCE_IDS.hubs, id: numericId }, { hover: true });
    } catch {
      // Ignore if not yet ready
    }

    const isSelected = !selectedCustomWorkplaceRef.current && selectedHubNameRef.current === hub.name;
    const iconId = ensurePillIcon(map, {
      text: hub.shortLabel,
      variant: isSelected ? 'hub-selected' : 'hub-hovered',
    });

    setGeoJsonSourceData(map, MAP_SOURCE_IDS.hubHover, {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: numericId,
          properties: { iconId },
          geometry: { type: 'Point', coordinates: [hub.lng, hub.lat] },
        },
      ],
    });
  };

  // Initialize MapLibre GL JS map once per destination city change
  useEffect(() => {
    if (!containerRef.current) return;
    removedRef.current = false;
    setMapReady(false);
    setTileNotice(null);
    lastFocusedKeyRef.current = '';
    hoveredHubNumericIdRef.current = null;

    if (!isWebGLAvailable()) {
      setWebglUnavailable(true);
      return;
    }
    setWebglUnavailable(false);

    if (typeof window !== 'undefined') {
      maplibregl.config.WORKER_URL = '/maplibre-gl-worker.mjs';
    }

    registerDiagnosticMapInstance(mapInstanceIdRef.current);

    let usedFallback = false;
    const cityData = CITIES[city] || CITIES.blr;
    let map: maplibregl.Map;

    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: WORTHWHILE_MAP_STYLE_URL,
        center: [cityData.center[1], cityData.center[0]],
        zoom: 11.4,
        attributionControl: false,
      });
    } catch {
      unregisterDiagnosticMapInstance(mapInstanceIdRef.current);
      setWebglUnavailable(true);
      return;
    }

    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');

    map.on('style.load', () => {
      if (removedRef.current) return;
      if (!usedFallback) {
        applyWorthwhileMapTheme(map);
      }
      restoreNativeLayers(map);
    });

    map.on('styleimagemissing', (e: any) => {
      if (removedRef.current) return;
      if (e?.id === 'ww-icon-workplace-pin') {
        ensureWorkplaceMapLayers(map);
      }
    });

    const hubLayers = [
      MAP_LAYER_IDS.hubsSymbol,
      MAP_LAYER_IDS.hubsAnchor,
      MAP_LAYER_IDS.hubHoverSymbol,
    ];

    const findHubByEvent = (e: maplibregl.MapLayerMouseEvent): BusinessHubItem | null => {
      const f = e.features?.[0];
      const name = f?.properties?.name;
      if (name) {
        return hubsRef.current.find((h) => h.name === name) || null;
      }
      const rawId = Number(f?.properties?.numericId ?? f?.id);
      if (Number.isFinite(rawId) && rawId >= 1) {
        return hubsRef.current[rawId - 1] || null;
      }
      return null;
    };

    map.on('mousemove', hubLayers, (e) => {
      if (removedRef.current || isPinModeRef.current) return;
      const hub = findHubByEvent(e);
      if (!hub) return;
      map.getCanvas().style.cursor = 'pointer';
      applyHubHoverVisual(map, hub.name);
      onHoverHubRef.current?.(hub.name);
    });

    map.on('mouseleave', hubLayers, () => {
      if (removedRef.current) return;
      map.getCanvas().style.cursor = isPinModeRef.current ? 'crosshair' : 'grab';
      applyHubHoverVisual(map, null);
      onHoverHubRef.current?.(null);
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      if (removedRef.current) return;
      if (isPinModeRef.current && isValidLatLng(e.lngLat.lat, e.lngLat.lng)) {
        onPlacePinRef.current(e.lngLat.lat, e.lngLat.lng);
        return;
      }
      const features = map.queryRenderedFeatures(e.point, {
        layers: hubLayers.filter((id) => Boolean(map.getLayer(id))),
      });
      if (features.length > 0) {
        const name = features[0].properties?.name;
        const matched = hubsRef.current.find((h) => h.name === name);
        if (matched) {
          onSelectHubRef.current(matched);
        }
      }
    });

    const onDiagTrigger = () => {
      if (debugEnabled && !removedRef.current) updateDiagnosticState(map);
    };
    map.on('moveend', onDiagTrigger);
    map.on('zoomend', onDiagTrigger);
    map.on('resize', onDiagTrigger);

    map.on('load', () => {
      if (removedRef.current) return;
      restoreNativeLayers(map);
      fitCityHubs(map, city, hubsRef.current);
      setMapReady(true);
      onDiagTrigger();
    });

    map.on('error', (e: any) => {
      if (removedRef.current) return;
      const msg = String(e?.error?.message || '');
      if (
        !usedFallback &&
        (msg.includes('openfreemap') || msg.includes('Failed to fetch') || msg.includes('style'))
      ) {
        usedFallback = true;
        setTileNotice('Switched to standard map tiles.');
        try {
          map.setStyle(WORTHWHILE_RASTER_FALLBACK_STYLE);
        } catch {
          setTileNotice('Map tiles could not be loaded. Use the hub list on the left.');
        }
        return;
      }
      if (msg && !msg.includes('abort')) {
        console.warn('WorkplaceMap event:', msg);
      }
    });

    mapRef.current = map;

    const resizeIfChanged = () => {
      if (removedRef.current || !containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 0 && h > 0 && (w !== lastSizeRef.current.w || h !== lastSizeRef.current.h)) {
        lastSizeRef.current = { w, h };
        map.resize();
      }
    };
    window.addEventListener('resize', resizeIfChanged);
    const resizeTimer = window.setTimeout(resizeIfChanged, 180);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(resizeIfChanged);
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      removedRef.current = true;
      unregisterDiagnosticMapInstance(mapInstanceIdRef.current);
      window.removeEventListener('resize', resizeIfChanged);
      window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      lastSizeRef.current = { w: 0, h: 0 };
      map.remove();
      mapRef.current = null;
    };
  }, [city]);

  // Update map cursor for manual pin-placement mode
  useEffect(() => {
    const map = mapRef.current;
    if (!map || removedRef.current) return;
    map.getCanvas().style.cursor = isPinMode ? 'crosshair' : 'grab';
  }, [isPinMode, mapReady]);

  // Sync native business hub GeoJSON source
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    ensureWorkplaceMapLayers(map);
    const hubsGeo = buildHubsGeoJson({
      hubs,
      selectedHubName,
      hasCustomWorkplace: Boolean(selectedCustomWorkplace),
      map,
    });
    latestGeoRef.current.hubs = hubsGeo;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.hubs, hubsGeo);
    applyHubHoverVisual(map, hoveredHubName);
    updateDiagnosticState(map);
  }, [mapReady, hubs, selectedHubName, selectedCustomWorkplace]);

  // Sync list-to-map hover state cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    applyHubHoverVisual(map, hoveredHubName);
  }, [mapReady, hoveredHubName]);

  // Render confirmed custom/search workplace on native WebGL symbol layer (hidden only while dragging pin draft)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    ensureWorkplaceMapLayers(map);
    const showConfirmedCustom =
      !isPinMode &&
      selectedCustomWorkplace &&
      isValidLatLng(selectedCustomWorkplace.lat, selectedCustomWorkplace.lng);
    const wpGeo = buildWorkplaceGeoJson(showConfirmedCustom ? selectedCustomWorkplace : null);
    latestGeoRef.current.workplace = wpGeo;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.workplace, wpGeo);
    updateDiagnosticState(map);
  }, [mapReady, selectedCustomWorkplace, isPinMode]);

  // Standard draggable native MapLibre DOM Marker ONLY during manual pin editing
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;

    if (!isPinMode || !pinDraft || !isValidLatLng(pinDraft.lat, pinDraft.lng)) {
      draftMarkerRef.current?.remove();
      draftMarkerRef.current = null;
      return;
    }

    if (draftMarkerRef.current) {
      draftMarkerRef.current.setLngLat([pinDraft.lng, pinDraft.lat]);
      return;
    }

    const marker = new maplibregl.Marker({
      color: '#163300',
      draggable: true,
    })
      .setLngLat([pinDraft.lng, pinDraft.lat])
      .addTo(map);

    marker.on('dragend', () => {
      const lngLat = marker.getLngLat();
      if (isValidLatLng(lngLat.lat, lngLat.lng)) {
        onPlacePinRef.current(lngLat.lat, lngLat.lng);
      }
    });

    draftMarkerRef.current = marker;
  }, [isPinMode, pinDraft?.lat, pinDraft?.lng, mapReady]);

  // Focus map ONLY when selected workplace changes (never on hover or unrelated re-renders)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || isPinMode || removedRef.current) return;

    const focusKey = selectedCustomWorkplace
      ? `custom:${selectedCustomWorkplace.lat.toFixed(4)},${selectedCustomWorkplace.lng.toFixed(4)}`
      : selectedHubName
      ? `hub:${selectedHubName}`
      : '';

    if (!focusKey || focusKey === lastFocusedKeyRef.current) return;
    lastFocusedKeyRef.current = focusKey;

    if (selectedCustomWorkplace && isValidLatLng(selectedCustomWorkplace.lat, selectedCustomWorkplace.lng)) {
      map.jumpTo({
        center: [selectedCustomWorkplace.lng, selectedCustomWorkplace.lat],
        zoom: Math.max(map.getZoom(), 13.4),
      });
      return;
    }

    if (selectedHubName) {
      const matched = hubs.find((h) => h.name === selectedHubName);
      if (matched && isValidLatLng(matched.lat, matched.lng)) {
        map.jumpTo({
          center: [matched.lng, matched.lat],
          zoom: Math.max(map.getZoom(), 12.6),
        });
      }
    }
  }, [selectedHubName, selectedCustomWorkplace?.lat, selectedCustomWorkplace?.lng, mapReady, isPinMode, hubs]);

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 0 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 0 });

  const handleRecenterWorkplace = () => {
    const map = mapRef.current;
    if (!map) return;
    if (selectedCustomWorkplace && isValidLatLng(selectedCustomWorkplace.lat, selectedCustomWorkplace.lng)) {
      map.jumpTo({
        center: [selectedCustomWorkplace.lng, selectedCustomWorkplace.lat],
        zoom: 13.4,
      });
      return;
    }
    if (selectedHubName) {
      const matched = hubs.find((h) => h.name === selectedHubName);
      if (matched) {
        map.jumpTo({ center: [matched.lng, matched.lat], zoom: 12.8 });
        return;
      }
    }
    fitCityHubs(map, city, hubs);
  };

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    fitCityHubs(map, city, hubs);
  };

  const hasSelectedWorkplace = Boolean(selectedCustomWorkplace || selectedHubName);
  const cityName = (CITIES[city] || CITIES.blr).name;

  if (webglUnavailable) {
    return (
      <div className="relative w-full h-full bg-[#F4F5F0] flex items-center justify-center p-6">
        <div className="max-w-sm text-center bg-white border border-[#D5DBD2] rounded-[14px] p-6 space-y-3 shadow-xs">
          <Building2 className="w-6 h-6 text-[#163300] mx-auto" strokeWidth={1.8} />
          <h3 className="text-[15px] font-semibold text-[#162117]">
            Interactive map unavailable
          </h3>
          <p className="text-[13px] text-[#626B60] leading-relaxed">
            Your browser does not currently support WebGL mapping. You can still search for an office address or choose any suggested business hub in {cityName} from the list.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full bg-[#F4F5F0] overflow-hidden">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label={`Interactive map showing business hubs in ${cityName}`}
      />

      {!mapReady && (
        <div className="absolute inset-0 z-10 bg-[#F4F5F0]/80 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#D5DBD2] shadow-xs text-[12.5px] font-medium text-[#162117]">
            <Loader2 className="w-4 h-4 animate-spin text-[#163300]" aria-hidden="true" />
            <span>Loading {cityName} map…</span>
          </div>
        </div>
      )}

      {(isOffline || tileNotice) && (
        <div
          role="status"
          className="absolute top-16 left-4 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 border border-[#D5DBD2] shadow-xs text-[12px] text-[#626B60]"
        >
          <AlertCircle className="w-3.5 h-3.5 text-[#B45309] shrink-0" aria-hidden="true" />
          <span>{isOffline ? 'You appear to be offline — map tiles may not update.' : tileNotice}</span>
        </div>
      )}

      {/* Top-Left Control: Place pin on map */}
      <div className="absolute top-4 left-4 right-4 sm:right-auto z-20 flex flex-wrap items-center gap-2.5 pointer-events-none">
        <button
          type="button"
          onClick={onTogglePinMode}
          aria-pressed={isPinMode}
          title={isPinMode ? 'Cancel manual pin placement' : 'Drop a custom workplace pin on the map'}
          className={`pointer-events-auto h-[40px] px-4 rounded-full inline-flex items-center gap-2 text-[13px] font-medium whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ww-forest,#163300)] cursor-pointer ${
            isPinMode
              ? 'bg-[var(--ww-forest,#163300)] text-white border border-[var(--ww-forest,#163300)] shadow-sm'
              : 'bg-white text-[var(--ww-text-primary,#162117)] border border-[#D5DBD2] hover:border-[#9CA698] shadow-[0_2px_8px_rgba(22,33,23,0.08)]'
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
            Click anywhere on the map to place a temporary pin
          </div>
        )}
      </div>

      {/* Manual Pin Confirmation Bar */}
      {isPinMode && (
        <div className="absolute bottom-5 left-4 right-16 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-20 w-auto sm:w-[400px] max-w-[calc(100%-5rem)]">
          <div className="bg-white border border-[#163300]/30 rounded-[14px] p-3.5 shadow-[0_10px_28px_-10px_rgba(22,51,0,0.22)]">
            {pinDraft ? (
              <>
                <div className="flex items-start gap-2.5">
                  <span className="w-2.5 h-2.5 mt-1.5 rounded-full bg-[var(--ww-lime,#9FE870)] ring-2 ring-[var(--ww-forest,#163300)] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#626B60]">
                      Draft pin · not saved yet
                    </p>
                    <p className="text-[13px] font-semibold text-[var(--ww-text-primary,#162117)] truncate mt-0.5">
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
                  Tap or click on the map to drop a workplace pin. Your current selection stays safe until confirmed.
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

      {/* Bottom-Right Map Controls */}
      <div className="absolute bottom-7 right-4 z-20 flex flex-col bg-white border border-[#D5DBD2] rounded-[12px] overflow-hidden shadow-[0_2px_10px_rgba(22,33,23,0.1)]">
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors border-b border-[var(--ww-border,#EAEDE8)] cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
        >
          <Plus className="w-4 h-4" strokeWidth={1.85} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors border-b border-[var(--ww-border,#EAEDE8)] cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
        >
          <Minus className="w-4 h-4" strokeWidth={1.85} />
        </button>
        <button
          type="button"
          onClick={handleRecenterWorkplace}
          title={hasSelectedWorkplace ? 'Recenter on selected workplace' : 'Fit business hubs'}
          aria-label={hasSelectedWorkplace ? 'Recenter on selected workplace' : 'Fit business hubs'}
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors border-b border-[var(--ww-border,#EAEDE8)] cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
        >
          <Crosshair className="w-4 h-4" strokeWidth={1.85} />
        </button>
        <button
          type="button"
          onClick={handleResetView}
          title={`Reset ${cityName} view`}
          aria-label={`Reset ${cityName} view`}
          className="w-[38px] h-[38px] flex items-center justify-center text-[var(--ww-text-primary,#162117)] hover:bg-[var(--ww-surface-secondary,#F4F5F0)] transition-colors cursor-pointer focus:outline-none focus-visible:bg-[var(--ww-lime-soft,#ECF9E0)]"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.85} />
        </button>
      </div>

      {/* Opt-in dev-only geographic diagnostic overlay (?mapDebug=1) */}
      {debugEnabled && diagSnapshot && (
        <div className="absolute bottom-4 left-4 z-30 max-w-[330px] max-h-[200px] overflow-auto rounded-[10px] bg-white/95 border border-[#163300]/35 p-2.5 text-[10px] font-mono text-[#162117] shadow-md space-y-0.5">
          <div className="font-semibold text-[#163300]">
            GeoDiag {diagSnapshot.mapInstanceId} · maps={diagSnapshot.activeMapInstances} · z{diagSnapshot.zoom}
          </div>
          <div>
            WP [lng,lat]: {diagSnapshot.workplaceCoords ? diagSnapshot.workplaceCoords.map((n) => n.toFixed(5)).join(', ') : 'none'}
          </div>
          <div>Sources ({diagSnapshot.activeSources.length}): {diagSnapshot.activeSources.join(', ')}</div>
          <div>Layers ({diagSnapshot.activeCustomLayers.length}): {diagSnapshot.activeCustomLayers.join(', ')}</div>
        </div>
      )}
    </div>
  );
};
