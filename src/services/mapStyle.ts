import type * as maplibregl from 'maplibre-gl';

/**
 * Shared MapLibre GL JS basemap configuration for Worthwhile.
 *
 * Provider notes & terms:
 * - Primary vector tiles: OpenFreeMap Bright (`https://tiles.openfreemap.org/styles/bright`)
 *   — community-hosted free vector tiles, no API key required, no guaranteed commercial SLA.
 * - Fallback raster tiles: OpenStreetMap tile servers (`tile.openstreetmap.org`)
 *   — intended solely as a low-volume resilience fallback when OpenFreeMap cannot be reached;
 *   high-traffic production deployments should switch to a dedicated tile provider.
 */
export const WORTHWHILE_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

export const WORTHWHILE_MAP_ATTRIBUTION =
  '© OpenStreetMap contributors · © OpenMapTiles · © OpenFreeMap';

/**
 * Primary route overlay tokens (brand palette reserved for interactive overlays,
 * selected markers, and active commute routes).
 */
export const WORTHWHILE_ROUTE_STYLE = {
  haloColor: '#FFFFFF',
  haloWidth: 7,
  haloOpacity: 0.94,
  lineColor: '#163300',
  lineWidth: 4,
  lineOpacity: 0.96,
  fallbackColor: '#626B60',
  fallbackWidth: 2.5,
  fallbackOpacity: 0.85,
  fallbackDashArray: [2.2, 2.2] as [number, number],
  connectorColor: '#163300',
  connectorWidth: 2,
  connectorOpacity: 0.55,
  connectorDashArray: [1.2, 1.4] as [number, number],
} as const;

/**
 * Distinguishable, restrained palette for side-by-side comparison of 2–3 shortlisted
 * neighbourhoods (pairs colour with distinct dash/width patterns for accessibility).
 */
export interface ComparisonRouteToken {
  color: string;
  labelBg: string;
  labelText: string;
  dashArray?: [number, number];
  patternLabel: string;
}

export const COMPARISON_ROUTE_PALETTE: ComparisonRouteToken[] = [
  {
    color: '#163300', // Worthwhile forest green (solid)
    labelBg: '#163300',
    labelText: '#FFFFFF',
    patternLabel: 'Solid',
  },
  {
    color: '#0F6B5C', // Deep teal (long dash)
    labelBg: '#0F6B5C',
    labelText: '#FFFFFF',
    dashArray: [3.2, 1.4],
    patternLabel: 'Dashed',
  },
  {
    color: '#B45309', // Warm amber-ochre (short dash)
    labelBg: '#B45309',
    labelText: '#FFFFFF',
    dashArray: [1.4, 1.4],
    patternLabel: 'Dotted',
  },
];

/**
 * Natural un-desaturated raster fallback style if vector tiles cannot be reached.
 */
export const WORTHWHILE_RASTER_FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    'osm-natural': {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'background',
      type: 'background',
      paint: {
        'background-color': '#F6F5F0',
      },
    },
    {
      id: 'osm-natural-layer',
      type: 'raster',
      source: 'osm-natural',
      minzoom: 0,
      maxzoom: 19,
      paint: {
        'raster-saturation': -0.06,
        'raster-contrast': -0.02,
        'raster-brightness-min': 0.03,
        'raster-brightness-max': 1,
        'raster-opacity': 1,
      },
    },
  ],
};

function safeSetPaint(
  map: maplibregl.Map,
  layerId: string,
  property: string,
  value: unknown
) {
  try {
    if (map.getLayer(layerId)) {
      map.setPaintProperty(layerId, property as any, value as any);
    }
  } catch {
    // Ignore optional layer styling differences gracefully across style updates
  }
}

function safeSetLayerZoomRange(
  map: maplibregl.Map,
  layerId: string,
  minzoom: number,
  maxzoom: number
) {
  try {
    if (map.getLayer(layerId)) {
      map.setLayerZoomRange(layerId, minzoom, maxzoom);
    }
  } catch {
    // Ignore optional layer zoom differences gracefully
  }
}

/**
 * Gently tunes OpenFreeMap Bright layers toward a warm, natural, full-colour palette
 * preserving crisp road hierarchy, parks, water bodies, buildings, and strong street /
 * neighbourhood label readability using the actual OpenFreeMap Bright layer IDs.
 */
export function applyWorthwhileMapTheme(map: maplibregl.Map) {
  // Warm off-white urban land
  safeSetPaint(map, 'background', 'background-color', '#F6F5F0');

  // Natural soft green parks, forests, and vegetation
  safeSetPaint(map, 'park', 'fill-color', '#CDE5B4');
  safeSetPaint(map, 'park', 'fill-opacity', 0.85);
  safeSetPaint(map, 'landcover-wood', 'fill-color', '#C4DFAA');
  safeSetPaint(map, 'landcover-wood', 'fill-opacity', 0.74);
  safeSetPaint(map, 'landcover-grass', 'fill-color', '#D6EBC0');
  safeSetPaint(map, 'landcover-grass', 'fill-opacity', 0.8);
  safeSetPaint(map, 'landcover-grass-park', 'fill-color', '#CFE6B8');
  safeSetPaint(map, 'landcover-grass-park', 'fill-opacity', 0.85);

  // Light sky blue lakes, rivers, oceans, and streams
  safeSetPaint(map, 'water', 'fill-color', '#B0D7EE');
  safeSetPaint(map, 'water-intermittent', 'fill-color', '#CBE3F2');
  safeSetPaint(map, 'waterway-river', 'line-color', '#93C5E2');
  safeSetPaint(map, 'waterway-stream-canal', 'line-color', '#A5CEE7');
  safeSetPaint(map, 'waterway-other', 'line-color', '#A5CEE7');
  safeSetPaint(map, 'waterway_line_label', 'text-color', '#34688E');
  safeSetPaint(map, 'water_name_point_label', 'text-color', '#2E5E82');
  safeSetPaint(map, 'water_name_line_label', 'text-color', '#2E5E82');

  // Subtle muted grey buildings for urban orientation
  safeSetPaint(map, 'building', 'fill-color', '#E5E5DF');
  safeSetPaint(map, 'building-top', 'fill-color', '#E8E8E2');

  // Clear road hierarchy: warm highways, crisp white arterial & local streets
  safeSetPaint(map, 'highway-motorway', 'line-color', '#F8DB84');
  safeSetPaint(map, 'highway-motorway-casing', 'line-color', '#D7B95D');
  safeSetPaint(map, 'highway-motorway-link', 'line-color', '#FAE4A0');
  safeSetPaint(map, 'highway-motorway-link-casing', 'line-color', '#DCC26E');
  safeSetPaint(map, 'bridge-motorway', 'line-color', '#F8DB84');
  safeSetPaint(map, 'bridge-motorway-casing', 'line-color', '#D7B95D');
  safeSetPaint(map, 'tunnel-motorway', 'line-color', '#FCEBB3');

  safeSetPaint(map, 'highway-trunk', 'line-color', '#FBE9AC');
  safeSetPaint(map, 'highway-trunk-casing', 'line-color', '#D8C78D');
  safeSetPaint(map, 'highway-primary', 'line-color', '#FDF1C2');
  safeSetPaint(map, 'highway-primary-casing', 'line-color', '#D6CEB4');
  safeSetPaint(map, 'bridge-trunk-primary', 'line-color', '#FBE9AC');
  safeSetPaint(map, 'bridge-trunk-primary-casing', 'line-color', '#D8C78D');

  safeSetPaint(map, 'highway-secondary-tertiary', 'line-color', '#FFFFFF');
  safeSetPaint(map, 'highway-secondary-tertiary-casing', 'line-color', '#D7D8D1');
  safeSetPaint(map, 'highway-minor', 'line-color', '#FFFFFF');
  safeSetPaint(map, 'highway-minor-casing', 'line-color', '#DEDFD8');

  // Clear, subtle administrative boundaries
  safeSetPaint(map, 'boundary_2', 'line-color', '#8E978E');
  safeSetPaint(map, 'boundary_3', 'line-color', '#ABB2AA');

  // Strong, legible OpenFreeMap Bright place & neighbourhood labels
  safeSetPaint(map, 'label_city_capital', 'text-color', '#1A261B');
  safeSetPaint(map, 'label_city_capital', 'text-halo-color', 'rgba(255,255,255,0.92)');
  safeSetPaint(map, 'label_city_capital', 'text-halo-width', 1.6);

  safeSetPaint(map, 'label_city', 'text-color', '#1E2B1F');
  safeSetPaint(map, 'label_city', 'text-halo-color', 'rgba(255,255,255,0.92)');
  safeSetPaint(map, 'label_city', 'text-halo-width', 1.6);

  safeSetPaint(map, 'label_town', 'text-color', '#2A392B');
  safeSetPaint(map, 'label_town', 'text-halo-color', 'rgba(255,255,255,0.92)');
  safeSetPaint(map, 'label_town', 'text-halo-width', 1.4);

  safeSetPaint(map, 'label_village', 'text-color', '#3A4A3B');
  safeSetPaint(map, 'label_village', 'text-halo-color', 'rgba(255,255,255,0.92)');
  safeSetPaint(map, 'label_village', 'text-halo-width', 1.4);

  safeSetPaint(map, 'label_other', 'text-color', '#3D4C3E');
  safeSetPaint(map, 'label_other', 'text-halo-color', 'rgba(255,255,255,0.94)');
  safeSetPaint(map, 'label_other', 'text-halo-width', 1.5);
  safeSetLayerZoomRange(map, 'label_other', 10.5, 24);

  // Readable major & minor street names slightly earlier for neighbourhood context
  safeSetPaint(map, 'highway-name-major', 'text-color', '#384639');
  safeSetPaint(map, 'highway-name-major', 'text-halo-color', 'rgba(255,255,255,0.94)');
  safeSetPaint(map, 'highway-name-major', 'text-halo-width', 1.4);
  safeSetLayerZoomRange(map, 'highway-name-major', 11.5, 24);

  safeSetPaint(map, 'highway-name-minor', 'text-color', '#4E5D4F');
  safeSetPaint(map, 'highway-name-minor', 'text-halo-color', 'rgba(255,255,255,0.92)');
  safeSetPaint(map, 'highway-name-minor', 'text-halo-width', 1.3);
  safeSetLayerZoomRange(map, 'highway-name-minor', 13.8, 24);
}
