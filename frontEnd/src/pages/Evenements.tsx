/**
 * Evenements.tsx - Page de listing des événements refactorisée
 * Avec lazy loading des images et composants séparés
 */
import MissionModule from '@/components/shared/MissionModule';
import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { tarificationDe } from '@/utils/tarifEvenement';
import PrixEtranger from '@/components/event/PrixEtranger';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select';
import {
  Calendar, MapPin, Users, Search, ArrowRight,
  RefreshCw, X
} from 'lucide-react';

// Composants partagés
import { 
  LazyImage, 
  LoadingSkeleton, 
  EmptyState, 
  Pagination
} from '@/components/shared';
import ErrorBoundary from '@/components/shared/ErrorBoundary';
import SEOHead from '@/components/SEOHead';

// Hook personnalisé
import { useEvenements } from '@/hooks/useEvenements';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useFormatDate } from '@/hooks/useFormatDate';
import { statutAffiche, echeanceEvenement, libelleEcheance, bornesPeriode, type PeriodeEvenements } from '@/utils/statutEvenement';
import { useWilayas, formatWilayaName } from '@/hooks/useGeographie';
import { evenementPath } from '@/utils/slug';
import { partiesEvenement } from '@/utils/dateHeureEvenement';
import { getLocalizedText } from '@/utils/getLocalizedText';
import type { Evenement } from '@/types/models/evenement.types';

// Types d'événements — labels resolved via t() in JSX
const EVENT_TYPE_VALUES = ['tous', 'exposition', 'concert', 'festival', 'conference', 'atelier', 'spectacle'];
const STATUS_OPTION_VALUES = ['tous', 'a_venir', 'en_cours', 'termine'];
const PERIODE_VALUES: PeriodeEvenements[] = ['tous', 'weekend', 'mois'];

// Lien « étiré » : le titre porte le lien, son ::after couvre toute la carte (cliquable + crawlable)
const STRETCHED_LINK_CLASS =
  'after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring';

// Composant carte d'événement
interface EventCardProps {
  /** Carte de la liste : le serveur envoie les textes déjà traduits, getLocalizedText gère les deux formes */
  event: Evenement;
}

const EventCard: React.FC<EventCardProps> = React.memo(({ event }) => {
  const { t, i18n } = useTranslation();
  // Échéance lisible par le public (« Demain », « Dans 4 jours », « Terminé ») au lieu du statut
  // interne « Publié » (audit V11 UX-17)
  const termine = statutAffiche(event.statut, event.date_debut, event.date_fin) === 'termine';
  const echeance = termine ? { cle: 'termine' as const } : echeanceEvenement(event.date_debut, event.date_fin);
  const libelleQuand = libelleEcheance(echeance, t);
  const { formatPrice } = useLocalizedNumber();
  const { formatDate } = useFormatDate();
  const eventTitle = getLocalizedText(event.nom_evenement, i18n.language);
  const nomLieu = getLocalizedText(event.Lieu?.nom, i18n.language);
  const eventUrl = evenementPath(Number(event.id_evenement), event.nom_evenement);

  const capacityPercentage = event.capacite_max
    ? Math.round((event.nombre_inscrits || 0) / event.capacite_max * 100)
    : 0;

  return (
    <Card className="relative overflow-hidden hover:shadow-lg transition-all cursor-pointer group">
      {/* Image avec lazy loading */}
      <div className="relative h-48 overflow-hidden">
        <LazyImage
          containerClassName="h-full"
          src={event.image_url || '/images/placeholder-event.svg'}
          maxWidth={640}
          alt={eventTitle}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
          fallback="/images/placeholder-event.svg"
        />
        
        {/* Échéance */}
        {libelleQuand && (
          <div className="absolute top-3 start-3">
            <Badge variant={termine ? 'secondary' : 'default'} data-testid="echeance-evenement">{libelleQuand}</Badge>
          </div>
        )}

        {/* Date badge */}
        {event.date_debut && (
          <div className="absolute bottom-3 end-3 bg-background/95 backdrop-blur-sm rounded-lg px-3 py-2 shadow-lg">
            <div className="text-center">
              <div className="text-xl font-bold leading-none">
                {Number(partiesEvenement(event.date_debut).date.slice(8))}
              </div>
              <div className="text-xs uppercase text-muted-foreground">
                {formatDate(event.date_debut, { month: 'short' })}
              </div>
            </div>
          </div>
        )}
      </div>

      <CardContent className="p-4">
        <h3 className="font-semibold text-lg line-clamp-2 mb-2 group-hover:text-primary transition-colors">
          <Link to={eventUrl} className={STRETCHED_LINK_CLASS}>
            {eventTitle}
          </Link>
        </h3>

        <div className="space-y-2 text-sm text-muted-foreground">
          {/* Lieu */}
          {nomLieu && (
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 flex-shrink-0" />
              <span className="truncate">{nomLieu}</span>
            </div>
          )}

          {/* Date */}
          {event.date_debut && (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 flex-shrink-0" />
              <span>
                {formatDate(event.date_debut, { day: 'numeric', month: 'short', year: 'numeric' })}
                {event.date_fin && event.date_fin !== event.date_debut && (
                  <> - {formatDate(event.date_fin, { day: 'numeric', month: 'short', year: 'numeric' })}</>
                )}
              </span>
            </div>
          )}

          {/* Capacité */}
          {event.capacite_max && (
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="h-4 w-4" />
                  <span>{event.nombre_inscrits || 0} / {event.capacite_max}</span>
                </div>
                {capacityPercentage >= 90 && (
                  <Badge variant="destructive" className="text-xs">
                    {t('events.almostFull', 'Presque complet')}
                  </Badge>
                )}
              </div>
              <Progress value={capacityPercentage} className="h-1.5" />
            </div>
          )}
        </div>

        {/* Prix */}
        <div className="mt-4 flex items-center justify-between">
          <div className="flex flex-col">
            {tarificationDe(event).mode === 'profil' ? (
              <span className="text-sm font-medium text-primary">{t('events.tarif.selonProfil', 'Tarif selon votre profil')}</span>
            ) : !Number(event.tarif) ? (
              <Badge variant="secondary">{t('events.free', 'Gratuit')}</Badge>
            ) : (
              <span className="font-semibold text-primary">{formatPrice(Number(event.tarif))}</span>
            )}
            <PrixEtranger event={event} className="text-xs text-muted-foreground" />
          </div>
          
          <Button asChild variant="ghost" size="sm" className="group-hover:bg-primary group-hover:text-primary-foreground">
            <Link
              to={eventUrl}
              tabIndex={-1}
              aria-label={`${t('common.viewDetails', 'Voir les détails')} : ${eventTitle}`}
            >
              {t('common.viewDetails', 'Voir')}
              <ArrowRight className="h-4 w-4 ms-1 rtl:-scale-x-100" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
});

// Composant principal
const Evenements: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [searchParams] = useSearchParams();

  // États des filtres
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('tous');
  const [typeFilter, setTypeFilter] = useState('tous');
  // Wilaya et période (audit V11 UX-17) ; les événements passés restent visibles (choix du propriétaire)
  const [wilayaFilter, setWilayaFilter] = useState('toutes');
  const [periodeFilter, setPeriodeFilter] = useState<PeriodeEvenements>('tous');
  const { wilayas, loading: wilayasLoading } = useWilayas();

  // Lire le query param ?type=X (depuis la sous-nav du Header)
  useEffect(() => {
    const typeParam = searchParams.get('type');
    if (typeParam) {
      setTypeFilter(typeParam);
    } else {
      setTypeFilter('tous');
    }
  }, [searchParams]);

  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  // Hook personnalisé
  const {
    evenements,
    loading,
    error,
    pagination,
    changePage,
    refresh
  } = useEvenements({
    search: debouncedSearch,
    statut: statusFilter !== 'tous' ? statusFilter : undefined,
    type: typeFilter !== 'tous' ? typeFilter : undefined,
    wilayaId: wilayaFilter !== 'toutes' ? Number(wilayaFilter) : undefined,
    ...bornesPeriode(periodeFilter),
  });

  // Reset des filtres
  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('tous');
    setTypeFilter('tous');
    setWilayaFilter('toutes');
    setPeriodeFilter('tous');
  };

  const hasActiveFilters = searchQuery || statusFilter !== 'tous' || typeFilter !== 'tous'
    || wilayaFilter !== 'toutes' || periodeFilter !== 'tous';

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={t('events.title', 'Événements culturels')}
        description={t('events.subtitle', 'Découvrez les événements culturels à travers l\'Algérie — festivals, concerts, expositions, conférences.')}
        type="website"
        keywords={['événements culturels', 'festival Algérie', 'concerts Algérie', 'expositions', 'culture algérienne', 'agenda culturel']}
      />
      <Header />

      <main className="container py-8">
        <MissionModule module="evenements" />
        {/* En-tête */}
        <div className="text-center mb-12">
          <h1 className="text-4xl font-bold tracking-tight font-serif mb-4">
            {t('events.title', 'Événements culturels')}
          </h1>
          <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
            {t('events.subtitleShort', 'Découvrez les événements culturels à travers l\'Algérie')}
          </p>
        </div>

        {/* Filtres */}
        <Card className="mb-8">
          <CardContent className="p-4">
            <div className="flex flex-col lg:flex-row gap-3">
              {/* Recherche */}
              <div className="relative flex-1">
                <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                <Input
                  aria-label={t('events.searchPlaceholder', 'Rechercher un événement...')}
                  placeholder={t('events.searchPlaceholder', 'Rechercher un événement...')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="ps-9"
                />
              </div>

              {/* Listes : deux par ligne sur téléphone */}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              {/* Filtre période */}
              <Select value={periodeFilter} onValueChange={(v) => setPeriodeFilter(v as PeriodeEvenements)}>
                <SelectTrigger className="w-full sm:w-[160px]" aria-label={t('events.filters.period', 'Quand ?')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODE_VALUES.map((periode) => (
                    <SelectItem key={periode} value={periode}>
                      {periode === 'tous'
                        ? t('events.filters.anyDate', 'Toutes les dates')
                        : periode === 'weekend'
                          ? t('events.filters.weekend', 'Ce week-end')
                          : t('events.filters.month', 'Ce mois-ci')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Filtre wilaya */}
              <Select value={wilayaFilter} onValueChange={setWilayaFilter} disabled={wilayasLoading && wilayas.length === 0}>
                <SelectTrigger className="w-full sm:w-[180px]" aria-label={t('events.filters.wilaya', 'Wilaya')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="toutes">{t('events.filters.allWilayas', 'Toutes les wilayas')}</SelectItem>
                  {wilayas.map((w) => (
                    <SelectItem key={w.id_wilaya} value={String(w.id_wilaya)}>
                      {formatWilayaName(w, i18n.language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Filtre statut */}
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full sm:w-[150px]" aria-label={t('common.status', 'Statut')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STATUS_OPTION_VALUES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {status === 'tous'
                        ? t('common.all', 'Tous')
                        : t(`events.statuses.${status}`, status)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Filtre type */}
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-full sm:w-[180px]" aria-label={t('common.type', 'Type')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EVENT_TYPE_VALUES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {type === 'tous'
                        ? t('common.allTypes', 'Tous les types')
                        : t(`events.types.${type}`, type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              </div>

              {/* Boutons */}
              <div className="flex gap-2">
                {hasActiveFilters && (
                  <Button variant="ghost" size="icon" onClick={resetFilters} aria-label={t('common.resetFilters', 'Réinitialiser les filtres')}>
                    <X className="h-4 w-4" />
                  </Button>
                )}
                <Button variant="outline" size="icon" onClick={refresh} aria-label={t('common.refresh', 'Actualiser')}>
                  <RefreshCw className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Contenu */}
        <ErrorBoundary>
          {loading ? (
            <LoadingSkeleton type="card" count={6} />
          ) : error ? (
            <Card className="p-8 text-center">
              <p className="text-destructive mb-4">{error}</p>
              <Button onClick={refresh}>{t('common.retry', 'Réessayer')}</Button>
            </Card>
          ) : evenements.length === 0 ? (
            <EmptyState
              type="events"
              title={t('events.noResults', 'Aucun événement trouvé')}
              description={t('events.noResultsDesc', 'Essayez de modifier vos critères de recherche')}
              action={hasActiveFilters ? {
                label: t('common.resetFilters', 'Réinitialiser les filtres'),
                onClick: resetFilters
              } : undefined}
            />
          ) : (
            <>
              {/* Stats */}
              <div className="mb-6 text-sm text-muted-foreground">
                {t('events.resultsFound', {
                  count: pagination?.total || evenements.length,
                  defaultValue_one: '{{count}} événement trouvé',
                  defaultValue_other: '{{count}} événements trouvés',
                  defaultValue: '{{count}} événements trouvés',
                })}
              </div>

              {/* Grille des événements */}
              <h2 className="sr-only">{t('events.resultsHeading', 'Liste des événements')}</h2>
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {evenements.map((event) => (
                  <EventCard
                    key={event.id_evenement}
                    event={event}
                  />
                ))}
              </div>

              {/* Pagination */}
              {pagination && pagination.totalPages > 1 && (
                <div className="mt-8">
                  <Pagination
                    currentPage={pagination.currentPage}
                    totalPages={pagination.totalPages}
                    onPageChange={changePage}
                  />
                </div>
              )}
            </>
          )}
        </ErrorBoundary>
      </main>

      <Footer />
    </div>
  );
};

export default Evenements;
