import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  Plus,
  Minus,
  Crosshair,
  Maximize2,
  Minimize2,
  RotateCcw,
  Route as RouteIcon,
  Building2,
  Loader2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { CityKey, ScoredNeighbourhood, WorkplaceHub } from '../../types';
import { CITIES, formatINR } from '../../data/relocationData';
import { RouteInfo, getDrivingRoute } from '../../services/routingService';
import { resolveCommuteMetrics } from '../../services/financialEngine';
import {
  COMPARISON_ROUTE_PALETTE,
  WORTHWHILE_MAP_STYLE_URL,
  WORTHWHILE_RASTER_FALLBACK_STYLE,
  applyWorthwhileMapTheme,
} from '../../services/mapStyle';
import {
  formatCompactRent,
  getAffordabilityBand,
  haversineMeters,
  isValidLatLng,
  isValidRouteCoordinates,
  isWebGLAvailable,
} from '../../services/mapUtils';
import {
  EMPTY_FEATURE_COLLECTION,
  MAP_LAYER_IDS,
  MAP_SOURCE_IDS,
  SimpleFeatureCollection,
  buildAreasGeoJson,
  buildSnapConnectorsGeoJson,
  buildWorkplaceGeoJson,
  ensureDiscoveryMapLayers,
  ensurePillIcon,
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

export interface ActiveRouteStatus {
  status: 'idle' | 'loading' | 'osrm' | 'fallback';
  areaId: number | null;
  areaName: string;
  route: RouteInfo | null;
}

interface DiscoveryMapProps {
  city: CityKey;
  workplace: WorkplaceHub;
  neighbourhoods: ScoredNeighbourhood[];
  expandedId: number | null;
  preferredId: number | null;
  hoveredId: number | null;
  shortlistedIds: number[];
  isExpandedView: boolean;
  onToggleExpandView: () => void;
  onMarkerClick: (id: number) => void;
  onMarkerHover: (id: number | null) => void;
  onRouteLoaded?: (areaName: string, route: RouteInfo) => void;
  onRouteStatusChange?: (status: ActiveRouteStatus) => void;
  onSelectPreferred?: (id: number) => void;
  onViewDetails?: (id: number) => void;
  onClosePopup?: () => void;
  showExpandControl?: boolean;
  officeDaysPerWeek?: number;
  resolvedRoute?: any;
  /** Optional multi-route comparison mode (used in Screen08AffordabilityCompare) */
  mode?: 'discovery' | 'compare';
  comparisonAreas?: ScoredNeighbourhood[];
  routeMap?: Map<string, RouteInfo>;
  showPopup?: boolean;
  /** External retry trigger incrementer (optional, paired with Screen07 route strip retry) */
  routeRetrySignal?: number;
}

type LineFC = SimpleFeatureCollection<
  Record<string, unknown>,
  { type: 'LineString'; coordinates: [number, number][] }
>;

export const DiscoveryMap: React.FC<DiscoveryMapProps> = ({
  city,
  workplace,
  neighbourhoods,
  expandedId,
  preferredId,
  hoveredId,
  shortlistedIds,
  isExpandedView,
  onToggleExpandView,
  onMarkerClick,
  onMarkerHover,
  onRouteLoaded,
  onRouteStatusChange,
  onSelectPreferred,
  onViewDetails,
  onClosePopup,
  showExpandControl = true,
  officeDaysPerWeek,
  resolvedRoute,
  mode = 'discovery',
  comparisonAreas = [],
  routeMap,
  showPopup = true,
  routeRetrySignal = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const removedRef = useRef(false);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const hoveredFeatureIdRef = useRef<number | null>(null);
  const lastSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });
  const mapInstanceIdRef = useRef<string>(`disc-${Math.random().toString(36).slice(2, 7)}`);
  const lastFittedKeyRef = useRef<string>('');
  const compareFocusDoneRef = useRef<string>('');
  const initialFitDoneRef = useRef<boolean>(false);

  // Store latest GeoJSON payloads so style reload (fallback tiles) restores every layer seamlessly
  const latestGeoRef = useRef<{
    activeRoute: LineFC;
    fallbackRoute: LineFC;
    connectors: SimpleFeatureCollection<any, any>;
    compare: LineFC[];
    areas: SimpleFeatureCollection<any, any>;
    workplace: SimpleFeatureCollection<any, any>;
    diagPoints: SimpleFeatureCollection<any, any>;
  }>({
    activeRoute: EMPTY_FEATURE_COLLECTION,
    fallbackRoute: EMPTY_FEATURE_COLLECTION,
    connectors: EMPTY_FEATURE_COLLECTION,
    compare: [EMPTY_FEATURE_COLLECTION, EMPTY_FEATURE_COLLECTION, EMPTY_FEATURE_COLLECTION],
    areas: EMPTY_FEATURE_COLLECTION,
    workplace: EMPTY_FEATURE_COLLECTION,
    diagPoints: EMPTY_FEATURE_COLLECTION,
  });

  const [mapReady, setMapReady] = useState(false);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [tileNotice, setTileNotice] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [routeState, setRouteState] = useState<'idle' | 'loading' | 'osrm' | 'fallback'>('idle');
  const [activeRouteInfo, setActiveRouteInfo] = useState<RouteInfo | null>(null);
  const [localRetryNonce, setLocalRetryNonce] = useState(0);
  const [diagSnapshot, setDiagSnapshot] = useState<GeographicDiagnosticSnapshot | null>(null);
  const debugEnabled = isMapDiagnosticEnabled();

  const isCompareMode = mode === 'compare' && comparisonAreas.length > 0;
  const displayedAreas = isCompareMode ? comparisonAreas : neighbourhoods;
  const activeRouteAreaId = expandedId !== null ? expandedId : preferredId;
  const activeRouteArea =
    !isCompareMode && activeRouteAreaId !== null
      ? neighbourhoods.find((n) => n.i === activeRouteAreaId) || null
      : null;

  // Refs keep MapLibre event handlers synced with latest React props without recreating map or layers
  const displayedAreasRef = useRef(displayedAreas);
  const workplaceRef = useRef(workplace);
  const activeRouteAreaRef = useRef(activeRouteArea);
  const activeRouteInfoRef = useRef(activeRouteInfo);
  const routeStateRef = useRef(routeState);
  const preferredIdRef = useRef(preferredId);
  const expandedIdRef = useRef(expandedId);
  const shortlistedIdsRef = useRef(shortlistedIds);
  const isCompareModeRef = useRef(isCompareMode);
  const onMarkerClickRef = useRef(onMarkerClick);
  const onMarkerHoverRef = useRef(onMarkerHover);
  const onRouteLoadedRef = useRef(onRouteLoaded);
  const onRouteStatusChangeRef = useRef(onRouteStatusChange);
  const onSelectPreferredRef = useRef(onSelectPreferred);
  const onViewDetailsRef = useRef(onViewDetails);
  const onClosePopupRef = useRef(onClosePopup);

  displayedAreasRef.current = displayedAreas;
  workplaceRef.current = workplace;
  activeRouteAreaRef.current = activeRouteArea;
  activeRouteInfoRef.current = activeRouteInfo;
  routeStateRef.current = routeState;
  preferredIdRef.current = preferredId;
  expandedIdRef.current = expandedId;
  shortlistedIdsRef.current = shortlistedIds;
  isCompareModeRef.current = isCompareMode;
  onMarkerClickRef.current = onMarkerClick;
  onMarkerHoverRef.current = onMarkerHover;
  onRouteLoadedRef.current = onRouteLoaded;
  onRouteStatusChangeRef.current = onRouteStatusChange;
  onSelectPreferredRef.current = onSelectPreferred;
  onViewDetailsRef.current = onViewDetails;
  onClosePopupRef.current = onClosePopup;

  const cityName = (CITIES[city] || CITIES.blr).name;

  // Browser online/offline status listener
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

  // Dismiss popup cleanly with Escape key
  useEffect(() => {
    if (!showPopup || expandedId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        popupRef.current?.remove();
        popupRef.current = null;
        onClosePopupRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPopup, expandedId]);

  const updateDiagnosticState = (map: maplibregl.Map) => {
    if (!debugEnabled || removedRef.current || !containerRef.current) return;
    const wp = workplaceRef.current;
    const area = activeRouteAreaRef.current;
    const route = activeRouteInfoRef.current;
    const wpCoord: [number, number] | null = isValidLatLng(wp.lat, wp.lng)
      ? [wp.lng, wp.lat]
      : null;
    const areaCoord: [number, number] | null =
      area && isValidLatLng(area.a[1], area.a[2]) ? [area.a[2], area.a[1]] : null;

    const coords = route?.geometry?.coordinates;
    const routeStart: [number, number] | null =
      route?.snappedFrom || (coords && coords.length >= 2 ? coords[0] : null);
    const routeEnd: [number, number] | null =
      route?.snappedTo || (coords && coords.length >= 2 ? coords[coords.length - 1] : null);

    const diagGeo = buildDiagnosticPointsGeoJson({
      workplace: wpCoord,
      area: areaCoord,
      routeStart,
      routeEnd,
    });
    latestGeoRef.current.diagPoints = diagGeo;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.diagPoints, diagGeo);

    setDiagSnapshot(
      captureGeographicDiagnostics({
        map,
        container: containerRef.current,
        mapInstanceId: mapInstanceIdRef.current,
        workplace: wpCoord,
        area: areaCoord,
        areaName: area ? area.a[0] : null,
        route,
        routeStatus: routeStateRef.current,
      })
    );
  };

  const restoreAllNativeLayers = (map: maplibregl.Map) => {
    // Re-generate area pill icons in case a style reload cleared image registry
    const areasGeo = buildAreasGeoJson({
      areas: displayedAreasRef.current,
      workplace: workplaceRef.current,
      preferredId: preferredIdRef.current,
      expandedId: expandedIdRef.current,
      shortlistedIds: shortlistedIdsRef.current,
      isCompareMode: isCompareModeRef.current,
      map,
    });
    latestGeoRef.current.areas = areasGeo;
    const wpGeo = buildWorkplaceGeoJson(workplaceRef.current);
    latestGeoRef.current.workplace = wpGeo;

    ensureDiscoveryMapLayers(map);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeActive, latestGeoRef.current.activeRoute);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeFallback, latestGeoRef.current.fallbackRoute);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeConnectors, latestGeoRef.current.connectors);
    setGeoJsonSourceData(
      map,
      MAP_SOURCE_IDS.compareRoute0,
      latestGeoRef.current.compare[0] || EMPTY_FEATURE_COLLECTION
    );
    setGeoJsonSourceData(
      map,
      MAP_SOURCE_IDS.compareRoute1,
      latestGeoRef.current.compare[1] || EMPTY_FEATURE_COLLECTION
    );
    setGeoJsonSourceData(
      map,
      MAP_SOURCE_IDS.compareRoute2,
      latestGeoRef.current.compare[2] || EMPTY_FEATURE_COLLECTION
    );
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.areas, areasGeo);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.workplace, wpGeo);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.diagPoints, latestGeoRef.current.diagPoints);
  };

  const fitAllLocations = (map: maplibregl.Map) => {
    const wp = workplaceRef.current;
    const areas = displayedAreasRef.current;
    const bounds = new maplibregl.LngLatBounds();
    let hasPoint = false;
    if (isValidLatLng(wp.lat, wp.lng)) {
      bounds.extend([wp.lng, wp.lat]);
      hasPoint = true;
    }
    areas.forEach((n) => {
      if (isValidLatLng(n.a[1], n.a[2])) {
        bounds.extend([n.a[2], n.a[1]]);
        hasPoint = true;
      }
    });
    if (!hasPoint) return;
    map.fitBounds(bounds, {
      padding: { top: 82, bottom: 72, left: 68, right: 76 },
      maxZoom: 12.8,
      duration: 0,
    });
  };

  const fitRouteBounds = (
    map: maplibregl.Map,
    area: ScoredNeighbourhood,
    coords?: [number, number][] | null
  ) => {
    const wp = workplaceRef.current;
    const bounds = new maplibregl.LngLatBounds();
    if (isValidLatLng(wp.lat, wp.lng)) {
      bounds.extend([wp.lng, wp.lat]);
    }
    if (isValidLatLng(area.a[1], area.a[2])) {
      bounds.extend([area.a[2], area.a[1]]);
    }
    if (isValidRouteCoordinates(coords)) {
      coords.forEach((pt) => bounds.extend(pt));
    }
    map.fitBounds(bounds, {
      padding: { top: 96, bottom: 88, left: 82, right: 92 },
      maxZoom: 13.8,
      duration: 0,
    });
  };

  // Sync hover visual state on native feature-state + 1-feature hover symbol overlay
  const applyHoverVisual = (map: maplibregl.Map, nextId: number | null) => {
    if (removedRef.current || !map.getSource(MAP_SOURCE_IDS.areas)) return;
    const prevId = hoveredFeatureIdRef.current;
    if (prevId !== null && prevId !== nextId) {
      try {
        map.setFeatureState({ source: MAP_SOURCE_IDS.areas, id: prevId }, { hover: false });
      } catch {
        // Ignore if feature was removed
      }
    }
    hoveredFeatureIdRef.current = nextId;

    if (nextId === null) {
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.areaHover, EMPTY_FEATURE_COLLECTION);
      return;
    }

    try {
      map.setFeatureState({ source: MAP_SOURCE_IDS.areas, id: nextId }, { hover: true });
    } catch {
      // Ignore if feature not yet loaded
    }

    const match = displayedAreasRef.current.find((a) => a.i === nextId);
    if (!match || !isValidLatLng(match.a[1], match.a[2])) {
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.areaHover, EMPTY_FEATURE_COLLECTION);
      return;
    }

    const isSelected = preferredIdRef.current === nextId;
    const isPreviewed = expandedIdRef.current === nextId;
    const isShortlisted = shortlistedIdsRef.current.includes(nextId);
    const afford = getAffordabilityBand(match.monthlySurplus, match.rentToIncomeRatio);
    const compactRent = formatCompactRent(match.x.e.rent);
    const wp = workplaceRef.current;
    const isOverlappingWp =
      isValidLatLng(wp.lat, wp.lng) &&
      haversineMeters(match.a[1], match.a[2], wp.lat, wp.lng) <= 150;

    const iconId = ensurePillIcon(map, {
      text: compactRent,
      variant: isSelected ? 'selected' : isPreviewed ? 'previewed' : 'hovered',
      affordBand: afford.band,
      isShortlisted,
    });

    setGeoJsonSourceData(map, MAP_SOURCE_IDS.areaHover, {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: nextId,
          properties: {
            iconId,
            iconAnchor: isOverlappingWp ? 'top' : 'center',
            isOverlappingWp,
          },
          geometry: {
            type: 'Point',
            coordinates: [match.a[2], match.a[1]],
          },
        },
      ],
    });
  };

  // Initialize single persistent MapLibre GL JS map instance per city
  useEffect(() => {
    if (!containerRef.current) return;
    removedRef.current = false;
    setMapReady(false);
    setTileNotice(null);
    lastFittedKeyRef.current = '';
    compareFocusDoneRef.current = '';
    initialFitDoneRef.current = false;
    hoveredFeatureIdRef.current = null;
    latestGeoRef.current = {
      activeRoute: EMPTY_FEATURE_COLLECTION,
      fallbackRoute: EMPTY_FEATURE_COLLECTION,
      connectors: EMPTY_FEATURE_COLLECTION,
      compare: [EMPTY_FEATURE_COLLECTION, EMPTY_FEATURE_COLLECTION, EMPTY_FEATURE_COLLECTION],
      areas: EMPTY_FEATURE_COLLECTION,
      workplace: EMPTY_FEATURE_COLLECTION,
      diagPoints: EMPTY_FEATURE_COLLECTION,
    };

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
    const wp = workplaceRef.current;
    const initCenter: [number, number] = isValidLatLng(wp.lat, wp.lng)
      ? [wp.lng, wp.lat]
      : [cityData.center[1], cityData.center[0]];

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: WORTHWHILE_MAP_STYLE_URL,
        center: initCenter,
        zoom: 11.4,
        attributionControl: false,
      });
    } catch {
      unregisterDiagnosticMapInstance(mapInstanceIdRef.current);
      setWebglUnavailable(true);
      return;
    }

    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      'bottom-left'
    );

    map.on('style.load', () => {
      if (removedRef.current) return;
      if (!usedFallback) {
        applyWorthwhileMapTheme(map);
      }
      restoreAllNativeLayers(map);
    });

    map.on('styleimagemissing', (e: any) => {
      if (removedRef.current) return;
      if (e?.id === 'ww-icon-workplace-pin') {
        ensureDiscoveryMapLayers(map);
      }
    });

    const interactiveLayers = [
      MAP_LAYER_IDS.areasSymbol,
      MAP_LAYER_IDS.areasAnchor,
      MAP_LAYER_IDS.areaHoverSymbol,
    ];

    const resolveFeatureId = (e: maplibregl.MapLayerMouseEvent): number | null => {
      const f = e.features?.[0];
      if (!f) return null;
      const rawId = f.properties?.id ?? f.id;
      const num = Number(rawId);
      return Number.isFinite(num) ? num : null;
    };

    map.on('mousemove', interactiveLayers, (e) => {
      if (removedRef.current) return;
      const id = resolveFeatureId(e);
      if (id === null) return;
      map.getCanvas().style.cursor = 'pointer';
      if (hoveredFeatureIdRef.current !== id) {
        applyHoverVisual(map, id);
        onMarkerHoverRef.current(id);
      }
    });

    map.on('mouseleave', interactiveLayers, () => {
      if (removedRef.current) return;
      map.getCanvas().style.cursor = '';
      if (hoveredFeatureIdRef.current !== null) {
        applyHoverVisual(map, null);
        onMarkerHoverRef.current(null);
      }
    });

    map.on('click', interactiveLayers, (e) => {
      if (removedRef.current) return;
      const id = resolveFeatureId(e);
      if (id !== null) {
        onMarkerClickRef.current(id);
      }
    });

    const onDiagTrigger = () => {
      if (debugEnabled && !removedRef.current) {
        updateDiagnosticState(map);
      }
    };
    map.on('moveend', onDiagTrigger);
    map.on('zoomend', onDiagTrigger);
    map.on('resize', onDiagTrigger);

    map.on('load', () => {
      if (removedRef.current) return;
      restoreAllNativeLayers(map);
      if (!initialFitDoneRef.current) {
        initialFitDoneRef.current = true;
        fitAllLocations(map);
      }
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
          setTileNotice('Map tiles could not be loaded — use the list view.');
        }
        return;
      }
      if (msg && !msg.includes('abort')) {
        console.warn('DiscoveryMap event:', msg);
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
      popupRef.current?.remove();
      popupRef.current = null;
      lastSizeRef.current = { w: 0, h: 0 };
      map.remove();
      mapRef.current = null;
    };
  }, [city]);

  // Safely resize map when expanded view toggles (preserving user camera & layers)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || removedRef.current) return;
    const t1 = window.setTimeout(() => {
      if (!removedRef.current) map.resize();
    }, 60);
    const t2 = window.setTimeout(() => {
      if (!removedRef.current) map.resize();
    }, 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isExpandedView]);

  // Sync authoritative workplace native GeoJSON source
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    const wpGeo = buildWorkplaceGeoJson(workplace);
    latestGeoRef.current.workplace = wpGeo;
    ensureDiscoveryMapLayers(map);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.workplace, wpGeo);
    updateDiagnosticState(map);
  }, [mapReady, workplace.lat, workplace.lng, workplace.name]);

  // Sync authoritative neighbourhood native GeoJSON source (never recreates markers!)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    ensureDiscoveryMapLayers(map);
    const areasGeo = buildAreasGeoJson({
      areas: displayedAreas,
      workplace,
      preferredId,
      expandedId,
      shortlistedIds,
      isCompareMode,
      map,
    });
    latestGeoRef.current.areas = areasGeo;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.areas, areasGeo);
    // Re-sync hover overlay if a feature is actively hovered
    if (hoveredId !== null) {
      applyHoverVisual(map, hoveredId);
    } else if (hoveredFeatureIdRef.current !== null) {
      applyHoverVisual(map, null);
    }
    updateDiagnosticState(map);
  }, [
    mapReady,
    displayedAreas,
    workplace.lat,
    workplace.lng,
    preferredId,
    expandedId,
    shortlistedIds,
    isCompareMode,
  ]);

  // Sync card-to-map hover cleanly via feature-state + single hover overlay (camera NEVER moves)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;
    if (hoveredFeatureIdRef.current !== hoveredId) {
      applyHoverVisual(map, hoveredId);
    }
  }, [mapReady, hoveredId]);

  // Compact click/tap-friendly popup anchored to exact neighbourhood coordinates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;

    if (!showPopup || isCompareMode || expandedId === null) {
      popupRef.current?.remove();
      popupRef.current = null;
      return;
    }

    const area = displayedAreas.find((n) => n.i === expandedId);
    if (!area || !isValidLatLng(area.a[1], area.a[2])) {
      popupRef.current?.remove();
      popupRef.current = null;
      return;
    }

    const liveRoute =
      activeRouteInfo && activeRouteArea?.i === area.i && !activeRouteInfo.isFallback
        ? activeRouteInfo
        : null;
    const commute = resolveCommuteMetrics(area, resolvedRoute);
    const afford = getAffordabilityBand(area.monthlySurplus, area.rentToIncomeRatio);
    const isPreferred = preferredId === area.i;
    const areaShortName = area.a[0].split('·')[0].trim();

    const card = document.createElement('div');
    card.className = 'ww-map-popup-card';

    const header = document.createElement('div');
    header.className = 'ww-map-popup-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ww-map-popup-title-wrap';

    const title = document.createElement('p');
    title.className = 'ww-map-popup-title';
    title.textContent = areaShortName;
    titleWrap.appendChild(title);

    const badge = document.createElement('span');
    badge.className = `ww-map-popup-badge is-${afford.band}`;
    badge.textContent = afford.label;
    titleWrap.appendChild(badge);

    header.appendChild(titleWrap);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ww-map-popup-close';
    closeBtn.setAttribute('aria-label', 'Close neighbourhood preview');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      popupRef.current?.remove();
      popupRef.current = null;
      onClosePopupRef.current?.();
    });
    header.appendChild(closeBtn);
    card.appendChild(header);

    const metrics = document.createElement('div');
    metrics.className = 'ww-map-popup-metrics';

    const rentCell = document.createElement('div');
    const rentLabel = document.createElement('span');
    rentLabel.className = 'ww-map-popup-metric-label';
    rentLabel.textContent = 'Est. rent';
    const rentVal = document.createElement('span');
    rentVal.className = 'ww-map-popup-metric-val';
    rentVal.textContent = `${formatINR(area.x.e.rent)}/mo`;
    rentCell.appendChild(rentLabel);
    rentCell.appendChild(rentVal);
    metrics.appendChild(rentCell);

    const commuteCell = document.createElement('div');
    const commuteLabel = document.createElement('span');
    commuteLabel.className = 'ww-map-popup-metric-label';
    commuteLabel.textContent = officeDaysPerWeek === 0 ? 'Work mode' : 'Est. commute';
    const commuteVal = document.createElement('span');
    commuteVal.className = 'ww-map-popup-metric-val';
    const kmDisplay = liveRoute?.roadKm ?? commute.roadKm;
    const minDisplay = liveRoute?.estimatedPeakDurationMin ?? commute.effectiveMin;
    const hasVerifiedRoad = Boolean(liveRoute || area.hasValidRoute);
    commuteVal.textContent =
      officeDaysPerWeek === 0
        ? 'Remote'
        : `~${minDisplay} min · ${kmDisplay} km${hasVerifiedRoad ? '' : ' est.'}`;
    commuteCell.appendChild(commuteLabel);
    commuteCell.appendChild(commuteVal);
    metrics.appendChild(commuteCell);

    card.appendChild(metrics);

    const actions = document.createElement('div');
    actions.className = 'ww-map-popup-actions';

    if (onViewDetailsRef.current) {
      const detailsBtn = document.createElement('button');
      detailsBtn.type = 'button';
      detailsBtn.className = 'ww-map-popup-btn-secondary';
      detailsBtn.textContent = 'View details';
      detailsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onViewDetailsRef.current?.(area.i);
      });
      actions.appendChild(detailsBtn);
    }

    if (onSelectPreferredRef.current) {
      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = `ww-map-popup-btn-primary ${isPreferred ? 'is-selected' : ''}`;
      selectBtn.textContent = isPreferred ? 'Selected' : 'Select';
      selectBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onSelectPreferredRef.current?.(area.i);
      });
      actions.appendChild(selectBtn);
    }

    if (actions.children.length > 0) {
      card.appendChild(actions);
    }

    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({
      offset: 18,
      closeButton: false,
      closeOnClick: false,
      className: 'custom-map-popup ww-compact-popup',
      maxWidth: '276px',
    })
      .setLngLat([area.a[2], area.a[1]])
      .setDOMContent(card)
      .addTo(map);
  }, [
    mapReady,
    showPopup,
    isCompareMode,
    expandedId,
    preferredId,
    displayedAreas,
    officeDaysPerWeek,
    resolvedRoute,
    activeRouteInfo,
    activeRouteArea?.i,
  ]);

  // Multi-route comparison mode (Screen 08): native GeoJSON LineStrings for 2–3 corridors
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current) return;

    const compareSourceIds = [
      MAP_SOURCE_IDS.compareRoute0,
      MAP_SOURCE_IDS.compareRoute1,
      MAP_SOURCE_IDS.compareRoute2,
    ];

    if (!isCompareMode) {
      for (let i = 0; i < COMPARISON_ROUTE_PALETTE.length; i++) {
        latestGeoRef.current.compare[i] = EMPTY_FEATURE_COLLECTION;
        setGeoJsonSourceData(map, compareSourceIds[i], EMPTY_FEATURE_COLLECTION);
      }
      return;
    }

    ensureDiscoveryMapLayers(map);
    latestGeoRef.current.activeRoute = EMPTY_FEATURE_COLLECTION;
    latestGeoRef.current.fallbackRoute = EMPTY_FEATURE_COLLECTION;
    latestGeoRef.current.connectors = EMPTY_FEATURE_COLLECTION;
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeActive, EMPTY_FEATURE_COLLECTION);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeFallback, EMPTY_FEATURE_COLLECTION);
    setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeConnectors, EMPTY_FEATURE_COLLECTION);

    const abortController = new AbortController();
    let cancelled = false;
    const compareFocusKey = `${workplace.lat.toFixed(4)},${workplace.lng.toFixed(4)}:${comparisonAreas.map((a) => a.i).join(',')}`;

    const setCompareLayer = (idx: number, coords: [number, number][]) => {
      const fc: LineFC =
        coords.length >= 2
          ? {
              type: 'FeatureCollection',
              features: [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: coords },
                },
              ],
            }
          : EMPTY_FEATURE_COLLECTION;
      latestGeoRef.current.compare[idx] = fc;
      setGeoJsonSourceData(map, compareSourceIds[idx], fc);
    };

    const bounds = new maplibregl.LngLatBounds();
    if (isValidLatLng(workplace.lat, workplace.lng)) {
      bounds.extend([workplace.lng, workplace.lat]);
    }

    comparisonAreas.slice(0, COMPARISON_ROUTE_PALETTE.length).forEach((area, idx) => {
      if (isValidLatLng(area.a[1], area.a[2])) {
        bounds.extend([area.a[2], area.a[1]]);
      }
      const existingRoute = routeMap?.get(area.a[0]) || area.route;
      if (
        existingRoute &&
        !existingRoute.isFallback &&
        isValidRouteCoordinates(existingRoute.geometry?.coordinates)
      ) {
        setCompareLayer(idx, existingRoute.geometry!.coordinates);
        existingRoute.geometry!.coordinates.forEach((pt) => bounds.extend(pt));
      } else {
        setCompareLayer(idx, []);
        getDrivingRoute(workplace.lng, workplace.lat, area.a[2], area.a[1], {
          signal: abortController.signal,
        })
          .then((fetched) => {
            if (cancelled) return;
            onRouteLoadedRef.current?.(area.a[0], fetched);
            if (!fetched.isFallback && isValidRouteCoordinates(fetched.geometry?.coordinates)) {
              setCompareLayer(idx, fetched.geometry!.coordinates);
            } else {
              // Explicitly show straight dashed connection only if OSRM failed
              setCompareLayer(idx, [
                [workplace.lng, workplace.lat],
                [area.a[2], area.a[1]],
              ]);
            }
          })
          .catch(() => {
            if (!cancelled) {
              setCompareLayer(idx, [
                [workplace.lng, workplace.lat],
                [area.a[2], area.a[1]],
              ]);
            }
          });
      }
    });

    for (let i = comparisonAreas.length; i < COMPARISON_ROUTE_PALETTE.length; i++) {
      setCompareLayer(i, []);
    }

    if (compareFocusDoneRef.current !== compareFocusKey) {
      compareFocusDoneRef.current = compareFocusKey;
      map.fitBounds(bounds, {
        padding: { top: 76, bottom: 72, left: 64, right: 64 },
        maxZoom: 13.2,
        duration: 0,
      });
    }

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [mapReady, isCompareMode, comparisonAreas, routeMap, workplace.lat, workplace.lng]);

  // Discovery mode: fetch & render single authoritative OSRM road route OR explicit fallback
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || removedRef.current || isCompareMode) return;

    ensureDiscoveryMapLayers(map);

    const clearRouteLayers = () => {
      latestGeoRef.current.activeRoute = EMPTY_FEATURE_COLLECTION;
      latestGeoRef.current.fallbackRoute = EMPTY_FEATURE_COLLECTION;
      latestGeoRef.current.connectors = EMPTY_FEATURE_COLLECTION;
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeActive, EMPTY_FEATURE_COLLECTION);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeFallback, EMPTY_FEATURE_COLLECTION);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeConnectors, EMPTY_FEATURE_COLLECTION);
    };

    if (!activeRouteArea || !isValidLatLng(activeRouteArea.a[1], activeRouteArea.a[2]) || !isValidLatLng(workplace.lat, workplace.lng)) {
      clearRouteLayers();
      setRouteState('idle');
      setActiveRouteInfo(null);
      routeStateRef.current = 'idle';
      activeRouteInfoRef.current = null;
      onRouteStatusChangeRef.current?.({
        status: 'idle',
        areaId: null,
        areaName: '',
        route: null,
      });
      updateDiagnosticState(map);
      return;
    }

    const abortController = new AbortController();
    let cancelled = false;
    const areaName = activeRouteArea.a[0];
    const areaId = activeRouteArea.i;
    const areaLat = activeRouteArea.a[1];
    const areaLng = activeRouteArea.a[2];
    const frameKey = `${workplace.lat.toFixed(4)},${workplace.lng.toFixed(4)}_${areaId}`;
    const isManualRetry = localRetryNonce > 0 || routeRetrySignal > 0;

    const applyOsrmRoute = (route: RouteInfo) => {
      const coords = route.geometry!.coordinates;
      const solidFc: LineFC = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: coords },
          },
        ],
      };
      const connectorsFc = buildSnapConnectorsGeoJson(route, workplace, [areaLat, areaLng]);
      latestGeoRef.current.activeRoute = solidFc;
      latestGeoRef.current.fallbackRoute = EMPTY_FEATURE_COLLECTION;
      latestGeoRef.current.connectors = connectorsFc;
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeActive, solidFc);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeFallback, EMPTY_FEATURE_COLLECTION);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeConnectors, connectorsFc);

      setRouteState('osrm');
      setActiveRouteInfo(route);
      routeStateRef.current = 'osrm';
      activeRouteInfoRef.current = route;

      if (lastFittedKeyRef.current !== frameKey) {
        lastFittedKeyRef.current = frameKey;
        fitRouteBounds(map, activeRouteArea, coords);
      }

      onRouteStatusChangeRef.current?.({
        status: 'osrm',
        areaId,
        areaName,
        route,
      });
      updateDiagnosticState(map);
    };

    const applyFallbackRoute = (route: RouteInfo | null) => {
      const fallbackFc: LineFC = {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [workplace.lng, workplace.lat],
                [areaLng, areaLat],
              ],
            },
          },
        ],
      };
      latestGeoRef.current.activeRoute = EMPTY_FEATURE_COLLECTION;
      latestGeoRef.current.fallbackRoute = fallbackFc;
      latestGeoRef.current.connectors = EMPTY_FEATURE_COLLECTION;
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeActive, EMPTY_FEATURE_COLLECTION);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeFallback, fallbackFc);
      setGeoJsonSourceData(map, MAP_SOURCE_IDS.routeConnectors, EMPTY_FEATURE_COLLECTION);

      setRouteState('fallback');
      setActiveRouteInfo(route);
      routeStateRef.current = 'fallback';
      activeRouteInfoRef.current = route;

      if (lastFittedKeyRef.current !== frameKey) {
        lastFittedKeyRef.current = frameKey;
        fitRouteBounds(map, activeRouteArea, null);
      }

      onRouteStatusChangeRef.current?.({
        status: 'fallback',
        areaId,
        areaName,
        route,
      });
      updateDiagnosticState(map);
    };

    // Frame immediately to both true endpoints while fetching
    if (lastFittedKeyRef.current !== frameKey) {
      fitRouteBounds(map, activeRouteArea, activeRouteArea.route?.geometry?.coordinates || null);
    }

    // Use already-loaded valid OSRM route immediately (unless user explicitly requested Retry)
    if (
      !isManualRetry &&
      activeRouteArea.route &&
      !activeRouteArea.route.isFallback &&
      isValidRouteCoordinates(activeRouteArea.route.geometry?.coordinates)
    ) {
      applyOsrmRoute(activeRouteArea.route);
      return;
    }

    // Clean loading state — NEVER show a fake dashed line before OSRM actually fails
    clearRouteLayers();
    setRouteState('loading');
    setActiveRouteInfo(null);
    routeStateRef.current = 'loading';
    activeRouteInfoRef.current = null;
    onRouteStatusChangeRef.current?.({
      status: 'loading',
      areaId,
      areaName,
      route: null,
    });
    updateDiagnosticState(map);

    getDrivingRoute(workplace.lng, workplace.lat, areaLng, areaLat, {
      signal: abortController.signal,
      forceRefresh: isManualRetry,
    })
      .then((route) => {
        if (cancelled || removedRef.current) return;
        onRouteLoadedRef.current?.(areaName, route);
        if (!route.isFallback && isValidRouteCoordinates(route.geometry?.coordinates)) {
          applyOsrmRoute(route);
        } else {
          applyFallbackRoute(route);
        }
      })
      .catch((err: any) => {
        if (cancelled || removedRef.current || err?.name === 'AbortError') return;
        applyFallbackRoute(null);
      });

    return () => {
      cancelled = true;
      abortController.abort();
    };
  }, [
    mapReady,
    isCompareMode,
    activeRouteArea?.i,
    activeRouteArea?.a[1],
    activeRouteArea?.a[2],
    workplace.lat,
    workplace.lng,
    localRetryNonce,
    routeRetrySignal,
  ]);

  const handleRetryRoute = () => {
    setLocalRetryNonce((n) => n + 1);
  };

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 0 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 0 });

  const handleRecenterWorkplace = () => {
    const map = mapRef.current;
    if (!map || !isValidLatLng(workplace.lat, workplace.lng)) return;
    map.jumpTo({
      center: [workplace.lng, workplace.lat],
      zoom: Math.max(map.getZoom(), 13.0),
    });
  };

  const handleFitSelectedRoute = () => {
    const map = mapRef.current;
    if (!map) return;
    if (isCompareMode) {
      fitAllLocations(map);
      return;
    }
    if (activeRouteArea) {
      fitRouteBounds(
        map,
        activeRouteArea,
        activeRouteInfo?.geometry?.coordinates || activeRouteArea.route?.geometry?.coordinates || null
      );
    }
  };

  const handleResetView = () => {
    const map = mapRef.current;
    if (!map) return;
    fitAllLocations(map);
  };

  const hasActiveRouteArea = activeRouteArea !== null;

  if (webglUnavailable) {
    return (
      <div className="relative w-full h-full bg-[#F4F5F0] flex items-center justify-center p-6">
        <div className="max-w-sm text-center bg-white border border-[#D5DBD2] rounded-[14px] p-6 space-y-3 shadow-xs">
          <Building2 className="w-6 h-6 text-[#163300] mx-auto" strokeWidth={1.8} />
          <h3 className="text-[15px] font-semibold text-[#162117]">
            Interactive map unavailable
          </h3>
          <p className="text-[13px] text-[#626B60] leading-relaxed">
            Your browser cannot render WebGL maps right now. All {displayedAreas.length} neighbourhoods in {cityName} remain fully browsable and selectable in the list.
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
        aria-label={`Interactive ${isCompareMode ? 'comparison' : 'neighbourhood discovery'} map for ${cityName}`}
      />

      {/* Loading overlay */}
      {!mapReady && (
        <div className="absolute inset-0 z-10 bg-[#F4F5F0]/80 backdrop-blur-[1px] flex items-center justify-center pointer-events-none">
          <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white border border-[#D5DBD2] shadow-xs text-[12.5px] font-medium text-[#162117]">
            <Loader2 className="w-4 h-4 animate-spin text-[#163300]" aria-hidden="true" />
            <span>Loading {cityName} map…</span>
          </div>
        </div>
      )}

      {/* Top-left legend pill — strictly honest about road vs loading vs estimated connection */}
      <div className="absolute top-4 left-4 z-20 max-w-[calc(100%-150px)] pointer-events-none">
        {isCompareMode ? (
          <div className="pointer-events-auto inline-flex flex-wrap items-center gap-2 px-3 py-2 rounded-[14px] bg-white/95 border border-[#D5DBD2] shadow-[0_2px_10px_rgba(22,33,23,0.1)] text-[12px] text-[#162117]">
            <span className="inline-flex items-center gap-1.5 font-medium pr-1 border-r border-[#EAEDE8]">
              <span className="w-2.5 h-2.5 rounded-full bg-[#163300]" aria-hidden="true" />
              <span>Workplace</span>
            </span>
            {comparisonAreas.slice(0, COMPARISON_ROUTE_PALETTE.length).map((area, idx) => {
              const token = COMPARISON_ROUTE_PALETTE[idx];
              const isPref = preferredId === area.i;
              return (
                <button
                  key={area.i}
                  type="button"
                  onClick={() => onMarkerClick(area.i)}
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border transition-colors cursor-pointer whitespace-nowrap ${
                    isPref
                      ? 'bg-[#ECF9E0] border-[#163300] font-semibold text-[#163300]'
                      : 'border-transparent hover:bg-[#F4F5F0] text-[#162117]'
                  }`}
                >
                  <span
                    className="w-4 h-[3px] rounded-full shrink-0"
                    style={{
                      backgroundColor: token.dashArray ? 'transparent' : token.color,
                      borderTop: token.dashArray ? `3px dashed ${token.color}` : undefined,
                    }}
                    aria-hidden="true"
                  />
                  <span>{area.a[0].split('·')[0].trim()}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 rounded-full bg-white/95 border border-[#D5DBD2] shadow-[0_2px_10px_rgba(22,33,23,0.1)] text-[12px] text-[#162117]">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#163300] ring-2 ring-[#9FE870]" aria-hidden="true" />
              <span className="font-medium">Workplace</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#626B60]">
              <span className="w-2.5 h-2.5 rounded-full bg-white border-[1.5px] border-[#163300]" aria-hidden="true" />
              <span>Area · est. rent</span>
            </span>
            {hasActiveRouteArea && routeState === 'loading' && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#626B60]">
                <Loader2 className="w-3 h-3 animate-spin text-[#163300]" aria-hidden="true" />
                <span>Loading road route…</span>
              </span>
            )}
            {hasActiveRouteArea && routeState === 'osrm' && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#163300] font-medium">
                <span className="w-4 h-[3px] rounded-full bg-[#163300]" aria-hidden="true" />
                <span>Road route</span>
              </span>
            )}
            {hasActiveRouteArea && routeState === 'fallback' && (
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#B45309] font-medium">
                <span className="w-4 border-t-2 border-dashed border-[#626B60]" aria-hidden="true" />
                <span>Estimated connection</span>
              </span>
            )}
          </div>
        )}
      </div>

      {/* Explicit Fallback Banner + Retry Action when OSRM road routing is unavailable */}
      {!isCompareMode && hasActiveRouteArea && routeState === 'fallback' && (
        <div
          role="status"
          className="absolute bottom-6 left-4 right-16 sm:right-auto z-20 inline-flex items-center gap-2.5 px-3.5 py-2 rounded-[12px] bg-white/95 border border-[#D5DBD2] shadow-sm text-[12px] text-[#162117] max-w-[calc(100%-5rem)]"
        >
          <AlertCircle className="w-4 h-4 text-[#B45309] shrink-0" aria-hidden="true" />
          <span className="min-w-0">
            <strong className="font-semibold">Estimated connection</strong> — road route unavailable
            {activeRouteInfo?.roadKm ? ` (~${activeRouteInfo.roadKm} km modeled)` : ''}
          </span>
          <button
            type="button"
            onClick={handleRetryRoute}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ECF9E0] hover:bg-[#DDF4C9] text-[#163300] font-semibold text-[11.5px] shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Offline or tile fallback notice */}
      {(isOffline || tileNotice) && (
        <div
          role="status"
          className="absolute top-16 left-4 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/95 border border-[#D5DBD2] shadow-xs text-[12px] text-[#626B60]"
        >
          <AlertCircle className="w-3.5 h-3.5 text-[#B45309] shrink-0" aria-hidden="true" />
          <span>{isOffline ? 'Offline — map tiles may not update.' : tileNotice}</span>
        </div>
      )}

      {/* Top-right Expand / Restore map control */}
      {showExpandControl && !isCompareMode && (
        <button
          type="button"
          onClick={onToggleExpandView}
          className="hidden lg:inline-flex items-center gap-1.5 absolute top-4 right-4 z-20 h-[36px] px-3.5 rounded-full bg-white hover:bg-[#F4F5F0] border border-[#D5DBD2] shadow-[0_2px_10px_rgba(22,33,23,0.1)] text-[12.5px] font-medium text-[#162117] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#163300]/40"
        >
          {isExpandedView ? (
            <>
              <Minimize2 className="w-3.5 h-3.5 text-[#163300]" strokeWidth={2} />
              <span>Show list</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5 text-[#163300]" strokeWidth={2} />
              <span>Expand map</span>
            </>
          )}
        </button>
      )}

      {/* Bottom-right Zoom, Recenter Workplace, Fit Route & Reset City View Controls */}
      <div className="absolute bottom-7 right-4 z-20 flex flex-col bg-white border border-[#D5DBD2] rounded-[12px] shadow-[0_2px_10px_rgba(22,33,23,0.1)] overflow-hidden">
        <button
          type="button"
          onClick={handleZoomIn}
          title="Zoom in"
          aria-label="Zoom in"
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Plus className="w-4 h-4" strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          title="Zoom out"
          aria-label="Zoom out"
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Minus className="w-4 h-4" strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={handleRecenterWorkplace}
          title="Recenter on workplace"
          aria-label="Recenter on workplace"
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Crosshair className="w-4 h-4" strokeWidth={1.85} />
        </button>
        {(hasActiveRouteArea || isCompareMode) && (
          <button
            type="button"
            onClick={handleFitSelectedRoute}
            title={isCompareMode ? 'Fit all compared routes' : 'Fit selected route'}
            aria-label={isCompareMode ? 'Fit all compared routes' : 'Fit selected route'}
            className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
          >
            <RouteIcon className="w-4 h-4" strokeWidth={1.85} />
          </button>
        )}
        <button
          type="button"
          onClick={handleResetView}
          title={`Reset ${cityName} view`}
          aria-label={`Reset ${cityName} view`}
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.85} />
        </button>
      </div>

      {/* Opt-in dev-only geographic alignment diagnostic panel (?mapDebug=1) */}
      {debugEnabled && diagSnapshot && (
        <div className="absolute top-16 right-4 z-30 w-[330px] max-w-[calc(100%-2rem)] max-h-[260px] overflow-auto rounded-[10px] bg-white/95 border border-[#163300]/35 p-2.5 text-[10px] font-mono text-[#162117] shadow-md space-y-1">
          <div className="font-semibold text-[#163300]">
            GeoDiag {diagSnapshot.mapInstanceId} · maps={diagSnapshot.activeMapInstances} · z{diagSnapshot.zoom} · {diagSnapshot.containerWidth}×{diagSnapshot.containerHeight}
          </div>
          <div>
            WP [lng,lat]: {diagSnapshot.workplaceCoords ? diagSnapshot.workplaceCoords.map((n) => n.toFixed(5)).join(', ') : 'none'}
          </div>
          <div>
            Area ({diagSnapshot.areaName || 'none'}): {diagSnapshot.areaCoords ? diagSnapshot.areaCoords.map((n) => n.toFixed(5)).join(', ') : 'none'}
          </div>
          <div>
            Req from→to: {diagSnapshot.routeRequestedFrom ? diagSnapshot.routeRequestedFrom.map((n) => n.toFixed(5)).join(',') : '—'} → {diagSnapshot.routeRequestedTo ? diagSnapshot.routeRequestedTo.map((n) => n.toFixed(5)).join(',') : '—'}
          </div>
          <div>
            Ret start→end: {diagSnapshot.routeStart ? diagSnapshot.routeStart.map((n) => n.toFixed(5)).join(',') : '—'} → {diagSnapshot.routeEnd ? diagSnapshot.routeEnd.map((n) => n.toFixed(5)).join(',') : '—'}
          </div>
          <div>
            Status: {diagSnapshot.routeStatus} · HTTP {diagSnapshot.httpStatus ?? '—'} · cache={String(diagSnapshot.fromCache)} · snap={diagSnapshot.snapFromMeters ?? '—'}m/{diagSnapshot.snapToMeters ?? '—'}m
          </div>
          <div>Source: {diagSnapshot.routeSource}</div>
          {diagSnapshot.routeError && (
            <div className="text-[#B42318]">Err: {diagSnapshot.routeError}</div>
          )}
          <div className="pt-1 border-t border-[#EAEDE8] text-[9.5px] text-[#475548]">
            Dots: forest=WP · blue=Area · green=RouteStart · red=RouteEnd
          </div>
          <div className="text-[9.5px] text-[#475548]">
            Sources ({diagSnapshot.activeSources.length}): {diagSnapshot.activeSources.join(', ')}
          </div>
          <div className="text-[9.5px] text-[#475548]">
            Layers ({diagSnapshot.activeCustomLayers.length}): {diagSnapshot.activeCustomLayers.join(', ')}
          </div>
        </div>
      )}
    </div>
  );
};
