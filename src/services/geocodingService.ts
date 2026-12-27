import { CityKey } from '../types';
import { CITIES } from '../data/relocationData';

export interface GeocodedPlace {
  id: string;
  name: string;
  secondaryAddress: string;
  lat: number;
  lng: number;
  source: 'nominatim' | 'hub' | 'manual';
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
  address?: {
    amenity?: string;
    building?: string;
    office?: string;
    commercial?: string;
    road?: string;
    neighbourhood?: string;
    suburb?: string;
    quarter?: string;
    city_district?: string;
    city?: string;
    town?: string;
    county?: string;
    state_district?: string;
    state?: string;
    postcode?: string;
  };
}

function buildCityViewbox(cityKey: CityKey): string {
  const city = CITIES[cityKey] || CITIES.blr;
  const [lat, lng] = city.center;
  const deltaLat = 0.45;
  const deltaLng = 0.45;
  // left, top, right, bottom
  return `${(lng - deltaLng).toFixed(4)},${(lat + deltaLat).toFixed(4)},${(lng + deltaLng).toFixed(4)},${(lat - deltaLat).toFixed(4)}`;
}

function formatPrimaryName(item: NominatimItem): string {
  if (item.name && item.name.trim()) {
    return item.name.trim();
  }
  const a = item.address;
  const candidate =
    a?.office || a?.building || a?.commercial || a?.amenity || a?.neighbourhood || a?.suburb;
  if (candidate) return candidate;
  return item.display_name.split(',')[0].trim();
}

function formatSecondaryAddress(item: NominatimItem, primaryName: string): string {
  const parts: string[] = [];
  const a = item.address;
  if (a) {
    [a.road, a.neighbourhood, a.suburb, a.city_district, a.city || a.town || a.state_district, a.state]
      .filter(Boolean)
      .forEach((p) => {
        const clean = String(p).trim();
        if (clean && clean.toLowerCase() !== primaryName.toLowerCase() && !parts.includes(clean)) {
          parts.push(clean);
        }
      });
  }
  if (parts.length > 0) {
    return parts.slice(0, 4).join(', ');
  }
  const rawParts = item.display_name.split(',').map((s) => s.trim()).filter(Boolean);
  return rawParts.slice(1, 5).join(', ');
}

/**
 * Search real offices, addresses, and business parks using OpenStreetMap Nominatim.
 * Free, zero-API-key geocoding aligned with the app's OpenStreetMap basemap and OSRM routing.
 */
export async function searchWorkplaces(
  query: string,
  cityKey: CityKey,
  signal?: AbortSignal
): Promise<GeocodedPlace[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const city = CITIES[cityKey] || CITIES.blr;
  const cityHint = cityKey === 'bom' ? 'Mumbai' : city.name;
  const viewbox = buildCityViewbox(cityKey);

  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    limit: '6',
    countrycodes: 'in',
    viewbox,
    bounded: '0',
    q: `${trimmed}, ${cityHint}`,
  });

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7000);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });

    if (!res.ok) {
      throw new Error(`Search service responded with status ${res.status}`);
    }

    const items: NominatimItem[] = await res.json();
    if (!Array.isArray(items)) return [];

    return items
      .filter((item) => item.lat && item.lon)
      .map((item) => {
        const primary = formatPrimaryName(item);
        return {
          id: `nom_${item.place_id}`,
          name: primary,
          secondaryAddress: formatSecondaryAddress(item, primary) || cityHint,
          lat: parseFloat(item.lat),
          lng: parseFloat(item.lon),
          source: 'nominatim' as const,
        };
      });
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Reverse-geocode coordinates placed manually on the map using OpenStreetMap Nominatim.
 * Returns null gracefully when unavailable so callers can fall back to exact coordinates.
 */
export async function reverseGeocodeLocation(
  lat: number,
  lng: number,
  signal?: AbortSignal
): Promise<{ name: string; secondaryAddress: string } | null> {
  const params = new URLSearchParams({
    format: 'json',
    addressdetails: '1',
    zoom: '17',
    lat: lat.toFixed(6),
    lon: lng.toFixed(6),
  });

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5500);
  const onExternalAbort = () => controller.abort();
  signal?.addEventListener('abort', onExternalAbort);

  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;

    const item: NominatimItem = await res.json();
    if (!item || !item.display_name) return null;

    const primary = formatPrimaryName(item);
    const secondary = formatSecondaryAddress(item, primary);
    return {
      name: primary,
      secondaryAddress: secondary || `${lat.toFixed(4)}° N, ${lng.toFixed(4)}° E`,
    };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
