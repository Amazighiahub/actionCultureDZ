/**
 * GPSPicker - Sélecteur de position GPS
 * 3 façons de localiser :
 * 1. Recherche d'adresse (Nominatim/OSM) → GPS auto
 * 2. Clic sur la carte → GPS auto
 * 3. Saisie manuelle des coordonnées GPS
 * + Bouton géolocalisation du téléphone
 */
import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { MapContainer, Marker, useMapEvents, useMap } from 'react-leaflet';
import FondDeCarte from '@/components/shared/FondDeCarte';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MapPin, Navigation, Loader2, Search, X } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { lieuService } from '@/services/lieu.service';
import { messageErreurServeur } from '@/utils/erreurServeur';
import 'leaflet/dist/leaflet.css';

// Icônes des marqueurs servies localement (voir src/lib/leafletIcons.ts)
import '@/lib/leafletIcons';


interface GPSPickerProps {
  latitude: number;
  longitude: number;
  onPositionChange: (lat: number, lng: number) => void;
  error?: string;
  /** Zoom à l'ouverture quand une position existe (13 : une ville ; 17 : un monument dans un site) */
  zoom?: number;
}

const MapClickHandler: React.FC<{ onPositionChange: (lat: number, lng: number) => void }> = ({ onPositionChange }) => {
  useMapEvents({ click(e) { onPositionChange(e.latlng.lat, e.latlng.lng); } });
  return null;
};

// Recentre sur la position sans dézoomer : l'utilisateur qui a zoomé pour viser garde son zoom
const RecenterMap: React.FC<{ lat: number; lng: number; zoom: number }> = ({ lat, lng, zoom }) => {
  const map = useMap();
  useEffect(() => {
    if (lat !== 0 && lng !== 0) map.setView([lat, lng], Math.max(map.getZoom(), zoom));
  }, [lat, lng, map, zoom]);
  return null;
};

interface SearchResult {
  display_name: string;
  lat: string;
  lon: string;
}

const GPSPicker: React.FC<GPSPickerProps> = ({ latitude, longitude, onPositionChange, error, zoom = 13 }) => {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [locating, setLocating] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [showManualGPS, setShowManualGPS] = useState(false);
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');

  const hasPosition = latitude !== 0 && longitude !== 0;
  const defaultCenter: [number, number] = [36.75, 3.05];
  const center: [number, number] = hasPosition ? [latitude, longitude] : defaultCenter;

  // Recherche d'adresse via Nominatim (OSM gratuit)
  const handleSearch = useCallback(async () => {
    if (!searchQuery.trim() || searchQuery.trim().length < 3) return;
    setSearching(true);
    setSearchResults([]);
    try {
      // Par le serveur du site : appelé directement par le navigateur, OpenStreetMap refuse les recherches
      const data: SearchResult[] = await lieuService.geocodeAddress(searchQuery.trim());
      setSearchResults(data);
      if (data.length === 0) {
        toast({ title: t('patrimoine.gps.noResults', 'Aucun résultat'), description: t('patrimoine.gps.noResultsDesc', 'Essayez un autre terme ou cliquez sur la carte.') });
      }
    } catch (erreur) {
      toast({ title: t('patrimoine.gps.error'), description: messageErreurServeur(erreur, t('patrimoine.gps.searchFailed', 'Erreur de recherche')), variant: 'destructive' });
    } finally {
      setSearching(false);
    }
  }, [searchQuery, toast, t]);

  const selectResult = (result: SearchResult) => {
    const lat = parseFloat(result.lat);
    const lng = parseFloat(result.lon);
    onPositionChange(lat, lng);
    setSearchResults([]);
    setSearchQuery(result.display_name.split(',')[0]);
  };

  // Saisie manuelle GPS
  const applyManualGPS = () => {
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    if (isNaN(lat) || isNaN(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      toast({ title: t('patrimoine.gps.error'), description: t('patrimoine.gps.invalidCoords', 'Coordonnées invalides. Latitude: -90 à 90, Longitude: -180 à 180.'), variant: 'destructive' });
      return;
    }
    onPositionChange(lat, lng);
    setShowManualGPS(false);
  };

  // Géolocalisation
  const handleGeolocation = useCallback(() => {
    if (!navigator.geolocation) {
      toast({ title: t('patrimoine.gps.unavailable', 'Géolocalisation non disponible'), variant: 'destructive' });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onPositionChange(pos.coords.latitude, pos.coords.longitude);
        setLocating(false);
        toast({ title: t('patrimoine.gps.found', 'Position trouvée'), description: `${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}` });
      },
      (err) => {
        setLocating(false);
        const messages: Record<number, string> = {
          1: t('patrimoine.gps.denied', 'Accès refusé. Autorisez la géolocalisation.'),
          2: t('patrimoine.gps.unavailablePos', 'Position indisponible. Cliquez sur la carte.'),
          3: t('patrimoine.gps.timeout', 'Délai dépassé. Réessayez.'),
        };
        toast({ title: t('patrimoine.gps.error', 'Erreur'), description: messages[err.code] || messages[2], variant: 'destructive' });
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, [onPositionChange, toast, t]);

  return (
    <div className="space-y-3">
      <Label htmlFor="gps-recherche">{t('patrimoine.fields.position', 'Position sur la carte')}</Label>

      {/* Recherche d'adresse */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            id="gps-recherche"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSearch(); } }}
            placeholder={t('patrimoine.gps.searchPlaceholder', 'Rechercher une adresse, un lieu...')}
            className="ps-9"
          />
          {searchQuery && (
            <button aria-label={t('a11y.effacerRecherche', 'Effacer la recherche')} type="button" onClick={() => { setSearchQuery(''); setSearchResults([]); }} className="absolute end-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <Button aria-label={t('a11y.chercher', 'Chercher')} type="button" onClick={handleSearch} disabled={searching || searchQuery.trim().length < 3} size="icon" variant="outline">
          {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        </Button>
        <Button aria-label={t('a11y.meLocaliser', 'Utiliser ma position')} type="button" variant="outline" size="sm" onClick={handleGeolocation} disabled={locating}>
          {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Navigation className="h-4 w-4" />}
        </Button>
      </div>

      {/* Résultats de recherche */}
      {/* Nombre de résultats annoncé aux lecteurs d'écran */}
      <p className="sr-only" aria-live="polite">
        {searchResults.length > 0 ? t('patrimoine.gps.resultats', '{{count}} résultat(s)', { count: searchResults.length }) : ''}
      </p>
      {searchResults.length > 0 && (
        <div role="list" className="border rounded-lg divide-y max-h-40 overflow-y-auto bg-background">
          {searchResults.map((r, i) => (
            <button key={i} role="listitem" type="button" className="w-full text-start p-2 hover:bg-muted text-sm flex items-start justify-start gap-2" onClick={() => selectResult(r)}>
              <MapPin className="h-4 w-4 text-primary mt-0.5 shrink-0" />
              <span className="line-clamp-2">{r.display_name}</span>
            </button>
          ))}
        </div>
      )}

      {/* Carte */}
      {/* Carte : cliquable à la souris ; au clavier, recherche, position actuelle ou saisie manuelle */}
      <div className="rounded-lg overflow-hidden border" style={{ height: 250 }}
        role="region" aria-label={t('patrimoine.gps.carte', 'Carte : cliquez pour placer le lieu, ou utilisez la recherche ou la saisie manuelle')}>
        <MapContainer center={center} zoom={hasPosition ? zoom : 6} style={{ height: '100%', width: '100%' }} scrollWheelZoom={true}>
          <FondDeCarte />
          <MapClickHandler onPositionChange={onPositionChange} />
          <RecenterMap lat={latitude} lng={longitude} zoom={zoom} />
          {hasPosition && <Marker position={[latitude, longitude]} />}
        </MapContainer>
      </div>

      {/* Coordonnées + options */}
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground flex items-center gap-1">
          <MapPin className="h-3 w-3" />
          {hasPosition
            ? `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`
            : t('patrimoine.fields.clickMap', 'Cliquez sur la carte ou recherchez une adresse')
          }
        </p>
        <Button type="button" variant="link" size="sm" className="text-xs" onClick={() => setShowManualGPS(!showManualGPS)}>
          {t('patrimoine.gps.manual', 'Saisie manuelle GPS')}
        </Button>
      </div>

      {/* Saisie manuelle */}
      {showManualGPS && (
        <div className="flex gap-2 items-end">
          <div className="flex-1">
            <Label htmlFor="gps-lat" className="text-xs">{t('patrimoine.gps.latitude', 'Latitude')}</Label>
            <Input id="gps-lat" dir="ltr" type="number" step="any" placeholder="36.7538" value={manualLat} onChange={(e) => setManualLat(e.target.value)} />
          </div>
          <div className="flex-1">
            <Label htmlFor="gps-lng" className="text-xs">{t('patrimoine.gps.longitude', 'Longitude')}</Label>
            <Input id="gps-lng" dir="ltr" type="number" step="any" placeholder="3.0588" value={manualLng} onChange={(e) => setManualLng(e.target.value)} />
          </div>
          <Button type="button" size="sm" onClick={applyManualGPS}>{t('patrimoine.gps.appliquer', 'Placer ce point')}</Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
};

export default GPSPicker;
