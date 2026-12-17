import React, { useState, useEffect, useRef } from 'react';
import { Map, AdvancedMarker, Pin, useMap } from '@vis.gl/react-google-maps';
import { TransactionLocation } from '../types';
import { useLedger } from '../context/LedgerContext';
import {
  formatDistanceLabel,
  getCachedDeviceCoordinates,
  getSilentCurrentLocation,
  isValidCoordinates,
  PlaceSearchResult,
  resolvePlaceLocationFromHint,
  searchNearbyPlaces,
  searchPlacesByText,
} from '../services/locationService';
import { MapPin, Search, Navigation, Trash2, ExternalLink, Loader2, X } from 'lucide-react';

interface TransactionMapEditorProps {
  location?: TransactionLocation;
  onChangeLocation: (location?: TransactionLocation) => void;
}

const MapCameraSync: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  const prevCoordsRef = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!map || !isValidCoordinates(lat, lng)) return;
    const prev = prevCoordsRef.current;
    if (prev && prev.lat === lat && prev.lng === lng) return;
    prevCoordsRef.current = { lat, lng };
    map.panTo({ lat, lng });
  }, [map, lat, lng]);

  return null;
};

export const TransactionMapEditor: React.FC<TransactionMapEditorProps> = ({
  location,
  onChangeLocation,
}) => {
  const { language } = useLedger();
  const isIt = language === 'it';

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [isResolvingUnpinned, setIsResolvingUnpinned] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);

  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestSearchReqRef = useRef(0);
  const deviceCoordsRef = useRef<{ lat: number; lng: number } | null>(
    getCachedDeviceCoordinates()
  );
  const hasRequestedGpsOnSearchRef = useRef(false);

  const hasValidPin = Boolean(
    location && isValidCoordinates(location.lat, location.lng)
  );

  const existingValidBiasRef = useRef<{ lat: number; lng: number } | undefined>(
    location && isValidCoordinates(location.lat, location.lng)
      ? { lat: location.lat, lng: location.lng }
      : undefined
  );
  existingValidBiasRef.current =
    location && isValidCoordinates(location.lat, location.lng)
      ? { lat: location.lat, lng: location.lng }
      : undefined;

  // Debounced search for places — requests device location once if not active yet to sort nearby first
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || trimmed.length < 2) {
      latestSearchReqRef.current += 1;
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      setSearchResults([]);
      setShowSearchResults(false);
      setIsSearching(false);
      return;
    }

    const reqId = ++latestSearchReqRef.current;
    setIsSearching(true);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        let userCenter = deviceCoordsRef.current || getCachedDeviceCoordinates();
        if (!userCenter && !hasRequestedGpsOnSearchRef.current) {
          hasRequestedGpsOnSearchRef.current = true;
          const fetched = await getSilentCurrentLocation(4500);
          if (fetched && isValidCoordinates(fetched.lat, fetched.lng)) {
            deviceCoordsRef.current = fetched;
            userCenter = fetched;
          }
        }

        if (reqId !== latestSearchReqRef.current) return;

        const anchor = userCenter || existingValidBiasRef.current;
        const results = await searchPlacesByText(trimmed, {
          centerBias: anchor,
          biasRadiusMeters: 25000,
          maxResultCount: 10,
          sortByDistanceFrom: anchor,
        });

        if (reqId !== latestSearchReqRef.current) return;
        setSearchResults(results);
        setShowSearchResults(true);
      } catch (err) {
        if (reqId === latestSearchReqRef.current) {
          console.error('Failed to search places:', err);
        }
      } finally {
        if (reqId === latestSearchReqRef.current) {
          setIsSearching(false);
        }
      }
    }, 350);

    return () => {
      latestSearchReqRef.current += 1;
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery]);

  const handleSelectPlace = (place: PlaceSearchResult) => {
    latestSearchReqRef.current += 1;
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    setIsSearching(false);
    const { distanceMeters: _omitDistance, ...cleanLocation } = place;
    onChangeLocation(cleanLocation);
    setSearchQuery('');
    setSearchResults([]);
    setShowSearchResults(false);
  };

  const handleUseCurrentLocation = async () => {
    setIsLocating(true);
    try {
      const coords = await getSilentCurrentLocation(8000);
      if (coords && isValidCoordinates(coords.lat, coords.lng)) {
        deviceCoordsRef.current = coords;
        const nearby = await searchNearbyPlaces(coords.lat, coords.lng, 150);
        if (nearby.length > 0) {
          onChangeLocation(nearby[0]);
        } else {
          onChangeLocation({
            name: `GPS (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
            address: 'Device GPS coordinates',
            lat: coords.lat,
            lng: coords.lng,
          });
        }
      }
    } catch (err) {
      console.error('Error fetching GPS coordinates:', err);
    } finally {
      setIsLocating(false);
    }
  };

  const handleResolveUnpinnedLocation = async () => {
    if (!location) return;
    setIsResolvingUnpinned(true);
    try {
      if (!deviceCoordsRef.current && !hasRequestedGpsOnSearchRef.current) {
        hasRequestedGpsOnSearchRef.current = true;
        const coords = await getSilentCurrentLocation(4500);
        if (coords && isValidCoordinates(coords.lat, coords.lng)) {
          deviceCoordsRef.current = coords;
        }
      }
      const resolved = await resolvePlaceLocationFromHint({
        name: location.name,
        address: location.address,
        placeId: location.placeId,
        types: location.types,
      });
      if (resolved && isValidCoordinates(resolved.lat, resolved.lng)) {
        onChangeLocation(resolved);
      } else {
        setSearchQuery(
          [location.name, location.address].filter(Boolean).join(', ').slice(0, 120)
        );
      }
    } finally {
      setIsResolvingUnpinned(false);
    }
  };

  const handleMapClick = (e: { detail: { latLng: { lat: number; lng: number } | null } }) => {
    if (!e.detail.latLng) return;
    const { lat, lng } = e.detail.latLng;
    onChangeLocation({
      name: location?.name || 'Pinned Location',
      address: location?.address,
      lat,
      lng,
      placeId: location?.placeId,
    });
  };

  const hasApiKey = Boolean(import.meta.env.VITE_GOOGLE_MAPS_API_KEY);

  return (
    <div className="space-y-2 p-3 bg-zinc-50 dark:bg-zinc-800/60 rounded-2xl border border-zinc-200 dark:border-zinc-700/80">
      <div className="flex items-center justify-between">
        <div>
          <label className="font-bold text-zinc-600 dark:text-zinc-300 text-[10px] uppercase tracking-wider flex items-center gap-1.5">
            <MapPin className="w-3 h-3 text-sky-500 shrink-0" />
            <span>{isIt ? 'Negozio / Luogo & GPS' : 'Store / Venue & GPS Location'}</span>
          </label>
          <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
            {isIt
              ? 'Indica dove è avvenuta questa spesa.'
              : 'Tags where this movement occurred (store or device GPS).'}
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isLocating}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
            title={
              isIt
                ? 'Rileva negozi vicini o usa il GPS del dispositivo'
                : 'Detect nearby stores or tag current device GPS coordinates'
            }
          >
            {isLocating ? (
              <Loader2 className="w-2.5 h-2.5 animate-spin text-sky-500" />
            ) : (
              <Navigation className="w-2.5 h-2.5 text-sky-500" />
            )}
            <span>
              {isLocating
                ? isIt
                  ? 'Ricerca...'
                  : 'Locating...'
                : isIt
                ? 'Usa GPS'
                : 'Use Device GPS'}
            </span>
          </button>

          {location && (
            <button
              type="button"
              onClick={() => onChangeLocation(undefined)}
              className="p-1 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title={isIt ? 'Rimuovi luogo' : 'Remove location'}
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Place search bar */}
      <div className="relative">
        <div className="flex items-center gap-2 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs">
          <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => {
              if (searchResults.length > 0) setShowSearchResults(true);
            }}
            placeholder={
              isIt
                ? 'Cerca locale o indirizzo vicino...'
                : 'Search venue or address nearby...'
            }
            className="w-full bg-transparent text-xs text-zinc-950 dark:text-zinc-100 focus:outline-none placeholder:text-zinc-400"
          />
          {isSearching && <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400 shrink-0" />}
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="p-0.5 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Search Results Dropdown */}
        {showSearchResults && searchResults.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-20 max-h-56 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-700">
            {searchResults.map((place, i) => {
              const distLabel =
                typeof place.distanceMeters === 'number'
                  ? formatDistanceLabel(place.distanceMeters)
                  : '';
              return (
                <button
                  key={place.placeId || `${place.name}-${i}`}
                  type="button"
                  onClick={() => handleSelectPlace(place)}
                  className="w-full p-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-700/60 transition-colors flex items-start gap-2 text-xs cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                        {place.name}
                      </span>
                      {distLabel && (
                        <span className="font-mono text-[10px] font-semibold tabular-nums text-sky-600 dark:text-sky-400 shrink-0">
                          {distLabel}
                        </span>
                      )}
                    </div>
                    {place.address && (
                      <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                        {place.address}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Current location summary card */}
      {location && (
        <div className="p-2.5 bg-white dark:bg-zinc-800/80 rounded-xl border border-zinc-200/90 dark:border-zinc-700 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span
                className={`text-[9.5px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                  hasValidPin
                    ? 'text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60'
                    : 'text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50'
                }`}
              >
                {hasValidPin
                  ? isIt
                    ? 'Posizione GPS'
                    : 'GPS Location'
                  : isIt
                  ? 'Senza coordinate'
                  : 'Unpinned venue'}
              </span>
            </div>
            <input
              type="text"
              value={location.name}
              onChange={(e) => onChangeLocation({ ...location, name: e.target.value })}
              className="font-bold text-xs text-zinc-900 dark:text-zinc-100 bg-transparent border-b border-dashed border-zinc-300 dark:border-zinc-600 focus:border-zinc-900 dark:focus:border-zinc-100 focus:outline-none w-full"
              placeholder={
                isIt
                  ? 'Nome negozio o luogo (es. Esselunga, Starbucks)'
                  : 'Store or venue name (e.g. Starbucks, Carrefour)'
              }
              title={isIt ? 'Clicca per modificare il nome' : 'Click to edit venue name'}
            />
            {location.address && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {location.address}
              </p>
            )}
            {hasValidPin ? (
              <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
                {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
              </div>
            ) : (
              <button
                type="button"
                onClick={handleResolveUnpinnedLocation}
                disabled={isResolvingUnpinned}
                className="mt-1.5 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-900/50 transition-colors cursor-pointer"
              >
                {isResolvingUnpinned ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <MapPin className="w-3 h-3" />
                )}
                <span>
                  {isIt ? 'Trova pin su Google Maps' : 'Find pin on Google Maps'}
                </span>
              </button>
            )}
          </div>

          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              hasValidPin
                ? `${location.name} ${location.address || ''} ${location.lat},${location.lng}`
                : `${location.name} ${location.address || ''}`.trim()
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors shrink-0"
            title={isIt ? 'Apri in Google Maps' : 'Open in Google Maps'}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Interactive Google Map Preview Container (only when coordinates are valid) */}
      {location && hasValidPin && (
        <div
          data-no-sheet-drag="true"
          onTouchStart={e => e.stopPropagation()}
          onTouchMove={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
          className="h-44 sm:h-48 w-full rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700 relative shadow-inner touch-none"
        >
          {hasApiKey ? (
            <Map
              defaultCenter={{ lat: location.lat, lng: location.lng }}
              defaultZoom={15}
              gestureHandling="greedy"
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              disableDefaultUI={false}
              zoomControl={true}
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              className="w-full h-full"
            >
              <MapCameraSync lat={location.lat} lng={location.lng} />
              <AdvancedMarker
                position={{ lat: location.lat, lng: location.lng }}
                title={location.name}
              >
                <Pin
                  background="#0284c7"
                  glyphColor="#ffffff"
                  borderColor="#0369a1"
                />
              </AdvancedMarker>
            </Map>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-100 dark:bg-zinc-800 text-zinc-400 text-xs p-4 text-center">
              <MapPin className="w-6 h-6 text-sky-500 mb-1" />
              <p className="font-semibold text-zinc-700 dark:text-zinc-300">{location.name}</p>
              <p className="text-[11px] font-mono mt-0.5">
                {location.lat.toFixed(4)}, {location.lng.toFixed(4)}
              </p>
            </div>
          )}
          <div className="absolute bottom-1.5 left-2 bg-black/60 backdrop-blur-xs text-white text-[9px] px-2 py-0.5 rounded-md pointer-events-none">
            {isIt ? 'Trascina con 1 dito · Tocca per spostare il pin' : 'Drag with 1 finger · Tap map to adjust pin'}
          </div>
        </div>
      )}
    </div>
  );
};
