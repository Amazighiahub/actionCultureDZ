import { getLocalizedText } from '@/utils/getLocalizedText';
/**
 * AdminPatrimoineTab - Onglet de gestion du patrimoine
 * Utilise useDashboardAdmin
 */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { messageErreurServeur } from '@/utils/erreurServeur';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import AdminStatusFilter from '@/components/admin/AdminStatusFilter';
import {
  Search, Edit, Trash2, Eye, RefreshCw,
  MapPin, Award, X, Landmark, AlertCircle, FileSpreadsheet, Download
} from 'lucide-react';

import {
  LazyImage,
  ConfirmDialog,
  EmptyState,
  LoadingSkeleton,
  StatusBadge
} from '@/components/shared';

import { useDashboardAdmin } from '@/hooks/useDashboardAdmin';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { getAssetUrl } from '@/helpers/assetUrl';
import { Pagination } from '@/components/shared/Pagination';
import { useListeServeur, filtreChoisi, termeRecherche } from '@/hooks/useListeServeur';
import { adminService } from '@/services/admin.service';
import { useToast } from '@/components/ui/use-toast';
import ImportReleveDialog from '@/components/admin/ImportReleveDialog';
import ImportGeoAlgeriaDialog from '@/components/admin/ImportGeoAlgeriaDialog';
import PropositionsPatrimoine from './PropositionsPatrimoine';
import { TYPES_PATRIMOINE } from '@/utils/typesPatrimoine';

// Filtre par type : « tous » puis les types de patrimoine, dans l'ordre des formulaires (liste commune, audit V11 COD-9)
const TYPE_OPTIONS = ['tous', ...TYPES_PATRIMOINE];

const AdminPatrimoineTab: React.FC = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { toast } = useToast();
  const currentLang = i18n.language || 'fr';

  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('tous');
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<number | null>(null);
  const [selectedItemName, setSelectedItemName] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  // Lieux GeoAlgeria (OpenStreetMap, Wikidata), importés en brouillon puis publiés (2026-11-17)
  const [importGeoOpen, setImportGeoOpen] = useState(false);

  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  const {
    patrimoineItems,
    loadingPatrimoine,
    errorPatrimoine,
    loadPatrimoineItems,
    refreshAll
  } = useDashboardAdmin('patrimoine');

  const totalPages = patrimoineItems?.pagination?.pages ?? 1;
  const { page, setPage } = useListeServeur(
    { q: termeRecherche(debouncedSearch), typePatrimoine: filtreChoisi(typeFilter) },
    loadPatrimoineItems, totalPages
  );

  // Recherche et type sont filtrés par le serveur, sur tous les sites
  const filteredPatrimoines = patrimoineItems?.items || [];

  const hasActiveFilters = searchQuery || typeFilter !== 'tous';

  const resetFilters = () => {
    setSearchQuery('');
    setTypeFilter('tous');
  };

  const handleView = (id: number) => {
    navigate(`/patrimoine/${id}`, { state: { from: '/admin/dashboard?tab=patrimoine' } });
  };

  const handleDelete = (id: number, nom: string) => {
    setSelectedItemId(id);
    setSelectedItemName(nom);
    setDeleteConfirmOpen(true);
  };

  const confirmDelete = async () => {
    if (selectedItemId) {
      setIsDeleting(true);
      try {
        await adminService.deletePatrimoine(selectedItemId);
        toast({ title: t('admin.patrimoine.deleted', 'Site supprimé avec succès') });
        refreshAll();
      } catch (error) {
        // Le serveur explique le refus (ex. site qui accueille des événements)
        toast({
          title: t('common.error', 'Une erreur est survenue'),
          description: messageErreurServeur(error, t('common.deleteError', 'Impossible de supprimer')),
          variant: 'destructive',
        });
      } finally {
        setIsDeleting(false);
        setDeleteConfirmOpen(false);
        setSelectedItemId(null);
        setSelectedItemName('');
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Landmark className="h-6 w-6" />
            {t('admin.patrimoine.title', 'Gestion du patrimoine')}
          </h2>
          <p className="text-muted-foreground">
            {t('admin.patrimoine.count', '{{count}} site(s)', { count: patrimoineItems?.pagination?.total ?? filteredPatrimoines.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setImportOpen(true)}>
            <FileSpreadsheet className="h-4 w-4 me-2" />
            {t('admin.patrimoine.import.title', 'Importer un relevé Excel')}
          </Button>
          <Button variant="outline" onClick={() => setImportGeoOpen(true)}>
            <Download className="h-4 w-4 me-2" />
            {t('admin.patrimoine.geo.titre', 'Importer des lieux (GeoAlgeria)')}
          </Button>
          <Button variant="outline" onClick={refreshAll}>
            <RefreshCw className="h-4 w-4 me-2" />
            {t('common.refresh', 'Actualiser')}
          </Button>
          {/* Fiches du patrimoine immatériel (2026-12-04) */}
          <Button variant="secondary" onClick={() => navigate('/admin/patrimoine-vivant')}>
            {t('patrimoineVivant.admin.titre', 'Patrimoine vivant : fiches')}
          </Button>
        </div>
      </div>

      {/* Propositions de modification à relire (affiché seulement s'il y en a) */}
      <PropositionsPatrimoine />

      {/* Filtres */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="relative flex-1">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('admin.patrimoine.searchPlaceholder', 'Rechercher un site...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ps-9"
              />
            </div>

            <AdminStatusFilter
              value={typeFilter}
              onChange={setTypeFilter}
              options={TYPE_OPTIONS}
              placeholder={t('common.type', 'Type')}
              translationPrefix="patrimoine.types"
              allLabel={t('common.allTypes', 'Tous les types')}
            />

            <div className="flex gap-2">
              {hasActiveFilters && (
                <Button variant="ghost" size="icon" onClick={resetFilters} aria-label={t('common.resetFilters', 'Réinitialiser les filtres')}>
                  <X className="h-4 w-4" />
                </Button>
              )}
              <Button variant="outline" size="icon" onClick={refreshAll} aria-label={t('common.refresh', 'Actualiser')}>
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Liste */}
      {loadingPatrimoine ? (
        <LoadingSkeleton type="card" count={6} />
      ) : errorPatrimoine ? (
        <Card className="p-8 text-center">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <p className="text-destructive mb-4">{errorPatrimoine}</p>
          <Button onClick={refreshAll}>
            <RefreshCw className="h-4 w-4 me-2" />
            {t('common.retry', 'Réessayer')}
          </Button>
        </Card>
      ) : filteredPatrimoines.length === 0 ? (
        <EmptyState
          type="locations"
          title={t('admin.patrimoine.noResults', 'Aucun site trouvé')}
          description={t('admin.patrimoine.noResultsDesc', 'Aucun site ne correspond à vos critères')}
          action={hasActiveFilters ? {
            label: t('common.resetFilters', 'Réinitialiser'),
            onClick: resetFilters
          } : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredPatrimoines.map((item: any) => {
            const nom = getLocalizedText(item.nom, currentLang, 'Sans nom');
            const wilaya = (item.wilaya as any)?.wilaya_name_ascii || item.wilaya?.nom || (item.Commune?.Daira?.Wilaya as any)?.wilaya_name_ascii || item.Commune?.Daira?.Wilaya?.nom || '';
            const type: string = item.type || item.typePatrimoine || '';
            const imageUrl = item.image_url || item.medias?.[0]?.url;

            return (
              <Card key={item.id_patrimoine || item.id_lieu || item.id} className="overflow-hidden hover:shadow-md transition-shadow">
                <div className="relative h-40">
                  <LazyImage
                    containerClassName="h-full"
                    src={imageUrl ? getAssetUrl(imageUrl) : '/images/placeholder-patrimoine.svg'}
                    alt={nom}
                    className="w-full h-full object-cover"
                    fallback="/images/placeholder-patrimoine.svg"
                  />
                  <div className="absolute top-2 start-2 flex gap-2">
                    <StatusBadge status={item.statut || 'en_attente'} size="sm" />
                    {item.est_unesco && (
                      <Badge className="bg-blue-500 text-white gap-1">
                        <Award className="h-3 w-3" />
                        UNESCO
                      </Badge>
                    )}
                  </div>
                </div>

                <CardContent className="p-4 space-y-3">
                  <div>
                    <h4 className="font-semibold truncate">{nom || t('common.noName', 'Sans nom')}</h4>
                    <div className="flex items-center gap-1 mt-1 text-sm text-muted-foreground">
                      {wilaya && <><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{wilaya}</span></>}
                      {type && <><span>·</span><span>{t(`patrimoine.types.${type}`, type)}</span></>}
                    </div>
                  </div>

                  {/* Actions visibles */}
                  <div className="flex gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 text-xs"
                      onClick={() => handleView(item.id_patrimoine || item.id_lieu || item.id)}
                    >
                      <Eye className="h-3 w-3 me-1" />
                      {t('common.view', 'Voir')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 text-xs"
                      onClick={() => navigate(`/admin/patrimoine/modifier/${item.id_patrimoine || item.id_lieu || item.id}`)}
                    >
                      <Edit className="h-3 w-3 me-1" />
                      {t('common.edit', 'Modifier')}
                    </Button>
                    <Button aria-label={t('a11y.supprimer', 'Supprimer')}
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 p-0 text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => handleDelete(item.id_patrimoine || item.id_lieu || item.id, nom)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Pagination currentPage={page} totalPages={totalPages} onPageChange={setPage} />

      <ImportReleveDialog open={importOpen} onOpenChange={setImportOpen} onImported={refreshAll} />
      <ImportGeoAlgeriaDialog open={importGeoOpen} onOpenChange={setImportGeoOpen} onImported={refreshAll} />

      {/* Dialog suppression */}
      <ConfirmDialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => !isDeleting && setDeleteConfirmOpen(open)}
        title={t('admin.patrimoine.deleteDialog.title', 'Supprimer le site')}
        description={t('admin.patrimoine.deleteDialog.description', 'Voulez-vous supprimer "{{name}}" ? Cette action est irréversible.', { name: selectedItemName })}
        confirmLabel={t('common.delete', 'Supprimer')}
        variant="destructive"
        loading={isDeleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
};

export default AdminPatrimoineTab;
