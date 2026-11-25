import React, { useState, useEffect, useRef } from 'react';
import { Map, AdvancedMarker, Pin } from '@vis.gl/react-google-maps';
import { TransactionLocation } from '../types';
import { getSilentCurrentLocation, searchNearbyPlaces, searchPlacesByText } from '../services/locationService';
import { MapPin, Search, Navigation, Trash2, ExternalLink, Loader2, X } from 'lucide-react';

interface TransactionMapEditorProps {
  location?: TransactionLocation;
  onChangeLocation: (location?: TransactionLocation) => void;
}

export const TransactionMapEditor: React.FC<TransactionMapEditorProps> = ({
  location,
  onChangeLocation,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<TransactionLocation[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const searchTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Debounced search for places
  useEffect(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    searchTimeoutRef.current = setTimeout(async () => {
      try {
        const bias = location ? { lat: location.lat, lng: location.lng } : undefined;
        const results = await searchPlacesByText(searchQuery, bias);
        setSearchResults(results);
        setShowSearchResults(true);
      } catch (err) {
        console.error('Failed to search places:', err);
      } finally {
        setIsSearching(false);
      }
    }, 350);

    return () => {
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
    };
  }, [searchQuery, location]);

  const handleSelectPlace = (place: TransactionLocation) => {
    onChangeLocation(place);
    setSearchQuery('');
    setShowSearchResults(false);
  };

  const handleUseCurrentLocation = async () => {
    setIsLocating(true);
    try {
      const coords = await getSilentCurrentLocation(8000);
      if (coords) {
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
            <span>Store / Venue & GPS Location</span>
          </label>
          <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
            Tags where this movement occurred (store or device GPS).
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleUseCurrentLocation}
            disabled={isLocating}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
            title="Detect nearby stores or tag current device GPS coordinates"
          >
            {isLocating ? (
              <Loader2 className="w-2.5 h-2.5 animate-spin text-sky-500" />
            ) : (
              <Navigation className="w-2.5 h-2.5 text-sky-500" />
            )}
            <span>{isLocating ? 'Locating...' : 'Use Device GPS'}</span>
          </button>

          {location && (
            <button
              type="button"
              onClick={() => onChangeLocation(undefined)}
              className="p-1 rounded-lg text-zinc-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
              title="Remove location"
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
            placeholder="Search venue or address..."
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
          <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 rounded-xl shadow-xl z-20 max-h-48 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-700">
            {searchResults.map((place, i) => (
              <button
                key={place.placeId || `${place.name}-${i}`}
                type="button"
                onClick={() => handleSelectPlace(place)}
                className="w-full p-2 text-left hover:bg-zinc-50 dark:hover:bg-zinc-700/60 transition-colors flex items-start gap-2 text-xs"
              >
                <MapPin className="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 truncate">
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {place.name}
                  </div>
                  {place.address && (
                    <div className="text-[10px] text-zinc-500 dark:text-zinc-400 truncate">
                      {place.address}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Current location summary card */}
      {location && (
        <div className="p-2.5 bg-white dark:bg-zinc-800/80 rounded-xl border border-zinc-200/90 dark:border-zinc-700 flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 rounded">
                GPS Location
              </span>
            </div>
            <input
              type="text"
              value={location.name}
              onChange={(e) => onChangeLocation({ ...location, name: e.target.value })}
              className="font-bold text-xs text-zinc-900 dark:text-zinc-100 bg-transparent border-b border-dashed border-zinc-300 dark:border-zinc-600 focus:border-zinc-900 dark:focus:border-zinc-100 focus:outline-none w-full"
              placeholder="Store or venue name (e.g. Starbucks, Carrefour)"
              title="Click to edit venue name"
            />
            {location.address && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {location.address}
              </p>
            )}
            <div className="text-[10px] text-zinc-400 font-mono mt-0.5">
              {location.lat.toFixed(5)}, {location.lng.toFixed(5)}
            </div>
          </div>

          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${location.name} ${location.address || ''} ${location.lat},${location.lng}`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 rounded-lg text-zinc-400 hover:text-sky-600 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors shrink-0"
            title="Open in Google Maps"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Interactive Google Map Preview Container */}
      {location && (
        <div className="h-44 w-full rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-700 relative shadow-inner">
          {hasApiKey ? (
            <Map
              key={`${location.lat}-${location.lng}`}
              defaultCenter={{ lat: location.lat, lng: location.lng }}
              center={{ lat: location.lat, lng: location.lng }}
              defaultZoom={15}
              mapId="DEMO_MAP_ID"
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              disableDefaultUI={false}
              zoomControl={true}
              streetViewControl={false}
              mapTypeControl={false}
              onClick={handleMapClick}
              className="w-full h-full"
            >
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
            Click map to adjust pin position
          </div>
        </div>
      )}
    </div>
  );
};
