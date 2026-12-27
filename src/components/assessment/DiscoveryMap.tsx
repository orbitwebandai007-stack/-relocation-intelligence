import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import {
  Plus,
  Minus,
  Crosshair,
  Maximize2,
  Minimize2,
} from 'lucide-react';
import { CityKey, ScoredNeighbourhood, WorkplaceHub } from '../../types';
import { CITIES } from '../../data/relocationData';
import { RouteInfo, getDrivingRoute } from '../../services/routingService';
import {
  WORTHWHILE_MAP_STYLE_URL,
  WORTHWHILE_RASTER_FALLBACK_STYLE,
  WORTHWHILE_ROUTE_STYLE,
  applyWorthwhileMapTheme,
} from '../../services/mapStyle';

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
  showExpandControl?: boolean;
}

function formatCompactRent(amount: number): string {
  if (amount >= 1000) {
    const k = amount / 1000;
    const formatted = Number.isInteger(Math.round(k * 10) / 10)
      ? Math.round(k)
      : Number(k.toFixed(1));
    return `₹${formatted}k`;
  }
  return `₹${Math.round(amount)}`;
}

function ensureRouteLayers(map: maplibregl.Map) {
  if (!map.getSource('ww-discovery-route')) {
    map.addSource('ww-discovery-route', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer('ww-discovery-route-halo')) {
    map.addLayer({
      id: 'ww-discovery-route-halo',
      type: 'line',
      source: 'ww-discovery-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.haloColor,
        'line-width': WORTHWHILE_ROUTE_STYLE.haloWidth,
        'line-opacity': WORTHWHILE_ROUTE_STYLE.haloOpacity,
      },
    });
  }

  if (!map.getLayer('ww-discovery-route-line')) {
    map.addLayer({
      id: 'ww-discovery-route-line',
      type: 'line',
      source: 'ww-discovery-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.lineColor,
        'line-width': WORTHWHILE_ROUTE_STYLE.lineWidth,
        'line-opacity': WORTHWHILE_ROUTE_STYLE.lineOpacity,
      },
    });
  }

  if (!map.getSource('ww-discovery-route-fallback')) {
    map.addSource('ww-discovery-route-fallback', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    });
  }

  if (!map.getLayer('ww-discovery-route-fallback-line')) {
    map.addLayer({
      id: 'ww-discovery-route-fallback-line',
      type: 'line',
      source: 'ww-discovery-route-fallback',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.lineColor,
        'line-width': 2.75,
        'line-opacity': 0.78,
        'line-dasharray': [2.2, 2.2],
      },
    });
  }
}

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
  showExpandControl = true,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const areaMarkersRef = useRef<Map<number, { marker: maplibregl.Marker; el: HTMLButtonElement; rankBadge: HTMLSpanElement }>>(new Map());
  const wpMarkerRef = useRef<maplibregl.Marker | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastFittedKeyRef = useRef<string>('');
  const [mapReady, setMapReady] = useState(false);

  const onMarkerClickRef = useRef(onMarkerClick);
  const onMarkerHoverRef = useRef(onMarkerHover);
  const onRouteLoadedRef = useRef(onRouteLoaded);
  const onRouteStatusChangeRef = useRef(onRouteStatusChange);
  onMarkerClickRef.current = onMarkerClick;
  onMarkerHoverRef.current = onMarkerHover;
  onRouteLoadedRef.current = onRouteLoaded;
  onRouteStatusChangeRef.current = onRouteStatusChange;

  const activeRouteAreaId = expandedId !== null ? expandedId : preferredId;
  const activeRouteArea =
    activeRouteAreaId !== null
      ? neighbourhoods.find((n) => n.i === activeRouteAreaId) || null
      : null;

  const wpShortName = workplace.name.split('·')[0].trim();

  const fitAllLocations = (map: maplibregl.Map, animate = true) => {
    const bounds = new maplibregl.LngLatBounds();
    bounds.extend([workplace.lng, workplace.lat]);
    neighbourhoods.forEach((n) => bounds.extend([n.a[2], n.a[1]]));
    map.fitBounds(bounds, {
      padding: { top: 82, bottom: 72, left: 68, right: 78 },
      maxZoom: 12.6,
      duration: animate ? 650 : 0,
    });
  };

  const fitRouteBounds = (
    map: maplibregl.Map,
    area: ScoredNeighbourhood,
    coords?: [number, number][] | null
  ) => {
    const bounds = new maplibregl.LngLatBounds();
    bounds.extend([workplace.lng, workplace.lat]);
    bounds.extend([area.a[2], area.a[1]]);
    if (coords && coords.length > 0) {
      coords.forEach((pt) => bounds.extend(pt));
    }
    map.fitBounds(bounds, {
      padding: { top: 96, bottom: 88, left: 82, right: 92 },
      maxZoom: 13.6,
      duration: 650,
    });
  };

  // Initialize MapLibre GL JS map once per city
  useEffect(() => {
    if (!containerRef.current) return;
    setMapReady(false);
    lastFittedKeyRef.current = '';

    if (typeof window !== 'undefined') {
      maplibregl.config.WORKER_URL = '/maplibre-gl-worker.mjs';
    }

    let usedFallback = false;
    const cityData = CITIES[city] || CITIES.blr;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: WORTHWHILE_MAP_STYLE_URL,
      center: [workplace.lng || cityData.center[1], workplace.lat || cityData.center[0]],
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
      ensureRouteLayers(map);
    });

    map.on('load', () => {
      ensureRouteLayers(map);
      fitAllLocations(map, false);
      setMapReady(true);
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
        console.warn('DiscoveryMap event:', msg);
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
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      window.removeEventListener('resize', handleResize);
      window.clearTimeout(resizeTimer);
      resizeObserver?.disconnect();
      areaMarkersRef.current.forEach(({ marker }) => marker.remove());
      areaMarkersRef.current.clear();
      wpMarkerRef.current?.remove();
      wpMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [city]);

  // Trigger map resize whenever expanded view toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const t1 = window.setTimeout(() => map.resize(), 60);
    const t2 = window.setTimeout(() => map.resize(), 260);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [isExpandedView]);

  // Render workplace lime-green pill marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    wpMarkerRef.current?.remove();

    const wpEl = document.createElement('div');
    wpEl.setAttribute('aria-label', `Workplace: ${workplace.name}`);
    wpEl.style.display = 'inline-flex';
    wpEl.style.alignItems = 'center';
    wpEl.style.gap = '6px';
    wpEl.style.padding = '5px 12px 5px 8px';
    wpEl.style.borderRadius = '9999px';
    wpEl.style.background = '#9FE870';
    wpEl.style.color = '#163300';
    wpEl.style.border = '1.5px solid #163300';
    wpEl.style.boxShadow = '0 0 0 4px rgba(159, 232, 112, 0.36), 0 4px 12px rgba(22, 51, 0, 0.22)';
    wpEl.style.fontFamily = "'Inter', sans-serif";
    wpEl.style.fontSize = '11.5px';
    wpEl.style.fontWeight = '600';
    wpEl.style.lineHeight = '1';
    wpEl.style.whiteSpace = 'nowrap';
    wpEl.style.zIndex = '1002';

    const iconWrap = document.createElement('span');
    iconWrap.style.display = 'inline-flex';
    iconWrap.style.alignItems = 'center';
    iconWrap.style.justifyContent = 'center';
    iconWrap.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#163300" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/></svg>';
    wpEl.appendChild(iconWrap);

    const text = document.createElement('span');
    text.textContent = `Office · ${wpShortName}`;
    wpEl.appendChild(text);

    wpMarkerRef.current = new maplibregl.Marker({ element: wpEl, anchor: 'center' })
      .setLngLat([workplace.lng, workplace.lat])
      .addTo(map);
  }, [mapReady, workplace.lat, workplace.lng, workplace.name, wpShortName]);

  // Create neighbourhood pill markers once per city/list change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    areaMarkersRef.current.forEach(({ marker }) => marker.remove());
    areaMarkersRef.current.clear();

    neighbourhoods.forEach((area, idx) => {
      const rank = idx + 1;
      const el = document.createElement('button');
      el.type = 'button';
      el.setAttribute('aria-label', `${area.a[0]}, rank ${rank}, ${formatCompactRent(area.x.e.rent)} per month`);
      el.style.display = 'inline-flex';
      el.style.alignItems = 'center';
      el.style.gap = '6px';
      el.style.padding = '4px 10px 4px 4px';
      el.style.borderRadius = '9999px';
      el.style.border = '1px solid #D5DBD2';
      el.style.background = '#FFFFFF';
      el.style.color = '#162117';
      el.style.fontFamily = "'Inter', sans-serif";
      el.style.fontSize = '11px';
      el.style.fontWeight = '600';
      el.style.lineHeight = '1';
      el.style.whiteSpace = 'nowrap';
      el.style.cursor = 'pointer';
      el.style.boxShadow = '0 2px 8px rgba(22, 33, 23, 0.14), 0 1px 2px rgba(22, 33, 23, 0.08)';
      el.style.transition = 'background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease, box-shadow 0.15s ease';

      const rankBadge = document.createElement('span');
      rankBadge.style.display = 'inline-flex';
      rankBadge.style.alignItems = 'center';
      rankBadge.style.justifyContent = 'center';
      rankBadge.style.width = '18px';
      rankBadge.style.height = '18px';
      rankBadge.style.borderRadius = '9999px';
      rankBadge.style.fontSize = '10px';
      rankBadge.style.fontWeight = '700';
      rankBadge.style.lineHeight = '1';
      rankBadge.style.fontVariantNumeric = 'tabular-nums';
      rankBadge.textContent = String(rank);
      el.appendChild(rankBadge);

      const rentText = document.createElement('span');
      rentText.textContent = formatCompactRent(area.x.e.rent);
      rentText.style.fontVariantNumeric = 'tabular-nums';
      el.appendChild(rentText);

      // Avoid hiding a locality marker directly beneath the workplace pill
      const isOverlappingWp =
        Math.abs(area.a[1] - workplace.lat) < 0.005 &&
        Math.abs(area.a[2] - workplace.lng) < 0.007;

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onMarkerClickRef.current(area.i);
      });
      el.addEventListener('mouseenter', () => onMarkerHoverRef.current(area.i));
      el.addEventListener('mouseleave', () => onMarkerHoverRef.current(null));

      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'center',
        offset: isOverlappingWp ? [0, 30] : [0, 0],
      })
        .setLngLat([area.a[2], area.a[1]])
        .addTo(map);

      areaMarkersRef.current.set(area.i, { marker, el, rankBadge });
    });
  }, [mapReady, neighbourhoods, workplace.lat, workplace.lng]);

  // Synchronize marker visual states cleanly without recreating MapLibre markers
  useEffect(() => {
    if (!mapReady) return;
    neighbourhoods.forEach((area, idx) => {
      const entry = areaMarkersRef.current.get(area.i);
      if (!entry) return;
      const { el, rankBadge } = entry;
      const rank = idx + 1;

      const isPreferred = preferredId === area.i;
      const isExpanded = expandedId === area.i;
      const isHovered = hoveredId === area.i;
      const isShortlisted = shortlistedIds.includes(area.i);

      if (isPreferred) {
        el.style.background = '#163300';
        el.style.color = '#FFFFFF';
        el.style.borderColor = '#163300';
        el.style.boxShadow = '0 0 0 4px rgba(159, 232, 112, 0.56), 0 8px 20px rgba(22, 51, 0, 0.28)';
        el.style.zIndex = '1001';
        rankBadge.style.background = '#9FE870';
        rankBadge.style.color = '#163300';
        rankBadge.innerHTML =
          '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#163300" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
      } else if (isExpanded) {
        el.style.background = '#163300';
        el.style.color = '#FFFFFF';
        el.style.borderColor = '#163300';
        el.style.boxShadow = '0 0 0 3px rgba(159, 232, 112, 0.44), 0 6px 18px rgba(22, 51, 0, 0.26)';
        el.style.zIndex = '1000';
        rankBadge.style.background = '#9FE870';
        rankBadge.style.color = '#163300';
        rankBadge.textContent = String(rank);
      } else if (isHovered) {
        el.style.background = '#163300';
        el.style.color = '#FFFFFF';
        el.style.borderColor = '#163300';
        el.style.boxShadow = '0 0 0 3px rgba(159, 232, 112, 0.4), 0 6px 16px rgba(22, 51, 0, 0.24)';
        el.style.zIndex = '999';
        rankBadge.style.background = '#9FE870';
        rankBadge.style.color = '#163300';
        rankBadge.textContent = String(rank);
      } else if (isShortlisted) {
        el.style.background = '#ECF9E0';
        el.style.color = '#163300';
        el.style.borderColor = '#163300';
        el.style.boxShadow = '0 2px 10px rgba(22, 51, 0, 0.16)';
        el.style.zIndex = '950';
        rankBadge.style.background = '#163300';
        rankBadge.style.color = '#FFFFFF';
        rankBadge.textContent = String(rank);
      } else {
        el.style.background = '#FFFFFF';
        el.style.color = '#162117';
        el.style.borderColor = '#D5DBD2';
        el.style.boxShadow = '0 2px 8px rgba(22, 33, 23, 0.14), 0 1px 2px rgba(22, 33, 23, 0.08)';
        el.style.zIndex = '10';
        rankBadge.style.background = '#F4F5F0';
        rankBadge.style.color = '#162117';
        rankBadge.textContent = String(rank);
      }
    });
  }, [mapReady, neighbourhoods, preferredId, expandedId, hoveredId, shortlistedIds]);

  // Fetch & render commute route for active (expanded or preferred) neighbourhood
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    ensureRouteLayers(map);
    const routeSource = map.getSource('ww-discovery-route') as maplibregl.GeoJSONSource | undefined;
    const fallbackSource = map.getSource('ww-discovery-route-fallback') as maplibregl.GeoJSONSource | undefined;

    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    const emptyData = {
      type: 'FeatureCollection' as const,
      features: [] as any[],
    };

    if (!activeRouteArea) {
      routeSource?.setData(emptyData);
      fallbackSource?.setData(emptyData);
      onRouteStatusChangeRef.current?.({
        status: 'idle',
        areaId: null,
        areaName: '',
        route: null,
      });
      return;
    }

    let cancelled = false;
    const areaName = activeRouteArea.a[0];
    const areaId = activeRouteArea.i;
    const frameKey = `${workplace.lat.toFixed(4)},${workplace.lng.toFixed(4)}_${areaId}`;

    const drawSolidAnimated = (coords: [number, number][]) => {
      fallbackSource?.setData(emptyData);
      if (coords.length < 2) return;

      const startTime = performance.now();
      const durationMs = 460;

      const step = (now: number) => {
        if (cancelled) return;
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        const endIdx = Math.max(2, Math.round(eased * coords.length));
        const slice = coords.slice(0, endIdx);
        routeSource?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: slice },
            },
          ],
        });
        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    };

    const drawFallbackDashed = () => {
      routeSource?.setData(emptyData);
      fallbackSource?.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [activeRouteArea.a[2], activeRouteArea.a[1]],
                [workplace.lng, workplace.lat],
              ],
            },
          },
        ],
      });
    };

    const applyRouteResult = (route: RouteInfo) => {
      if (cancelled) return;
      if (!route.isFallback && route.geometry?.coordinates?.length) {
        const coords = route.geometry.coordinates;
        drawSolidAnimated(coords);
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
      } else {
        drawFallbackDashed();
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
      }
    };

    // Frame immediately to both locations even while fetching
    if (lastFittedKeyRef.current !== frameKey) {
      fitRouteBounds(map, activeRouteArea, activeRouteArea.route?.geometry?.coordinates || null);
    }

    if (activeRouteArea.route && !activeRouteArea.route.isFallback && activeRouteArea.route.geometry?.coordinates?.length) {
      applyRouteResult(activeRouteArea.route);
      return;
    }

    onRouteStatusChangeRef.current?.({
      status: 'loading',
      areaId,
      areaName,
      route: null,
    });
    drawFallbackDashed();

    getDrivingRoute(
      workplace.lng,
      workplace.lat,
      activeRouteArea.a[2],
      activeRouteArea.a[1]
    )
      .then((route) => {
        if (cancelled) return;
        onRouteLoadedRef.current?.(areaName, route);
        applyRouteResult(route);
      })
      .catch(() => {
        if (cancelled) return;
        drawFallbackDashed();
        onRouteStatusChangeRef.current?.({
          status: 'fallback',
          areaId,
          areaName,
          route: null,
        });
      });

    return () => {
      cancelled = true;
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, [mapReady, activeRouteArea?.i, workplace.lat, workplace.lng]);

  const handleZoomIn = () => mapRef.current?.zoomIn({ duration: 220 });
  const handleZoomOut = () => mapRef.current?.zoomOut({ duration: 220 });
  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    if (activeRouteArea) {
      fitRouteBounds(
        map,
        activeRouteArea,
        activeRouteArea.route?.geometry?.coordinates || null
      );
    } else {
      fitAllLocations(map, true);
    }
  };

  const hasActiveRoute = activeRouteArea !== null;

  return (
    <div className="relative w-full h-full bg-[#F4F5F0] overflow-hidden">
      <div
        ref={containerRef}
        className="w-full h-full"
        aria-label={`Interactive neighbourhood discovery map for ${(CITIES[city] || CITIES.blr).name}`}
      />

      {/* Top-left compact legend pill */}
      <div className="pointer-events-none absolute top-4 left-4 z-20 max-w-[calc(100%-160px)]">
        <div className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2 rounded-full bg-white/95 border border-[#D5DBD2] shadow-[0_2px_10px_rgba(22,33,23,0.1)] text-[12px] text-[#162117]">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-full bg-[#9FE870] border border-[#163300]" aria-hidden="true" />
            <span className="font-medium">Workplace</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#626B60]">
            <span className="w-2.5 h-2.5 rounded-full bg-white border-[1.5px] border-[#163300]" aria-hidden="true" />
            <span>Numbered area · est. rent</span>
          </span>
          {hasActiveRoute && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[#626B60]">
              <span className="w-4 h-[2.5px] rounded-full bg-[#163300]" aria-hidden="true" />
              <span>Est. route</span>
            </span>
          )}
        </div>
      </div>

      {/* Top-right Expand / Restore map control */}
      {showExpandControl && (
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

      {/* Bottom-right Zoom & Recenter Controls */}
      <div className="absolute bottom-6 right-4 z-20 flex flex-col bg-white border border-[#D5DBD2] rounded-[12px] shadow-[0_2px_10px_rgba(22,33,23,0.1)] overflow-hidden">
        <button
          type="button"
          onClick={handleZoomIn}
          aria-label="Zoom in"
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Plus className="w-4 h-4" strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={handleZoomOut}
          aria-label="Zoom out"
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer border-b border-[#EAEDE8] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Minus className="w-4 h-4" strokeWidth={1.9} />
        </button>
        <button
          type="button"
          onClick={handleRecenter}
          aria-label={hasActiveRoute ? 'Fit commute route in view' : 'Recenter map on city'}
          className="w-9 h-9 flex items-center justify-center text-[#162117] hover:bg-[#F4F5F0] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#163300]/40"
        >
          <Crosshair className="w-4 h-4" strokeWidth={1.85} />
        </button>
      </div>
    </div>
  );
};
