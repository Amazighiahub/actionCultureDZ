/**
 * ParticipantsManager - Gestion des participants d'un événement
 * Permet au professionnel de voir les participants, leurs œuvres soumises et leurs profils
 */
import React, { useState, useEffect, useLayoutEffect, useMemo } from 'react';
import { ConfirmDialog } from '@/components/shared';
import StatusBadge, { libelleStatut } from '@/components/shared/StatusBadge';
import { useTranslation } from 'react-i18next';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge, badgeVariants } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Users,
  Search,
  Eye,
  Palette,
  BookOpen,
  Music,
  Film,
  Mail,
  Phone,
  Globe,
  Calendar,
  CheckCircle,
  XCircle,
  User,
  ExternalLink,
  Loader2,
  UserCheck,
  UserX,
  Download,
  FileSpreadsheet,
  Send,
  Pencil
} from 'lucide-react';
import ImportInscriptionsDialog from './ImportInscriptionsDialog';
import MessageParticipantsDialog, { cibleDuFiltre, cleMessageParticipants } from './MessageParticipantsDialog';
import { saisieEnAttente } from '@/hooks/useSaisieConservee';
import { useUtilisateurOptionnel } from '@/providers/PermissionsProvider';
import EcrireAvecMessagerie from './EcrireAvecMessagerie';
import { correspondAuStatut } from '@/utils/filtreStatutParticipant';
import { httpClient } from '@/services/httpClient';
import { paiementService } from '@/services/paiement.service';
import { useTranslateData } from '@/hooks/useTranslateData';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/Utils';
import { getLocalizedText, initiales, texteRecherchable } from '@/utils/getLocalizedText';
import { getAssetUrl } from '@/helpers/assetUrl';
import { safeExternalUrl } from '@/utils/safeUrl';
import SocialLinks, { type SocialLinksValue } from '@/components/shared/SocialLinks';
import ReponsesInscription from '@/components/event/ReponsesInscription';
import { professionnelService } from '@/services/professionnel.service';
import { messageErreurServeur } from '@/utils/erreurServeur';
import type { ConfigInscription, Reponses } from '@/utils/formulaireInscription';

// Statuts de participation (EvenementUser.statut_participation), dans l'ordre du filtre
const STATUTS_PARTICIPATION = ['invitation', 'inscrit', 'confirme', 'present', 'absent', 'annule'] as const;

interface ParticipantsManagerProps {
  evenementId: number;
  evenementNom: string;
}

interface OeuvreSoumise {
  id_oeuvre: number;
  titre: string;
  description?: string;
  image_url?: string;
  TypeOeuvre?: { nom_type: string };
  ordre_presentation?: number;
  description_presentation?: string;
  // Champs supplémentaires pour les détails
  annee_creation?: number;
  dimensions?: string;
  materiaux?: string;
  technique?: string;
  prix?: number;
  statut?: string;
  langue?: string;
  editeur?: string;
  isbn?: string;
  nombre_pages?: number;
  date_publication?: string;
  Medias?: Array<{ id_media: number; url: string; type: string }>;
}

interface Participant {
  id_EventUser: number;
  id_user: number;
  statut_participation: string;
  role_participation: string;
  date_inscription: string;
  notes?: string;
  /** Montant calculé à l'inscription (profil, présence, nombre de personnes) ; null : gratuit ou inconnu */
  montant_du?: number | string | null;
  /** DZD, ou EUR : la personne paie le prix pour l'étranger */
  devise?: 'DZD' | 'EUR';
  /** Paiement reçu par l'organisateur (paiement direct, hors Tala DZ) */
  date_paiement?: string | null;
  /** Invitation : renseigné quand l'organisateur l'a acceptée d'avance (confirmée dès sa réponse) */
  valide_par?: number | null;
  reponses_inscription?: Reponses | null;
  User: {
    id_user: number;
    nom: string;
    prenom: string;
    email: string;
    /** Faux tant qu'un compte créé par import n'a pas choisi son mot de passe */
    email_verifie?: boolean;
    /** Faux aussi : compte importé jamais activé */
    accepte_conditions?: boolean;
    /** Invitation : compte créé par cet import, jamais ouvert, lié à ce seul événement (calculé au
     *  serveur, qui ne donne pas le reste du compte d'une personne invitée) : e-mail corrigeable */
    email_corrigeable?: boolean;
    bio?: string;
    photo_profil?: string;
    site_web?: string;
    telephone?: string;
    TypeUser?: { nom_type: string };
  };
  oeuvres_soumises: OeuvreSoumise[];
}

interface ParticipantProfil {
  profil: {
    id_user: number;
    nom: string;
    prenom: string;
    email: string;
    biographie?: string;
    photo_url?: string;
    site_web?: string;
    telephone?: string;
    reseaux_sociaux?: SocialLinksValue;
    TypeUser?: { nom_type: string };
    Organisations?: Array<{ id_organisation: number; nom: string; logo_url?: string }>;
  };
  participation: {
    statut_participation: string;
    role_participation: string;
    date_inscription: string;
    notes?: string;
    reponses_inscription?: Reponses | null;
  };
  /** Questions du formulaire du type d'événement (null = formulaire de base) */
  formulaire?: ConfigInscription | null;
  oeuvres_soumises: OeuvreSoumise[];
  portfolio: OeuvreSoumise[];
  historique_participations: Array<{
    evenement: { id_evenement: number; nom_evenement: string; date_debut: string };
    statut: string;
    date: string;
  }>;
}


/** Actions proposées pour chaque statut d'une participation. Invitation : « Confirmer » l'accepte d'avance
 *  (confirmée dès que la personne répond) ; présent / absent attendent sa réponse */
type ActionParticipant = 'confirmer' | 'rejeter' | 'marquer_present' | 'marquer_absent';
const ACTIONS_PAR_STATUT: Record<string, ActionParticipant[]> = {
  invitation: ['confirmer', 'rejeter'],
  inscrit: ['confirmer', 'marquer_present', 'rejeter'],
  confirme: ['marquer_present', 'marquer_absent', 'rejeter'],
  present: ['marquer_absent'],
  absent: ['marquer_present', 'confirmer'],
  annule: ['confirmer'],
};
const ACTION_AFFICHAGE: Record<ActionParticipant, { libelle: string; defaut: string; Icone: React.ElementType; variante: 'default' | 'outline' | 'destructive' }> = {
  confirmer: { libelle: 'pro.participants.actions.confirm', defaut: 'Confirmer', Icone: UserCheck, variante: 'outline' },
  rejeter: { libelle: 'pro.participants.actions.reject', defaut: 'Refuser', Icone: UserX, variante: 'destructive' },
  marquer_present: { libelle: 'pro.participants.actions.markPresent', defaut: 'Présent', Icone: CheckCircle, variante: 'default' },
  marquer_absent: { libelle: 'pro.participants.actions.markAbsent', defaut: 'Absent', Icone: XCircle, variante: 'outline' },
};

const ParticipantsManager: React.FC<ParticipantsManagerProps> = ({
  evenementId,
  evenementNom
}) => {
  const { t, i18n } = useTranslation();
  const { formatPrice } = useLocalizedNumber();
  const [importOuvert, setImportOuvert] = useState(false);
  const [messageOuvert, setMessageOuvert] = useState(false);
  // Retour après une session expirée pendant l'écriture aux participants : la fenêtre se rouvre avec le
  // message conservé (audit V11 FRM-23). useLayoutEffect : avant que la fenêtre ne reprenne le brouillon
  // (son effet ordinaire passe après), sinon il ne serait plus « en attente »
  const user = useUtilisateurOptionnel();
  useLayoutEffect(() => {
    if (evenementId && saisieEnAttente(cleMessageParticipants(evenementId), user?.id_user)) setMessageOuvert(true);
  }, [evenementId, user?.id_user]);
  const { td } = useTranslateData();
  const { formatDate } = useFormatDate();
  const { toast } = useToast();

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [paiementEnCours, setPaiementEnCours] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterStatut, setFilterStatut] = useState<string>('all');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [actionLoading, setActionLoading] = useState<number | null>(null);

  const [profilData, setProfilData] = useState<ParticipantProfil | null>(null);
  const [profilLoading, setProfilLoading] = useState(false);
  const [profilDialogOpen, setProfilDialogOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  /** Choix de « Vous êtes » : l'organisateur peut corriger le profil d'un participant (prix recalculé) */
  const [profils, setProfils] = useState<{ valeur: string; label?: string | Record<string, string> }[]>([]);
  const [profilEnCours, setProfilEnCours] = useState<number | null>(null);
  // « Vous résidez » (Algérie / étranger) : choix vides quand l'événement n'a pas de prix pour l'étranger
  const [residences, setResidences] = useState<{ valeur: string; label?: string | Record<string, string> }[]>([]);
  const [residenceEnCours, setResidenceEnCours] = useState<number | null>(null);
  const [renvoiEnCours, setRenvoiEnCours] = useState<number | null>(null);
  // E-mail mal tapé dans le formulaire en ligne : corrigé ici, l'invitation repart à la bonne adresse
  const [emailACorriger, setEmailACorriger] = useState<{ id_user: number; email: string } | null>(null);
  const [nouvelEmail, setNouvelEmail] = useState('');
  const [correctionEnCours, setCorrectionEnCours] = useState(false);
  const [relanceOuverte, setRelanceOuverte] = useState(false);
  const [relanceEnCours, setRelanceEnCours] = useState(false);

  // État pour le dialogue de détails d'œuvre
  const [selectedOeuvre, setSelectedOeuvre] = useState<OeuvreSoumise | null>(null);
  const [oeuvreDialogOpen, setOeuvreDialogOpen] = useState(false);
  const [oeuvreAuteur, setOeuvreAuteur] = useState<{ nom: string; prenom: string } | null>(null);

  useEffect(() => {
    loadParticipants();
    httpClient.get<{ valeur: string; label?: string | Record<string, string> }[]>(`/evenements/${evenementId}/participants/profils`)
      .then(res => setProfils(res.success && Array.isArray(res.data) ? res.data : []))
      .catch(() => setProfils([]));
    httpClient.get<{ valeur: string; label?: string | Record<string, string> }[]>(`/evenements/${evenementId}/participants/residences`)
      .then(res => setResidences(res.success && Array.isArray(res.data) ? res.data : []))
      .catch(() => setResidences([]));
  }, [evenementId]);

  /** Email « Choisir mon mot de passe » renvoyé (nouveau lien de 8 jours) */
  const renvoyerInvitation = async (userId: number) => {
    setRenvoiEnCours(userId);
    // Un refus du serveur (quota du jour, 400) rejette : sans catch, rien ne s'affichait et le bouton restait bloqué
    try {
      const res = await httpClient.post<{ email: string }>(`/evenements/${evenementId}/participants/${userId}/invitation`, {});
      if (res.success) {
        toast({ title: t('pro.participants.invitation.envoyee', 'Email envoyé'), description: t('pro.participants.invitation.envoyeeDesc', 'Un nouveau lien pour choisir son mot de passe, valable 8 jours, a été envoyé à {{email}}.', { email: res.data?.email || '' }) });
      } else {
        toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
    } finally {
      setRenvoiEnCours(null);
    }
  };

  const corrigerEmail = async () => {
    if (!emailACorriger || correctionEnCours) return;
    setCorrectionEnCours(true);
    try {
      const res = await httpClient.put<{ email: string }>(`/evenements/${evenementId}/participants/${emailACorriger.id_user}/email`, { email: nouvelEmail.trim() });
      if (res.success) {
        const email = res.data?.email || nouvelEmail.trim();
        setParticipants(prev => prev.map(p => p.id_user === emailACorriger.id_user ? { ...p, User: { ...p.User, email } } : p));
        setEmailACorriger(null);
        toast({ title: t('pro.participants.correctionEmail.faite', 'Adresse corrigée'), description: t('pro.participants.invitation.envoyeeDesc', 'Un nouveau lien pour choisir son mot de passe, valable 8 jours, a été envoyé à {{email}}.', { email }) });
      } else {
        toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      }
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
    } finally {
      setCorrectionEnCours(false);
    }
  };

  /** Même e-mail à tous ceux qui n'ont pas fini, avec un bilan (le quota du jour peut en laisser pour plus tard) */
  const relancerTous = async () => {
    setRelanceOuverte(false);
    setRelanceEnCours(true);
    const res = await httpClient.post<{ envoyes: number; echecs: number; restants: number }>(`/evenements/${evenementId}/participants/invitations`, {})
      .catch((e: unknown) => ({ success: false as const, error: messageErreurServeur(e, t('pro.participants.actions.error', 'Une erreur est survenue')), data: undefined }));
    setRelanceEnCours(false);
    if (!res.success || !res.data) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      return;
    }
    const { envoyes, echecs, restants } = res.data;
    toast({
      title: t('pro.participants.invitation.relanceEnvoyee', '{{count}} e-mail(s) envoyé(s)', { count: envoyes }),
      description: echecs || restants
        ? t('pro.participants.invitation.relanceReste', '{{echecs}} échec(s), {{restants}} à relancer plus tard : cliquez de nouveau dans un moment.', { echecs, restants })
        : undefined,
      variant: echecs || restants ? 'destructive' : undefined,
    });
  };

  /** Résidence corrigée par l'organisateur : prix en dinars ou en euros recalculé, aucun message envoyé */
  const changerResidence = async (userId: number, residence: string) => {
    setResidenceEnCours(userId);
    let res;
    try {
      res = await httpClient.put(`/evenements/${evenementId}/participants/${userId}/residence`, { residence });
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      return;
    } finally {
      setResidenceEnCours(null);
    }
    if (res.success) {
      toast({ title: t('pro.participants.residence.modifiee', 'Résidence modifiée'), description: t('pro.participants.profil.modifieDesc', 'Le prix a été recalculé. Aucun message n’a été envoyé.') });
      await loadParticipants();
    } else {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
    }
  };

  const changerProfil = async (userId: number, profil: string) => {
    setProfilEnCours(userId);
    // Profil refusé par le serveur : la raison est montrée et le sélecteur débloqué (avant : rejet silencieux)
    let res;
    try {
      res = await httpClient.put(`/evenements/${evenementId}/participants/${userId}/profil`, { profil });
    } catch (err) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(err, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      return;
    } finally {
      setProfilEnCours(null);
    }
    if (res.success) {
      toast({ title: t('pro.participants.profil.modifie', 'Profil modifié'), description: t('pro.participants.profil.modifieDesc', 'Le prix a été recalculé. Aucun message n’a été envoyé.') });
      await loadParticipants();
    } else {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(res, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
    }
  };

  // « Paiement reçu » : une inscription en attente est confirmée en même temps, et la personne prévenue
  const basculerPaiement = async (idParticipant: number, recu: boolean) => {
    setPaiementEnCours(idParticipant);
    const r = await paiementService.confirmerPaiement(evenementId, idParticipant, recu);
    setPaiementEnCours(null);
    if (!r?.success) {
      toast({ title: t('common.error', 'Erreur'), description: messageErreurServeur(r, t('pro.participants.actions.error', 'Une erreur est survenue')), variant: 'destructive' });
      return;
    }
    toast({ title: recu ? t('paiement.orga.confirme', 'Paiement enregistré : le participant est prévenu') : t('paiement.orga.corrige', 'Paiement retiré') });
    await loadParticipants();
  };

  const loadParticipants = async () => {
    try {
      setLoading(true);
      const response = await httpClient.get<{ data: Participant[] }>(
        `/professionnel/evenements/${evenementId}/participants`
      );

      if (response.success && response.data) {
        // response.data contient directement le tableau de participants
        const participantsList = Array.isArray(response.data) ? response.data : [];
        setParticipants(participantsList as Participant[]);
      }
    } catch (error) {
      console.error('Erreur chargement participants:', error);
    } finally {
      setLoading(false);
    }
  };

  // Liste des inscrits avec leurs réponses au formulaire, au format Excel
  const handleExport = async () => {
    setExporting(true);
    // Le fichier suit le filtre de statut de l'écran (ex. seulement les confirmés)
    const response = await professionnelService.exportParticipants(evenementId, 'excel', filterStatut);
    setExporting(false);
    if (!response.success) {
      toast({
        title: t('toasts.exportFailed', 'Échec de l\'export'),
        description: messageErreurServeur(response, t('toasts.exportFailed', 'Erreur export')),
        variant: 'destructive'
      });
    }
  };

  const loadParticipantProfil = async (userId: number) => {
    try {
      setProfilLoading(true);
      setProfilDialogOpen(true);
      
      const response = await httpClient.get<ParticipantProfil>(
        `/professionnel/evenements/${evenementId}/participants/${userId}/profil`
      );
      if (response.success && response.data) {
        setProfilData(response.data);
      }
    } catch (error) {
      console.error('Erreur chargement profil:', error);
    } finally {
      setProfilLoading(false);
    }
  };

  // Gestion des actions sur les participants (confirmer, rejeter, marquer présent/absent)
  const handleParticipantAction = async (
    userId: number,
    action: 'confirmer' | 'rejeter' | 'marquer_present' | 'marquer_absent',
    notes?: string
  ) => {
    try {
      setActionLoading(userId);

      const response = await httpClient.post(
        `/professionnel/evenements/${evenementId}/participants/manage`,
        { userId, action, notes }
      );

      if (response.success) {
        // Invitation acceptée d'avance : rien n'est envoyé maintenant
        const davance = !!(response.data as { davance?: boolean } | undefined)?.davance;
        // Messages de succès selon l'action
        const messages: Record<string, { title: string; description: string }> = {
          confirmer: {
            title: t('pro.participants.actions.confirmSuccess', 'Participation confirmée'),
            description: t('pro.participants.actions.confirmDesc', 'Le participant a été notifié')
          },
          rejeter: {
            title: t('pro.participants.actions.rejectSuccess', 'Participation refusée'),
            description: t('pro.participants.actions.rejectDesc', 'Le participant a été notifié')
          },
          marquer_present: {
            title: t('pro.participants.actions.presentSuccess', 'Présence enregistrée'),
            description: t('pro.participants.actions.presentDesc', 'Le participant est marqué présent')
          },
          marquer_absent: {
            title: t('pro.participants.actions.absentSuccess', 'Absence enregistrée'),
            description: t('pro.participants.actions.absentDesc', 'Le participant est marqué absent')
          }
        };

        toast(davance
          ? {
            title: t('pro.participants.actions.davanceSuccess', 'Acceptée d’avance'),
            description: t('pro.participants.actions.davanceDesc', 'Elle sera confirmée et recevra « Participation acceptée » dès qu’elle aura accepté son invitation.')
          }
          : { title: messages[action].title, description: messages[action].description });

        // Recharger la liste des participants
        await loadParticipants();
      } else {
        toast({
          title: t('common.error', 'Erreur'),
          description: messageErreurServeur(response, t('pro.participants.actions.error', 'Une erreur est survenue')),
          variant: 'destructive'
        });
      }
    } catch (error) {
      console.error('Erreur action participant:', error);
      toast({
        title: t('common.error', 'Erreur'),
        description: messageErreurServeur(error, t('pro.participants.actions.error', 'Une erreur est survenue')),
        variant: 'destructive'
      });
    } finally {
      setActionLoading(null);
    }
  };

  // Statut inconnu : affiché comme « Inscrit » (comme avant)
  const getStatusBadge = (statut: string) => (
    <StatusBadge
      status={(STATUTS_PARTICIPATION as readonly string[]).includes(statut) ? statut : 'inscrit'}
      size="sm"
    />
  );

  const getRoleBadge = (role: string) => {
    const config: Record<string, { color: string; label: string }> = {
      participant: { color: 'bg-muted text-muted-foreground', label: t('event.roles.participant', 'Participant') },
      organisateur: { color: 'bg-purple-500/15 text-purple-700 dark:text-purple-300', label: t('event.roles.organisateur', 'Organisateur') },
      intervenant: { color: 'bg-orange-500/15 text-orange-700 dark:text-orange-300', label: t('event.roles.intervenant', 'Intervenant') },
      benevole: { color: 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300', label: t('event.roles.benevole', 'Bénévole') },
      staff: { color: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300', label: t('event.roles.staff', 'Staff') }
    };
    const roleConfig = config[role] || config.participant;
    return <Badge className={roleConfig.color}>{roleConfig.label}</Badge>;
  };

  const getOeuvreIcon = (type?: string) => {
    const typeLower = type?.toLowerCase() || '';
    if (typeLower.includes('livre') || typeLower.includes('book')) return BookOpen;
    if (typeLower.includes('musique') || typeLower.includes('music')) return Music;
    if (typeLower.includes('film') || typeLower.includes('video')) return Film;
    return Palette;
  };

  // Même règle que la mention sous chaque nom
  const aRelancer = participants.filter(p => p.statut_participation !== 'annule'
    && (p.User?.email_verifie === false || p.statut_participation === 'invitation')).length;

  // Compteurs calculés sur la liste reçue (2026-12-11 : le serveur ne les envoyait pas, le total et les
  // cases par statut ne s'affichaient jamais). « inscrits » = places prises, sans invitations ni refus.
  const stats = useMemo(() => {
    const parStatut: Record<string, number> = {};
    for (const p of participants) parStatut[p.statut_participation] = (parStatut[p.statut_participation] || 0) + 1;
    const ordonnes = STATUTS_PARTICIPATION.filter((st) => parStatut[st]).map((st) => [st, parStatut[st]] as const);
    const total = participants.filter((p) => !['invitation', 'annule'].includes(p.statut_participation)).length;
    return participants.length ? { total, par_statut: ordonnes } : null;
  }, [participants]);

  const filteredParticipants = participants.filter(p => {
    const matchSearch = !searchQuery || 
      texteRecherchable(p.User.nom, p.User.prenom, p.User.email).includes(searchQuery.toLowerCase());
    const matchStatut = correspondAuStatut(p, filterStatut);
    const matchRole = filterRole === 'all' || p.role_participation === filterRole;
    return matchSearch && matchStatut && matchRole;
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-lg sm:text-2xl">
          <span className="flex items-center gap-2">
            <Users className="h-5 w-5 shrink-0" />
            {t('pro.participants.title', 'Participants')} - {evenementNom}
          </span>
          {stats && (
            <Badge variant="secondary">{stats.total} {t('pro.participants.total', 'inscrits')}</Badge>
          )}
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Filtres */}
        <div className="flex flex-wrap gap-3">
          <div className="flex-1 min-w-[200px]">
            <div className="relative">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder={t('pro.participants.search', 'Rechercher un participant...')}
                aria-label={t('pro.participants.search', 'Rechercher un participant...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="ps-10"
              />
            </div>
          </div>
          <Select value={filterStatut} onValueChange={setFilterStatut}>
            <SelectTrigger className="w-[150px]" aria-label={t('pro.participants.filtreStatut', 'Statut')}>
              <SelectValue placeholder={t('pro.participants.filtreStatut', 'Statut')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('common.allStatuses', 'Tous les statuts')}</SelectItem>
              {STATUTS_PARTICIPATION.map((statut) => (
                <SelectItem key={statut} value={statut}>{libelleStatut(statut, t)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filterRole} onValueChange={setFilterRole}>
            <SelectTrigger className="w-[150px]" aria-label={t('pro.participants.filtreRole', 'Rôle')}>
              <SelectValue placeholder={t('pro.participants.filtreRole', 'Rôle')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('common.allRoles', 'Tous les rôles')}</SelectItem>
              <SelectItem value="participant">{t('event.roles.participant', 'Participant')}</SelectItem>
              <SelectItem value="intervenant">{t('event.roles.intervenant', 'Intervenant')}</SelectItem>
              <SelectItem value="benevole">{t('event.roles.benevole', 'Bénévole')}</SelectItem>
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            onClick={handleExport}
            disabled={exporting || !participants.some((p) => correspondAuStatut(p, filterStatut))}
          >
            {exporting
              ? <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />
              : <Download className="h-4 w-4 me-2" aria-hidden="true" />}
            {filterStatut !== 'all'
              ? t('pro.participants.exportExcelFiltre', 'Télécharger en Excel : {{statut}}', { statut: libelleStatut(filterStatut, t) })
              : t('pro.participants.exportExcel', 'Télécharger en Excel')}
          </Button>
          {aRelancer > 0 && (
            <Button variant="outline" onClick={() => setRelanceOuverte(true)} disabled={relanceEnCours}>
              {relanceEnCours
                ? <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />
                : <Mail className="h-4 w-4 me-2" aria-hidden="true" />}
              {t('pro.participants.invitation.relancer', 'Renvoyer à ceux qui n’ont pas fini ({{count}})', { count: aRelancer })}
            </Button>
          )}
          <Button variant="outline" onClick={() => setImportOuvert(true)}>
            <FileSpreadsheet className="h-4 w-4 me-2" aria-hidden="true" />
            {t('pro.participants.import.bouton', 'Importer une liste (Excel)')}
          </Button>
          <Button onClick={() => setMessageOuvert(true)} disabled={participants.length === 0}>
            <Send className="h-4 w-4 me-2" aria-hidden="true" />
            {t('pro.participants.messages.bouton', 'Écrire aux participants')}
          </Button>
          {/* Message libre envoyé depuis la messagerie de l'organisateur (sans quota du site) */}
          {/* Adresses des personnes affichées (statut, rôle et recherche de l'écran, 2026-12-11) */}
          <EcrireAvecMessagerie
            participants={filteredParticipants}
            evenementNom={evenementNom}
            statut={filterStatut}
            libelleFiltre={filterStatut !== 'all' ? libelleStatut(filterStatut, t) : undefined}
            filtreActif={filterStatut !== 'all' || filterRole !== 'all' || !!searchQuery}
          />
        </div>
        <MessageParticipantsDialog
          evenementId={evenementId}
          ouvert={messageOuvert}
          onFermer={() => setMessageOuvert(false)}
          cibleInitiale={cibleDuFiltre(filterStatut)}
        />
        <ConfirmDialog
          open={relanceOuverte}
          onOpenChange={setRelanceOuverte}
          title={t('pro.participants.invitation.relanceTitre', 'Renvoyer l’e-mail à {{count}} participant(s) ?', { count: aRelancer })}
          description={t('pro.participants.invitation.relanceDesc', 'Chaque personne qui n’a pas fini recevra de nouveau l’e-mail pour choisir son mot de passe ou confirmer son inscription.')}
          confirmLabel={t('pro.participants.invitation.renvoyer', 'Renvoyer l’email')}
          onConfirm={relancerTous}
        />
        <ImportInscriptionsDialog
          evenementId={evenementId}
          ouvert={importOuvert}
          onFermer={() => setImportOuvert(false)}
          onImporte={() => loadParticipants()}
        />

        {/* Statistiques rapides */}
        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {stats.par_statut.map(([statut, count]) => (
              <div key={statut} className="text-center p-2 bg-muted/50 rounded-lg">
                <div className="text-lg font-bold">{count}</div>
                <div className="text-xs text-muted-foreground">{libelleStatut(statut, t)}</div>
              </div>
            ))}
          </div>
        )}

        <Separator />

        {/* Liste des participants */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <Skeleton key={i} className="h-24 w-full" />
            ))}
          </div>
        ) : filteredParticipants.length === 0 ? (
          <div className="text-center py-8">
            <Users className="h-12 w-12 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground">
              {t('pro.participants.empty', 'Aucun participant trouvé')}
            </p>
          </div>
        ) : (
          <ScrollArea className="h-[400px]">
            <div className="space-y-3">
              {filteredParticipants.map((participant) => (
                <div
                  key={participant.id_EventUser}
                  className="p-4 border rounded-lg hover:bg-muted/50 transition-colors"
                >
                  {/* Téléphone : boutons sous les informations ; écran large : à droite */}
                  <div className="flex flex-wrap items-start gap-4">
                    {/* Avatar */}
                    <Avatar className="h-12 w-12">
                      <AvatarImage src={participant.User.photo_profil} />
                      <AvatarFallback>
                        {initiales(participant.User.prenom, participant.User.nom, i18n.language)}
                      </AvatarFallback>
                    </Avatar>

                    {/* Infos */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-semibold">
                          {td(participant.User.prenom)} {td(participant.User.nom)}
                        </h4>
                        {getStatusBadge(participant.statut_participation)}
                        {getRoleBadge(participant.role_participation)}
                      </div>
                      <p className="text-sm text-muted-foreground">{participant.User.email}</p>
                      {/* Mot de passe : bouton pour tout participant ; grisé quand la personne a déjà choisi
                          son mot de passe (l'email « Choisir mon mot de passe » ne servirait à rien) */}
                      {participant.statut_participation !== 'annule' && (() => {
                        // Invitation pas encore confirmée : l'email (demande de confirmation) peut être renvoyé
                        // Trois cas : pas de mot de passe ; mot de passe choisi mais participation pas confirmée
                        // (le bouton renvoie alors la demande de confirmation) ; tout est fait (bouton grisé)
                        // Invitation : le serveur ne dit pas si la personne a déjà un compte (vie privée) ; il
                        // choisit lui-même le bon e-mail (mot de passe à choisir, ou confirmation)
                        const enInvitation = participant.statut_participation === 'invitation';
                        // accepte_conditions faux : compte importé sans mot de passe, même si l'e-mail a été
                        // « vérifié » à la main par l'administration
                        const motDePasseChoisi = participant.User.email_verifie !== false && participant.User.accepte_conditions !== false;
                        const aSonMotDePasse = !enInvitation && motDePasseChoisi;
                        return (
                          <div className="flex flex-wrap items-center gap-2 mt-1">
                            {enInvitation
                              ? (participant.valide_par
                                ? <span className="text-xs text-green-700">{t('pro.participants.invitation.davance', 'Acceptée d’avance : elle sera confirmée dès qu’elle répondra')}</span>
                                : <span className="text-xs text-amber-700">{t('pro.participants.invitation.enAttente', 'Invitation envoyée : en attente de sa réponse')}</span>)
                              : aSonMotDePasse
                                ? <span className="text-xs text-muted-foreground">{t('pro.participants.invitation.dejaChoisi', 'Mot de passe déjà choisi')}</span>
                                : <span className="text-xs text-amber-700">{t('pro.participants.invitation.nonActive', 'Compte pas encore activé : e-mail non confirmé')}</span>}
                            <Button
                              variant="outline" size="sm" className="h-7"
                              onClick={() => renvoyerInvitation(participant.id_user)}
                              disabled={aSonMotDePasse || renvoiEnCours === participant.id_user}
                              title={aSonMotDePasse ? t('pro.participants.invitation.inutile', 'Cette personne a déjà choisi son mot de passe') : undefined}
                            >
                              {renvoiEnCours === participant.id_user
                                ? <Loader2 className="h-3 w-3 me-1 animate-spin" aria-hidden="true" />
                                : aSonMotDePasse
                                  ? <CheckCircle className="h-3 w-3 me-1" aria-hidden="true" />
                                  : <Mail className="h-3 w-3 me-1" aria-hidden="true" />}
                              {enInvitation
                                ? t('pro.participants.invitation.renvoyerInvitation', 'Lui renvoyer l’invitation')
                                : t('pro.participants.invitation.renvoyer', 'Renvoyer l’email')}
                            </Button>
                            {(enInvitation ? participant.User.email_corrigeable === true : participant.User.accepte_conditions === false) && (
                              <Button
                                variant="outline" size="sm" className="h-7"
                                onClick={() => { setEmailACorriger({ id_user: participant.id_user, email: participant.User.email }); setNouvelEmail(participant.User.email); }}
                              >
                                <Pencil className="h-3 w-3 me-1" aria-hidden="true" />
                                {t('pro.participants.correctionEmail.bouton', 'Corriger l’e-mail')}
                              </Button>
                            )}
                          </div>
                        );
                      })()}
                      <p className="text-xs text-muted-foreground mt-1">
                        <Calendar className="inline h-3 w-3 me-1" />
                        {t('pro.participants.registeredOn', 'Inscrit le')} {formatDate(participant.date_inscription, { dateStyle: 'medium' })}
                      </p>
                      {/* À payer : profil choisi et montant calculé à l'inscription */}
                      {(Number(participant.montant_du) > 0 || typeof participant.reponses_inscription?.profil === 'string') && (
                        <p className="text-sm mt-1">
                          {participant.montant_du === null || participant.montant_du === undefined
                            ? <span className="text-muted-foreground">{t('events.tarif.aConvenir', 'à convenir')}</span>
                            : Number(participant.montant_du) > 0
                              ? <span className="font-semibold text-primary">{formatPrice(Number(participant.montant_du), participant.devise === 'EUR' ? 'EUR' : undefined)}</span>
                              : <span className="text-muted-foreground">{t('events.free', 'Gratuit')}</span>}
                          {typeof participant.reponses_inscription?.profil === 'string' && (
                            <span className="text-muted-foreground"> · {participant.reponses_inscription.profil}
                              {typeof participant.reponses_inscription?.profil_autre === 'string' && ` (${participant.reponses_inscription.profil_autre})`}
                            </span>
                          )}
                          {participant.reponses_inscription?.presence === 'Partielle' && (
                            <span className="text-muted-foreground"> · {t('pro.participants.partielle', 'présence partielle')}</span>
                          )}
                        </p>
                      )}
                      {/* Paiement direct : l'organisateur indique qu'il a reçu l'argent (Tala DZ n'encaisse rien) */}
                      {Number(participant.montant_du) > 0 && !['annule', 'invitation'].includes(participant.statut_participation) && (
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-sm">
                          {participant.date_paiement ? (
                            <>
                              <Badge className="bg-green-100 text-green-800 hover:bg-green-100">
                                <CheckCircle className="h-3 w-3 me-1" aria-hidden="true" />
                                {t('paiement.orga.recuLe', 'Payé le {{date}}', { date: formatDate(participant.date_paiement, { dateStyle: 'medium' }) })}
                              </Badge>
                              <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={paiementEnCours === participant.id_user}
                                onClick={() => basculerPaiement(participant.id_user, false)}>
                                {t('paiement.orga.annuler', 'Ce n’est pas payé')}
                              </Button>
                            </>
                          ) : (
                            <>
                              <span className="text-amber-700">{t('paiement.orga.enAttente', 'Paiement en attente')}</span>
                              <Button variant="outline" size="sm" className="h-7" disabled={paiementEnCours === participant.id_user}
                                onClick={() => basculerPaiement(participant.id_user, true)}>
                                {paiementEnCours === participant.id_user ? <Loader2 className="h-3 w-3 me-1 animate-spin" aria-hidden="true" /> : <CheckCircle className="h-3 w-3 me-1" aria-hidden="true" />}
                                {t('paiement.orga.recu', 'Paiement reçu')}
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                      {profils.length > 0 && participant.statut_participation !== 'annule' && (() => {
                        const actuel = participant.reponses_inscription?.profil;
                        const connu = typeof actuel === 'string' && profils.some(pr => pr.valeur === actuel);
                        return (
                          <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
                            <span className="text-muted-foreground">{t('pro.participants.profil.label', 'Profil :')}</span>
                            <Select
                              value={connu ? (actuel as string) : ''}
                              onValueChange={(v) => changerProfil(participant.id_user, v)}
                              disabled={profilEnCours === participant.id_user}
                            >
                              <SelectTrigger
                                className={cn('w-64 h-8', !connu && 'border-amber-500')}
                                aria-label={t('pro.participants.profil.de', 'Profil de {{nom}}', { nom: `${td(participant.User.prenom)} ${td(participant.User.nom)}`.trim() })}
                              >
                                <SelectValue placeholder={t('pro.participants.profil.choisir', 'À choisir')} />
                              </SelectTrigger>
                              <SelectContent>
                                {profils.map(pr => (
                                  <SelectItem key={pr.valeur} value={pr.valeur}>{getLocalizedText(pr.label, i18n.language, pr.valeur)}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })()}
                      {residences.length > 0 && participant.statut_participation !== 'annule' && (() => {
                        const actuelle = participant.reponses_inscription?.residence;
                        const connue = typeof actuelle === 'string' && residences.some(r => r.valeur === actuelle);
                        // « En Algérie » choisi, mais inscription envoyée depuis l'étranger : à vérifier
                        const aVerifier = actuelle === 'algerie' && participant.reponses_inscription?._connexion === 'etranger';
                        return (
                          <div className="flex flex-wrap items-center gap-2 mt-2 text-sm">
                            {aVerifier && (
                              <p className="w-full text-xs text-amber-700" role="note">
                                {t('pro.participants.residence.aVerifier', 'A choisi « En Algérie », mais s’est inscrit(e) depuis une connexion à l’étranger (voyage, VPN… ou prix pour l’étranger à demander).')}
                              </p>
                            )}
                            <span className="text-muted-foreground">{t('pro.participants.residence.label', 'Résidence :')}</span>
                            <Select
                              value={connue ? (actuelle as string) : ''}
                              onValueChange={(v) => changerResidence(participant.id_user, v)}
                              disabled={residenceEnCours === participant.id_user}
                            >
                              <SelectTrigger
                                className="w-64 h-8"
                                aria-label={t('pro.participants.residence.de', 'Résidence de {{nom}}', { nom: `${td(participant.User.prenom)} ${td(participant.User.nom)}`.trim() })}
                              >
                                <SelectValue placeholder={t('pro.participants.residence.nonIndiquee', 'Non indiquée (prix en dinars)')} />
                              </SelectTrigger>
                              <SelectContent>
                                {residences.map(r => (
                                  <SelectItem key={r.valeur} value={r.valeur}>{getLocalizedText(r.label, i18n.language, r.valeur)}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        );
                      })()}

                      {/* Œuvres soumises - cliquables pour voir les détails */}
                      {participant.oeuvres_soumises && participant.oeuvres_soumises.length > 0 && (
                        <div className="mt-2">
                          <p className="text-xs font-medium text-muted-foreground mb-1">
                            <Palette className="inline h-3 w-3 me-1" />
                            {participant.oeuvres_soumises.length} {t('pro.participants.worksSubmitted', 'œuvre(s) soumise(s)')}:
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {participant.oeuvres_soumises.slice(0, 3).map((oeuvre) => (
                              // Vrai bouton à l'allure d'un badge : atteignable au clavier (audit V11 COD-17)
                              <button
                                type="button"
                                key={oeuvre.id_oeuvre}
                                className={cn(badgeVariants({ variant: 'outline' }), 'text-xs cursor-pointer hover:bg-primary hover:text-primary-foreground transition-colors')}
                                onClick={() => {
                                  setSelectedOeuvre(oeuvre);
                                  setOeuvreAuteur({ nom: participant.User.nom, prenom: participant.User.prenom });
                                  setOeuvreDialogOpen(true);
                                }}
                              >
                                <Eye className="h-3 w-3 me-1" aria-hidden="true" />
                                {td(oeuvre.titre)}
                              </button>
                            ))}
                            {participant.oeuvres_soumises.length > 3 && (
                              <button
                                type="button"
                                className={cn(badgeVariants({ variant: 'outline' }), 'text-xs cursor-pointer hover:bg-muted')}
                                onClick={() => loadParticipantProfil(participant.id_user)}
                              >
                                +{participant.oeuvres_soumises.length - 3} {t('common.more', 'autres')}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col gap-2 w-full sm:w-auto">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => loadParticipantProfil(participant.id_user)}
                      >
                        <Eye className="h-4 w-4 me-1" />
                        {t('pro.participants.viewProfile', 'Voir profil')}
                      </Button>

                      {/* Actions selon le statut : chaque décision se corrige (avant : présent, absent ou refusé
                          étaient définitifs), et une personne inscrite qui arrive se marque présente d'un coup */}
                      <div className="flex flex-wrap gap-1">
                        {participant.statut_participation === 'present' && (
                          <Badge className="bg-primary/15 text-primary">
                            <CheckCircle className="h-3 w-3 me-1" />
                            {t('status.present', 'Présent')}
                          </Badge>
                        )}
                        {(ACTIONS_PAR_STATUT[participant.statut_participation as string] || [])
                          // Invitation déjà acceptée d'avance : plus de « Confirmer »
                          .filter((action) => !(action === 'confirmer' && participant.statut_participation === 'invitation' && participant.valide_par))
                          .map((action) => {
                          const { libelle, defaut, Icone, variante } = ACTION_AFFICHAGE[action];
                          return (
                            <Button
                              key={action}
                              variant={variante}
                              size="sm"
                              onClick={() => handleParticipantAction(participant.id_user, action)}
                              disabled={actionLoading === participant.id_user}
                            >
                              {actionLoading === participant.id_user ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Icone className="h-4 w-4 me-1" />
                              )}
                              {t(libelle, defaut)}
                            </Button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </CardContent>

      {/* Dialog profil participant */}
      <Dialog open={profilDialogOpen} onOpenChange={setProfilDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <User className="h-5 w-5" />
              {t('pro.participants.profile', 'Profil du participant')}
            </DialogTitle>
          </DialogHeader>

          {profilLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : profilData ? (
            <div className="space-y-6">
              {/* En-tête profil */}
              <div className="flex items-start gap-4">
                <Avatar className="h-20 w-20">
                  <AvatarImage src={getAssetUrl(profilData.profil.photo_url)} />
                  <AvatarFallback className="text-xl">
                    {initiales(profilData.profil.prenom, profilData.profil.nom, i18n.language)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex-1">
                  <h3 className="text-xl font-bold">
                    {td(profilData.profil.prenom)} {td(profilData.profil.nom)}
                  </h3>
                  {profilData.profil.TypeUser && (
                    <Badge variant="secondary" className="mt-1">
                      {td(profilData.profil.TypeUser.nom_type)}
                    </Badge>
                  )}
                  {profilData.profil.biographie && (
                    <p className="text-sm text-muted-foreground mt-2">{td(profilData.profil.biographie)}</p>
                  )}
                  
                  {/* Contact */}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <Button variant="ghost" size="sm" asChild>
                      <a href={`mailto:${profilData.profil.email}`}>
                        <Mail className="h-4 w-4 me-1" />
                        {profilData.profil.email}
                      </a>
                    </Button>
                    {profilData.profil.telephone && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={`tel:${profilData.profil.telephone}`}>
                          <Phone className="h-4 w-4 me-1" aria-hidden="true" />
                          <bdi dir="ltr">{profilData.profil.telephone}</bdi>
                        </a>
                      </Button>
                    )}
                    {profilData.profil.site_web && (
                      <Button variant="ghost" size="sm" asChild>
                        <a href={safeExternalUrl(profilData.profil.site_web)} target="_blank" rel="noopener noreferrer">
                          <Globe className="h-4 w-4 me-1" />
                          {t('common.website', 'Site web')}
                        </a>
                      </Button>
                    )}
                    <SocialLinks
                      links={profilData.profil.reseaux_sociaux}
                      ownerName={`${profilData.profil.prenom} ${profilData.profil.nom}`}
                    />
                  </div>
                </div>
              </div>

              <Separator />

              {/* Inscription à cet événement */}
              <div>
                <h4 className="font-semibold mb-2 flex items-center gap-2">
                  <Calendar className="h-4 w-4" />
                  {t('pro.participants.eventRegistration', 'Inscription à cet événement')}
                </h4>
                <div className="flex gap-2 flex-wrap">
                  {getStatusBadge(profilData.participation.statut_participation)}
                  {getRoleBadge(profilData.participation.role_participation)}
                  <span className="text-sm text-muted-foreground">
                    {t('pro.participants.registeredOn', 'Inscrit le')} {formatDate(profilData.participation.date_inscription, { dateStyle: 'long' })}
                  </span>
                </div>
                {profilData.participation.notes && (
                  <p className="text-sm mt-2 p-2 bg-muted rounded">
                    <strong>{t('common.notes', 'Notes')}:</strong> {profilData.participation.notes}
                  </p>
                )}
                <ReponsesInscription
                  formulaire={profilData.formulaire}
                  reponses={profilData.participation.reponses_inscription}
                />
              </div>

              {/* Œuvres soumises pour cet événement */}
              {profilData.oeuvres_soumises && profilData.oeuvres_soumises.length > 0 && (
                <div>
                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                    <Palette className="h-4 w-4" />
                    {t('pro.participants.submittedWorks', 'Œuvres soumises pour cet événement')} ({profilData.oeuvres_soumises.length})
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {profilData.oeuvres_soumises.map((oeuvre) => {
                      const Icon = getOeuvreIcon(oeuvre.TypeOeuvre?.nom_type);
                      return (
                        <div
                          key={oeuvre.id_oeuvre}
                          className="flex items-center gap-3 p-3 border rounded-lg cursor-pointer hover:bg-muted/50 transition-colors"
                          onClick={() => {
                            setSelectedOeuvre(oeuvre);
                            setOeuvreAuteur({ nom: profilData.profil.nom, prenom: profilData.profil.prenom });
                            setProfilDialogOpen(false);
                            setOeuvreDialogOpen(true);
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedOeuvre(oeuvre); setOeuvreAuteur({ nom: profilData.profil.nom, prenom: profilData.profil.prenom }); setProfilDialogOpen(false); setOeuvreDialogOpen(true); } }}
                        >
                          {oeuvre.image_url ? (
                            <img loading="lazy" decoding="async" src={oeuvre.image_url} alt={td(oeuvre.titre)} className="w-16 h-16 object-cover rounded" />
                          ) : (
                            <div className="w-16 h-16 bg-muted rounded flex items-center justify-center">
                              <Icon className="h-8 w-8 text-muted-foreground" />
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="font-medium truncate">{td(oeuvre.titre)}</p>
                            {oeuvre.TypeOeuvre && (
                              <p className="text-xs text-muted-foreground">{td(oeuvre.TypeOeuvre.nom_type)}</p>
                            )}
                            {oeuvre.description && (
                              <p className="text-xs text-muted-foreground truncate mt-1">{td(oeuvre.description)}</p>
                            )}
                          </div>
                          <Eye className="h-4 w-4 text-muted-foreground" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Portfolio (autres œuvres) */}
              {profilData.portfolio && profilData.portfolio.length > 0 && (
                <div>
                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                    <BookOpen className="h-4 w-4" />
                    {t('pro.participants.portfolio', 'Portfolio')} ({profilData.portfolio.length} {t('common.works', 'œuvres')})
                  </h4>
                  <ScrollArea className="h-36">
                    <div className="flex gap-3">
                      {profilData.portfolio.map((oeuvre) => (
                        <div
                          key={oeuvre.id_oeuvre}
                          className="flex-shrink-0 w-28 cursor-pointer hover:opacity-80 transition-opacity"
                          onClick={() => {
                            setSelectedOeuvre(oeuvre);
                            setOeuvreAuteur({ nom: profilData.profil.nom, prenom: profilData.profil.prenom });
                            setProfilDialogOpen(false);
                            setOeuvreDialogOpen(true);
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedOeuvre(oeuvre); setOeuvreAuteur({ nom: profilData.profil.nom, prenom: profilData.profil.prenom }); setProfilDialogOpen(false); setOeuvreDialogOpen(true); } }}
                        >
                          {oeuvre.image_url ? (
                            <img loading="lazy" decoding="async" src={oeuvre.image_url} alt={td(oeuvre.titre)} className="w-28 h-28 object-cover rounded shadow-sm" />
                          ) : (
                            <div className="w-28 h-28 bg-muted rounded flex items-center justify-center shadow-sm">
                              <Palette className="h-8 w-8 text-muted-foreground" />
                            </div>
                          )}
                          <p className="text-xs truncate mt-1 font-medium">{td(oeuvre.titre)}</p>
                          {oeuvre.TypeOeuvre && (
                            <p className="text-xs text-muted-foreground truncate">{td(oeuvre.TypeOeuvre.nom_type)}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </ScrollArea>
                </div>
              )}

              {/* Historique participations */}
              {profilData.historique_participations && profilData.historique_participations.length > 0 && (
                <div>
                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                    <Calendar className="h-4 w-4" />
                    {t('pro.participants.participationHistory', 'Historique des participations')}
                  </h4>
                  <div className="space-y-2">
                    {profilData.historique_participations.slice(0, 5).map((h, idx) => (
                      <div key={idx} className="flex items-center justify-between text-sm p-2 bg-muted/50 rounded">
                        <span>{td(h.evenement?.nom_evenement)}</span>
                        <span className="text-muted-foreground">
                          {h.evenement?.date_debut && formatDate(h.evenement.date_debut, { dateStyle: 'medium' })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground">
              {t('pro.participants.loadError', 'Impossible de charger le profil')}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog détails œuvre */}
      <Dialog open={oeuvreDialogOpen} onOpenChange={setOeuvreDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Palette className="h-5 w-5" />
              {t('pro.participants.workDetails', 'Détails de l\'œuvre')}
            </DialogTitle>
          </DialogHeader>

          {selectedOeuvre && (
            <div className="space-y-6">
              {/* Image principale */}
              <div className="relative">
                {selectedOeuvre.image_url ? (
                  <img loading="lazy" decoding="async"
                    src={selectedOeuvre.image_url}
                    alt={td(selectedOeuvre.titre)}
                    className="w-full h-64 object-cover rounded-lg"
                  />
                ) : (
                  <div className="w-full h-64 bg-muted rounded-lg flex items-center justify-center">
                    <Palette className="h-16 w-16 text-muted-foreground" />
                  </div>
                )}
              </div>

              {/* Titre et type */}
              <div>
                <h3 className="text-2xl font-bold">{td(selectedOeuvre.titre)}</h3>
                {selectedOeuvre.TypeOeuvre && (
                  <Badge variant="secondary" className="mt-2">
                    {td(selectedOeuvre.TypeOeuvre.nom_type)}
                  </Badge>
                )}
              </div>

              {/* Auteur */}
              {oeuvreAuteur && (
                <div className="flex items-center gap-2 p-3 bg-muted/50 rounded-lg">
                  <User className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="text-sm text-muted-foreground">{t('pro.participants.author', 'Auteur / Artiste')}</p>
                    <p className="font-medium">{td(oeuvreAuteur.prenom)} {td(oeuvreAuteur.nom)}</p>
                  </div>
                </div>
              )}

              {/* Description */}
              {selectedOeuvre.description && (
                <div>
                  <h4 className="font-semibold mb-2">{t('common.description', 'Description')}</h4>
                  <p className="text-muted-foreground whitespace-pre-wrap">{td(selectedOeuvre.description)}</p>
                </div>
              )}

              {/* Description de présentation (spécifique à l'événement) */}
              {selectedOeuvre.description_presentation && (
                <div className="p-3 bg-primary/5 border border-primary/20 rounded-lg">
                  <h4 className="font-semibold mb-2 flex items-center gap-2">
                    <Calendar className="h-4 w-4" />
                    {t('pro.participants.presentationDesc', 'Note pour cet événement')}
                  </h4>
                  <p className="text-sm">{td(selectedOeuvre.description_presentation)}</p>
                </div>
              )}

              {/* Informations techniques */}
              <div className="grid grid-cols-2 gap-4">
                {selectedOeuvre.annee_creation && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.yearCreation', 'Année de création')}</p>
                    <p className="font-medium">{selectedOeuvre.annee_creation}</p>
                  </div>
                )}
                {selectedOeuvre.dimensions && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.dimensions', 'Dimensions')}</p>
                    <p className="font-medium">{selectedOeuvre.dimensions}</p>
                  </div>
                )}
                {selectedOeuvre.materiaux && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.materials', 'Matériaux')}</p>
                    <p className="font-medium">{td(selectedOeuvre.materiaux)}</p>
                  </div>
                )}
                {selectedOeuvre.technique && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.technique', 'Technique')}</p>
                    <p className="font-medium">{td(selectedOeuvre.technique)}</p>
                  </div>
                )}
                {/* Champs spécifiques aux livres */}
                {selectedOeuvre.editeur && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.publisher', 'Éditeur')}</p>
                    <p className="font-medium">{td(selectedOeuvre.editeur)}</p>
                  </div>
                )}
                {selectedOeuvre.isbn && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">ISBN</p>
                    <p className="font-medium">{selectedOeuvre.isbn}</p>
                  </div>
                )}
                {selectedOeuvre.nombre_pages && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.pageCount', 'Nombre de pages')}</p>
                    <p className="font-medium">{selectedOeuvre.nombre_pages}</p>
                  </div>
                )}
                {selectedOeuvre.date_publication && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.publicationDate', 'Date de publication')}</p>
                    <p className="font-medium">{formatDate(selectedOeuvre.date_publication, { dateStyle: 'long' })}</p>
                  </div>
                )}
                {selectedOeuvre.langue && (
                  <div className="p-3 bg-muted/30 rounded-lg">
                    <p className="text-xs text-muted-foreground">{t('oeuvre.language', 'Langue')}</p>
                    <p className="font-medium">{td(selectedOeuvre.langue)}</p>
                  </div>
                )}
              </div>

              {/* Galerie de médias */}
              {selectedOeuvre.Medias && selectedOeuvre.Medias.length > 0 && (
                <div>
                  <h4 className="font-semibold mb-2">{t('oeuvre.gallery', 'Galerie')}</h4>
                  <div className="grid grid-cols-3 gap-2">
                    {/* Lien vers l'image en grand : atteignable au clavier, nommé par son texte de remplacement */}
                    {selectedOeuvre.Medias.map((media, i) => (
                      <a
                        key={media.id_media}
                        href={getAssetUrl(media.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <img loading="lazy" decoding="async"
                          src={getAssetUrl(media.url)}
                          alt={t('pro.participants.imageOeuvre', 'Image {{n}} de l’œuvre, en grand', { n: i + 1 })}
                          className="w-full h-24 object-cover rounded hover:opacity-80"
                        />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* Bouton pour voir la page complète */}
              <div className="flex justify-end gap-2 pt-4 border-t">
                <Button variant="outline" onClick={() => setOeuvreDialogOpen(false)}>
                  {t('common.close', 'Fermer')}
                </Button>
                <Button asChild>
                  <a href={`/oeuvres/${selectedOeuvre.id_oeuvre}`} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4 me-2" />
                    {t('pro.participants.viewFullPage', 'Voir page complète')}
                  </a>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!emailACorriger} onOpenChange={(o) => { if (!o && !correctionEnCours) setEmailACorriger(null); }}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={(e) => { e.preventDefault(); corrigerEmail(); }}>
            <DialogHeader>
              <DialogTitle>{t('pro.participants.correctionEmail.titre', 'Corriger l’adresse e-mail')}</DialogTitle>
              <DialogDescription>
                {t('pro.participants.correctionEmail.explication', 'La personne n’a pas encore activé son compte. L’invitation repart à la nouvelle adresse et le lien envoyé à l’ancienne ne marche plus.')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2 py-4">
              <p className="text-sm text-muted-foreground">
                {t('pro.participants.correctionEmail.ancienne', 'Adresse actuelle :')} <span dir="ltr">{emailACorriger?.email}</span>
              </p>
              <Label htmlFor="nouvel-email-participant">{t('pro.participants.correctionEmail.nouvelle', 'Bonne adresse e-mail')}</Label>
              <Input
                id="nouvel-email-participant" type="email" dir="ltr" required autoComplete="off"
                value={nouvelEmail} onChange={(e) => setNouvelEmail(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEmailACorriger(null)} disabled={correctionEnCours}>
                {t('common.cancel', 'Annuler')}
              </Button>
              <Button type="submit" disabled={correctionEnCours || !nouvelEmail.trim() || nouvelEmail.trim().toLowerCase() === emailACorriger?.email.toLowerCase()}>
                {correctionEnCours && <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" />}
                {t('pro.participants.correctionEmail.envoyer', 'Corriger et renvoyer l’invitation')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export default ParticipantsManager;
