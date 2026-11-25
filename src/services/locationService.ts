import { TransactionLocation } from '../types';

declare global {
  interface Window {
    google?: any;
  }
}

let cachedCoords: { lat: number; lng: number; timestamp: number } | null = null;
const CACHE_TTL_MS = 60 * 1000; // 1 minute cache for rapid expense logs in the same spot

/**
 * Silently retrieves current device GPS coordinates.
 * Fails gracefully (returns null) on denial, timeout, or lack of hardware.
 */
export async function getSilentCurrentLocation(timeoutMs = 6000): Promise<{ lat: number; lng: number } | null> {
  if (typeof window === 'undefined' || !navigator.geolocation) {
    return null;
  }

  // Use recently cached coordinates if within TTL
  if (cachedCoords && Date.now() - cachedCoords.timestamp < CACHE_TTL_MS) {
    return { lat: cachedCoords.lat, lng: cachedCoords.lng };
  }

  return new Promise((resolve) => {
    let resolved = false;

    const timer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        // Fall back to stale cached coordinates if available
        if (cachedCoords) {
          resolve({ lat: cachedCoords.lat, lng: cachedCoords.lng });
        } else {
          resolve(null);
        }
      }
    }, timeoutMs);

    try {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            const coords = {
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              timestamp: Date.now(),
            };
            cachedCoords = coords;
            resolve({ lat: coords.lat, lng: coords.lng });
          }
        },
        () => {
          if (!resolved) {
            resolved = true;
            clearTimeout(timer);
            resolve(cachedCoords ? { lat: cachedCoords.lat, lng: cachedCoords.lng } : null);
          }
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 30000,
        }
      );
    } catch {
      if (!resolved) {
        resolved = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

/**
 * Searches for nearby venues and merchants using Google Maps Places API (New).
 * Always safely accesses fields and catches quota or network failures.
 */
export async function searchNearbyPlaces(
  lat: number,
  lng: number,
  radiusMeters = 200
): Promise<TransactionLocation[]> {
  if (typeof window === 'undefined') return [];

  try {
    if (!window.google?.maps?.importLibrary) {
      // SDK not loaded yet
      return [];
    }

    const { Place } = (await window.google.maps.importLibrary('places')) as {
      Place: {
        searchNearby: (req: {
          locationRestriction: { center: { lat: number; lng: number }; radius: number };
          fields: string[];
          maxResultCount?: number;
        }) => Promise<{ places?: unknown[] }>;
      };
    };

    if (!Place || typeof Place.searchNearby !== 'function') {
      return [];
    }

    const response = await Place.searchNearby({
      locationRestriction: {
        center: { lat, lng },
        radius: radiusMeters,
      },
      fields: ['displayName', 'formattedAddress', 'id', 'types', 'location'],
      maxResultCount: 8,
    });

    if (!response || !Array.isArray(response.places)) {
      return [];
    }

    const places: TransactionLocation[] = [];

    for (const rawPlace of response.places) {
      const p = rawPlace as {
        displayName?: string | { text?: string };
        formattedAddress?: string;
        id?: string;
        types?: string[];
        location?: { lat?: () => number; lng?: () => number } | { lat: number; lng: number };
      };

      let name = '';
      if (typeof p.displayName === 'string') {
        name = p.displayName;
      } else if (p.displayName && typeof p.displayName.text === 'string') {
        name = p.displayName.text;
      } else if (typeof (p as unknown as { name?: string }).name === 'string') {
        name = (p as unknown as { name?: string }).name || '';
      }

      if (!name) continue;

      let pLat = lat;
      let pLng = lng;
      if (p.location) {
        if (typeof p.location.lat === 'function') {
          pLat = p.location.lat();
          pLng = (p.location.lng as () => number)();
        } else if (typeof (p.location as { lat: number }).lat === 'number') {
          pLat = (p.location as { lat: number }).lat;
          pLng = (p.location as { lng: number }).lng;
        }
      }

      places.push({
        name,
        address: p.formattedAddress || '',
        lat: pLat,
        lng: pLng,
        placeId: p.id || '',
        types: p.types || [],
      });
    }

    return places;
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceeded') || msg.includes('RESOURCE_EXHAUSTED')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    console.warn('Google Places nearby search failed or unready:', err);
    return [];
  }
}

/**
 * Searches places by user text query using Google Maps Places API (New).
 */
export async function searchPlacesByText(
  query: string,
  centerBias?: { lat: number; lng: number }
): Promise<TransactionLocation[]> {
  if (typeof window === 'undefined' || !query.trim()) return [];

  try {
    if (!window.google?.maps?.importLibrary) return [];

    const { Place } = (await window.google.maps.importLibrary('places')) as {
      Place: {
        searchByText: (req: {
          textQuery: string;
          fields: string[];
          locationBias?: { center: { lat: number; lng: number }; radius: number };
          maxResultCount?: number;
        }) => Promise<{ places?: unknown[] }>;
      };
    };

    if (!Place || typeof Place.searchByText !== 'function') return [];

    const req: {
      textQuery: string;
      fields: string[];
      locationBias?: { center: { lat: number; lng: number }; radius: number };
      maxResultCount?: number;
    } = {
      textQuery: query,
      fields: ['displayName', 'formattedAddress', 'id', 'types', 'location'],
      maxResultCount: 6,
    };

    if (centerBias) {
      req.locationBias = {
        center: centerBias,
        radius: 5000,
      };
    }

    const response = await Place.searchByText(req);
    if (!response || !Array.isArray(response.places)) return [];

    const places: TransactionLocation[] = [];
    for (const rawPlace of response.places) {
      const p = rawPlace as {
        displayName?: string | { text?: string };
        formattedAddress?: string;
        id?: string;
        types?: string[];
        location?: { lat?: () => number; lng?: () => number } | { lat: number; lng: number };
      };

      let name = '';
      if (typeof p.displayName === 'string') {
        name = p.displayName;
      } else if (p.displayName && typeof p.displayName.text === 'string') {
        name = p.displayName.text;
      } else if (typeof (p as unknown as { name?: string }).name === 'string') {
        name = (p as unknown as { name?: string }).name || '';
      }

      if (!name) continue;

      let pLat = 0;
      let pLng = 0;
      if (p.location) {
        if (typeof p.location.lat === 'function') {
          pLat = p.location.lat();
          pLng = (p.location.lng as () => number)();
        } else if (typeof (p.location as { lat: number }).lat === 'number') {
          pLat = (p.location as { lat: number }).lat;
          pLng = (p.location as { lng: number }).lng;
        }
      }

      places.push({
        name,
        address: p.formattedAddress || '',
        lat: pLat,
        lng: pLng,
        placeId: p.id || '',
        types: p.types || [],
      });
    }

    return places;
  } catch (err: unknown) {
    const msg = String(err);
    if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceeded') || msg.includes('RESOURCE_EXHAUSTED')) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
    console.warn('Place searchByText error:', err);
    return [];
  }
}
