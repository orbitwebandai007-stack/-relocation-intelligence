import { CityKey } from '../types';

export interface OriginCityOption {
  id: string;
  name: string;
  state: string;
  tier: 'Tier-1' | 'Tier-2' | 'Tier-3';
  baselineNote?: string;
  /** Matches a destination key in CITIES when the user originates from one of the 6 supported hubs */
  destinationKey?: CityKey;
  aliases?: string[];
}

export interface DestinationOption {
  key: CityKey;
  label: string;
  state: string;
}

/**
 * The six supported destination relocation hubs, mapped to the exact keys in CITIES (relocationData.ts).
 */
export const DESTINATION_OPTIONS: DestinationOption[] = [
  { key: 'blr', label: 'Bengaluru', state: 'Karnataka' },
  { key: 'ncr', label: 'Delhi NCR', state: 'Delhi / Haryana / UP' },
  { key: 'bom', label: 'Mumbai', state: 'Maharashtra' },
  { key: 'hyd', label: 'Hyderabad', state: 'Telangana' },
  { key: 'pun', label: 'Pune', state: 'Maharashtra' },
  { key: 'che', label: 'Chennai', state: 'Tamil Nadu' },
];

/**
 * Searchable catalog of Indian origin cities with state and tier context for Step 01 autocomplete.
 */
export const INDIAN_CITIES: OriginCityOption[] = [
  { id: 'lucknow', name: 'Lucknow', state: 'Uttar Pradesh', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'ludhiana', name: 'Ludhiana', state: 'Punjab', tier: 'Tier-2' },
  { id: 'jaipur', name: 'Jaipur', state: 'Rajasthan', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'bengaluru', name: 'Bengaluru', state: 'Karnataka', tier: 'Tier-1', baselineNote: 'Metro baseline', destinationKey: 'blr', aliases: ['bangalore', 'blr'] },
  { id: 'delhi-ncr', name: 'Delhi NCR', state: 'Delhi / Haryana / UP', tier: 'Tier-1', baselineNote: 'Metro baseline', destinationKey: 'ncr', aliases: ['delhi', 'new delhi', 'ncr'] },
  { id: 'gurugram', name: 'Gurugram', state: 'Haryana', tier: 'Tier-1', baselineNote: 'NCR metro', destinationKey: 'ncr', aliases: ['gurgaon'] },
  { id: 'noida', name: 'Noida', state: 'Uttar Pradesh', tier: 'Tier-1', baselineNote: 'NCR metro', destinationKey: 'ncr', aliases: ['greater noida'] },
  { id: 'mumbai', name: 'Mumbai', state: 'Maharashtra', tier: 'Tier-1', baselineNote: 'High rent baseline', destinationKey: 'bom', aliases: ['bombay', 'mumbai mmr', 'bom'] },
  { id: 'thane', name: 'Thane', state: 'Maharashtra', tier: 'Tier-1', baselineNote: 'MMR metro', destinationKey: 'bom' },
  { id: 'navi-mumbai', name: 'Navi Mumbai', state: 'Maharashtra', tier: 'Tier-1', baselineNote: 'MMR metro', destinationKey: 'bom' },
  { id: 'hyderabad', name: 'Hyderabad', state: 'Telangana', tier: 'Tier-1', baselineNote: 'Moderate metro', destinationKey: 'hyd', aliases: ['hyd'] },
  { id: 'pune', name: 'Pune', state: 'Maharashtra', tier: 'Tier-1', baselineNote: 'Moderate metro', destinationKey: 'pun', aliases: ['pun'] },
  { id: 'chennai', name: 'Chennai', state: 'Tamil Nadu', tier: 'Tier-1', baselineNote: 'Moderate metro', destinationKey: 'che', aliases: ['madras', 'che'] },
  { id: 'kolkata', name: 'Kolkata', state: 'West Bengal', tier: 'Tier-1', baselineNote: 'Lower metro rent', aliases: ['calcutta'] },
  { id: 'ahmedabad', name: 'Ahmedabad', state: 'Gujarat', tier: 'Tier-1', baselineNote: 'Lower rent baseline' },
  { id: 'indore', name: 'Indore', state: 'Madhya Pradesh', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'chandigarh', name: 'Chandigarh', state: 'Chandigarh', tier: 'Tier-2', aliases: ['mohali', 'panchkula'] },
  { id: 'kochi', name: 'Kochi', state: 'Kerala', tier: 'Tier-2', aliases: ['cochin', 'ernakulam'] },
  { id: 'coimbatore', name: 'Coimbatore', state: 'Tamil Nadu', tier: 'Tier-2' },
  { id: 'nagpur', name: 'Nagpur', state: 'Maharashtra', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'bhopal', name: 'Bhopal', state: 'Madhya Pradesh', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'surat', name: 'Surat', state: 'Gujarat', tier: 'Tier-2' },
  { id: 'patna', name: 'Patna', state: 'Bihar', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'bhubaneswar', name: 'Bhubaneswar', state: 'Odisha', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'visakhapatnam', name: 'Visakhapatnam', state: 'Andhra Pradesh', tier: 'Tier-2', aliases: ['vizag'] },
  { id: 'vadodara', name: 'Vadodara', state: 'Gujarat', tier: 'Tier-2', aliases: ['baroda'] },
  { id: 'mysuru', name: 'Mysuru', state: 'Karnataka', tier: 'Tier-2', aliases: ['mysore'] },
  { id: 'thiruvananthapuram', name: 'Thiruvananthapuram', state: 'Kerala', tier: 'Tier-2', aliases: ['trivandrum'] },
  { id: 'guwahati', name: 'Guwahati', state: 'Assam', tier: 'Tier-2' },
  { id: 'dehradun', name: 'Dehradun', state: 'Uttarakhand', tier: 'Tier-2' },
  { id: 'kanpur', name: 'Kanpur', state: 'Uttar Pradesh', tier: 'Tier-2', baselineNote: 'Lower rent baseline' },
  { id: 'agra', name: 'Agra', state: 'Uttar Pradesh', tier: 'Tier-2' },
  { id: 'varanasi', name: 'Varanasi', state: 'Uttar Pradesh', tier: 'Tier-2', aliases: ['banaras'] },
  { id: 'nashik', name: 'Nashik', state: 'Maharashtra', tier: 'Tier-2' },
  { id: 'rajkot', name: 'Rajkot', state: 'Gujarat', tier: 'Tier-2' },
  { id: 'madurai', name: 'Madurai', state: 'Tamil Nadu', tier: 'Tier-2' },
  { id: 'mangaluru', name: 'Mangaluru', state: 'Karnataka', tier: 'Tier-2', aliases: ['mangalore'] },
  { id: 'ranchi', name: 'Ranchi', state: 'Jharkhand', tier: 'Tier-2' },
  { id: 'raipur', name: 'Raipur', state: 'Chhattisgarh', tier: 'Tier-2' },
  { id: 'jodhpur', name: 'Jodhpur', state: 'Rajasthan', tier: 'Tier-2' },
  { id: 'udaipur', name: 'Udaipur', state: 'Rajasthan', tier: 'Tier-2' },
  { id: 'amritsar', name: 'Amritsar', state: 'Punjab', tier: 'Tier-2' },
  { id: 'ghaziabad', name: 'Ghaziabad', state: 'Uttar Pradesh', tier: 'Tier-2', destinationKey: 'ncr' },
  { id: 'faridabad', name: 'Faridabad', state: 'Haryana', tier: 'Tier-2', destinationKey: 'ncr' },
  { id: 'prayagraj', name: 'Prayagraj', state: 'Uttar Pradesh', tier: 'Tier-2', aliases: ['allahabad'] },
  { id: 'jamshedpur', name: 'Jamshedpur', state: 'Jharkhand', tier: 'Tier-2' },
  { id: 'vijayawada', name: 'Vijayawada', state: 'Andhra Pradesh', tier: 'Tier-2' },
  { id: 'tiruchirappalli', name: 'Tiruchirappalli', state: 'Tamil Nadu', tier: 'Tier-2', aliases: ['trichy'] },
  { id: 'jabalpur', name: 'Jabalpur', state: 'Madhya Pradesh', tier: 'Tier-3' },
  { id: 'gwalior', name: 'Gwalior', state: 'Madhya Pradesh', tier: 'Tier-3' },
  { id: 'meerut', name: 'Meerut', state: 'Uttar Pradesh', tier: 'Tier-3' },
  { id: 'kota', name: 'Kota', state: 'Rajasthan', tier: 'Tier-3' },
  { id: 'shimla', name: 'Shimla', state: 'Himachal Pradesh', tier: 'Tier-3' },
];

/**
 * Ranks Indian cities matching a search query: prefix matches on city name come first,
 * followed by alias prefix matches, city substring matches, and state matches.
 */
export function searchIndianCities(query: string, limit = 8): OriginCityOption[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return INDIAN_CITIES.slice(0, limit);
  }

  const scored = INDIAN_CITIES.map((city) => {
    const nameLower = city.name.toLowerCase();
    const stateLower = city.state.toLowerCase();
    const aliases = city.aliases || [];

    let rank = 99;
    if (nameLower === q) rank = 0;
    else if (nameLower.startsWith(q)) rank = 1;
    else if (aliases.some((a) => a.startsWith(q))) rank = 2;
    else if (nameLower.includes(q)) rank = 3;
    else if (aliases.some((a) => a.includes(q))) rank = 4;
    else if (stateLower.startsWith(q)) rank = 5;
    else if (stateLower.includes(q)) rank = 6;

    return { city, rank };
  })
    .filter((entry) => entry.rank < 99)
    .sort((a, b) => a.rank - b.rank || a.city.name.localeCompare(b.city.name));

  return scored.slice(0, limit).map((entry) => entry.city);
}

export function findOriginCityByName(name: string): OriginCityOption | null {
  const q = name.trim().toLowerCase();
  if (!q) return null;
  return (
    INDIAN_CITIES.find(
      (c) => c.name.toLowerCase() === q || (c.aliases || []).some((a) => a === q)
    ) || null
  );
}

export function getDestinationLabel(key: CityKey | ''): string {
  if (!key) return '';
  return DESTINATION_OPTIONS.find((opt) => opt.key === key)?.label || '';
}
