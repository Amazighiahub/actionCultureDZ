/**
 * GestionEvenement - Composant de gestion d'événement pour les professionnels
 * Permet de gérer les programmes et les œuvres d'un événement
 */
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { lieuService } from '@/services/lieu.service';
import { evenementService } from '@/services/evenement.service';
import { partiesEvenement } from '@/utils/dateHeureEvenement';
import { useTranslateData } from '@/hooks/useTranslateData';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Plus,
  FileText,
  Trash2,
  Edit,
  Clock,
  Users,
  Calendar,
  BookOpen,
  ArrowUp,
  ArrowDown,
  UserCheck,
  Loader2,
  Camera
} from 'lucide-react';
import ParticipantsManager from './ParticipantsManager';
import { cleMessageParticipants } from './MessageParticipantsDialog';
import { saisieEnAttente } from '@/hooks/useSaisieConservee';
import { useUtilisateurOptionnel } from '@/providers/PermissionsProvider';
import DocumentsEvenementGestion from './DocumentsEvenementGestion';
import PhotosEvenementGestion from './PhotosEvenementGestion';
import { ConfirmDialog } from '@/components/shared';
import { useToast } from '@/components/ui/use-toast';
import { programmeService, type Programme } from '@/services/programme.service';
import ProgrammeForm, { ProgrammeFormData } from '@/components/forms/ProgrammeForm';
import { evenementOeuvreService, type MesOeuvresResponse } from '@/services/evenement-oeuvre.service';
import type { Oeuvre } from '@/types/models/oeuvre.types';
import { useFormatDate } from '@/hooks/useFormatDate';
import { jourProgramme, heureProgramme, heurePourApi } from '@/utils/programmeHoraire';
import { intervenantsPourFormulaire } from '@/utils/programmeIntervenants';
import { messageErreurServeur } from '@/utils/erreurServeur';
import { useConfirmation } from '@/hooks/useConfirmation';

interface GestionEvenementProps {
  evenementId: number;
  evenementNom: string;
  onClose?: () => void;
  /** Si true, masque l'onglet des œuvres (pour événements sans œuvres comme concours, lectures, etc.) */
  hideOeuvres?: boolean;
  /** Dates de début et fin de l'événement pour le formulaire d'activité */
  eventDates?: { dateDebut: string; dateFin: string };
  /** Onglet ouvert d'abord (ex. « documents » depuis le rappel « ajoutez vos photos ») */
  onglet?: string;
}

type TextesLangues = { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string };
const textesEnregistres = (valeur: unknown, langue: string): TextesLangues => ({
  fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '',
  ...(valeur && typeof valeur === 'object' ? valeur as Partial<TextesLangues> : { [langue]: String(valeur || '') })
});

const GestionEvenement: React.FC<GestionEvenementProps> = ({
  evenementId,
  evenementNom,
  onClose,
  hideOeuvres = false,
  eventDates: eventDatesProp,
  onglet
}) => {
  const { t, i18n } = useTranslation();
  // Confirmation dans une fenêtre du site (avant : window.confirm du navigateur)
  const { confirmer, fenetreConfirmation } = useConfirmation();
  const { td } = useTranslateData();
  const { toast } = useToast();
  // Message aux participants en cours quand la session a expiré : l'onglet Participants s'ouvre
  // directement, la fenêtre du message s'y rouvre avec le texte (audit V11 FRM-23)
  const utilisateur = useUtilisateurOptionnel();
  const [ongletInitial] = useState(() => onglet
    || (saisieEnAttente(cleMessageParticipants(evenementId), utilisateur?.id_user) ? 'participants' : 'programmes'));
  const { formatTime: hookFormatTime, formatDate } = useFormatDate();

  // État pour activer/désactiver la gestion des œuvres
  const [showOeuvresSection, setShowOeuvresSection] = useState(!hideOeuvres);

  // États pour les programmes
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [loadingProgrammes, setLoadingProgrammes] = useState(true);
  const [showProgrammeDialog, setShowProgrammeDialog] = useState(false);
  const [editingProgramme, setEditingProgramme] = useState<Programme | null>(null);
  // Activité dont la suppression attend confirmation (le titre est rappelé : la corbeille est à côté du crayon)
  const [programmeASupprimer, setProgrammeASupprimer] = useState<Programme | null>(null);
  // Photos d'un jour du programme, ajoutées depuis ce jour
  const [programmePhotos, setProgrammePhotos] = useState<Programme | null>(null);
  const [suppressionEnCours, setSuppressionEnCours] = useState(false);

  // Données dynamiques pour le formulaire programme
  const [lieux, setLieux] = useState<any[]>([]);
  // Jours de l'événement proposés pour une activité ; sans eux, aucune activité ne peut être créée
  const [eventDatesChargees, setEventDatesChargees] = useState<{ dateDebut: string; dateFin: string }>();
  const eventDates = eventDatesProp || eventDatesChargees;

  // États pour les œuvres
  const [oeuvresData, setOeuvresData] = useState<MesOeuvresResponse | null>(null);
  const [loadingOeuvres, setLoadingOeuvres] = useState(true);
  const [showOeuvreDialog, setShowOeuvreDialog] = useState(false);
  const [selectedOeuvre, setSelectedOeuvre] = useState<Oeuvre | null>(null);
  // Article publié d'un autre auteur (compte rendu, reportage) : recherche par titre
  const [rechercheArticle, setRechercheArticle] = useState('');
  const [articlesTrouves, setArticlesTrouves] = useState<Oeuvre[]>([]);
  const [rechercheEnCours, setRechercheEnCours] = useState(false);
  useEffect(() => {
    const q = rechercheArticle.trim();
    if (!showOeuvreDialog || q.length < 2) { setArticlesTrouves([]); return; }
    let actif = true;
    setRechercheEnCours(true);
    const minuteur = setTimeout(() => {
      evenementOeuvreService.articlesARattacher(evenementId, q)
        .then((r) => { if (actif) setArticlesTrouves(r.success && Array.isArray(r.data) ? r.data : []); })
        .catch(() => { if (actif) setArticlesTrouves([]); })
        .finally(() => { if (actif) setRechercheEnCours(false); });
    }, 300);
    return () => { actif = false; clearTimeout(minuteur); };
  }, [rechercheArticle, showOeuvreDialog, evenementId]);
  const [oeuvreDescription, setOeuvreDescription] = useState('');
  // Activité du programme concernée (compte rendu d'un atelier…) ; « aucune » = tout l'événement (2026-11-17)
  const [oeuvreActivite, setOeuvreActivite] = useState('aucune');
  // Jour, heure et titre : deux ateliers du même nom le même jour restent distincts dans la liste
  const nomActivite = (p: Programme) => [p.date_programme ? formatDate(String(p.date_programme)) : '',
    p.heure_debut ? String(p.heure_debut).slice(0, 5) : '', td(p.titre) || t('programme.sansTitre', 'Activité')]
    .filter(Boolean).join(' · ');
  const changerActivite = async (oeuvreId: number, valeur: string) => {
    const reponse = await evenementOeuvreService.lierActivite(evenementId, oeuvreId, valeur === 'aucune' ? null : Number(valeur)).catch((e) => e);
    if (reponse?.success) loadOeuvres();
    else toast({ title: t('common.error'), description: messageErreurServeur(reponse, t('common.errorOccurred', 'Une erreur est survenue')), variant: 'destructive' });
  };
  const [oeuvresDuree, setOeuvresDuree] = useState<number | undefined>();
  const [addingOeuvre, setAddingOeuvre] = useState(false);

  // Helper pour formater les heures (gère TIME et datetime ISO)
  const formatTime = (time?: string) => {
    if (!time) return '--:--';
    // Si c'est déjà au format HH:MM ou HH:MM:SS
    if (/^\d{2}:\d{2}(:\d{2})?$/.test(time)) {
      return time.substring(0, 5);
    }
    // Si c'est une date ISO complète
    const date = new Date(time);
    if (!isNaN(date.getTime())) {
      return hookFormatTime(date, { hour: '2-digit', minute: '2-digit' });
    }
    return '--:--';
  };

  // Chargement des données
  useEffect(() => {
    loadProgrammes();
    loadLieuxAndUsers();
    if (!eventDatesProp) loadEventDates();
    if (showOeuvresSection) {
      loadOeuvres();
    }
  }, [evenementId, showOeuvresSection]);

  const loadLieuxAndUsers = async () => {
    try {
      const [lieuxRes] = await Promise.all([
        lieuService.getAll({ limit: 100 }),
      ]);
      if (lieuxRes.success && lieuxRes.data) {
        const items = (lieuxRes.data as any).lieux || lieuxRes.data;
        setLieux(Array.isArray(items) ? items : []);
      }
    } catch (e) {
      console.error('Erreur chargement lieux/users:', e);
    }
  };

  const loadEventDates = async () => {
    try {
      const res = await evenementService.getDetail(evenementId);
      if (res.success && res.data) {
        // Jours à l'heure de l'Algérie (la date UTC peut être la veille)
        const dateDebut = partiesEvenement(res.data.date_debut as string).date;
        const dateFin = partiesEvenement(res.data.date_fin as string).date || dateDebut;
        if (dateDebut) setEventDatesChargees({ dateDebut, dateFin });
      }
    } catch (e) {
      console.error('Erreur chargement dates de l’événement:', e);
    }
  };

  const loadProgrammes = async () => {
    setLoadingProgrammes(true);
    try {
      const response = await programmeService.getByEvent(evenementId);
      if (response.success && response.data) {
        setProgrammes(response.data.programmes || []);
      }
    } catch (error) {
      console.error('Erreur chargement programmes:', error);
      toast({
        title: t('common.error'),
        description: t('programme.loadError', 'Erreur lors du chargement des programmes'),
        variant: 'destructive'
      });
    } finally {
      setLoadingProgrammes(false);
    }
  };

  const loadOeuvres = async () => {
    setLoadingOeuvres(true);
    try {
      const response = await evenementOeuvreService.getMesOeuvres(evenementId);
      if (response.success && response.data) {
        setOeuvresData(response.data);
      }
    } catch (error) {
      console.error('Erreur chargement œuvres:', error);
      toast({
        title: t('common.error'),
        description: t('oeuvres.loadError', 'Erreur lors du chargement des œuvres'),
        variant: 'destructive'
      });
    } finally {
      setLoadingOeuvres(false);
    }
  };

  // Handlers pour les programmes
  const handleSaveProgramme = async (data: ProgrammeFormData) => {
    try {
      // Transformer les données pour l'API (conforme à la base de données)
      const apiData = {
        // Toutes les langues saisies ; le serveur ignore les langues vides (pas d'effacement)
        titre: data.titre,
        description: data.description,
        type_activite: data.type_activite, // Conforme
        // Nouvelle activité : le serveur la place à la fin (le formulaire envoyait toujours 1)
        statut: data.statut,
        ...(editingProgramme ? { ordre: data.ordre } : {}),
        date_programme: data.date_programme, // jour de l'activité (événement sur plusieurs jours)
        // « Sans heure » choisi en modification : null efface l'heure (avant : impossible de la retirer)
        heure_debut: heurePourApi(data.date_programme, data.heure_debut) ?? (editingProgramme ? null : undefined),
        heure_fin: heurePourApi(data.date_programme, data.heure_fin) ?? (editingProgramme ? null : undefined),
        id_lieu: data.id_lieu, // Conforme
        lieu_specifique: data.lieu_specifique?.fr, // Base attend: string?, on prend le français
        nb_participants_max: data.nb_participants_max, // Conforme
        niveau_requis: data.niveau_requis, // Conforme
        materiel_requis: data.materiel_requis, // Conforme
        notes_organisateur: data.notes_organisateur, // Conforme
        traduction_disponible: data.traduction_disponible, // Conforme
        enregistrement_autorise: data.enregistrement_autorise, // Conforme
        diffusion_live: data.diffusion_live, // Conforme
        support_numerique: data.support_numerique, // Conforme
        langue_principale: data.langue_principale, // Conforme
        intervenants: data.intervenants // Conforme
      };

      if (editingProgramme) {
        const response = await programmeService.update(editingProgramme.id_programme, apiData);
        if (response.success) {
          toast({ title: t('common.success'), description: t('programme.updated', 'Programme mis à jour') });
          loadProgrammes();
        }
      } else {
        const response = await programmeService.create(evenementId, apiData);
        if (response.success) {
          toast({ title: t('common.success'), description: t('programme.created', 'Programme créé') });
          loadProgrammes();
        }
      }
      setShowProgrammeDialog(false);
      setEditingProgramme(null);
    } catch (error) {
      console.error('Erreur sauvegarde programme:', error);
      // Refus du serveur (httpClient rejette) : sa raison, détail des champs compris, plutôt qu'un texte fixe
      toast({ title: t('common.error'), description: messageErreurServeur(error, t('programme.saveError', 'Erreur lors de la sauvegarde')), variant: 'destructive' });
    }
  };

  const handleDeleteProgramme = async () => {
    if (!programmeASupprimer) return;
    setSuppressionEnCours(true);
    try {
      const response = await programmeService.delete(programmeASupprimer.id_programme);
      if (response.success) {
        toast({ title: t('common.success'), description: t('programme.deleted', 'Programme supprimé') });
        loadProgrammes();
      } else {
        toast({ title: t('common.error'), description: messageErreurServeur(response, t('programme.deleteError', 'Erreur lors de la suppression')), variant: 'destructive' });
      }
    } catch (error) {
      console.error('Erreur suppression programme:', error);
      toast({ title: t('common.error'), description: messageErreurServeur(error, t('programme.deleteError', 'Erreur lors de la suppression')), variant: 'destructive' });
    } finally {
      setSuppressionEnCours(false);
      setProgrammeASupprimer(null);
    }
  };

  const handleEditProgramme = async (programme: Programme) => {
    // Toutes les langues et les notes : le texte affiché peut être un repli en français, qu'il ne faut
    // pas enregistrer comme traduction arabe
    const detail = await programmeService.getDetailPourModification(programme.id_programme).catch(() => null);
    if (!detail?.success || !detail.data) {
      toast({ title: t('common.error', 'Erreur'), description: t('programme.chargementImpossible', 'Cette activité n’a pas pu être chargée. Réessayez.'), variant: 'destructive' });
      return;
    }
    const { titre, description, notes_organisateur } = detail.data as Programme & { notes_organisateur?: string };
    setEditingProgramme({ ...programme, titre, description, notes_organisateur } as Programme);
    setShowProgrammeDialog(true);
  };

  const handleCancelProgramme = () => {
    setShowProgrammeDialog(false);
    setEditingProgramme(null);
  };

  // Handlers pour les œuvres
  const handleAddOeuvre = async () => {
    if (!selectedOeuvre) return;

    setAddingOeuvre(true);
    try {
      const response = await evenementOeuvreService.addOeuvre(evenementId, {
        id_oeuvre: selectedOeuvre.id_oeuvre,
        description_presentation: oeuvreDescription || undefined,
        duree_presentation: oeuvresDuree,
        id_programme: oeuvreActivite === 'aucune' ? null : Number(oeuvreActivite)
      });

      if (response.success) {
        toast({ title: t('common.success'), description: t('oeuvres.addedToEvent', 'Œuvre ajoutée à l\'événement') });
        loadOeuvres();
        setShowOeuvreDialog(false);
        setSelectedOeuvre(null);
        setOeuvreDescription('');
        setOeuvresDuree(undefined);
        setOeuvreActivite('aucune');
        setRechercheArticle('');
      } else {
        toast({ title: t('common.error'), description: messageErreurServeur(response, t('oeuvres.addError', 'Erreur lors de l\'ajout')), variant: 'destructive' });
      }
    } catch (error) {
      console.error('Erreur ajout œuvre:', error);
      toast({ title: t('common.error'), description: messageErreurServeur(error, t('oeuvres.addError', 'Erreur lors de l\'ajout')), variant: 'destructive' });
    } finally {
      setAddingOeuvre(false);
    }
  };

  const handleRemoveOeuvre = async (oeuvreId: number) => {
    if (!(await confirmer({ titre: t('oeuvres.confirmRemove', 'Voulez-vous vraiment retirer cette œuvre de l\'événement ?'), variante: 'destructive' }))) return;

    try {
      const response = await evenementOeuvreService.removeOeuvre(evenementId, oeuvreId);
      if (response.success) {
        toast({ title: t('common.success'), description: t('oeuvres.removedFromEvent', 'Œuvre retirée de l\'événement') });
        loadOeuvres();
      }
    } catch (error) {
      console.error('Erreur suppression œuvre:', error);
      toast({ title: t('common.error'), description: messageErreurServeur(error, t('oeuvres.removeError', 'Erreur lors de la suppression')), variant: 'destructive' });
    }
  };

  const moveOeuvre = async (index: number, direction: 'up' | 'down') => {
    if (!oeuvresData?.oeuvres_ajoutees) return;

    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= oeuvresData.oeuvres_ajoutees.length) return;

    const newOeuvres = [...oeuvresData.oeuvres_ajoutees];
    [newOeuvres[index], newOeuvres[newIndex]] = [newOeuvres[newIndex], newOeuvres[index]];

    try {
      await evenementOeuvreService.reorderOeuvres(
        evenementId,
        newOeuvres.map((o, i) => ({ id_oeuvre: o.id_oeuvre, ordre: i + 1 }))
      );
      loadOeuvres();
    } catch (error) {
      console.error('Erreur réorganisation:', error);
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(error, t('programme.saveError', 'Erreur lors de la sauvegarde')), variant: 'destructive' });
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {fenetreConfirmation}
      {/* Sur téléphone, les lignes passent à la ligne au lieu de déborder à droite (corbeille cachée) */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-2xl font-bold">{t('gestion.title', 'Gestion de l\'événement')}</h2>
          <p className="text-muted-foreground">{evenementNom}</p>
        </div>
        {onClose && (
          <Button variant="outline" onClick={onClose}>
            {t('common.close', 'Fermer')}
          </Button>
        )}
      </div>

      <Tabs defaultValue={ongletInitial}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <TabsList className="max-w-full overflow-x-auto justify-start">
            <TabsTrigger value="programmes">
              <Calendar className="h-4 w-4 me-2" />
              {t('gestion.programmes', 'Programmes')}
            </TabsTrigger>
            <TabsTrigger value="participants">
              <UserCheck className="h-4 w-4 me-2" />
              {t('gestion.participants', 'Participants')}
            </TabsTrigger>
            <TabsTrigger value="documents">
              <FileText className="h-4 w-4 me-2" />
              {t('gestion.documentsPhotos', 'Documents et photos')}
            </TabsTrigger>
            {showOeuvresSection && (
              <TabsTrigger value="oeuvres">
                <BookOpen className="h-4 w-4 me-2" />
                {t('gestion.oeuvres', 'Œuvres')}
              </TabsTrigger>
            )}
          </TabsList>

          {/* Toggle pour activer/désactiver la section œuvres */}
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="toggle-oeuvres" className="text-muted-foreground cursor-pointer">
              {t('gestion.showOeuvres', 'Présenter des œuvres')}
            </label>
            <input
              id="toggle-oeuvres"
              type="checkbox"
              checked={showOeuvresSection}
              onChange={(e) => setShowOeuvresSection(e.target.checked)}
              className="h-4 w-4 rounded border-input text-primary focus:ring-primary cursor-pointer"
            />
          </div>
        </div>

        {/* Onglet Documents PDF (programme complet, présentation…) et photos de l'événement (galerie) */}
        <TabsContent value="documents" className="space-y-6">
          <DocumentsEvenementGestion evenementId={evenementId} />
          <PhotosEvenementGestion evenementId={evenementId} programmes={programmes} />
        </TabsContent>

        {/* Onglet Programmes */}
        <TabsContent value="programmes" className="space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h3 className="text-lg font-semibold">
              {t('programme.list', 'Liste des programmes')} ({programmes.length})
            </h3>
            <Dialog open={showProgrammeDialog} onOpenChange={setShowProgrammeDialog}>
              <DialogTrigger asChild>
                <Button onClick={() => setEditingProgramme(null)}>
                  <Plus className="h-4 w-4 me-2" />
                  {t('programme.add', 'Ajouter une activité')}
                </Button>
              </DialogTrigger>
              <DialogContent className="w-[calc(100%-2rem)] max-w-6xl max-h-[90dvh] overflow-y-auto [&>*]:min-w-0">
                <DialogHeader>
                  <DialogTitle>
                    {editingProgramme
                      ? t('programme.edit', 'Modifier l\'activité')
                      : t('programme.create', 'Créer une activité')}
                  </DialogTitle>
                  <DialogDescription>
                    {t('programme.formDesc', 'Remplissez les informations de l\'activité')}
                  </DialogDescription>
                </DialogHeader>

                <ProgrammeForm
                  eventId={evenementId}
                  initialData={editingProgramme ? {
                    // Toutes les langues enregistrées (voir handleEditProgramme) ; un ancien texte simple
                    // reste rangé sous la langue de l'interface
                    titre: textesEnregistres(editingProgramme.titre, i18n.language),
                    description: textesEnregistres(editingProgramme.description, i18n.language),
                    // Le serveur renvoie le jour (date_programme) et des heures seules (« 10:00:00 »)
                    date_programme: jourProgramme(editingProgramme),
                    heure_debut: heureProgramme(editingProgramme.heure_debut),
                    heure_fin: heureProgramme(editingProgramme.heure_fin),
                    type_activite: editingProgramme.type_activite as any,
                    // Lieu de l'activité (avant : non rechargé, il paraissait vide en modification)
                    id_lieu: (editingProgramme as { id_lieu?: number | null }).id_lieu ?? undefined,
                    statut: (editingProgramme.statut || 'planifie') as ProgrammeFormData['statut'],
                    // Position actuelle (avant : 1, l'activité modifiée remontait en tête du programme)
                    ordre: editingProgramme.ordre ?? 1,
                    nb_participants_max: editingProgramme.nb_participants_max,
                    niveau_requis: (editingProgramme.niveau_requis || 'tous_niveaux') as ProgrammeFormData['niveau_requis'],
                    materiel_requis: (Array.isArray(editingProgramme.materiel_requis) ? editingProgramme.materiel_requis : []) as unknown as string[],
                    lieu_specifique: { fr: editingProgramme.lieu_specifique || '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
                    langue_principale: (editingProgramme as unknown as Partial<ProgrammeFormData>).langue_principale || 'fr',
                    traduction_disponible: !!(editingProgramme as unknown as Partial<ProgrammeFormData>).traduction_disponible,
                    enregistrement_autorise: !!(editingProgramme as unknown as Partial<ProgrammeFormData>).enregistrement_autorise,
                    diffusion_live: !!(editingProgramme as unknown as Partial<ProgrammeFormData>).diffusion_live,
                    support_numerique: !!(editingProgramme as unknown as Partial<ProgrammeFormData>).support_numerique,
                    notes_organisateur: (editingProgramme as { notes_organisateur?: string }).notes_organisateur || '',
                    // Intervenants actuels : le formulaire les renvoie, ils remplacent ceux de l'activité
                    intervenants: intervenantsPourFormulaire((editingProgramme as { Intervenants?: unknown }).Intervenants, i18n.language)
                  } : undefined}
                  onSubmit={handleSaveProgramme}
                  onCancel={handleCancelProgramme}
                  mode={editingProgramme ? 'edit' : 'create'}
                  lieux={lieux}
                  eventDates={eventDates}
                />
              </DialogContent>
            </Dialog>
          </div>

          {loadingProgrammes ? (
            <div className="space-y-4">
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </div>
          ) : programmes.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center">
                <Calendar className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <p className="text-muted-foreground">
                  {t('programme.empty', 'Aucun programme pour cet événement')}
                </p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {programmes.map((programme) => (
                <Card key={programme.id_programme}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <h4 className="font-semibold">{td(programme.titre)}</h4>
                          <Badge variant="outline">{t(`programme.form.types.${programme.type_activite}`, programme.type_activite)}</Badge>
                          <Badge
                            variant={
                              programme.statut === 'planifie' ? 'default' :
                              programme.statut === 'en_cours' ? 'secondary' :
                              'outline'
                            }
                          >
                            {t(`programme.status.${programme.statut}`, programme.statut)}
                          </Badge>
                        </div>
                        {programme.description && (
                          <p className="text-sm text-muted-foreground mb-2 line-clamp-2">
                            {td(programme.description)}
                          </p>
                        )}
                        <div className="flex items-center gap-4 text-sm text-muted-foreground">
                          {/* Jour de l'activité, même sans heure (avant : 5 jours d'exposition sans horaire
                              donnaient 5 cartes impossibles à distinguer) */}
                          {(programme.heure_debut || jourProgramme(programme)) && (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" />
                              {jourProgramme(programme) && <span className="capitalize">{formatDate(jourProgramme(programme), { weekday: 'short', day: 'numeric', month: 'short' })}{programme.heure_debut ? ' ·' : ''}</span>}
                              {programme.heure_debut && formatTime(programme.heure_debut)}
                              {programme.heure_debut && programme.heure_fin && ` - ${formatTime(programme.heure_fin)}`}
                            </span>
                          )}
                          {programme.nb_participants_max && (
                            <span className="flex items-center gap-1">
                              <Users className="h-3.5 w-3.5" />
                              {t('programme.placesMax', '{{n}} places au plus', { n: programme.nb_participants_max })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setProgrammePhotos(programme)}
                          title={t('programme.photosActivite', 'Photos de ce jour')}
                          className="gap-1"
                        >
                          <Camera className="h-4 w-4" aria-hidden="true" />
                          {/* Texte visible : l'infobulle ne s'affiche pas au toucher */}
                          <span>{t('programme.photos', 'Photos')}</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleEditProgramme(programme)}
                          aria-label={t('programme.editActivity', 'Modifier l’activité')}
                          title={t('programme.editActivity', 'Modifier l’activité')}
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => setProgrammeASupprimer(programme)}
                          aria-label={t('programme.deleteActivity', 'Supprimer l’activité')}
                          title={t('programme.deleteActivity', 'Supprimer l’activité')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
          <Dialog open={!!programmePhotos} onOpenChange={(o) => { if (!o) setProgrammePhotos(null); }}>
            <DialogContent className="max-h-[90dvh] max-w-2xl overflow-y-auto">
              <DialogHeader>
                <DialogTitle dir="auto">{programmePhotos ? td(programmePhotos.titre) : ''}</DialogTitle>
                <DialogDescription>
                  {programmePhotos && jourProgramme(programmePhotos)
                    ? formatDate(jourProgramme(programmePhotos), { weekday: 'long', day: 'numeric', month: 'long' })
                    : t('programme.photosActivite', 'Photos de ce jour')}
                </DialogDescription>
              </DialogHeader>
              {programmePhotos && (
                <PhotosEvenementGestion evenementId={evenementId} programmes={programmes} programmeId={programmePhotos.id_programme} />
              )}
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* Onglet Participants */}
        <TabsContent value="participants">
          <ParticipantsManager 
            evenementId={evenementId} 
            evenementNom={evenementNom} 
          />
        </TabsContent>

        {/* Onglet Œuvres - Affiché seulement si showOeuvresSection est true */}
        {showOeuvresSection && (
        <TabsContent value="oeuvres" className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-semibold">
              {t('oeuvres.inEvent', 'Œuvres présentées')} ({oeuvresData?.oeuvres_ajoutees?.length || 0})
            </h3>
            <Dialog open={showOeuvreDialog} onOpenChange={setShowOeuvreDialog}>
              <DialogTrigger asChild>
                <Button>
                  <Plus className="h-4 w-4 me-2" />
                  {t('oeuvres.addToEvent', 'Ajouter une œuvre')}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg">
                <DialogHeader>
                  <DialogTitle>{t('oeuvres.selectToAdd', 'Sélectionner une œuvre')}</DialogTitle>
                  <DialogDescription>
                    {t('oeuvres.selectDescArticle', 'Choisissez une de vos œuvres, ou un article publié sur Tala DZ (compte rendu, reportage) : il reste à son auteur, l’événement affiche son lien.')}
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>{t('oeuvres.select', 'Œuvre')} *</Label>
                    <Select
                      value={selectedOeuvre?.id_oeuvre?.toString() || ''}
                      onValueChange={(value) => {
                        const oeuvre = oeuvresData?.oeuvres_disponibles?.find(o => o.id_oeuvre === parseInt(value));
                        setSelectedOeuvre(oeuvre || null);
                      }}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder={t('oeuvres.selectPlaceholder', 'Sélectionner une œuvre')} />
                      </SelectTrigger>
                      <SelectContent>
                        {oeuvresData?.oeuvres_disponibles?.map((oeuvre) => (
                          <SelectItem key={oeuvre.id_oeuvre} value={oeuvre.id_oeuvre.toString()}>
                            {td(oeuvre.titre)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="recherche-article">{t('oeuvres.articleAutre', 'Ou un article publié sur Tala DZ')}</Label>
                    <Input
                      id="recherche-article"
                      type="search"
                      value={rechercheArticle}
                      onChange={(e) => setRechercheArticle(e.target.value)}
                      placeholder={t('oeuvres.articleRecherche', 'Titre de l’article (2 lettres au moins)')}
                      autoComplete="off"
                    />
                    {rechercheEnCours && <p className="text-xs text-muted-foreground">{t('common.loading', 'Chargement...')}</p>}
                    {!rechercheEnCours && rechercheArticle.trim().length >= 2 && articlesTrouves.length === 0 && (
                      <p className="text-xs text-muted-foreground">{t('oeuvres.articleAucun', 'Aucun article publié ne correspond.')}</p>
                    )}
                    {articlesTrouves.length > 0 && (
                      <ul className="max-h-48 overflow-y-auto rounded-md border divide-y" aria-label={t('oeuvres.articleResultats', 'Articles trouvés')}>
                        {articlesTrouves.map((a) => (
                          <li key={a.id_oeuvre}>
                            <button
                              type="button"
                              aria-pressed={selectedOeuvre?.id_oeuvre === a.id_oeuvre}
                              onClick={() => setSelectedOeuvre(a)}
                              className={`w-full text-start px-3 py-2 text-sm hover:bg-muted ${selectedOeuvre?.id_oeuvre === a.id_oeuvre ? 'bg-primary/10 font-medium' : ''}`}
                            >
                              {td(a.titre)}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {programmes.length > 0 && (
                    <div className="space-y-2">
                      <Label htmlFor="activite-oeuvre">{t('oeuvres.activite', 'Activité concernée (facultatif)')}</Label>
                      <Select value={oeuvreActivite} onValueChange={setOeuvreActivite}>
                        <SelectTrigger id="activite-oeuvre"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="aucune">{t('oeuvres.toutEvenement', 'Tout l’événement')}</SelectItem>
                          {programmes.map((p) => (
                            <SelectItem key={p.id_programme} value={String(p.id_programme)}>{nomActivite(p)}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-xs text-muted-foreground">{t('oeuvres.activiteAide', 'L’article ou l’œuvre s’affiche aussi sous cette activité, dans le programme.')}</p>
                    </div>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="duree">{t('oeuvres.duration', 'Durée de présentation (min)')}</Label>
                    <Input
                      id="duree"
                      type="number"
                      value={oeuvresDuree || ''}
                      onChange={(e) => setOeuvresDuree(parseInt(e.target.value) || undefined)}
                      placeholder="30"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="desc_presentation">{t('oeuvres.presentationDesc', 'Description de la présentation')}</Label>
                    <Textarea
                      id="desc_presentation"
                      value={oeuvreDescription}
                      onChange={(e) => setOeuvreDescription(e.target.value)}
                      placeholder={t('oeuvres.presentationDescPlaceholder', 'Notes sur la présentation de cette œuvre')}
                      rows={3}
                    />
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setShowOeuvreDialog(false)}>
                    {t('common.cancel', 'Annuler')}
                  </Button>
                  <Button onClick={handleAddOeuvre} disabled={!selectedOeuvre || addingOeuvre}>
                    {addingOeuvre
                      ? <Loader2 className="h-4 w-4 me-2 animate-spin" />
                      : <Plus className="h-4 w-4 me-2" />}
                    {t('common.add', 'Ajouter')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>

          {loadingOeuvres ? (
            <div className="space-y-4">
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : !oeuvresData?.oeuvres_ajoutees?.length ? (
            <Card>
              <CardContent className="py-12 text-center">
                <BookOpen className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                <p className="text-muted-foreground">
                  {t('oeuvres.noneInEvent', 'Aucune œuvre ajoutée à cet événement')}
                </p>
                {oeuvresData?.oeuvres_disponibles?.length ? (
                  <p className="text-sm text-muted-foreground mt-2">
                    {t('oeuvres.availableCount', 'Vous avez {{count}} œuvre(s) disponible(s)', { count: oeuvresData.oeuvres_disponibles.length })}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground mt-2">
                    {t('oeuvres.noAvailable', 'Créez d\'abord une œuvre pour pouvoir l\'ajouter')}
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {oeuvresData.oeuvres_ajoutees.map((item, index) => (
                <Card key={item.id_EventOeuvre}>
                  <CardContent className="p-4">
                    <div className="flex items-center gap-4">
                      <div className="flex flex-col gap-1">
                        <Button aria-label={t('a11y.monter', 'Monter')}
                          variant="ghost"
                          size="sm"
                          disabled={index === 0}
                          onClick={() => moveOeuvre(index, 'up')}
                        >
                          <ArrowUp className="h-4 w-4" />
                        </Button>
                        <Button aria-label={t('a11y.descendre', 'Descendre')}
                          variant="ghost"
                          size="sm"
                          disabled={index === oeuvresData.oeuvres_ajoutees.length - 1}
                          onClick={() => moveOeuvre(index, 'down')}
                        >
                          <ArrowDown className="h-4 w-4" />
                        </Button>
                      </div>

                      <div className="flex-1">
                        <h4 className="font-semibold">{td(item.Oeuvre?.titre) || 'Œuvre'}</h4>
                        {item.description_presentation && (
                          <p className="text-sm text-muted-foreground line-clamp-1">
                            {td(item.description_presentation)}
                          </p>
                        )}
                        <div className="flex items-center gap-4 text-sm text-muted-foreground mt-1">
                          {item.duree_presentation && (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" />
                              {item.duree_presentation} min
                            </span>
                          )}
                          <Badge variant="outline">#{item.ordre_presentation}</Badge>
                        </div>
                        {programmes.length > 0 && (
                          <div className="mt-2 max-w-sm">
                            <Select value={item.id_programme ? String(item.id_programme) : 'aucune'} onValueChange={(v) => changerActivite(item.id_oeuvre, v)}>
                              <SelectTrigger className="h-8 text-xs" aria-label={t('oeuvres.activite', 'Activité concernée (facultatif)')}><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="aucune">{t('oeuvres.toutEvenement', 'Tout l’événement')}</SelectItem>
                                {programmes.map((p) => (
                                  <SelectItem key={p.id_programme} value={String(p.id_programme)}>{nomActivite(p)}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>

                      <Button aria-label={t('a11y.retirer', 'Retirer')}
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => handleRemoveOeuvre(item.id_oeuvre)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {oeuvresData?.oeuvres_disponibles && oeuvresData.oeuvres_disponibles.length > 0 && (
            <Card className="mt-6">
              <CardHeader>
                <CardTitle className="text-base">
                  {t('oeuvres.available', 'Œuvres disponibles')} ({oeuvresData.oeuvres_disponibles.length})
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-sm text-muted-foreground">
                  {oeuvresData.oeuvres_disponibles.slice(0, 5).map(oeuvre => td(oeuvre.titre)).join(', ')}
                  {oeuvresData.oeuvres_disponibles.length > 5 && ` et ${oeuvresData.oeuvres_disponibles.length - 5} autres...`}
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>
        )}

        {/* Message si œuvres désactivées */}
        {!showOeuvresSection && (
          <div className="mt-4 p-4 bg-muted/50 rounded-lg text-center text-sm text-muted-foreground">
            <BookOpen className="h-8 w-8 mx-auto mb-2 opacity-50" />
            <p>{t('gestion.oeuvresDisabled', 'La gestion des œuvres est désactivée pour cet événement.')}</p>
            <p className="mt-1">{t('gestion.oeuvresEnableHint', 'Activez "Présenter des œuvres" si cet événement inclut des présentations d\'œuvres.')}</p>
          </div>
        )}
      </Tabs>

      <ConfirmDialog
        open={programmeASupprimer !== null}
        onOpenChange={(open) => { if (!open && !suppressionEnCours) setProgrammeASupprimer(null); }}
        title={t('programme.confirmDeleteTitle', 'Supprimer « {{titre}} » ?', { titre: programmeASupprimer ? td(programmeASupprimer.titre) : '' })}
        description={t('programme.confirmDeleteDesc', 'L’activité et la liste de ses intervenants seront retirées du programme. Cette action est définitive.')}
        confirmLabel={t('programme.deleteActivity', 'Supprimer l’activité')}
        cancelLabel={t('common.cancel', 'Annuler')}
        variant="destructive"
        loading={suppressionEnCours}
        onConfirm={handleDeleteProgramme}
      />
    </div>
  );
};

export default GestionEvenement;
