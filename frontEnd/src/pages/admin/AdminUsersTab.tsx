/**
 * AdminUsersTab - Gestion des utilisateurs
 * Utilise useDashboardAdmin
 */
import React, { Suspense, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/components/ui/use-toast';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import AdminStatusFilter from '@/components/admin/AdminStatusFilter';
import {
  Users, Search, CheckCircle, XCircle,
  MoreVertical, Mail, Shield, Trash2, RefreshCw, X, AlertCircle, UserCheck, UserX, MailCheck, Bell, Briefcase
} from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import MotifRefusDialog from '@/components/admin/MotifRefusDialog';
import { SECTEUR_TYPE_USER_MAP } from '@/types/models/auth.types';
import { messageErreurServeur } from '@/utils/erreurServeur';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import {
  LazyImage,
  EmptyState,
  LoadingSkeleton,
  StatusBadge,
  ConfirmDialog
} from '@/components/shared';

import { useDashboardAdmin } from '@/hooks/useDashboardAdmin';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useFormatDate } from '@/hooks/useFormatDate';
import { adminService } from '@/services/admin.service';
import { Pagination } from '@/components/shared/Pagination';
import { useListeServeur, filtreChoisi, termeRecherche } from '@/hooks/useListeServeur';

// Helper pour extraire le texte d'un champ multilingue {fr, ar, en} ou string
import { getLocalizedText } from '@/utils/getLocalizedText';

// Types de filtres
const STATUS_OPTIONS = ['tous', 'actif', 'en_attente_validation', 'inactif', 'suspendu', 'banni'];
const VALIDATION_OPTIONS = ['tous', 'en_attente', 'valide', 'rejete'];

// La colonne statut_validation n'existe plus (fusionnée dans statut, migration 20260312) :
// l'état de validation se déduit du statut du compte
const etatValidation = (user: { statut?: string; statut_validation?: string; demande_pro_le?: string | null }): string =>
  // Visiteur qui demande à devenir professionnel (« Devenir professionnel ») : à valider si son compte est
  // actif (un compte suspendu ne peut pas être validé, audit V14 M9)
  (user.demande_pro_le && user.statut === 'actif' ? 'en_attente' : '')
  || user.statut_validation
  || (user.statut === 'en_attente_validation' ? 'en_attente'
    : user.statut === 'actif' ? 'valide'
    : user.statut === 'rejete' ? 'rejete' : (user.statut || ''));
// Types de compte et leur identifiant en base (le serveur filtre par identifiant)
const TYPES_COMPTE: Record<string, number> = { visiteur: 1, ecrivain: 2, journaliste: 3, scientifique: 4, acteur: 5, artiste: 6, artisan: 7, realisateur: 8, musicien: 9, photographe: 10, danseur: 11, sculpteur: 12, autre: 13, poete: 14, conteur: 15, administrateur: 29 };
const TYPE_OPTIONS = ['tous', ...Object.keys(TYPES_COMPTE)];
// Validation : déduite du statut du compte
const STATUT_DE_VALIDATION: Record<string, string> = { en_attente: 'en_attente_validation', valide: 'actif', rejete: 'rejete' };

// Contrôle d'accès séparé du contenu : un return avant les hooks du contenu faisait
// varier leur nombre d'un rendu à l'autre (règle des hooks React, risque de plantage)
// Fenêtre d'envoi (notification sur le site + e-mail), ouverte pour une seule personne
const AdminNotificationsModal = React.lazy(() => import('./AdminNotificationsModal'));

const AdminUsersTab: React.FC = () => {
  const { isAdmin } = useAuth();
  if (!isAdmin) return <Navigate to="/" replace />;
  return <AdminUsersTabContent />;
};

const AdminUsersTabContent: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { formatDate } = useFormatDate();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('tous');
  const [typeFilter, setTypeFilter] = useState('tous');
  const [validationFilter, setValidationFilter] = useState('tous');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [bulkProcessing, setBulkProcessing] = useState(false);
  // Refus d'un professionnel : le motif lui est envoyé
  const [proARefuser, setProARefuser] = useState<number | null>(null);
  const [notifying, setNotifying] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{ open: boolean; userId?: number }>({ open: false });
  const [confirmSuspend, setConfirmSuspend] = useState<{ open: boolean; userId?: number }>({ open: false });
  // Changer le type de compte (ex. inscrite comme visiteuse, ou dans le mauvais métier)
  // Métier d'après son identifiant (demande « Devenir professionnel »)
  const nomTypeCompte = (id?: number | null) => {
    const cle = Object.keys(SECTEUR_TYPE_USER_MAP).find((k) => SECTEUR_TYPE_USER_MAP[k] === Number(id));
    return cle ? t(`auth.sectors.${cle}`, cle) : t('admin.users.professionnel', 'professionnel');
  };
  const [typeCompte, setTypeCompte] = useState<{ userId: number; nom: string; typeActuel: number } | null>(null);
  const [nouveauType, setNouveauType] = useState<number>(2);
  const [envoiType, setEnvoiType] = useState(false);
  const confirmerType = async () => {
    if (!typeCompte) return;
    setEnvoiType(true);
    try {
      const r = await adminService.changerTypeCompte(typeCompte.userId, nouveauType);
      if (!r.success) throw r;
      toast({
        title: t('admin.users.typeChange', 'Type de compte changé'),
        description: nouveauType === 1
          ? t('admin.users.typeVisiteur', 'Le compte est maintenant un compte visiteur.')
          : t('admin.users.typeAValider', 'Le compte attend maintenant votre validation : validez-le pour lui ouvrir le tableau de bord professionnel.'),
      });
      setTypeCompte(null);
      await loadAllUsers({ page });
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('admin.users.typeEchec', 'Le type n’a pas pu être changé')), variant: 'destructive' });
    } finally {
      setEnvoiType(false);
    }
  };
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  // « Envoyer un email » : destinataire de la fenêtre d'envoi (le menu ne faisait rien)
  const [destinataire, setDestinataire] = useState<{ id: number; nom: string } | null>(null);

  const notifyProfessionals = async () => {
    setNotifying(true);
    try {
      const result = await adminService.broadcastNotification({
        // Texte envoyé dans la langue de l'administrateur qui l'envoie
        title: t('admin.users.notifPros.titre', 'Ajoutez vos œuvres sur Tala DZ !'),
        message: t('admin.users.notifPros.message', 'Bonjour,\n\nNous avons le plaisir de vous informer que vous pouvez désormais ajouter vos œuvres sur notre plateforme Tala DZ.\n\nConnectez-vous à votre espace professionnel et commencez à partager votre travail avec notre communauté.\n\nL’équipe Tala DZ'),
        target: 'professionals',
        type: 'info',
        sendEmail: true
      });
      toast({
        title: t('toasts.success'),
        description: t('admin.users.notifPros.envoyee', { count: result.data?.notified ?? 0, defaultValue: 'Notification envoyée à {{count}} professionnel(s)' })
      });
    } catch {
      toast({
        title: t('toasts.error'),
        description: t('admin.users.notifPros.echec', 'Erreur lors de l’envoi de la notification'),
        variant: 'destructive'
      });
    } finally {
      setNotifying(false);
    }
  };

  const debouncedSearch = useDebouncedValue(searchQuery, 300);

  const {
    allUsers,
    loadingAllUsers,
    errorAllUsers,
    validateUser,
    deleteUser,
    suspendUser,
    reactivateUser,
    verifyEmailManually,
    bulkUserAction,
    loadAllUsers,
    refreshAll
  } = useDashboardAdmin('users');

  const totalPages = allUsers?.pagination?.pages ?? 1;
  const { page, setPage } = useListeServeur({
    search: termeRecherche(debouncedSearch),
    statut: filtreChoisi(statusFilter) ?? STATUT_DE_VALIDATION[validationFilter],
    type_user: TYPES_COMPTE[typeFilter] ? String(TYPES_COMPTE[typeFilter]) : undefined,
  }, loadAllUsers, totalPages);

  const toggleSelectUser = (userId: number) => {
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAll = (checked: boolean) => {
    setSelectedUserIds(checked ? filteredUsers.map((u: any) => u.id_user as number) : []);
  };

  const handleBulkAction = async (action: string) => {
    if (selectedUserIds.length === 0) return;
    if (action === 'delete') {
      setConfirmBulkDelete(true);
      return;
    }
    setBulkProcessing(true);
    try {
      await bulkUserAction(selectedUserIds, action);
      setSelectedUserIds([]);
    } finally {
      setBulkProcessing(false);
    }
  };

  const executeBulkDelete = async () => {
    setBulkProcessing(true);
    setConfirmBulkDelete(false);
    try {
      await bulkUserAction(selectedUserIds, 'delete');
      setSelectedUserIds([]);
    } finally {
      setBulkProcessing(false);
    }
  };

  // Recherche, statut et type sont filtrés par le serveur ; statut et validation choisis ensemble : les deux s'appliquent
  const filteredUsers = React.useMemo(() => (allUsers?.items || []).filter((user: any) =>
    validationFilter === 'tous' || etatValidation(user) === validationFilter
  ), [allUsers, validationFilter]);

  const hasActiveFilters = searchQuery || statusFilter !== 'tous' || validationFilter !== 'tous' || typeFilter !== 'tous';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('tous');
    setValidationFilter('tous');
    setTypeFilter('tous');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Users className="h-6 w-6" />
            {t('admin.users.title', 'Gestion des utilisateurs')}
          </h2>
          <p className="text-muted-foreground">
            {t('admin.users.count', '{{count}} utilisateur(s)', { count: allUsers?.pagination?.total ?? filteredUsers.length })}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={notifyProfessionals} disabled={notifying}>
            {notifying ? (
              <RefreshCw className="h-4 w-4 me-2 animate-spin" />
            ) : (
              <Bell className="h-4 w-4 me-2" />
            )}
            {notifying ? t('admin.users.notifPros.envoi', 'Envoi…') : t('admin.users.notifyProfessionals', 'Notifier les professionnels')}
          </Button>
          <Button variant="outline" onClick={refreshAll}>
            <RefreshCw className="h-4 w-4 me-2" />
            {t('common.refresh', 'Actualiser')}
          </Button>
        </div>
      </div>

      {/* Filtres */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 relative">
              <Search className="absolute start-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('admin.users.searchPlaceholder', 'Rechercher par nom, email...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ps-10"
              />
            </div>
            <AdminStatusFilter
              value={statusFilter}
              onChange={setStatusFilter}
              options={STATUS_OPTIONS}
              placeholder={t('common.status', 'Statut')}
              translationPrefix="admin.users.statuses"
            />
            <AdminStatusFilter
              value={validationFilter}
              onChange={setValidationFilter}
              options={VALIDATION_OPTIONS}
              placeholder={t('common.validation', 'Validation')}
              translationPrefix="admin.users.validations"
              allLabel={t('common.allValidations', 'Toutes validations')}
            />
            <AdminStatusFilter
              value={typeFilter}
              onChange={setTypeFilter}
              options={TYPE_OPTIONS}
              placeholder={t('common.type', 'Type')}
              translationPrefix="admin.users.types"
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

      {/* Barre d'actions en masse */}
      {selectedUserIds.length > 0 && (
        <Card className="border-primary bg-primary/5">
          <CardContent className="p-3 flex flex-wrap items-center gap-3">
            <Checkbox
              checked={selectedUserIds.length === filteredUsers.length}
              onCheckedChange={(checked) => handleSelectAll(!!checked)}
              aria-label={t('admin.users.selectAll', 'Tout sélectionner')}
            />
            <span className="text-sm font-medium">
              {t('admin.users.selectedCount', '{{count}} sélectionné(s)', { count: selectedUserIds.length })}
            </span>
            <div className="flex-1" />
            <Button
              size="sm"
              variant="outline"
              disabled={bulkProcessing}
              onClick={() => handleBulkAction('activate')}
            >
              <UserCheck className="h-4 w-4 me-1" />
              {t('admin.users.bulkActivate', 'Activer')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={bulkProcessing}
              onClick={() => handleBulkAction('deactivate')}
            >
              <UserX className="h-4 w-4 me-1" />
              {t('admin.users.bulkDeactivate', 'Désactiver')}
            </Button>
            <Button
              size="sm"
              variant="destructive"
              disabled={bulkProcessing}
              onClick={() => handleBulkAction('delete')}
            >
              <Trash2 className="h-4 w-4 me-1" />
              {t('common.delete', 'Supprimer')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedUserIds([])}
              aria-label={t('admin.users.clearSelection', 'Désélectionner')}
            >
              <X className="h-4 w-4" />
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Liste des utilisateurs */}
      {loadingAllUsers ? (
        <LoadingSkeleton type="table" count={5} />
      ) : errorAllUsers ? (
        <Card className="p-8 text-center">
          <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
          <p className="text-destructive mb-4">{errorAllUsers}</p>
          <Button onClick={refreshAll}>
            <RefreshCw className="h-4 w-4 me-2" />
            {t('common.retry', 'Réessayer')}
          </Button>
        </Card>
      ) : filteredUsers.length === 0 ? (
        <EmptyState
          type="default"
          title={t('admin.users.noUsers', 'Aucun utilisateur')}
          description={t('admin.users.noUsersDesc', 'Aucun utilisateur ne correspond à vos critères de recherche')}
          action={hasActiveFilters ? {
            label: t('common.resetFilters', 'Réinitialiser'),
            onClick: resetFilters
          } : undefined}
        />
      ) : (
        <div className="grid gap-4">
          {filteredUsers.map((user: any) => (
            <Card
              key={user.id_user}
              className={`hover:shadow-md transition-shadow ${selectedUserIds.includes(user.id_user) ? 'ring-2 ring-primary bg-primary/5' : ''}`}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-4">
                  {/* Checkbox */}
                  <Checkbox
                    checked={selectedUserIds.includes(user.id_user)}
                    onCheckedChange={() => toggleSelectUser(user.id_user)}
                    aria-label={t('admin.users.selectUser', 'Sélectionner {{name}}', {
                      name: `${getLocalizedText(user.prenom)} ${getLocalizedText(user.nom)}`
                    })}
                  />
                  {/* Avatar */}
                  {user.photo_url ? (
                    <LazyImage
                      src={user.photo_url}
                      alt={`${getLocalizedText(user.prenom)} ${getLocalizedText(user.nom)}`}
                      className="w-12 h-12 rounded-full object-cover"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center">
                      <Users className="h-6 w-6 text-muted-foreground" />
                    </div>
                  )}

                  {/* Infos */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-medium truncate">
                        {getLocalizedText(user.prenom)} {getLocalizedText(user.nom)}
                      </p>
                      <StatusBadge status={user.statut || 'en_attente'} size="sm" />
                    </div>
                    <p className="text-sm text-muted-foreground truncate">{user.email}</p>
                    <div className="flex items-center gap-2 mt-1">
                      <Badge variant="outline" className="text-xs">
                        {getLocalizedText(user.TypeUser?.nom_type || user.type_user, i18n.language, 'visiteur')}
                      </Badge>
                      {user.demande_pro_le && (
                        <Badge className="bg-amber-100 text-amber-900 text-xs hover:bg-amber-100">
                          {t('admin.users.demandePro', 'Demande : devenir {{metier}}', { metier: nomTypeCompte(user.demande_pro_type) })}
                        </Badge>
                      )}
                      <span className="text-xs text-muted-foreground">
                        {t('admin.users.registeredOn', 'Inscrit le {{date}}', {
                          date: formatDate(user.date_creation || user.date_inscription)
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    {etatValidation(user) === 'en_attente' && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setProARefuser(user.id_user)}
                        >
                          <XCircle className="h-4 w-4 me-1" />
                          {t('common.reject', 'Rejeter')}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => validateUser({ userId: user.id_user, validated: true })}
                        >
                          <CheckCircle className="h-4 w-4 me-1" />
                          {t('common.validate', 'Valider')}
                        </Button>
                      </>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label={t('common.moreOptions', 'Plus d\'options')}>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setDestinataire({
                          id: user.id_user,
                          nom: `${getLocalizedText(user.prenom)} ${getLocalizedText(user.nom)}`.trim() || user.email
                        })}>
                          <Mail className="h-4 w-4 me-2" />
                          {t('admin.users.sendEmail', 'Envoyer un email')}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => {
                          const actuel = Number(user.id_type_user) || 1;
                          setNouveauType(actuel === 1 ? 2 : actuel);
                          setTypeCompte({
                            userId: user.id_user,
                            nom: `${getLocalizedText(user.prenom)} ${getLocalizedText(user.nom)}`.trim() || user.email,
                            typeActuel: actuel,
                          });
                        }}>
                          <Briefcase className="h-4 w-4 me-2" />
                          {t('admin.users.changerType', 'Changer le type de compte')}
                        </DropdownMenuItem>
                        {!user.email_verifie && (
                          <DropdownMenuItem onClick={() => verifyEmailManually({ userId: user.id_user })}>
                            <MailCheck className="h-4 w-4 me-2" />
                            {t('admin.users.verifyEmail', 'Vérifier l\'email')}
                          </DropdownMenuItem>
                        )}
                        {user.statut === 'suspendu' ? (
                          <DropdownMenuItem onClick={() => reactivateUser({ userId: user.id_user })}>
                            <CheckCircle className="h-4 w-4 me-2" />
                            {t('admin.users.reactivate', 'Réactiver')}
                          </DropdownMenuItem>
                        ) : (
                          <DropdownMenuItem
                            onClick={() => setConfirmSuspend({ open: true, userId: user.id_user })}
                          >
                            <Shield className="h-4 w-4 me-2" />
                            {t('admin.users.suspend', 'Suspendre')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive"
                          onClick={() => setConfirmDelete({ open: true, userId: user.id_user })}
                        >
                          <Trash2 className="h-4 w-4 me-2" />
                          {t('common.delete', 'Supprimer')}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <Pagination currentPage={page} totalPages={totalPages} onPageChange={(p) => { setSelectedUserIds([]); setPage(p); }} />
      <ConfirmDialog
        open={confirmDelete.open}
        onOpenChange={(open) => setConfirmDelete({ open })}
        title={t('admin.users.confirmDelete', 'Supprimer cet utilisateur ?')}
        description={t('admin.users.confirmDeleteDesc', 'Le compte sera effacé définitivement. Ses événements à venir seront annulés et les inscrits prévenus. Ses événements passés et ses œuvres resteront sur le site, sans auteur.')}
        variant="destructive"
        confirmLabel={t('common.delete', 'Supprimer')}
        onConfirm={() => {
          if (confirmDelete.userId) deleteUser({ userId: confirmDelete.userId });
          setConfirmDelete({ open: false });
        }}
      />

      <Dialog open={!!typeCompte} onOpenChange={(o) => { if (!o) setTypeCompte(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('admin.users.changerType', 'Changer le type de compte')}</DialogTitle>
            <DialogDescription>{typeCompte?.nom}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="nouveau-type" className="text-sm font-medium">{t('admin.users.nouveauType', 'Nouveau type')}</label>
            <select id="nouveau-type" className="w-full rounded-md border bg-background p-2 min-h-[44px]"
              value={nouveauType} onChange={(e) => setNouveauType(Number(e.target.value))}>
              <option value={1}>{t('admin.users.visiteur', 'Visiteur')}</option>
              {Object.entries(SECTEUR_TYPE_USER_MAP).map(([cle, id]) => (
                <option key={cle} value={id}>{t(`auth.sectors.${cle}`, cle)}</option>
              ))}
            </select>
            <p className="text-sm text-muted-foreground">
              {nouveauType === 1
                ? t('admin.users.typeAideVisiteur', 'Le compte devient visiteur : il perd l’accès au tableau de bord professionnel.')
                : t('admin.users.typeAidePro', 'Le compte devient professionnel et passe « en attente » : validez-le ensuite (bouton Valider) pour lui ouvrir le tableau de bord professionnel.')}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTypeCompte(null)}>{t('common.cancel', 'Annuler')}</Button>
            <Button onClick={confirmerType} disabled={envoiType || nouveauType === typeCompte?.typeActuel}>
              {t('admin.users.changerType', 'Changer le type de compte')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmSuspend.open}
        onOpenChange={(open) => setConfirmSuspend({ open })}
        title={t('admin.users.confirmSuspend', 'Suspendre cet utilisateur ?')}
        description={`${t('admin.users.confirmSuspendDesc', 'L\'utilisateur sera suspendu pendant 7 jours.')} ${t('admin.users.confirmSuspendEffets', 'Pendant ce temps, ses services sont cachés, ses œuvres ne sont plus en vente et les nouvelles inscriptions à ses événements sont bloquées. Les inscrits gardent leur place et leur compte.')}`}
        variant="warning"
        confirmLabel={t('admin.users.suspend', 'Suspendre')}
        onConfirm={() => {
          if (confirmSuspend.userId) suspendUser({ userId: confirmSuspend.userId, duration: 7, reason: t('admin.users.raisonSuspensionTemporaire', 'Suspension temporaire') });
          setConfirmSuspend({ open: false });
        }}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={t('admin.users.confirmBulkDelete', 'Supprimer {{count}} utilisateur(s) ?', { count: selectedUserIds.length })}
        description={t('admin.users.confirmBulkDeleteDesc', 'Les comptes seront effacés définitivement. Leurs événements à venir seront annulés et les inscrits prévenus. Leurs événements passés et leurs œuvres resteront sur le site, sans auteur.')}
        variant="destructive"
        confirmLabel={t('common.delete', 'Supprimer')}
        onConfirm={executeBulkDelete}
      />

      {destinataire && (
        <Suspense fallback={null}>
          <AdminNotificationsModal
            isOpen
            onClose={() => setDestinataire(null)}
            targetType="user"
            targetId={destinataire.id}
            targetName={destinataire.nom}
          />
        </Suspense>
      )}
      <MotifRefusDialog
        open={proARefuser !== null}
        titre={t('admin.refus.pro', 'Refuser le compte professionnel')}
        description={t('admin.refus.proAide', 'Expliquez la raison : elle est envoyée à la personne, qui pourra compléter sa demande.')}
        onClose={() => setProARefuser(null)}
        onConfirm={async (motif) => {
          if (proARefuser === null) return;
          await validateUser({ userId: proARefuser, validated: false, motif });
          setProARefuser(null);
        }}
      />
    </div>
  );
};

export default AdminUsersTab;
