import MissionModule from '@/components/shared/MissionModule';
import React, { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery, useInfiniteQuery } from '@tanstack/react-query';
import { httpClient } from '@/services/httpClient';
import { API_ENDPOINTS } from '@/config/api';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { optimizeImageUrl } from '@/helpers/assetUrl';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import {
  MapPin, Clock, Star, QrCode, Compass, Building2, Landmark,
  Trees, Search, AlertCircle, Eye, Loader2, BookOpen, ShieldCheck, Globe2
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { patrimoineService } from '@/services/patrimoine.service';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import SEOHead from '@/components/SEOHead';
import { lienGuide } from '@/utils/lienGuide';
import { getLocalizedText } from '@/utils/getLocalizedText';
import type { TranslatableValue } from '@/types/common/multilingual.types';
import type { TypePatrimoine } from '@/utils/typesPatrimoine';
import CarteALaDemande from '@/components/shared/CarteALaDemande';

// Carte d'exploration (bulles, couleurs par type, points de visite, wilaya › daïra › commune), chargée à la demande
const CarteExploration = lazy(() => import('@/components/patrimoine/CarteExploration'));
// Rubriques Incontournables, Près de vous, par wilaya (mêmes données que la carte)
const DecouvrirPatrimoine = lazy(() => import('@/components/patrimoine/DecouvrirPatrimoine'));

const SITES_PAGE_SIZE = 12;

// Composant de fallback pour la carte
const MapSkeleton = () => (
  <div className="space-y-4">
    <Skeleton className="h-[300px] w-full rounded-lg" />
    <div className="grid gap-4 md:grid-cols-3">
      <Skeleton className="h-32 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
      <Skeleton className="h-32 rounded-lg" />
    </div>
  </div>
);

// Skeleton pour les cartes de sites
const SiteCardSkeleton = () => (
  <Card className="overflow-hidden">
    <Skeleton className="aspect-video w-full" />
    <CardHeader>
      <Skeleton className="h-6 w-3/4" />
      <Skeleton className="h-4 w-1/2 mt-2" />
    </CardHeader>
    <CardContent className="space-y-3">
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-2/3" />
      <div className="flex gap-2 mt-4">
        <Skeleton className="h-10 flex-1" />
        <Skeleton className="h-10 w-10" />
      </div>
    </CardContent>
  </Card>
);

interface TypePatrimoineOption {
  value: string;
  label: string;
  count: number;
}

interface SitePatrimoine {
  id_lieu: number;
  nom: string | TranslatableValue;
  adresse: string | TranslatableValue;
  latitude: number;
  longitude: number;
  typeLieu: string;
  typePatrimoine?: TypePatrimoine; // ⚡ Nouveau champ
  DetailLieu?: {
    description?: string | TranslatableValue;
    horaires?: string | TranslatableValue;
    noteMoyenne?: number;
    Monuments?: Array<{ id: number; nom: string | object; type: string }>;
    Vestiges?: Array<{ id: number; nom: string | object; type: string }>;
  };
  medias?: Array<{ id: number; url: string; type: string; description?: string | object }>;
  services?: Array<{ id: number; nom: string | object; disponible: boolean }>;
  wilaya?: { id_wilaya: number; nom: string };
  commune?: { id_commune: number; nom: string };
  daira?: { id_daira: number; nom: string };
  monuments?: Array<{ id: number; nom: string | object; type: string }>;
  vestiges?: Array<{ id: number; nom: string | object; type: string }>;
  qrcodes?: Array<{ id_qr_code: number; code_unique: string; url_destination: string }>;
}

const Patrimoine = () => {
  const { t, i18n } = useTranslation();
  const { isAuthenticated } = useAuth();
  const lang = i18n.language || 'fr';

  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 300);
  // Recherche envoyée au serveur à partir de 2 caractères
  const recherche = debouncedSearch.trim().length >= 2 ? debouncedSearch.trim() : '';
  // Type choisi : porté par l'adresse (?type=X), comme la sous-navigation de l'en-tête ;
  // avant, les puces changeaient un état local et la bande restait sur l'ancien type (audit V11 UX-14)
  const filterType = searchParams.get('type');
  const setFilterType = (type: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (type) next.set('type', type);
    else next.delete('type');
    setSearchParams(next, { replace: true });
  };
  // Statut de protection (?protection=unesco|protege), 2026-12-04 : cliquer à nouveau retire le filtre
  const filterProtection = searchParams.get('protection');
  const basculerProtection = (valeur: 'unesco' | 'protege') => {
    const next = new URLSearchParams(searchParams);
    if (filterProtection === valeur) next.delete('protection');
    else next.set('protection', valeur);
    setSearchParams(next, { replace: true });
  };

  // Types patrimoine — cachés 10min, rarement changent
  const { data: typesPatrimoine = [] } = useQuery<TypePatrimoineOption[]>({
    queryKey: ['patrimoine', 'types'],
    queryFn: async () => {
      const res = await patrimoineService.getTypesPatrimoine();
      return res.success && res.data ? res.data : [];
    },
    staleTime: 10 * 60 * 1000,
  });

  // Sites — liste paginée (12 par page, « Voir plus ») ; seuls les 12 premiers étaient accessibles
  const {
    data: sitesPages, isLoading: loading, error: queryError, refetch,
    fetchNextPage, hasNextPage, isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: ['patrimoine', 'sites', filterType, filterProtection, recherche, lang],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      // Recherche faite par le serveur, dans tous les sites (avant : seulement parmi ceux déjà affichés)
      const res = await httpClient.get<SitePatrimoine[]>(recherche ? `${API_ENDPOINTS.patrimoine.sites}/search` : API_ENDPOINTS.patrimoine.sites, {
        page: pageParam,
        limit: SITES_PAGE_SIZE,
        ...(filterType ? { typePatrimoine: filterType } : {}),
        ...(filterProtection ? { protection: filterProtection } : {}),
        ...(recherche ? { q: recherche } : {}),
      });
      if (!res.success) throw new Error(t('sections.heritage.loadError', 'Impossible de charger les sites patrimoniaux'));
      return { items: (res.data || []) as SitePatrimoine[], total: res.pagination?.total ?? 0 };
    },
    getNextPageParam: (last, all) => {
      const loaded = all.reduce((n, p) => n + p.items.length, 0);
      return last.items.length === SITES_PAGE_SIZE && loaded < last.total ? all.length + 1 : undefined;
    },
  });
  const sites = useMemo(() => sitesPages?.pages.flatMap((p) => p.items) ?? [], [sitesPages]);
  const totalSites = sitesPages?.pages[0]?.total ?? sites.length;

  const error = queryError ? (queryError as Error).message : null;

  // Type et recherche sont appliqués par le serveur
  const filteredSites = sites;

  // Obtenir l'image principale d'un site
  const getMainImage = (site: SitePatrimoine): string => {
    if (site.medias && site.medias.length > 0) {
      const imageMedia = site.medias.find(m => m.type === 'image');
      if (imageMedia?.url) return imageMedia.url;
    }
    // Image par défaut selon le type
    return '/images/placeholder-patrimoine.svg';
  };

  // ⚡ Icônes pour les types de patrimoine
  const getTypeIcon = (type: string) => {
    const icons: Record<TypePatrimoine, React.ComponentType<{ className?: string }>> = {
      ville_village: Compass,
      monument: Landmark,
      musee: Building2,
      site_archeologique: Building2,
      site_naturel: Trees,
      edifice_religieux: Landmark,
      palais_forteresse: Building2,
      autre: Compass
    };
    return icons[type as TypePatrimoine] || Compass;
  };

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={t('sections.heritage.title', 'Patrimoine Culturel')}
        description={t('sections.heritage.subtitle', 'Découvrez les trésors du patrimoine algérien — monuments, musées, sites archéologiques, villes historiques.')}
        type="website"
        keywords={['patrimoine algérien', 'monuments Algérie', 'musées Algérie', 'sites archéologiques', 'histoire Algérie', 'tourisme culturel', 'patrimoine UNESCO']}
      />
      <Header />

      <main className="container py-6 sm:py-12">
        <MissionModule module="patrimoine" />
        {/* En-tête plus court sur téléphone : le premier résultat remonte (audit V11 UX-15) */}
        <div className="text-center space-y-2 sm:space-y-4 mb-6 sm:mb-12">
          <h1 className="text-3xl font-bold tracking-tight sm:text-5xl font-serif">
            {t('sections.heritage.title', 'Patrimoine Culturel')}
          </h1>
          <p className="text-base sm:text-xl text-muted-foreground max-w-3xl mx-auto">
            {t('sections.heritage.subtitle', 'Découvrez les trésors du patrimoine algérien')}
          </p>
        </div>

        {/* Barre de recherche et filtres */}
        <div className="mb-8 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4">
            <div className="relative flex-1">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label={t('sections.heritage.search', 'Rechercher un site...')}
                placeholder={t('sections.heritage.search', 'Rechercher un site...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ps-10"
              />
            </div>
            {/* « Actualiser » retiré : la carte d'erreur propose « Réessayer ». Sur téléphone, les deux
                boutons tiennent sur une ligne au lieu de trois boutons pleine largeur (audit V11 UX-15) */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:gap-4">
              <Button asChild className="h-auto min-h-10 whitespace-normal">
                {/* Sans compte : après la connexion, retour au formulaire (audit V11 UX-29) */}
                <Link to={isAuthenticated ? '/ajouter-patrimoine' : `/auth?tab=inscription&redirect=${encodeURIComponent('/ajouter-patrimoine')}`}>
                  <MapPin className="h-4 w-4 me-2 shrink-0" aria-hidden="true" />
                  {isAuthenticated ? t('patrimoine.addSite', 'Ajouter un site') : t('patrimoine.contribute.add', 'Contribuer')}
                </Link>
              </Button>
              {/* Page statique (public/guide) : lien classique */}
              <Button asChild variant="outline" className="h-auto min-h-10 whitespace-normal">
                <a href={lienGuide(lang)}>
                  <BookOpen className="h-4 w-4 me-2 shrink-0" aria-hidden="true" />
                  {t('common.contributorGuide', 'Guide du contributeur')}
                </a>
              </Button>
            </div>
          </div>

          {/* ⚡ Filtres par type de patrimoine (dynamiques depuis l'API) */}
          <div className="flex flex-wrap gap-2 justify-center">
            {/* Bouton "Tous" */}
            <Button
              aria-pressed={filterType === null} variant={filterType === null ? 'default' : 'outline'}
              size="sm"
              onClick={() => setFilterType(null)}
            >
              <Compass className="h-4 w-4 me-2" />
              {t('patrimoine.filters.all', 'Tous')}
            </Button>

            {/* Types de patrimoine depuis l'API (types sans lieu masqués, sauf celui choisi) */}
            {typesPatrimoine.filter(typeOption => typeOption.count > 0 || typeOption.value === filterType).map(typeOption => {
              const Icon = getTypeIcon(typeOption.value);
              return (
                <Button
                  key={typeOption.value}
                  aria-pressed={filterType === typeOption.value} variant={filterType === typeOption.value ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setFilterType(typeOption.value)}
                >
                  <Icon className="h-4 w-4 me-2" />
                  {t(`patrimoine.types.${typeOption.value}`, typeOption.label)}
                  {typeOption.count > 0 && (
                    <Badge variant="secondary" className="ms-2 text-xs">
                      {typeOption.count}
                    </Badge>
                  )}
                </Button>
              );
            })}

            {/* Statut de protection (2026-12-04) */}
            <Button aria-pressed={filterProtection === 'unesco'} variant={filterProtection === 'unesco' ? 'default' : 'outline'} size="sm" className="min-h-[44px]" onClick={() => basculerProtection('unesco')}>
              <Globe2 className="h-4 w-4 me-2" aria-hidden="true" />
              {t('patrimoine.protection.filtreUnesco', 'Patrimoine mondial (UNESCO)')}
            </Button>
            <Button aria-pressed={filterProtection === 'protege'} variant={filterProtection === 'protege' ? 'default' : 'outline'} size="sm" className="min-h-[44px]" onClick={() => basculerProtection('protege')}>
              <ShieldCheck className="h-4 w-4 me-2" aria-hidden="true" />
              {t('patrimoine.protection.filtreProtege', 'Sites protégés')}
            </Button>
          </div>
        </div>

        {/* Message d'erreur */}
        {error && (
          <Card className="mb-8 border-destructive">
            <CardContent className="flex items-center gap-4 py-4">
              <AlertCircle className="h-8 w-8 text-destructive" />
              <div>
                <p className="font-semibold">{t('common.error', 'Erreur')}</p>
                <p className="text-muted-foreground">{error}</p>
              </div>
              <Button variant="outline" onClick={() => refetch()} className="ms-auto">
                {t('common.retry', 'Réessayer')}
              </Button>
            </CardContent>
          </Card>
        )}

        {/* Carte interactive avec Suspense (cible du lien « voir sur la carte » d'une wilaya) */}
        <div id="carte-patrimoine" className="mb-12 scroll-mt-24">
          <div className="flex items-center gap-2 mb-6">
            <Compass className="h-6 w-6 text-primary" />
            <h2 className="text-2xl font-bold font-serif">
              {t('sections.heritage.map.explore', 'Explorer la carte')}
            </h2>
          </div>
          {/* Économie de données (2G, mode « économiser les données ») : carte au toucher (audit V11 OUT-11) */}
          <CarteALaDemande hauteur="h-80">
            <Suspense fallback={<MapSkeleton />}>
              <CarteExploration type={filterType} />
            </Suspense>
          </CarteALaDemande>
        </div>

        <Suspense fallback={null}>
          <DecouvrirPatrimoine />
        </Suspense>

        {/* Grille des sites (cible du bouton « Choisir un lieu » de l'encadré du bas) */}
        <div id="sites-patrimoine" className="mb-12 scroll-mt-24">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-2xl font-bold font-serif">
              {t('sections.heritage.otherSites', 'Sites patrimoniaux')}
            </h2>
            <Badge variant="secondary">
              {t('patrimoine.sitesCount', { count: totalSites, defaultValue_one: '{{count}} site', defaultValue_other: '{{count}} sites', defaultValue: '{{count}} sites' })}
            </Badge>
          </div>

          {loading ? (
            <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
              {[...Array(6)].map((_, i) => (
                <SiteCardSkeleton key={i} />
              ))}
            </div>
          ) : filteredSites.length === 0 ? (
            <Card className="text-center py-12">
              <CardContent>
                <MapPin className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-xl font-semibold mb-2">
                  {t('sections.heritage.noResults', 'Aucun site trouvé')}
                </h3>
                <p className="text-muted-foreground">
                  {t('sections.heritage.tryDifferentSearch', 'Essayez une autre recherche ou réinitialisez les filtres')}
                </p>
                <Button variant="outline" className="mt-4" onClick={() => { setSearchQuery(''); setFilterType(null); }}>
                  {t('common.reset', 'Réinitialiser')}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-8 md:grid-cols-2 lg:grid-cols-3">
              {filteredSites.map((site) => (
                <Card key={site.id_lieu} className="overflow-hidden hover-lift group">
                  <div className="aspect-video relative overflow-hidden">
                    <img
                      src={optimizeImageUrl(getMainImage(site), 640)}
                      alt={getLocalizedText(site.nom, lang)}
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                    {site.DetailLieu?.noteMoyenne && (
                      <Badge className="absolute top-2 end-2 bg-yellow-500/90">
                        <Star className="h-3 w-3 me-1 fill-current" />
                        {Number(site.DetailLieu.noteMoyenne).toFixed(1)}
                      </Badge>
                    )}
                    {site.qrcodes && site.qrcodes.length > 0 && (
                      <Badge variant="secondary" className="absolute top-2 start-2">
                        <QrCode className="h-3 w-3 me-1" />
                        QR
                      </Badge>
                    )}
                  </div>
                  <CardHeader>
                    {/* Nom sur deux lignes, le type passe sous le nom à côté du lieu : le nom n'est
                        plus coupé par le badge (audit V11 UX-16) */}
                    <div className="space-y-1">
                      <CardTitle className="font-serif line-clamp-2">
                        {getLocalizedText(site.nom, lang)}
                      </CardTitle>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1 min-w-0">
                          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            {(lang === 'ar' && site.wilaya?.nom) || (site.wilaya as any)?.wilaya_name_ascii || (site.commune as any)?.commune_name_ascii || getLocalizedText(site.adresse, lang)}
                          </span>
                        </span>
                        <Badge variant="outline">
                          {t(`patrimoine.types.${site.typePatrimoine || 'autre'}`, t('patrimoine.types.autre', 'Site'))}
                        </Badge>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* Pas de texte provisoire (« Description à venir... ») : rien si la description manque */}
                    {getLocalizedText(site.DetailLieu?.description, lang) && (
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {getLocalizedText(site.DetailLieu?.description, lang)}
                      </p>
                    )}

                    {/* Stats rapides */}
                    <div className="flex flex-wrap gap-2 text-xs">
                      {site.monuments && site.monuments.length > 0 && (
                        <Badge variant="secondary">
                          <Landmark className="h-3 w-3 me-1" />
                          {t('patrimoine.card.monuments', { count: site.monuments.length, defaultValue_one: '{{count}} monument', defaultValue_other: '{{count}} monuments', defaultValue: '{{count}} monuments' })}
                        </Badge>
                      )}
                      {site.vestiges && site.vestiges.length > 0 && (
                        <Badge variant="secondary">
                          <Building2 className="h-3 w-3 me-1" />
                          {t('patrimoine.card.vestiges', { count: site.vestiges.length, defaultValue_one: '{{count}} vestige', defaultValue_other: '{{count}} vestiges', defaultValue: '{{count}} vestiges' })}
                        </Badge>
                      )}
                      {site.services && site.services.filter(s => s.disponible).length > 0 && (
                        <Badge variant="secondary">
                          {t('patrimoine.card.services', { count: site.services.filter(s => s.disponible).length, defaultValue_one: '{{count}} service', defaultValue_other: '{{count}} services', defaultValue: '{{count}} services' })}
                        </Badge>
                      )}
                    </div>

                    {/* Horaires si disponibles */}
                    {site.DetailLieu?.horaires && (
                      <div className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Clock className="h-4 w-4" />
                        <span>{getLocalizedText(site.DetailLieu.horaires, lang)}</span>
                      </div>
                    )}

                    <div className="flex gap-2">
                      <Button asChild className="flex-1 w-full btn-hover">
                        <Link
                          to={`/patrimoine/${site.id_lieu}`}
                          aria-label={`${t('sections.heritage.discover', 'Découvrir')} : ${getLocalizedText(site.nom, lang)}`}
                        >
                          <Eye className="h-4 w-4 me-2" aria-hidden="true" />
                          {t('sections.heritage.discover', 'Découvrir')}
                        </Link>
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {hasNextPage && !loading && (
            <div className="mt-8 flex justify-center">
              <Button variant="outline" size="lg" onClick={() => fetchNextPage()} disabled={isFetchingNextPage}>
                {isFetchingNextPage && <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />}
                {t('common.loadMore', 'Voir plus')}
              </Button>
            </div>
          )}
        </div>

        {/* Section informative */}
        <Card className="text-center p-8 bg-gradient-to-br from-primary/5 to-secondary/5">
          <div className="space-y-4">
            <MapPin className="h-16 w-16 text-primary mx-auto" />
            <h3 className="text-2xl font-semibold font-serif">
              {t('sections.heritage.planVisit.title', 'Planifiez votre visite')}
            </h3>
            {/* Avant : « Commencer l'exploration » remontait en haut de page et « Guide pratique » menait à
                « À propos » : le planificateur restait introuvable (audit V11 UX-5) */}
            <p className="text-muted-foreground max-w-2xl mx-auto">
              {t('sections.heritage.planVisit.comment', 'Ouvrez un lieu, puis touchez « Planifier votre visite » : le site trace votre parcours avec les lieux à voir autour, selon votre temps.')}
            </p>
            <div className="flex flex-col sm:flex-row justify-center gap-3">
              <Button size="lg" className="w-full sm:w-auto whitespace-normal"
                onClick={() => document.getElementById('sites-patrimoine')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                {t('sections.heritage.planVisit.choisir', 'Choisir un lieu')}
              </Button>
              <Button asChild size="lg" variant="outline" className="w-full sm:w-auto whitespace-normal">
                <Link to="/patrimoine/services">
                  {t('servicesVisiteurs.menu', 'Services aux visiteurs')}
                </Link>
              </Button>
            </div>
          </div>
        </Card>
      </main>

      <Footer />
    </div>
  );
};

export default Patrimoine;
