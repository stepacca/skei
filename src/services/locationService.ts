import { TransactionLocation } from '../types';

declare global {
  interface Window {
    google?: any;
  }
}

let cachedCoords: { lat: number; lng: number; timestamp: number } | null = null;
const CACHE_TTL_MS = 60 * 1000; // 1 minute cache for rapid expense logs in the same spot
const BIAS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minute cache for search location bias
let placesQuotaHalted = false;

export type PlaceSearchResult = TransactionLocation & {
  distanceMeters?: number;
};

export interface PlaceTextSearchOptions {
  centerBias?: { lat: number; lng: number };
  biasRadiusMeters?: number;
  maxResultCount?: number;
  sortByDistanceFrom?: { lat: number; lng: number };
  rankPreference?: 'DISTANCE' | 'RELEVANCE';
}

export function isValidCoordinates(
  lat?: number | null,
  lng?: number | null
): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
  );
}

export function getCachedDeviceCoordinates(): { lat: number; lng: number } | null {
  if (!cachedCoords) return null;
  if (Date.now() - cachedCoords.timestamp > BIAS_CACHE_TTL_MS) return null;
  if (!isValidCoordinates(cachedCoords.lat, cachedCoords.lng)) return null;
  return { lat: cachedCoords.lat, lng: cachedCoords.lng };
}

export function computeDistanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * earthRadiusMeters * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function formatDistanceLabel(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '';
  if (meters < 50) return '< 50 m';
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

/**
 * Silently retrieves current device GPS coordinates.
 * Fails gracefully (returns null) on denial, timeout, or lack of hardware.
 */
export async function getSilentCurrentLocation(
  timeoutMs = 6000
): Promise<{ lat: number; lng: number } | null> {
  if (typeof window === 'undefined' || !navigator.geolocation) {
    return null;
  }

  if (cachedCoords && Date.now() - cachedCoords.timestamp < CACHE_TTL_MS) {
    return { lat: cachedCoords.lat, lng: cachedCoords.lng };
  }

  return new Promise((resolve) => {
    let resolved = false;

    const timer = setTimeout(() => {
      if (!resolved) {
        resolved = true;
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
            resolve(
              cachedCoords
                ? { lat: cachedCoords.lat, lng: cachedCoords.lng }
                : null
            );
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
 * Returns device GPS coordinates ONLY from cache or when geolocation permission
 * is already granted — never triggers an unexpected browser permission prompt
 * during background AI chat/receipt resolution.
 */
export async function getGrantedDeviceLocation(
  timeoutMs = 1800
): Promise<{ lat: number; lng: number } | null> {
  const cached = getCachedDeviceCoordinates();
  if (cached) return cached;

  if (typeof window === 'undefined' || !navigator.geolocation) return null;

  try {
    if (navigator.permissions?.query) {
      const status = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      if (status.state === 'granted') {
        return await getSilentCurrentLocation(timeoutMs);
      }
    }
  } catch {
    // Ignore Permissions API unavailability
  }

  return null;
}

function handlePlacesApiError(err: unknown, context: string) {
  const msg = String(err);
  if (
    msg.includes('OverQuotaMapError') ||
    msg.includes('QuotaExceeded') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429')
  ) {
    placesQuotaHalted = true;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  }
  console.warn(context, err);
}

function parsePlaceRecord(
  rawPlace: unknown,
  fallbackLat = 0,
  fallbackLng = 0
): TransactionLocation | null {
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

  if (!name) return null;

  let pLat = fallbackLat;
  let pLng = fallbackLng;
  if (p.location) {
    if (typeof p.location.lat === 'function') {
      pLat = p.location.lat();
      pLng = (p.location.lng as () => number)();
    } else if (typeof (p.location as { lat: number }).lat === 'number') {
      pLat = (p.location as { lat: number }).lat;
      pLng = (p.location as { lng: number }).lng;
    }
  }

  return {
    name,
    address: p.formattedAddress || '',
    lat: pLat,
    lng: pLng,
    placeId: p.id || '',
    types: p.types || [],
  };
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
  if (typeof window === 'undefined' || placesQuotaHalted) return [];
  if (!isValidCoordinates(lat, lng)) return [];

  try {
    if (!window.google?.maps?.importLibrary) {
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
      const parsed = parsePlaceRecord(rawPlace, lat, lng);
      if (parsed) places.push(parsed);
    }

    return places;
  } catch (err: unknown) {
    handlePlacesApiError(err, 'Google Places nearby search failed or unready:');
    return [];
  }
}

function queryLooksLikeStreetAddress(query: string): boolean {
  return (
    /\d{1,5}/.test(query) ||
    query.includes(',') ||
    /\b(via|viale|corso|piazza|piazzale|largo|vicolo|strada|street|st\.|ave|avenue|road|rd\.|blvd|boulevard|platz|strasse|rue)\b/i.test(
      query
    )
  );
}

/**
 * Searches places by user text query using Google Maps Places API (New).
 * Supports city-scale locationBias, DISTANCE vs RELEVANCE ranking, and client-side
 * Haversine distance calculation & closest-first sorting.
 */
export async function searchPlacesByText(
  query: string,
  centerBiasOrOptions?: { lat: number; lng: number } | PlaceTextSearchOptions
): Promise<PlaceSearchResult[]> {
  const trimmed = query.trim();
  if (typeof window === 'undefined' || !trimmed || placesQuotaHalted) return [];

  const options: PlaceTextSearchOptions =
    centerBiasOrOptions && 'lat' in centerBiasOrOptions
      ? {
          centerBias: centerBiasOrOptions,
          sortByDistanceFrom: centerBiasOrOptions,
        }
      : (centerBiasOrOptions as PlaceTextSearchOptions | undefined) || {};

  const validCenterBias =
    options.centerBias &&
    isValidCoordinates(options.centerBias.lat, options.centerBias.lng)
      ? options.centerBias
      : undefined;

  const sortOrigin =
    options.sortByDistanceFrom &&
    isValidCoordinates(options.sortByDistanceFrom.lat, options.sortByDistanceFrom.lng)
      ? options.sortByDistanceFrom
      : validCenterBias;

  try {
    if (!window.google?.maps?.importLibrary) return [];

    const { Place } = (await window.google.maps.importLibrary('places')) as {
      Place: {
        searchByText: (req: {
          textQuery: string;
          fields: string[];
          locationBias?: { center: { lat: number; lng: number }; radius: number };
          rankPreference?: 'DISTANCE' | 'RELEVANCE';
          maxResultCount?: number;
        }) => Promise<{ places?: unknown[] }>;
      };
    };

    if (!Place || typeof Place.searchByText !== 'function') return [];

    const req: {
      textQuery: string;
      fields: string[];
      locationBias?: { center: { lat: number; lng: number }; radius: number };
      rankPreference?: 'DISTANCE' | 'RELEVANCE';
      maxResultCount?: number;
    } = {
      textQuery: trimmed,
      fields: ['displayName', 'formattedAddress', 'id', 'types', 'location'],
      maxResultCount: options.maxResultCount ?? 10,
    };

    if (validCenterBias) {
      req.locationBias = {
        center: validCenterBias,
        radius: options.biasRadiusMeters ?? 25000,
      };
      req.rankPreference =
        options.rankPreference ??
        (queryLooksLikeStreetAddress(trimmed) ? 'RELEVANCE' : 'DISTANCE');
    } else if (options.rankPreference) {
      req.rankPreference = options.rankPreference;
    }

    const response = await Place.searchByText(req);
    if (!response || !Array.isArray(response.places)) return [];

    const places: PlaceSearchResult[] = [];
    for (const rawPlace of response.places) {
      const parsed = parsePlaceRecord(rawPlace, 0, 0);
      if (!parsed) continue;
      if (sortOrigin && isValidCoordinates(parsed.lat, parsed.lng)) {
        places.push({
          ...parsed,
          distanceMeters: computeDistanceMeters(sortOrigin, {
            lat: parsed.lat,
            lng: parsed.lng,
          }),
        });
      } else {
        places.push(parsed);
      }
    }

    if (sortOrigin) {
      places.sort((a, b) => {
        const dA = a.distanceMeters ?? Number.POSITIVE_INFINITY;
        const dB = b.distanceMeters ?? Number.POSITIVE_INFINITY;
        return dA - dB;
      });
    }

    return places;
  } catch (err: unknown) {
    handlePlacesApiError(err, 'Place searchByText error:');
    return [];
  }
}

/**
 * Resolves a store/venue name and optional address (extracted from a receipt or AI prompt)
 * into verified Google Places coordinates, formatted address, and placeId.
 * Falls back safely to unpinned text (without failing) if Places is offline or returns no match.
 */
export async function resolvePlaceLocationFromHint(params: {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
  placeId?: string;
  types?: string[];
}): Promise<TransactionLocation | undefined> {
  const cleanName = typeof params.name === 'string' ? params.name.trim().slice(0, 255) : '';
  const cleanAddress =
    typeof params.address === 'string' ? params.address.trim().slice(0, 500) : '';
  const cleanPlaceId =
    typeof params.placeId === 'string' ? params.placeId.trim().slice(0, 255) : undefined;

  if (!cleanName && !cleanAddress && !isValidCoordinates(params.lat, params.lng) && !cleanPlaceId) {
    return undefined;
  }

  // If valid coordinates were explicitly provided, use them directly without extra Places calls
  if (isValidCoordinates(params.lat, params.lng)) {
    const loc: TransactionLocation = {
      name: cleanName || cleanAddress || 'Pinned Location',
      lat: Number(params.lat),
      lng: Number(params.lng),
    };
    if (cleanAddress) loc.address = cleanAddress;
    if (cleanPlaceId) loc.placeId = cleanPlaceId;
    if (params.types?.length) loc.types = params.types;
    return loc;
  }

  const combinedQuery =
    cleanName && cleanAddress
      ? cleanAddress.toLowerCase().includes(cleanName.toLowerCase())
        ? cleanAddress
        : `${cleanName}, ${cleanAddress}`
      : cleanName || cleanAddress;

  if (combinedQuery) {
    const grantedCenter = await getGrantedDeviceLocation(1600);
    let matches = await searchPlacesByText(combinedQuery, {
      centerBias: grantedCenter ?? undefined,
      biasRadiusMeters: cleanAddress ? 50000 : 25000,
      maxResultCount: 5,
      rankPreference: cleanAddress ? 'RELEVANCE' : grantedCenter ? 'DISTANCE' : 'RELEVANCE',
      sortByDistanceFrom: grantedCenter ?? undefined,
    });

    // If full store + noisy OCR address returned zero matches, try store name alone around user's area
    if (matches.length === 0 && cleanName && cleanAddress && grantedCenter && !placesQuotaHalted) {
      matches = await searchPlacesByText(cleanName, {
        centerBias: grantedCenter,
        biasRadiusMeters: 25000,
        maxResultCount: 3,
        rankPreference: 'DISTANCE',
        sortByDistanceFrom: grantedCenter,
      });
    }

    const best = matches.find((m) => isValidCoordinates(m.lat, m.lng)) || matches[0];
    if (best && isValidCoordinates(best.lat, best.lng)) {
      return {
        name: best.name || cleanName || cleanAddress,
        address: best.address || cleanAddress || undefined,
        lat: best.lat,
        lng: best.lng,
        placeId: best.placeId || cleanPlaceId || undefined,
        types: best.types?.length ? best.types : params.types,
      };
    }
  }

  const fallbackLoc: TransactionLocation = {
    name: cleanName || cleanAddress || 'Custom Location',
    lat: 0,
    lng: 0,
  };
  if (cleanAddress) fallbackLoc.address = cleanAddress;
  if (cleanPlaceId) fallbackLoc.placeId = cleanPlaceId;
  if (params.types?.length) fallbackLoc.types = params.types;
  return fallbackLoc;
}
