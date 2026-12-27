import { CityKey } from '../types';
import { CITIES } from './relocationData';

export interface BusinessHubItem {
  id: string;
  name: string;
  shortLabel: string;
  description: string;
  lat: number;
  lng: number;
}

/**
 * Secondary location descriptions paired to the existing verified hub names and coordinates in CITIES (relocationData.ts).
 */
const HUB_DESCRIPTIONS: Record<string, string> = {
  // Bengaluru
  'Outer Ring Road · Bellandur': 'Ecospace, Embassy TechVillage',
  'Whitefield · ITPL': 'ITPB, Bagmane Constellation',
  'Electronic City': 'Phase 1 & Phase 2 Tech Campuses',
  'Manyata Tech Park': 'Nagavara, North Bengaluru',
  'MG Road / CBD': 'UB City, Ashok Nagar',
  'Bagmane Tech Park': 'CV Raman Nagar, Indiranagar East',

  // Delhi NCR
  'Cyber City · Gurugram': 'DLF CyberHub, Rapid Metro corridor',
  'Golf Course Road · Gurugram': 'One Horizon Center, Sector 42–54',
  'Udyog Vihar · Gurugram': 'Phase 1–5 corporate & IT campuses',
  'Noida Sector 62': 'Institutional Area, Electronic City',
  'Noida Sector 18': 'Central business & metro interchange',
  'Connaught Place · Delhi': 'Central Delhi corporate district',
  'Aerocity · Delhi': 'IGI hospitality & business district',

  // Mumbai MMR
  'Bandra-Kurla Complex (BKC)': 'Financial & corporate headquarters',
  'Lower Parel / Worli': 'Peninsula, One World Center',
  'Andheri East · SEEPZ': 'MIDC, Chakala & Metro Line 1',
  'Powai Tech Corridor': 'Hiranandani Business Park',
  'Mindspace · Malad': 'Western suburbs IT & corporate hub',
  'Thane Corporate Hub': 'Wagle Estate, Ghodbunder corridor',

  // Pune
  'Hinjewadi Phase 1 / Quadron': 'Rajiv Gandhi Infotech Park',
  'Kharadi · EON IT Park': 'World Trade Center, East Pune',
  'Magarpatta City': 'Hadapsar integrated IT township',
  'Baner · Balewadi High Street': 'West Pune startup & office belt',
  'Viman Nagar · Business Bay': 'Airport corridor, Yerawada',

  // Hyderabad
  'HITEC City · Cyber Towers': 'Madhapur, Raheja Mindspace',
  'Gachibowli · Wipro Circle': 'West IT & corporate corridor',
  'Financial District · Nanakramguda': 'WaveRock, global capability centers',
  'Madhapur IT Corridor': 'Durgam Cheruvu & Hitech Metro',
  'Kondapur Tech Hub': 'Botanical Garden & Kothaguda belt',

  // Chennai
  'OMR · Tidel Park': 'Taramani, Thiruvanmiyur corridor',
  'Sholinganallur Junction': 'ELCOT SEZ & central OMR',
  'Guindy Industrial Estate': 'Olympia Tech Park, Metro hub',
  'Siruseri SIPCOT Tech Park': 'South OMR enterprise IT campuses',
  'Ambattur Industrial Estate': 'West Chennai industrial & IT zone',
};

const HUB_SHORT_LABELS: Record<string, string> = {
  'MG Road / CBD': 'MG Road / CBD',
  'Bandra-Kurla Complex (BKC)': 'BKC',
  'Hinjewadi Phase 1 / Quadron': 'Hinjewadi Ph 1',
  'Financial District · Nanakramguda': 'Financial District',
  'Baner · Balewadi High Street': 'Baner · Balewadi',
  'Siruseri SIPCOT Tech Park': 'Siruseri SIPCOT',
  'Ambattur Industrial Estate': 'Ambattur Estate',
  'Guindy Industrial Estate': 'Guindy Estate',
};

export function getCityBusinessHubs(cityKey: CityKey): BusinessHubItem[] {
  const city = CITIES[cityKey] || CITIES.blr;
  return city.hubs.map((hub, idx) => {
    const name = hub[0];
    return {
      id: `${cityKey}_hub_${idx}`,
      name,
      shortLabel: HUB_SHORT_LABELS[name] || name,
      description: HUB_DESCRIPTIONS[name] || `${city.name} business hub`,
      lat: hub[1],
      lng: hub[2],
    };
  });
}

export function getDisplayCityName(cityKey: CityKey): string {
  if (cityKey === 'bom') return 'Mumbai';
  return (CITIES[cityKey] || CITIES.blr).name;
}
