import type * as maplibregl from 'maplibre-gl';
import { ScoredNeighbourhood, WorkplaceHub } from '../types';
import { BusinessHubItem } from '../data/businessHubMeta';
import { COMPARISON_ROUTE_PALETTE, WORTHWHILE_ROUTE_STYLE } from './mapStyle';
import {
  formatCompactRent,
  getAffordabilityBand,
  haversineMeters,
  isValidLatLng,
  isValidRouteCoordinates,
} from './mapUtils';
import type { RouteInfo } from './routingService';

/**
 * Shared MapLibre-native GeoJSON sources, WebGL layers, and DPR-aware icon
 * generator for all Worthwhile maps (Discovery, Comparison, Workplace Select).
 *
 * Every location marker and route is rendered directly inside MapLibre's WebGL
 * canvas using exact [lng, lat] GeoJSON coordinates — eliminating DOM/CSS drift
 * and guaranteeing routes and markers share one projection matrix and frame.
 */

export const MAP_SOURCE_IDS = {
  routeActive: 'ww-route-active',
  routeFallback: 'ww-route-fallback',
  routeConnectors: 'ww-route-connectors',
  compareRoute0: 'ww-compare-route-0',
  compareRoute1: 'ww-compare-route-1',
  compareRoute2: 'ww-compare-route-2',
  areas: 'ww-areas',
  areaHover: 'ww-area-hover',
  hubs: 'ww-hubs',
  hubHover: 'ww-hub-hover',
  workplace: 'ww-workplace',
  diagPoints: 'ww-diag-points',
} as const;

export const MAP_LAYER_IDS = {
  routeActiveCasing: 'ww-route-active-casing',
  routeActiveLine: 'ww-route-active-line',
  routeFallbackLine: 'ww-route-fallback-line',
  routeConnectorsLine: 'ww-route-connectors-line',
  compareRouteHalo0: 'ww-compare-route-halo-0',
  compareRouteLine0: 'ww-compare-route-line-0',
  compareRouteHalo1: 'ww-compare-route-halo-1',
  compareRouteLine1: 'ww-compare-route-line-1',
  compareRouteHalo2: 'ww-compare-route-halo-2',
  compareRouteLine2: 'ww-compare-route-line-2',
  areasHalo: 'ww-areas-halo',
  areasAnchor: 'ww-areas-anchor',
  areasSymbol: 'ww-areas-symbol',
  areaHoverSymbol: 'ww-area-hover-symbol',
  hubsHalo: 'ww-hubs-halo',
  hubsAnchor: 'ww-hubs-anchor',
  hubsSymbol: 'ww-hubs-symbol',
  hubHoverSymbol: 'ww-hub-hover-symbol',
  workplaceAnchor: 'ww-workplace-anchor',
  workplaceSymbol: 'ww-workplace-symbol',
  diagPointsCircle: 'ww-diag-points-circle',
} as const;

export const WORKPLACE_ICON_ID = 'ww-icon-workplace-pin';

export interface SimpleFeatureCollection<P = Record<string, unknown>, G = unknown> {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    id?: number | string;
    properties: P;
    geometry: G;
  }>;
}

export const EMPTY_FEATURE_COLLECTION: SimpleFeatureCollection<any, any> = {
  type: 'FeatureCollection',
  features: [],
};

export interface AreaFeatureProps {
  id: number;
  name: string;
  shortName: string;
  rent: number;
  rentLabel: string;
  rank: number;
  affordBand: 'within' | 'tight' | 'over';
  isSelected: boolean;
  isPreviewed: boolean;
  isShortlisted: boolean;
  isOverlappingWp: boolean;
  compareIndex: number; // -1 if discovery mode
  priority: number; // lower = rendered on top during collision resolution
  iconId: string;
  iconAnchor: 'center' | 'top';
  lng: number;
  lat: number;
}

export interface HubFeatureProps {
  id: string;
  numericId: number;
  name: string;
  shortLabel: string;
  isSelected: boolean;
  iconId: string;
  lng: number;
  lat: number;
}

export interface WorkplaceFeatureProps {
  name: string;
  label: string;
  lng: number;
  lat: number;
}

/** Threshold in meters beyond which a subtle connector line shows OSRM road snapping */
export const SNAP_CONNECTOR_THRESHOLD_METERS = 25;

/** Threshold in meters below which an area & workplace share effectively the same point */
export const WORKPLACE_OVERLAP_THRESHOLD_METERS = 150;

/**
 * Generates the crisp forest-green office pin icon (`icon-anchor: 'bottom'`).
 * Bottom tip sits at the exact horizontal center, bottom edge (pixel x=w/2, y=h).
 */
export function buildWorkplacePinImageData(pixelRatio = 2): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} | null {
  if (typeof document === 'undefined') return null;
  const logicalW = 78;
  const logicalH = 62;
  const canvas = document.createElement('canvas');
  canvas.width = logicalW * pixelRatio;
  canvas.height = logicalH * pixelRatio;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(pixelRatio, pixelRatio);

  const cx = logicalW / 2;

  // Compact white-haloed "Workplace" label (zero external glyph dependency — works on vector & raster tiles)
  ctx.font = '700 10.5px Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.strokeText('Workplace', cx, 2);
  ctx.fillStyle = '#163300';
  ctx.fillText('Workplace', cx, 2);

  const cy = 33;
  const r = 13.5;

  // Grounded soft shadow
  ctx.save();
  ctx.shadowColor = 'rgba(22, 51, 0, 0.30)';
  ctx.shadowBlur = 4;
  ctx.shadowOffsetY = 1.5;

  // White halo border for strong contrast on any road/park colour
  ctx.beginPath();
  ctx.arc(cx, cy, r + 2, Math.PI * 0.78, Math.PI * 0.22, false);
  ctx.lineTo(cx, logicalH - 1);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.restore();

  // Forest-green pin body
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI * 0.78, Math.PI * 0.22, false);
  ctx.lineTo(cx, logicalH - 3.5);
  ctx.closePath();
  ctx.fillStyle = '#163300';
  ctx.fill();

  // Crisp white office building glyph centered inside circle
  ctx.strokeStyle = '#FFFFFF';
  ctx.fillStyle = '#9FE870';
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const bx = cx - 5.5;
  const by = cy - 6.5;
  const bw = 11;
  const bh = 13;
  ctx.strokeRect(bx, by, bw, bh);

  // Door
  ctx.fillStyle = '#9FE870';
  ctx.fillRect(cx - 1.5, by + bh - 4, 3, 4);

  // Windows (2x2 grid)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(bx + 2.2, by + 2.5, 2, 2);
  ctx.fillRect(bx + bw - 4.2, by + 2.5, 2, 2);
  ctx.fillRect(bx + 2.2, by + 6, 2, 2);
  ctx.fillRect(bx + bw - 4.2, by + 6, 2, 2);

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export interface PillIconOptions {
  text: string;
  variant: 'default' | 'hovered' | 'previewed' | 'selected' | 'shortlisted' | 'hub-default' | 'hub-hovered' | 'hub-selected';
  affordBand?: 'within' | 'tight' | 'over';
  isShortlisted?: boolean;
  borderOverride?: string;
}

export function makePillIconId(opts: PillIconOptions): string {
  const safeText = opts.text.replace(/[^a-zA-Z0-9₹.,\- ]/g, '_');
  const safeBorder = (opts.borderOverride || '').replace('#', '');
  return `ww-pill:${opts.variant}:${opts.affordBand || 'n'}:${opts.isShortlisted ? 1 : 0}:${safeBorder}:${safeText}`;
}

/**
 * Generates a crisp, restrained Airbnb-inspired price or hub pill badge via Canvas 2D
 * so MapLibre renders it inside WebGL with exact coordinate anchoring.
 */
export function buildPillImageData(
  opts: PillIconOptions,
  pixelRatio = 2
): { width: number; height: number; data: Uint8ClampedArray } | null {
  if (typeof document === 'undefined') return null;

  const isHub = opts.variant.startsWith('hub-');
  const fontSize = isHub ? 11.5 : 11.5;
  const fontWeight = opts.variant === 'selected' || opts.variant === 'previewed' || opts.variant === 'hovered' || opts.variant === 'hub-selected' ? '700' : '600';
  const fontFamily = 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) return null;
  mctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  const textWidth = Math.ceil(mctx.measureText(opts.text).width);

  const showDotLeft =
    isHub ||
    opts.isShortlisted ||
    opts.variant === 'selected' ||
    opts.affordBand === 'over';
  const padLeft = showDotLeft ? 8 : 10;
  const dotSpace = showDotLeft ? 10 : 0;
  const padRight = 10;
  const pillH = isHub ? 26 : 24;
  const margin = 4; // room for crisp outline & subtle shadow

  const pillW = Math.max(38, padLeft + dotSpace + textWidth + padRight);
  const logicalW = Math.ceil(pillW + margin * 2);
  const logicalH = Math.ceil(pillH + margin * 2);

  const canvas = document.createElement('canvas');
  canvas.width = logicalW * pixelRatio;
  canvas.height = logicalH * pixelRatio;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(pixelRatio, pixelRatio);

  // Palette (restrained, high-contrast)
  let bg = '#FFFFFF';
  let fg = '#162117';
  let border = opts.borderOverride || '#C7D0C3';
  let borderWidth = 1.25;
  let dotColor = '#4E5B4B';

  switch (opts.variant) {
    case 'hovered':
    case 'hub-hovered':
      bg = '#163300';
      fg = '#FFFFFF';
      border = '#163300';
      borderWidth = 1.5;
      dotColor = '#9FE870';
      break;
    case 'previewed':
      bg = '#163300';
      fg = '#FFFFFF';
      border = '#9FE870';
      borderWidth = 2;
      dotColor = '#9FE870';
      break;
    case 'selected':
      bg = '#9FE870';
      fg = '#163300';
      border = '#163300';
      borderWidth = 1.75;
      dotColor = '#163300';
      break;
    case 'hub-selected':
      bg = '#163300';
      fg = '#FFFFFF';
      border = '#163300';
      borderWidth = 1.75;
      dotColor = '#9FE870';
      break;
    case 'shortlisted':
      bg = '#ECF9E0';
      fg = '#163300';
      border = opts.borderOverride || '#163300';
      borderWidth = 1.5;
      dotColor = '#163300';
      break;
    case 'default':
    case 'hub-default':
    default:
      bg = '#FFFFFF';
      fg = '#162117';
      border = opts.borderOverride || (opts.affordBand === 'over' ? '#DCABA8' : '#C7D0C3');
      borderWidth = opts.borderOverride ? 1.75 : 1.25;
      dotColor =
        isHub
          ? '#4E5B4B'
          : opts.affordBand === 'over'
          ? '#B42318'
          : '#163300';
      break;
  }

  // Draw rounded pill with restrained shadow
  const x = margin;
  const y = margin;
  const radius = pillH / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(22, 33, 23, 0.16)';
  ctx.shadowBlur = opts.variant === 'selected' || opts.variant === 'previewed' || opts.variant === 'hovered' ? 5 : 3;
  ctx.shadowOffsetY = 1;
  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, radius);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.roundRect(x, y, pillW, pillH, radius);
  ctx.lineWidth = borderWidth;
  ctx.strokeStyle = border;
  ctx.stroke();

  // Left indicator dot / check
  let textStartX = x + padLeft;
  if (showDotLeft) {
    const dcx = x + padLeft + 3;
    const dcy = y + pillH / 2;
    if (opts.variant === 'selected') {
      // Crisp tiny checkmark
      ctx.beginPath();
      ctx.moveTo(dcx - 3, dcy + 0.2);
      ctx.lineTo(dcx - 0.8, dcy + 2.6);
      ctx.lineTo(dcx + 3.4, dcy - 2.4);
      ctx.strokeStyle = '#163300';
      ctx.lineWidth = 1.9;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(dcx, dcy, isHub ? 3 : 2.8, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
    }
    textStartX = x + padLeft + dotSpace;
  }

  // Label text
  ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(opts.text, textStartX, y + pillH / 2 + 0.5);

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/**
 * Ensures an icon exists in the active MapLibre style registry.
 */
export function ensurePillIcon(map: maplibregl.Map, opts: PillIconOptions): string {
  const iconId = makePillIconId(opts);
  if (!map.hasImage(iconId)) {
    const img = buildPillImageData(opts, 2);
    if (img) {
      map.addImage(iconId, img, { pixelRatio: 2 });
    }
  }
  return iconId;
}

export function ensureWorkplaceIcon(map: maplibregl.Map): string {
  if (!map.hasImage(WORKPLACE_ICON_ID)) {
    const img = buildWorkplacePinImageData(2);
    if (img) {
      map.addImage(WORKPLACE_ICON_ID, img, { pixelRatio: 2 });
    }
  }
  return WORKPLACE_ICON_ID;
}

/**
 * Builds the authoritative GeoJSON FeatureCollection for neighbourhood markers.
 */
export function buildAreasGeoJson(opts: {
  areas: ScoredNeighbourhood[];
  workplace: WorkplaceHub | null;
  preferredId: number | null;
  expandedId: number | null;
  shortlistedIds: number[];
  isCompareMode: boolean;
  map?: maplibregl.Map | null;
}): SimpleFeatureCollection<AreaFeatureProps, { type: 'Point'; coordinates: [number, number] }> {
  const { areas, workplace, preferredId, expandedId, shortlistedIds, isCompareMode, map } = opts;

  const features = areas
    .filter((a) => isValidLatLng(a.a[1], a.a[2]))
    .map((area, idx) => {
      const lat = area.a[1];
      const lng = area.a[2];
      const rank = idx + 1;
      const isSelected = preferredId === area.i;
      const isPreviewed = expandedId === area.i;
      const isShortlisted = shortlistedIds.includes(area.i);
      const afford = getAffordabilityBand(area.monthlySurplus, area.rentToIncomeRatio);
      const rentLabel = formatCompactRent(area.x.e.rent);
      const isOverlappingWp =
        Boolean(workplace && isValidLatLng(workplace.lat, workplace.lng)) &&
        haversineMeters(lat, lng, workplace!.lat, workplace!.lng) <= WORKPLACE_OVERLAP_THRESHOLD_METERS;

      const compareIndex = isCompareMode ? idx % COMPARISON_ROUTE_PALETTE.length : -1;
      const borderOverride =
        compareIndex >= 0 ? COMPARISON_ROUTE_PALETTE[compareIndex].color : undefined;

      const variant: PillIconOptions['variant'] = isSelected
        ? 'selected'
        : isPreviewed
        ? 'previewed'
        : isShortlisted
        ? 'shortlisted'
        : 'default';

      const pillOpts: PillIconOptions = {
        text: rentLabel,
        variant,
        affordBand: afford.band,
        isShortlisted,
        borderOverride,
      };
      const iconId = map ? ensurePillIcon(map, pillOpts) : makePillIconId(pillOpts);

      const priority = isSelected ? 1 : isPreviewed ? 2 : isShortlisted ? 3 : 10 + rank;

      return {
        type: 'Feature' as const,
        id: area.i,
        properties: {
          id: area.i,
          name: area.a[0],
          shortName: area.a[0].split('·')[0].trim(),
          rent: area.x.e.rent,
          rentLabel,
          rank,
          affordBand: afford.band,
          isSelected,
          isPreviewed,
          isShortlisted,
          isOverlappingWp,
          compareIndex,
          priority,
          iconId,
          // Keep true geographic coord unchanged; offset ONLY label placement when co-located with office pin
          iconAnchor: (isOverlappingWp ? 'top' : 'center') as 'center' | 'top',
          lng,
          lat,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [lng, lat] as [number, number],
        },
      };
    });

  return { type: 'FeatureCollection', features };
}

/**
 * Builds the authoritative GeoJSON FeatureCollection for business hub markers (Screen 04).
 */
export function buildHubsGeoJson(opts: {
  hubs: BusinessHubItem[];
  selectedHubName: string | null;
  hasCustomWorkplace: boolean;
  map?: maplibregl.Map | null;
}): SimpleFeatureCollection<HubFeatureProps, { type: 'Point'; coordinates: [number, number] }> {
  const { hubs, selectedHubName, hasCustomWorkplace, map } = opts;
  const features = hubs
    .filter((h) => isValidLatLng(h.lat, h.lng))
    .map((hub, idx) => {
      const isSelected = !hasCustomWorkplace && selectedHubName === hub.name;
      const pillOpts: PillIconOptions = {
        text: hub.shortLabel,
        variant: isSelected ? 'hub-selected' : 'hub-default',
      };
      const iconId = map ? ensurePillIcon(map, pillOpts) : makePillIconId(pillOpts);
      return {
        type: 'Feature' as const,
        id: idx + 1,
        properties: {
          id: hub.id,
          numericId: idx + 1,
          name: hub.name,
          shortLabel: hub.shortLabel,
          isSelected,
          iconId,
          lng: hub.lng,
          lat: hub.lat,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [hub.lng, hub.lat] as [number, number],
        },
      };
    });
  return { type: 'FeatureCollection', features };
}

export function buildWorkplaceGeoJson(
  workplace: WorkplaceHub | null
): SimpleFeatureCollection<WorkplaceFeatureProps, { type: 'Point'; coordinates: [number, number] }> {
  if (!workplace || !isValidLatLng(workplace.lat, workplace.lng)) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        id: 'workplace',
        properties: {
          name: workplace.name,
          label: 'Workplace',
          lng: workplace.lng,
          lat: workplace.lat,
        },
        geometry: {
          type: 'Point',
          coordinates: [workplace.lng, workplace.lat],
        },
      },
    ],
  };
}

/**
 * Builds subtle connector segments ONLY when OSRM snaps an endpoint noticeably away
 * from the true workplace or neighbourhood marker coordinate.
 */
export function buildSnapConnectorsGeoJson(
  route: RouteInfo | null,
  workplace: WorkplaceHub | null,
  areaLatLng: [number, number] | null // [lat, lng]
): SimpleFeatureCollection<{ kind: 'from' | 'to'; meters: number }, { type: 'LineString'; coordinates: [number, number][] }> {
  if (!route || route.isFallback || !workplace || !areaLatLng) {
    return { type: 'FeatureCollection', features: [] };
  }
  const coords = route.geometry?.coordinates;
  if (!isValidRouteCoordinates(coords)) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: SimpleFeatureCollection<
    { kind: 'from' | 'to'; meters: number },
    { type: 'LineString'; coordinates: [number, number][] }
  >['features'] = [];

  const startCoord = route.snappedFrom || coords[0];
  const endCoord = route.snappedTo || coords[coords.length - 1];

  const wpToStartMeters = haversineMeters(
    workplace.lat,
    workplace.lng,
    startCoord[1],
    startCoord[0]
  );
  if (wpToStartMeters > SNAP_CONNECTOR_THRESHOLD_METERS) {
    features.push({
      type: 'Feature',
      properties: { kind: 'from', meters: wpToStartMeters },
      geometry: {
        type: 'LineString',
        coordinates: [
          [workplace.lng, workplace.lat],
          [startCoord[0], startCoord[1]],
        ],
      },
    });
  }

  const areaToEndMeters = haversineMeters(
    areaLatLng[0],
    areaLatLng[1],
    endCoord[1],
    endCoord[0]
  );
  if (areaToEndMeters > SNAP_CONNECTOR_THRESHOLD_METERS) {
    features.push({
      type: 'Feature',
      properties: { kind: 'to', meters: areaToEndMeters },
      geometry: {
        type: 'LineString',
        coordinates: [
          [endCoord[0], endCoord[1]],
          [areaLatLng[1], areaLatLng[0]],
        ],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

function ensureSource(map: maplibregl.Map, id: string) {
  if (!map.getSource(id)) {
    map.addSource(id, {
      type: 'geojson',
      data: EMPTY_FEATURE_COLLECTION as any,
    });
  }
}

/**
 * Registers all shared native sources & layers in strict bottom-to-top paint order:
 * 1. Route casings & lines (fallback, snap connectors, comparison, active route)
 * 2. Neighbourhood halos, anchor dots & price badges (symbol collision sorted)
 * 3. Hovered neighbourhood badge overlay (ignores collision so hovered is always readable)
 * 4. Workplace anchor dot & forest-green office pin (highest priority)
 * 5. Optional diagnostic points (empty unless ?mapDebug=1)
 */
export function ensureDiscoveryMapLayers(map: maplibregl.Map) {
  ensureWorkplaceIcon(map);

  // Route sources
  ensureSource(map, MAP_SOURCE_IDS.routeFallback);
  ensureSource(map, MAP_SOURCE_IDS.routeConnectors);
  ensureSource(map, MAP_SOURCE_IDS.compareRoute0);
  ensureSource(map, MAP_SOURCE_IDS.compareRoute1);
  ensureSource(map, MAP_SOURCE_IDS.compareRoute2);
  ensureSource(map, MAP_SOURCE_IDS.routeActive);

  // Marker sources
  ensureSource(map, MAP_SOURCE_IDS.areas);
  ensureSource(map, MAP_SOURCE_IDS.areaHover);
  ensureSource(map, MAP_SOURCE_IDS.workplace);
  ensureSource(map, MAP_SOURCE_IDS.diagPoints);

  // 1a. Fallback straight-line connection (explicitly restrained dashed line)
  if (!map.getLayer(MAP_LAYER_IDS.routeFallbackLine)) {
    map.addLayer({
      id: MAP_LAYER_IDS.routeFallbackLine,
      type: 'line',
      source: MAP_SOURCE_IDS.routeFallback,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.fallbackColor,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2, 13, 2.75, 16, 3.25],
        'line-opacity': WORTHWHILE_ROUTE_STYLE.fallbackOpacity,
        'line-dasharray': [...WORTHWHILE_ROUTE_STYLE.fallbackDashArray],
      },
    });
  }

  // 1b. Snapped endpoint connectors (only visible if OSRM snaps > 25m away from marker)
  if (!map.getLayer(MAP_LAYER_IDS.routeConnectorsLine)) {
    map.addLayer({
      id: MAP_LAYER_IDS.routeConnectorsLine,
      type: 'line',
      source: MAP_SOURCE_IDS.routeConnectors,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.connectorColor,
        'line-width': WORTHWHILE_ROUTE_STYLE.connectorWidth,
        'line-opacity': WORTHWHILE_ROUTE_STYLE.connectorOpacity,
        'line-dasharray': [...WORTHWHILE_ROUTE_STYLE.connectorDashArray],
      },
    });
  }

  // 1c. Comparison route layers (up to 3 corridors)
  const compareSourceIds = [
    MAP_SOURCE_IDS.compareRoute0,
    MAP_SOURCE_IDS.compareRoute1,
    MAP_SOURCE_IDS.compareRoute2,
  ];
  const compareHaloIds = [
    MAP_LAYER_IDS.compareRouteHalo0,
    MAP_LAYER_IDS.compareRouteHalo1,
    MAP_LAYER_IDS.compareRouteHalo2,
  ];
  const compareLineIds = [
    MAP_LAYER_IDS.compareRouteLine0,
    MAP_LAYER_IDS.compareRouteLine1,
    MAP_LAYER_IDS.compareRouteLine2,
  ];
  for (let i = 0; i < COMPARISON_ROUTE_PALETTE.length; i++) {
    const token = COMPARISON_ROUTE_PALETTE[i];
    if (!map.getLayer(compareHaloIds[i])) {
      map.addLayer({
        id: compareHaloIds[i],
        type: 'line',
        source: compareSourceIds[i],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#FFFFFF',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 13, 7, 16, 9],
          'line-opacity': 0.9,
        },
      });
    }
    if (!map.getLayer(compareLineIds[i])) {
      const paint: Record<string, unknown> = {
        'line-color': token.color,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.75, 13, 3.75, 16, 5],
        'line-opacity': 0.94,
      };
      if (token.dashArray) {
        paint['line-dasharray'] = [...token.dashArray];
      }
      map.addLayer({
        id: compareLineIds[i],
        type: 'line',
        source: compareSourceIds[i],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: paint as any,
      });
    }
  }

  // 1d. Active road route (contrasting white casing + forest-green inner line)
  if (!map.getLayer(MAP_LAYER_IDS.routeActiveCasing)) {
    map.addLayer({
      id: MAP_LAYER_IDS.routeActiveCasing,
      type: 'line',
      source: MAP_SOURCE_IDS.routeActive,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.haloColor,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5.5, 13, 7.5, 16, 9.5],
        'line-opacity': WORTHWHILE_ROUTE_STYLE.haloOpacity,
      },
    });
  }
  if (!map.getLayer(MAP_LAYER_IDS.routeActiveLine)) {
    map.addLayer({
      id: MAP_LAYER_IDS.routeActiveLine,
      type: 'line',
      source: MAP_SOURCE_IDS.routeActive,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': WORTHWHILE_ROUTE_STYLE.lineColor,
        'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 13, 4.25, 16, 5.5],
        'line-opacity': WORTHWHILE_ROUTE_STYLE.lineOpacity,
      },
    });
  }

  // 2a. Subtle feature-state hover/selection halo under exact neighbourhood coordinate
  if (!map.getLayer(MAP_LAYER_IDS.areasHalo)) {
    map.addLayer({
      id: MAP_LAYER_IDS.areasHalo,
      type: 'circle',
      source: MAP_SOURCE_IDS.areas,
      paint: {
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          14,
          ['any', ['get', 'isSelected'], ['get', 'isPreviewed']],
          13,
          0,
        ],
        'circle-color': '#9FE870',
        'circle-opacity': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          0.35,
          ['any', ['get', 'isSelected'], ['get', 'isPreviewed']],
          0.3,
          0,
        ],
        'circle-stroke-width': 0,
      },
    });
  }

  // 2b. Exact geographic anchor dot for EVERY neighbourhood (never collides, never hides!)
  if (!map.getLayer(MAP_LAYER_IDS.areasAnchor)) {
    map.addLayer({
      id: MAP_LAYER_IDS.areasAnchor,
      type: 'circle',
      source: MAP_SOURCE_IDS.areas,
      paint: {
        'circle-radius': [
          'case',
          ['any', ['get', 'isSelected'], ['get', 'isPreviewed']],
          5,
          ['boolean', ['feature-state', 'hover'], false],
          5,
          4,
        ],
        'circle-color': [
          'case',
          ['get', 'isSelected'],
          '#9FE870',
          ['get', 'isPreviewed'],
          '#163300',
          ['get', 'isShortlisted'],
          '#163300',
          ['==', ['get', 'affordBand'], 'over'],
          '#B42318',
          '#FFFFFF',
        ],
        'circle-stroke-color': '#163300',
        'circle-stroke-width': 1.75,
      },
    });
  }

  // 2c. Neighbourhood price pill symbol layer (native collision priority, sorted by importance)
  if (!map.getLayer(MAP_LAYER_IDS.areasSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.areasSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.areas,
      layout: {
        'icon-image': ['get', 'iconId'],
        'icon-anchor': ['get', 'iconAnchor'],
        'icon-offset': [
          'case',
          ['get', 'isOverlappingWp'],
          ['literal', [0, 6]],
          ['literal', [0, 0]],
        ],
        'icon-allow-overlap': false,
        'icon-ignore-placement': false,
        'symbol-sort-key': ['get', 'priority'],
      },
    });
  }

  // 3. Dedicated 1-feature hovered neighbourhood overlay (always legible, zero source churn on ww-areas)
  if (!map.getLayer(MAP_LAYER_IDS.areaHoverSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.areaHoverSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.areaHover,
      layout: {
        'icon-image': ['get', 'iconId'],
        'icon-anchor': ['get', 'iconAnchor'],
        'icon-offset': [
          'case',
          ['get', 'isOverlappingWp'],
          ['literal', [0, 6]],
          ['literal', [0, 0]],
        ],
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }

  // 4a. Workplace exact geographic anchor dot
  if (!map.getLayer(MAP_LAYER_IDS.workplaceAnchor)) {
    map.addLayer({
      id: MAP_LAYER_IDS.workplaceAnchor,
      type: 'circle',
      source: MAP_SOURCE_IDS.workplace,
      paint: {
        'circle-radius': 4.5,
        'circle-color': '#163300',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 2,
      },
    });
  }

  // 4b. Workplace forest-green office pin + compact "Workplace" label (highest visual priority)
  if (!map.getLayer(MAP_LAYER_IDS.workplaceSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.workplaceSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.workplace,
      layout: {
        'icon-image': WORKPLACE_ICON_ID,
        'icon-anchor': 'bottom',
        'icon-offset': [0, -2],
        'icon-allow-overlap': true,
        'icon-ignore-placement': false,
        'symbol-sort-key': 0,
      },
    });
  }

  // 5. Diagnostic points layer (rendered above everything when populated via ?mapDebug=1)
  if (!map.getLayer(MAP_LAYER_IDS.diagPointsCircle)) {
    map.addLayer({
      id: MAP_LAYER_IDS.diagPointsCircle,
      type: 'circle',
      source: MAP_SOURCE_IDS.diagPoints,
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': ['get', 'stroke'],
        'circle-stroke-width': 2,
      },
    });
  }
}

/**
 * Registers native sources & layers for Workplace Selection (Screen 04).
 */
export function ensureWorkplaceMapLayers(map: maplibregl.Map) {
  ensureWorkplaceIcon(map);
  ensureSource(map, MAP_SOURCE_IDS.hubs);
  ensureSource(map, MAP_SOURCE_IDS.hubHover);
  ensureSource(map, MAP_SOURCE_IDS.workplace);
  ensureSource(map, MAP_SOURCE_IDS.diagPoints);

  if (!map.getLayer(MAP_LAYER_IDS.hubsHalo)) {
    map.addLayer({
      id: MAP_LAYER_IDS.hubsHalo,
      type: 'circle',
      source: MAP_SOURCE_IDS.hubs,
      paint: {
        'circle-radius': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          15,
          ['get', 'isSelected'],
          14,
          0,
        ],
        'circle-color': '#9FE870',
        'circle-opacity': [
          'case',
          ['boolean', ['feature-state', 'hover'], false],
          0.36,
          ['get', 'isSelected'],
          0.32,
          0,
        ],
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.hubsAnchor)) {
    map.addLayer({
      id: MAP_LAYER_IDS.hubsAnchor,
      type: 'circle',
      source: MAP_SOURCE_IDS.hubs,
      paint: {
        'circle-radius': 4,
        'circle-color': ['case', ['get', 'isSelected'], '#9FE870', '#FFFFFF'],
        'circle-stroke-color': '#163300',
        'circle-stroke-width': 1.75,
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.hubsSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.hubsSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.hubs,
      layout: {
        'icon-image': ['get', 'iconId'],
        'icon-anchor': 'center',
        'icon-allow-overlap': true,
        'symbol-sort-key': ['case', ['get', 'isSelected'], 1, 10],
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.hubHoverSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.hubHoverSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.hubHover,
      layout: {
        'icon-image': ['get', 'iconId'],
        'icon-anchor': 'center',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.workplaceAnchor)) {
    map.addLayer({
      id: MAP_LAYER_IDS.workplaceAnchor,
      type: 'circle',
      source: MAP_SOURCE_IDS.workplace,
      paint: {
        'circle-radius': 4.5,
        'circle-color': '#163300',
        'circle-stroke-color': '#FFFFFF',
        'circle-stroke-width': 2,
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.workplaceSymbol)) {
    map.addLayer({
      id: MAP_LAYER_IDS.workplaceSymbol,
      type: 'symbol',
      source: MAP_SOURCE_IDS.workplace,
      layout: {
        'icon-image': WORKPLACE_ICON_ID,
        'icon-anchor': 'bottom',
        'icon-offset': [0, -2],
        'icon-allow-overlap': true,
      },
    });
  }

  if (!map.getLayer(MAP_LAYER_IDS.diagPointsCircle)) {
    map.addLayer({
      id: MAP_LAYER_IDS.diagPointsCircle,
      type: 'circle',
      source: MAP_SOURCE_IDS.diagPoints,
      paint: {
        'circle-radius': ['get', 'radius'],
        'circle-color': ['get', 'color'],
        'circle-stroke-color': ['get', 'stroke'],
        'circle-stroke-width': 2,
      },
    });
  }
}

export function setGeoJsonSourceData(
  map: maplibregl.Map,
  sourceId: string,
  data: SimpleFeatureCollection<any, any>
) {
  const source = map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined;
  if (source) {
    source.setData(data as any);
  }
}
