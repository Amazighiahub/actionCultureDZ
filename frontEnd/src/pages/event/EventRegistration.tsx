/**
 * EventRegistration - Composant d'inscription à l'événement
 * Gère l'inscription, la désinscription et affiche le statut
 * Supporte la soumission d'œuvres selon le type d'événement
 */
import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { montantEtDevise, prixAConvenir, tarificationDe, aPrixEtranger, PRESENCE_PARTIELLE, RESIDENCE, NOMBRE_PERSONNES_MAX } from '@/utils/tarifEvenement';
import PrixEtranger from '@/components/event/PrixEtranger';
import PaiementInscription from '@/components/event/PaiementInscription';
import { finEffective } from '@/utils/statutEvenement';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import StatusBadge from '@/components/shared/StatusBadge';
import { Progress } from '@/components/ui/progress';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/components/ui/dialog';
import {
  Calendar, Clock, Users, Ticket, CheckCircle, XCircle,
  AlertCircle, Loader2, UserPlus, UserMinus,
  Mail, Phone, Palette, BookOpen, Music, Film, Heart
} from 'lucide-react';
import { oeuvreService } from '@/services/oeuvre.service';
import { paiementService } from '@/services/paiement.service';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import { useTranslateData } from '@/hooks/useTranslateData';
import { cn } from '@/lib/Utils';
import type { Evenement } from '@/types/models/evenement.types';
import type { TypeEvenement } from '@/types/models/references.types';
import type { TexteMultilingue } from '@/types/common/multilingual.types';
import { texteRecherchable } from '@/utils/getLocalizedText';
import type { InscriptionPayload } from '@/services/evenement.service';
import type { ResultatInscription } from '@/hooks/useEventDetails';
import { messageErreurServeur } from '@/utils/erreurServeur';
import { SaisieConserveeAvis, useSaisieConservee } from '@/hooks/useSaisieConservee';
import FormulaireInscription from '@/components/event/FormulaireInscription';
import {
  AccordConditions, COORDONNEES_VIDES, CoordonneesInscription, erreursCoordonnees, idCoordonnee,
  type Coordonnees, type ErreursCoordonnees
} from '@/components/event/CoordonneesInscription';
import AntiRobot, { estRefusAntiRobot, useAntiRobot } from '@/components/shared/AntiRobot';
import { evenementService } from '@/services/evenement.service';
import {
  configInscriptionValide,
  listerChamps,
  reponsesAEnvoyer,
  verifierReponses,
  type ErreurChamp,
  type Reponses,
  type ValeurReponse
} from '@/utils/formulaireInscription';

interface ConfigSoumission {
  type_oeuvre: string[];
  requis: boolean;
  max_soumissions: number;
  /** Texte multilingue { fr, ar, en } (scripts de configuration des types) */
  label: TexteMultilingue;
}

/** Seuls ces deux réglages servent ici */
interface InscriptionConfig {
  accepte_soumissions: boolean;
  config_soumission: ConfigSoumission | null;
}

/**
 * Réglages de soumission d'œuvres : colonnes du modèle TypeEvenement côté serveur,
 * absentes du type partagé TypeEvenement.
 */
type TypeEvenementSoumissions = TypeEvenement & {
  accepte_soumissions?: boolean;
  config_soumission?: ConfigSoumission | null;
};

interface OeuvreSimple {
  id_oeuvre: number;
  titre: TexteMultilingue;
  description?: TexteMultilingue;
  image_url?: string;
  /** nom_type est un texte multilingue côté serveur */
  TypeOeuvre?: { nom_type: TexteMultilingue };
}

interface EventRegistrationProps {
  event: Evenement;
  onRegister: (data?: InscriptionPayload) => Promise<ResultatInscription>;
  onUnregister?: () => Promise<boolean>;
  isRegistered?: boolean;
  /** statut_participation renvoyé par l'API (invitation, inscrit, confirme, present, absent, annule) */
  registrationStatus?: string;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
}

const EventRegistration: React.FC<EventRegistrationProps> = ({
  event,
  onRegister,
  onUnregister,
  isRegistered = false,
  registrationStatus,
  isFavorite = false,
  onToggleFavorite
}) => {
  const { t } = useTranslation();
  const { isAuthenticated, isProfessional, user } = useAuth();
  const { formatDate } = useFormatDate();
  const { formatPrice } = useLocalizedNumber();
  const { td, safe } = useTranslateData();
  const { toast } = useToast();

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nombrePersonnes, setNombrePersonnes] = useState(1);
  // Nombre tapé au-dessus de la limite : ramené à la limite ET dit à la personne (audit V14 D1, avant : en silence)
  const [nombreReduit, setNombreReduit] = useState(false);
  const [commentaire, setCommentaire] = useState('');
  
  // États pour la soumission d'œuvres
  const [inscriptionConfig, setInscriptionConfig] = useState<InscriptionConfig | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [mesOeuvres, setMesOeuvres] = useState<OeuvreSimple[]>([]);
  const [selectedOeuvres, setSelectedOeuvres] = useState<number[]>([]);
  const [oeuvresLoading, setOeuvresLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  // Inscription sans être connecté (2026-12-16) : coordonnées, accord, anti-robots ; adresse où l'e-mail est parti
  const [coordonnees, setCoordonnees] = useState<Coordonnees>(COORDONNEES_VIDES);
  const [accepte, setAccepte] = useState(false);
  const [erreursVisiteur, setErreursVisiteur] = useState<ErreursCoordonnees>({});
  const [envoyeA, setEnvoyeA] = useState<string | null>(null);
  const antiRobot = useAntiRobot();

  // Formulaire propre au type d'événement (ex. Chantier-école) — sinon formulaire de base
  const configType = event.TypeEvenement?.config_inscription;
  const formulaire = configInscriptionValide(configType) ? configType : null;
  const formulaireRemplaceBase = !!formulaire?.remplace_formulaire_base;
  const [reponses, setReponses] = useState<Reponses>({});
  // Prix : calculé comme le serveur (profil, présence partielle, nombre de personnes)
  const tarification = tarificationDe(event);
  // En euros quand la personne réside à l'étranger et que l'organisateur a fixé ce prix
  const { montant, devise } = montantEtDevise(event, reponses, formulaireRemplaceBase ? 1 : nombrePersonnes);
  const prixEtranger = aPrixEtranger(tarification);
  const partiel = tarification.mode === 'profil' && !!tarification.partiel_pourcent
    && reponses[PRESENCE_PARTIELLE.cle] === PRESENCE_PARTIELLE.valeur;
  const [erreursFormulaire, setErreursFormulaire] = useState<Record<string, ErreurChamp>>({});
  // Session expirée pendant la saisie : réponses conservées, fenêtre rouverte au retour (audit V11 FRM-23)
  const { restauree, oublier } = useSaisieConservee({
    cle: event.id_evenement ? `inscription-evenement:${event.id_evenement}` : null,
    valeur: { nombrePersonnes, commentaire, reponses, selectedOeuvres },
    restaurer: (v) => {
      setNombrePersonnes(v.nombrePersonnes || 1);
      setCommentaire(v.commentaire || '');
      setReponses(v.reponses || {});
      setSelectedOeuvres(v.selectedOeuvres || []);
      setIsDialogOpen(true);
    },
    actif: isDialogOpen,
  });

  const changerReponse = (cle: string, valeur: ValeurReponse) => {
    setReponses(prev => ({ ...prev, [cle]: valeur }));
    setErreursFormulaire(prev => {
      if (!prev[cle]) return prev;
      const { [cle]: _corrigee, ...reste } = prev;
      return reste;
    });
  };

  // Charger la configuration d'inscription quand le dialog s'ouvre
  useEffect(() => {
    if (isDialogOpen && isAuthenticated) {
      loadInscriptionConfig();
    }
  }, [isDialogOpen, isAuthenticated]);

  // Pré-remplir les réponses connues du compte (téléphone)
  useEffect(() => {
    if (!isDialogOpen || !formulaire) return;
    const telephone = (user as { telephone?: string } | null)?.telephone;
    if (!telephone) return;
    const champs = listerChamps(formulaire).filter(c => c.prerempli === 'telephone');
    setReponses(prev => {
      const complete = { ...prev };
      for (const champ of champs) if (!complete[champ.cle]) complete[champ.cle] = telephone;
      return complete;
    });
  }, [isDialogOpen, formulaire, user]);

  // « Vous résidez » pré-rempli selon le pays de connexion ; la personne peut changer sa réponse
  useEffect(() => {
    if (!isDialogOpen || !formulaire) return;
    if (!listerChamps(formulaire).some(c => c.cle === RESIDENCE.cle)) return;
    let actif = true;
    paiementService.paysConnexion().then((pays) => {
      if (!actif || !pays) return;
      setReponses(prev => (prev[RESIDENCE.cle] ? prev : { ...prev, [RESIDENCE.cle]: pays }));
    });
    return () => { actif = false; };
  }, [isDialogOpen, formulaire]);

  const loadInscriptionConfig = async () => {
    try {
      setConfigLoading(true);
      // Ces réglages appartiennent au type d'événement (modèle TypeEvenement côté serveur)
      const typeEvenement: TypeEvenementSoumissions | undefined = event.TypeEvenement;
      setInscriptionConfig({
        accepte_soumissions: typeEvenement?.accepte_soumissions || false,
        config_soumission: typeEvenement?.config_soumission || null,
      });

      if (typeEvenement?.accepte_soumissions) {
        // Config passée directement : l'état inscriptionConfig n'est pas encore à jour ici
        loadMesOeuvres(typeEvenement.config_soumission?.type_oeuvre || []);
      }
    } catch (error) {
      // Silencieux
    } finally {
      setConfigLoading(false);
    }
  };

  const loadMesOeuvres = async (typesAcceptes: string[] = []) => {
    try {
      setOeuvresLoading(true);
      const response = await oeuvreService.getMyOeuvres({ limit: 50 });
      if (response.success && response.data) {
        // Récupérer les œuvres brutes
        const oeuvresRaw = response.data.oeuvres || [];


        if (typesAcceptes.length > 0) {
          // Filtrer les œuvres dont le type correspond aux types acceptés
          const oeuvresFiltrees = oeuvresRaw.filter(oeuvre => {
            // nom_type multilingue : toutes ses langues, en minuscules (toLowerCase plantait sur l'objet)
            const typeOeuvre = texteRecherchable(oeuvre.TypeOeuvre?.nom_type);
            // Vérifier si le type de l'œuvre correspond à un des types acceptés
            return typesAcceptes.some(typeAccepte => {
              const typeNorm = typeAccepte.toLowerCase();
              return typeOeuvre.includes(typeNorm) ||
                     typeNorm.includes(typeOeuvre) ||
                     // Correspondances spécifiques français/anglais
                     (typeNorm.includes('livre') && typeOeuvre.includes('book')) ||
                     (typeNorm.includes('book') && typeOeuvre.includes('livre')) ||
                     (typeNorm.includes('musique') && typeOeuvre.includes('music')) ||
                     (typeNorm.includes('music') && typeOeuvre.includes('musique')) ||
                     (typeNorm.includes('peinture') && typeOeuvre.includes('paint')) ||
                     (typeNorm.includes('paint') && typeOeuvre.includes('peinture')) ||
                     (typeNorm.includes('poème') && typeOeuvre.includes('poem')) ||
                     (typeNorm.includes('poem') && typeOeuvre.includes('poème'));
            });
          });
          setMesOeuvres(oeuvresFiltrees);
        } else {
          // Si pas de filtre de type, afficher toutes les œuvres
          setMesOeuvres(oeuvresRaw);
        }
      }
    } catch (error) {
      console.error('Erreur chargement œuvres:', error);
    } finally {
      setOeuvresLoading(false);
    }
  };

  const toggleOeuvreSelection = (oeuvreId: number) => {
    const maxSoumissions = inscriptionConfig?.config_soumission?.max_soumissions || 10;
    if (selectedOeuvres.includes(oeuvreId)) {
      setSelectedOeuvres(prev => prev.filter(id => id !== oeuvreId));
      return;
    }
    if (selectedOeuvres.length >= maxSoumissions) {
      toast({
        title: t('event.registration.limitTitle', 'Limite atteinte'),
        description: t('event.registration.limiteOeuvres', { count: maxSoumissions, defaultValue_one: '{{count}} œuvre au maximum pour cet événement', defaultValue_other: '{{count}} œuvres au maximum pour cet événement', defaultValue: '{{count}} œuvres au maximum pour cet événement' }),
        variant: 'destructive',
      });
      return;
    }
    setSelectedOeuvres(prev => [...prev, oeuvreId]);
  };

  const getOeuvreTypeIcon = (type?: TexteMultilingue) => {
    const typeLower = texteRecherchable(type);
    if (typeLower.includes('livre') || typeLower.includes('book')) return BookOpen;
    if (typeLower.includes('musique') || typeLower.includes('music')) return Music;
    if (typeLower.includes('film') || typeLower.includes('video')) return Film;
    return Palette;
  };

  // Calculer les statistiques
  const capacityPercentage = event.capacite_max
    ? Math.round((event.nombre_inscrits || 0) / event.capacite_max * 100)
    : 0;
  
  const placesRestantes = event.capacite_max
    ? event.capacite_max - (event.nombre_inscrits || 0)
    : null;

  // Avant : places libres ou 10 sur le site, 50 sur le serveur (60 demandées = 60 000 DA affichés, 50 enregistrées)
  const maxPersonnes = Math.min(placesRestantes && placesRestantes > 0 ? placesRestantes : NOMBRE_PERSONNES_MAX, NOMBRE_PERSONNES_MAX);

  const isEventFull = event.est_complet || (placesRestantes !== null && placesRestantes <= 0);
  
  const isRegistrationClosed = event.date_limite_inscription
    ? new Date(event.date_limite_inscription) < new Date()
    : false;

  // Même règle que le serveur : un jour sans heure vaut pour toute la journée. Avant, le formulaire
  // disparaissait dès 1 h du matin le jour de l'événement, alors que le serveur acceptait l'inscription.
  const finEvenement = finEffective(event.date_debut, event.date_fin);
  const isEventPast = finEvenement ? finEvenement <= new Date() : false;

  // Annulé ou reporté : pas d'inscription (le serveur la refusait après le clic)
  const annuleOuReporte = event.statut === 'annule' || event.statut === 'reporte';

  // Organisateur suspendu ou banni (2026-12-12) : pas de nouvelle inscription, même règle que le serveur
  const inscriptionsSuspendues = !!event.inscriptions_suspendues;

  // Déterminer si l'inscription est possible
  const canRegister = !isEventFull && !isRegistrationClosed && !isEventPast && !isRegistered && !annuleOuReporte && !inscriptionsSuspendues;

  // Sans compte : inscription directe, sauf s'il faut choisir ses œuvres (il faut alors être connecté)
  const typeSoumissions = event.TypeEvenement as TypeEvenementSoumissions | undefined;
  const oeuvresObligatoires = !!typeSoumissions?.accepte_soumissions && !!typeSoumissions?.config_soumission?.requis;
  const inscriptionDirecte = !isAuthenticated && canRegister && !oeuvresObligatoires;

  // Réponses communes aux deux inscriptions (compte ou sans compte)
  const reponsesAEnvoyerDuFormulaire = () => ({
    ...(formulaireRemplaceBase ? {} : {
      nombre_personnes: nombrePersonnes || 1,
      commentaire: commentaire.trim() || undefined
    }),
    reponses: formulaire ? reponsesAEnvoyer(formulaire, reponses) : undefined
  });

  /** Sans compte : compte créé avec l'inscription, un e-mail « Confirmer mon inscription » */
  const envoyerInscriptionDirecte = async () => {
    if (!antiRobot.pretAEnvoyer()) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const reponse = await evenementService.inscriptionDirecte(event.id_evenement, {
        ...reponsesAEnvoyerDuFormulaire(),
        prenom: coordonnees.prenom.trim(),
        nom: coordonnees.nom.trim(),
        email: coordonnees.email.trim(),
        telephone: coordonnees.telephone.trim() || undefined,
        accepte_conditions: true,
        turnstile_token: antiRobot.lireJeton() || undefined,
      });
      if (reponse.success) {
        oublier();
        setEnvoyeA(reponse.data?.email || coordonnees.email.trim());
      } else {
        setSubmitError(messageErreurServeur(reponse, t('event.registration.error', 'Une erreur est survenue lors de l\'inscription')));
      }
    } catch (err) {
      setSubmitError(messageErreurServeur(err, t('event.registration.error', 'Une erreur est survenue lors de l\'inscription')));
      if (estRefusAntiRobot(err)) antiRobot.setJeton(null);
    } finally {
      // Un jeton anti-robots ne sert qu'une fois
      antiRobot.reinitialiser();
      setIsSubmitting(false);
    }
  };

  // Soumettre l'inscription
  const handleSubmit = async () => {
    // Sans compte : coordonnées et accord d'abord (en haut de la fenêtre)
    if (!isAuthenticated) {
      const erreurs = erreursCoordonnees(coordonnees, accepte);
      setErreursVisiteur(erreurs);
      const premiere = Object.keys(erreurs)[0] as keyof ErreursCoordonnees | undefined;
      if (premiere) {
        setSubmitError(t('event.registration.form.incomplete', 'Certaines réponses sont manquantes ou invalides.'));
        document.getElementById(idCoordonnee(premiere))?.focus();
        return;
      }
    }

    // Vérifier si des œuvres sont requises
    if (inscriptionConfig?.accepte_soumissions &&
        inscriptionConfig?.config_soumission?.requis &&
        selectedOeuvres.length === 0) {
      // Dans la fenêtre, comme les autres messages (avant : bandeau de 5 secondes en haut de l'écran)
      setSubmitError(t('event.registration.oeuvresRequired', 'Veuillez sélectionner au moins une œuvre à soumettre'));
      return;
    }

    if (formulaire) {
      const erreurs = verifierReponses(formulaire, reponses);
      setErreursFormulaire(erreurs);
      const premiere = Object.keys(erreurs)[0];
      if (premiere) {
        setSubmitError(t('event.registration.form.incomplete', 'Certaines réponses sont manquantes ou invalides.'));
        document.getElementById(`inscription-${premiere}`)?.focus();
        return;
      }
    }

    if (!isAuthenticated) {
      await envoyerInscriptionDirecte();
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const resultat = await onRegister({
        ...reponsesAEnvoyerDuFormulaire(),
        oeuvres: selectedOeuvres.length > 0 ? selectedOeuvres : undefined,
      });

      if (resultat.ok) {
        oublier();
        setIsDialogOpen(false);
        setNombrePersonnes(1);
        setCommentaire('');
        setSelectedOeuvres([]);
        setReponses({});
        setErreursFormulaire({});
      } else if (resultat.erreur) {
        // Message dans la fenêtre, qui reste ouverte avec les réponses déjà saisies (audit V11 FRM-8)
        setSubmitError(resultat.erreur);
      }
    } catch (err) {
      setSubmitError(messageErreurServeur(err, t('event.registration.error', 'Une erreur est survenue lors de l\'inscription')));
    } finally {
      setIsSubmitting(false);
    }
  };

  // statut_participation de l'API → statut affiché
  const statutAffiche: 'pending' | 'confirmed' | 'refused' =
    registrationStatus === 'annule' ? 'refused'
      : registrationStatus && ['confirme', 'present', 'absent'].includes(registrationStatus) ? 'confirmed'
        : 'pending';

  // Badge de statut d'inscription : couleurs et icônes de la table commune (StatusBadge),
  // libellés du point de vue du participant (« En attente », « Non retenue »)
  const getStatusBadge = () => {
    if (!isRegistered || registrationStatus === 'invitation') return null;
    const badges = {
      pending: { status: 'inscrit', label: t('event.registration.pending', 'En attente') },
      confirmed: { status: 'confirme', label: t('event.registration.confirmed', 'Confirmée') },
      refused: { status: 'annule', label: t('event.registration.refused', 'Non retenue') }
    };
    const badge = badges[statutAffiche];
    return <StatusBadge status={badge.status} label={badge.label} size="sm" />;
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Ticket className="h-5 w-5" />
            {t('event.registration.title', 'Inscription')}
          </span>
          {getStatusBadge()}
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Prix */}
        <div className="text-center py-4 bg-muted/50 rounded-lg">
          {tarification.mode === 'profil' ? (
            <div>
              <p className="text-lg font-semibold text-primary">{t('events.tarif.selonProfil', 'Tarif selon votre profil')}</p>
              <p className="text-sm text-muted-foreground">{t('events.tarif.prixALInscription', 'Votre prix s’affiche quand vous indiquez votre profil.')}</p>
              <p><PrixEtranger event={event} /></p>
            </div>
          ) : tarification.mode === 'gratuit' ? (
            <div>
              <Badge className="bg-green-700 text-white text-lg px-4 py-1">
                {t('events.free', 'Gratuit')}
              </Badge>
            </div>
          ) : (
            <div>
              <p className="text-3xl font-bold text-primary">
                {formatPrice(event.tarif)}
              </p>
              <p className="text-sm text-muted-foreground">
                {t('event.registration.perPerson', 'par personne')}
              </p>
              <p className="mt-1"><PrixEtranger event={event} /></p>
            </div>
          )}
        </div>

        {/* Capacité */}
        {event.capacite_max && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4 text-muted-foreground" />
                {t('event.registration.participants', 'Participants')}
              </span>
              <span className="font-medium">
                {safe(event.nombre_inscrits, '0')} / {safe(event.capacite_max)}
              </span>
            </div>
            <Progress 
              value={capacityPercentage} 
              className={cn(
                "h-2",
                capacityPercentage >= 90 && "bg-red-100"
              )}
            />
            {placesRestantes !== null && placesRestantes > 0 && placesRestantes <= 10 && (
              <p className="text-sm text-orange-600 dark:text-orange-400 font-medium">
                ⚠️ {t('event.registration.fewPlaces', 'Plus que {{count}} place(s) !', { count: placesRestantes })}
              </p>
            )}
          </div>
        )}

        <Separator />

        {/* Dates importantes */}
        <div className="space-y-2 text-sm">
          {event.date_debut && (
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-muted-foreground" />
              <span>
                {formatDate(event.date_debut, { dateStyle: 'long' })}
                {event.date_fin && event.date_fin !== event.date_debut && (
                  <> - {formatDate(event.date_fin, { dateStyle: 'long' })}</>
                )}
              </span>
            </div>
          )}

          {event.date_limite_inscription && (
            <div className={cn(
              "flex items-center gap-2",
              isRegistrationClosed && "text-red-600"
            )}>
              <AlertCircle className="h-4 w-4" />
              <span>
                {t('event.registration.deadline', 'Inscription avant le')} {formatDate(event.date_limite_inscription, { dateStyle: 'long' })}
              </span>
            </div>
          )}
        </div>

        {/* Messages d'état */}
        {annuleOuReporte && (
          <div className="p-3 bg-orange-50 dark:bg-orange-900/20 rounded-lg text-center" role="status">
            <p className="text-sm text-orange-700 dark:text-orange-400 font-medium">
              {event.statut === 'annule'
                ? t('event.registration.annule', 'Cet événement est annulé : les inscriptions sont fermées.')
                : t('event.registration.reporte', 'Cet événement est reporté : les inscriptions rouvriront avec la nouvelle date.')}
            </p>
          </div>
        )}

        {isEventPast && !annuleOuReporte && (
          <div className="p-3 bg-muted rounded-lg text-center">
            <p className="text-sm text-muted-foreground">
              {t('event.registration.eventPast', 'Cet événement est terminé')}
            </p>
          </div>
        )}

        {isEventFull && !isEventPast && (
          <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg text-center">
            <p className="text-sm text-red-600 dark:text-red-400 font-medium">
              {t('event.registration.full', 'Complet - Plus de places disponibles')}
            </p>
          </div>
        )}

        {isRegistrationClosed && !isEventPast && !isEventFull && (
          <div className="p-3 bg-orange-50 dark:bg-orange-900/20 rounded-lg text-center">
            <p className="text-sm text-orange-600 dark:text-orange-400 font-medium">
              {t('event.registration.closed', 'Les inscriptions sont closes')}
            </p>
          </div>
        )}

        {inscriptionsSuspendues && !isRegistered && !isEventPast && !annuleOuReporte && (
          <div className="p-3 bg-orange-50 dark:bg-orange-900/20 rounded-lg text-center" role="status">
            <p className="text-sm text-orange-700 dark:text-orange-400 font-medium">
              {t('event.registration.suspendues', 'Les inscriptions à cet événement sont suspendues pour le moment.')}
            </p>
          </div>
        )}

        {/* Inscription requise */}
        {event.inscription_requise && !isRegistered && canRegister && (
          <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
            <p className="text-sm text-blue-600 dark:text-blue-400">
              ℹ️ {t('event.registration.required', 'L\'inscription est obligatoire pour participer')}
            </p>
          </div>
        )}
      </CardContent>

      <CardFooter className="flex flex-col gap-3">
        {!isAuthenticated && !inscriptionDirecte ? (
          <>
            {/* Message pour visiteurs non connectés */}
            <div className="w-full p-3 bg-amber-50 dark:bg-amber-900/20 rounded-lg text-center">
              <Heart className="h-5 w-5 text-amber-500 mx-auto mb-1" />
              <p className="text-sm text-amber-700 dark:text-amber-300">
                {t('event.registration.interestedVisitor', 'Intéressé(e) par cet événement ?')}
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
                {t('event.registration.connectToParticipate', 'Connectez-vous pour vous inscrire ou ajoutez aux favoris')}
              </p>
            </div>

            {/* Bouton favoris pour visiteurs */}
            {onToggleFavorite && (
              <Button
                variant="favorite"
                data-active={isFavorite}
                className="w-full"
                onClick={onToggleFavorite}
              >
                <Heart className={cn("h-4 w-4 me-2", isFavorite && "fill-current")} />
                {isFavorite
                  ? t('event.registration.removeFromFavorites', 'Retirer des favoris')
                  : t('event.registration.addToFavorites', 'Ajouter aux favoris')
                }
              </Button>
            )}

            {/* Bouton connexion */}
            <Button asChild className="w-full" variant="outline">
              <Link to={`/auth?redirect=/evenements/${event.id_evenement}`}>
                <UserPlus className="h-4 w-4 me-2" />
                {t('event.registration.loginToRegister', 'Se connecter pour s\'inscrire')}
              </Link>
            </Button>
          </>
        ) : isRegistered && registrationStatus === 'invitation' ? (
          // Ajouté par l'organisateur depuis sa liste (import) : rien n'est fait sans l'accord de la personne
          <div className="w-full space-y-3" role="region" aria-label={t('event.registration.invitationTitle', 'Confirmez votre inscription')}>
            <div className="p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg">
              <p className="text-sm font-medium text-yellow-800 dark:text-yellow-300">
                {t('event.registration.invitationTitle', 'Confirmez votre inscription')}
              </p>
              <p className="text-sm text-yellow-700 dark:text-yellow-400 mt-1">
                {t('event.registration.invitationDesc', 'Une inscription à cet événement a été demandée avec votre adresse. Vous n’êtes inscrit(e) que si vous la confirmez.')}
              </p>
            </div>
            <Button
              className="w-full"
              disabled={isSubmitting}
              onClick={async () => {
                setIsSubmitting(true);
                setSubmitError(null);
                try {
                  const resultat = await onRegister();
                  if (!resultat.ok && resultat.erreur) setSubmitError(resultat.erreur);
                } finally { setIsSubmitting(false); }
              }}
            >
              {isSubmitting ? <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" /> : <CheckCircle className="h-4 w-4 me-2" aria-hidden="true" />}
              {t('event.registration.invitationAccept', 'Confirmer mon inscription')}
            </Button>
            <Button
              variant="outline"
              className="w-full"
              disabled={isSubmitting}
              onClick={async () => { if (onUnregister) await onUnregister(); }}
            >
              <XCircle className="h-4 w-4 me-2" aria-hidden="true" />
              {t('event.registration.invitationDecline', 'Refuser')}
            </Button>
            {/* Échec de la confirmation : sous les boutons, sans disparaître (la fenêtre n'est pas ouverte ici) */}
            {submitError && !isDialogOpen && (
              <div className="w-full p-3 bg-destructive/10 rounded-lg text-sm text-destructive" role="alert">
                {submitError}
              </div>
            )}
          </div>
        ) : isRegistered && statutAffiche === 'refused' ? (
          <div className="w-full p-3 bg-red-50 dark:bg-red-900/20 rounded-lg text-center">
            <XCircle className="h-5 w-5 text-red-600 mx-auto mb-1" aria-hidden="true" />
            <p className="text-sm text-red-600 dark:text-red-400 font-medium">
              {t('event.registration.refusedDesc', 'Votre inscription n\'a pas été retenue par l\'organisateur')}
            </p>
          </div>
        ) : isRegistered ? (
          <>
            {statutAffiche === 'pending' ? (
              <div className="w-full p-3 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg text-center">
                <Clock className="h-5 w-5 text-yellow-600 mx-auto mb-1" aria-hidden="true" />
                <p className="text-sm text-yellow-700 dark:text-yellow-400 font-medium">
                  {t('event.registration.pendingDesc', 'Demande envoyée : en attente de validation par l\'organisateur')}
                </p>
              </div>
            ) : (
              <div className="w-full p-3 bg-green-50 dark:bg-green-900/20 rounded-lg text-center">
                <CheckCircle className="h-5 w-5 text-green-600 mx-auto mb-1" />
                <p className="text-sm text-green-600 dark:text-green-400 font-medium">
                  {t('event.registration.alreadyRegistered', 'Vous êtes inscrit(e)')}
                </p>
              </div>
            )}
            <PaiementInscription idEvenement={event.id_evenement} />
            <Button
              variant="destructive"
              className="w-full"
              onClick={() => setShowCancelConfirm(true)}
            >
              <UserMinus className="h-4 w-4 me-2" />
              {t('event.registration.cancel', 'Annuler mon inscription')}
            </Button>
          </>
        ) : canRegister ? (
          <>
          <Dialog open={isDialogOpen} onOpenChange={(ouvert) => {
            // À l'ouverture, l'ancien message d'échec est effacé
            if (ouvert) setSubmitError(null);
            setIsDialogOpen(ouvert);
          }}>
            <DialogTrigger asChild>
              <Button className="w-full" size="lg">
                <UserPlus className="h-4 w-4 me-2" />
                {t('event.registration.register', 'S\'inscrire')}
              </Button>
            </DialogTrigger>
            <DialogContent className={cn((formulaire || inscriptionDirecte) && 'sm:max-w-2xl max-h-[90dvh] overflow-y-auto')}>
              <DialogHeader>
                <DialogTitle>
                  {t('event.registration.dialogTitle', 'Inscription à l\'événement')}
                </DialogTitle>
                <DialogDescription>
                  {td(event.nom_evenement)}
                </DialogDescription>
              </DialogHeader>

              {envoyeA ? (
                // Sans compte : demande reçue, l'e-mail de confirmation est parti
                <div className="space-y-4 py-4 text-center" role="status">
                  <Mail className="h-10 w-10 text-primary mx-auto" aria-hidden="true" />
                  <p className="font-semibold">{t('event.registration.direct.envoyeTitre', 'Vérifiez votre boîte e-mail')}</p>
                  <p className="text-sm">
                    {t('event.registration.direct.envoyeTexte', 'Nous avons envoyé un message à {{email}}. Cliquez sur « Confirmer mon inscription » dans ce message pour terminer : votre inscription et votre compte Tala DZ seront alors confirmés.', { email: envoyeA })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('event.registration.direct.envoyeAide', 'Rien reçu après quelques minutes ? Regardez dans les courriers indésirables (spam). Le lien est valable 8 jours.')}
                  </p>
                  <DialogFooter>
                    <Button onClick={() => setIsDialogOpen(false)}>{t('common.close', 'Fermer')}</Button>
                  </DialogFooter>
                </div>
              ) : (<>
              <div className="space-y-4 py-4">
                {/* Sans compte : qui s'inscrit (le compte Tala DZ est créé avec l'inscription) */}
                {inscriptionDirecte && (
                  <CoordonneesInscription
                    valeur={coordonnees}
                    onChange={(v) => {
                      setCoordonnees(v);
                      setErreursVisiteur(prev => (Object.keys(prev).length ? erreursCoordonnees(v, accepte) : prev));
                    }}
                    erreurs={erreursVisiteur}
                    retour={`/evenements/${event.id_evenement}`}
                  />
                )}

                {/* Questions du type d'événement */}
                {formulaire && (
                  <FormulaireInscription
                    config={formulaire}
                    reponses={reponses}
                    erreurs={erreursFormulaire}
                    onChange={changerReponse}
                  />
                )}

                {tarification.mode === 'profil' && (
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" aria-live="polite">
                    {montant === null
                      ? (prixAConvenir(event, reponses)
                          ? t('events.tarif.prixAConvenir', 'Prix à convenir avec l’organisateur.')
                          : devise === 'EUR'
                          ? t('events.tarif.prixEtrangerAConvenir', 'Pas de prix pour l’étranger pour ce profil : à convenir avec l’organisateur.')
                          : t('events.tarif.indiquezProfil', 'Indiquez votre profil pour voir votre prix.'))
                      : (<>
                          <span className="font-semibold">{t('events.tarif.votreParticipation', 'Votre participation :')} </span>
                          <span className="font-bold text-primary">{montant === 0 ? t('events.free', 'Gratuit') : formatPrice(montant, devise)}</span>
                          {' '}{t('events.tarif.toutLEvenement', 'pour tout l’événement')}
                          {partiel && <span className="text-muted-foreground"> {t('events.tarif.partielInfo', '(présence partielle, {{pourcent}} % du prix)', { pourcent: tarification.partiel_pourcent })}</span>}
                        </>)}
                  </div>
                )}

                {/* Prix unique avec un prix pour l'étranger : montant selon la résidence choisie */}
                {tarification.mode === 'payant' && prixEtranger && typeof reponses[RESIDENCE.cle] === 'string' && montant !== null && (
                  <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm" aria-live="polite">
                    <span className="font-semibold">{t('events.tarif.votreParticipation', 'Votre participation :')} </span>
                    <span className="font-bold text-primary">{formatPrice(montant, devise)}</span>
                  </div>
                )}

                {/* Paiement direct à l'organisateur : dit avant l'inscription */}
                {tarification.mode !== 'gratuit' && (
                  <p className="text-xs text-muted-foreground">{t('paiement.mention', 'Le paiement se fait directement auprès de l’organisateur. Tala DZ ne perçoit aucune somme.')}</p>
                )}

                {!formulaireRemplaceBase && (<>
                {/* Nombre de personnes */}
                <div className="space-y-2">
                  <Label htmlFor="nombre">
                    {t('event.registration.numberOfPeople', 'Nombre de personnes')}
                  </Label>
                  <Input
                    id="nombre"
                    type="number"
                    min={1}
                    max={maxPersonnes}
                    value={nombrePersonnes || ''}
                    aria-describedby="nombre-aide"
                    // Vidé pendant la saisie (avant : revenait à 1, taper 2 donnait 12), 1 s'il reste vide
                    onChange={(e) => {
                      const valeur = parseInt(e.target.value, 10);
                      setNombreReduit(!Number.isNaN(valeur) && valeur > maxPersonnes);
                      setNombrePersonnes(Number.isNaN(valeur) ? 0 : Math.min(Math.max(valeur, 0), maxPersonnes));
                    }}
                    onBlur={() => setNombrePersonnes((n) => n || 1)}
                  />
                  <p id="nombre-aide" role="status" className={nombreReduit ? 'text-sm text-amber-700 dark:text-amber-400' : 'text-sm text-muted-foreground'}>
                    {nombreReduit && `${t('event.registration.nombreReduit', 'Nombre ramené à la limite.')} `}
                    {maxPersonnes < NOMBRE_PERSONNES_MAX
                      ? t('event.registration.placesMax', 'Il reste {{count}} place(s) : {{count}} personne(s) au plus.', { count: maxPersonnes })
                      : t('event.registration.personnesMax', '{{count}} personnes au plus par inscription.', { count: maxPersonnes })}
                  </p>
                  {tarification.mode === 'payant' && nombrePersonnes > 1 && (
                    <p className="text-sm text-muted-foreground">
                      {t('event.registration.total', 'Total')}: {formatPrice(montant ?? event.tarif * nombrePersonnes, devise)}
                    </p>
                  )}
                </div>

                {/* Commentaire */}
                <div className="space-y-2">
                  <Label htmlFor="commentaire">
                    {t('event.registration.comment', 'Commentaire')} ({t('common.optional', 'optionnel')})
                  </Label>
                  <Textarea
                    id="commentaire"
                    placeholder={t('event.registration.commentPlaceholder', 'Besoins particuliers, questions...')}
                    value={commentaire}
                    onChange={(e) => setCommentaire(e.target.value)}
                    // Même limite que le serveur (avant : coupé sans prévenir au-delà)
                    maxLength={2000}
                  />
                </div>
                </>)}

                {/* Section soumission d'œuvres selon le type d'événement */}
                {configLoading ? (
                  <div className="flex items-center justify-center py-4">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    <span className="ms-2 text-sm text-muted-foreground">
                      {t('common.loading', 'Chargement...')}
                    </span>
                  </div>
                ) : inscriptionConfig?.accepte_soumissions && (
                  <div className="space-y-3 p-4 border rounded-lg bg-accent/5">
                    <div className="flex items-center gap-2">
                      <Palette className="h-5 w-5 text-primary" />
                      <Label className="text-base font-semibold">
                        {td(inscriptionConfig.config_soumission?.label) || t('event.registration.submitWorks', 'Œuvres à soumettre')}
                        {inscriptionConfig.config_soumission?.requis && (
                          <span className="text-red-500 ms-1">*</span>
                        )}
                      </Label>
                    </div>

                    {/* Message pour les non-professionnels */}
                    {!isProfessional ? (
                      <div className="text-center py-4 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                        <Palette className="h-8 w-8 mx-auto text-blue-500 mb-2" />
                        <p className="text-sm text-blue-700 dark:text-blue-300 font-medium">
                          {t('event.registration.professionalOnly', 'La soumission d\'œuvres est réservée aux professionnels')}
                        </p>
                        <p className="text-xs text-blue-600 dark:text-blue-400 mt-1">
                          {t('event.registration.upgradeToPro', 'Passez en compte professionnel pour soumettre vos œuvres')}
                        </p>
                        <Button variant="outline" size="sm" asChild className="mt-3">
                          {/* Connecté : demande depuis son compte (avant : formulaire d'un NOUVEAU compte, adresse déjà prise) */}
                          <Link to={user ? '/devenir-professionnel' : '/auth?tab=register&type=professional'}>
                            {t('event.registration.becomePro', 'Devenir professionnel')}
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm text-muted-foreground">
                          {inscriptionConfig.config_soumission?.requis
                            ? t('event.registration.worksRequired', 'Sélectionnez les œuvres que vous souhaitez présenter (obligatoire)')
                            : t('event.registration.worksOptional', 'Sélectionnez les œuvres que vous souhaitez présenter (optionnel)')
                          }
                          {inscriptionConfig.config_soumission?.max_soumissions && (
                            <span className="block mt-1">
                              {t('event.registration.maxOeuvres', { count: inscriptionConfig.config_soumission.max_soumissions, defaultValue_one: '{{count}} œuvre au maximum', defaultValue_other: '{{count}} œuvres au maximum', defaultValue: '{{count}} œuvres au maximum' })}
                            </span>
                          )}
                        </p>

                        {inscriptionConfig.config_soumission?.type_oeuvre && inscriptionConfig.config_soumission.type_oeuvre.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            <span className="text-xs text-muted-foreground">{t('event.registration.acceptedTypes', 'Types acceptés:')}</span>
                            {inscriptionConfig.config_soumission.type_oeuvre.map((type, idx) => (
                              <Badge key={idx} variant="outline" className="text-xs">
                                {type}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {oeuvresLoading ? (
                          <div className="flex items-center justify-center py-4">
                            <Loader2 className="h-4 w-4 animate-spin" />
                          </div>
                        ) : mesOeuvres.length === 0 ? (
                          <div className="text-center py-4 bg-muted/50 rounded-lg">
                            <Palette className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                            <p className="text-sm text-muted-foreground">
                              {t('event.registration.noWorks', 'Vous n\'avez pas encore d\'œuvres')}
                            </p>
                            <Button variant="link" size="sm" asChild className="mt-2">
                              <Link to="/ajouter-oeuvre">
                                {t('event.registration.createWork', 'Créer une œuvre')}
                              </Link>
                            </Button>
                          </div>
                        ) : (
                          <ScrollArea className="h-48 border rounded-md p-2">
                            <div className="space-y-2">
                              {mesOeuvres.map((oeuvre) => {
                                const isSelected = selectedOeuvres.includes(oeuvre.id_oeuvre);
                                const Icon = getOeuvreTypeIcon(oeuvre.TypeOeuvre?.nom_type);

                                return (
                                  <label
                                    key={oeuvre.id_oeuvre}
                                    htmlFor={`oeuvre-select-${oeuvre.id_oeuvre}`}
                                    className={cn(
                                      "flex items-center gap-3 p-2 rounded-lg cursor-pointer transition-colors",
                                      isSelected
                                        ? "bg-primary/10 border-2 border-primary"
                                        : "bg-muted/50 hover:bg-muted border-2 border-transparent"
                                    )}
                                  >
                                    <Checkbox
                                      id={`oeuvre-select-${oeuvre.id_oeuvre}`}
                                      checked={isSelected}
                                      onCheckedChange={() => toggleOeuvreSelection(oeuvre.id_oeuvre)}
                                    />
                                    {oeuvre.image_url ? (
                                      <img
                                        src={oeuvre.image_url}
                                        alt=""
                                        className="w-12 h-12 object-cover rounded"
                                      />
                                    ) : (
                                      <div className="w-12 h-12 bg-muted rounded flex items-center justify-center">
                                        <Icon className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                                      </div>
                                    )}
                                    <div className="flex-1 min-w-0">
                                      <p className="font-medium text-sm truncate">{td(oeuvre.titre)}</p>
                                      {oeuvre.TypeOeuvre?.nom_type && (
                                        <p className="text-xs text-muted-foreground">{td(oeuvre.TypeOeuvre.nom_type)}</p>
                                      )}
                                    </div>
                                    {isSelected && (
                                      <CheckCircle className="h-5 w-5 text-primary flex-shrink-0" aria-hidden="true" />
                                    )}
                                  </label>
                                );
                              })}
                            </div>
                          </ScrollArea>
                        )}

                        {selectedOeuvres.length > 0 && (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">
                              {t('event.registration.selectedWorks', 'Œuvres sélectionnées:')}
                            </span>
                            <Badge variant="secondary">
                              {selectedOeuvres.length} / {inscriptionConfig.config_soumission?.max_soumissions || 10}
                            </Badge>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {/* Récapitulatif */}
                <div className="p-3 bg-muted rounded-lg space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span>{t('event.registration.event', 'Événement')}</span>
                    <span className="font-medium">{td(event.nom_evenement)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>{t('event.registration.date', 'Date')}</span>
                    <span>{event.date_debut ? formatDate(event.date_debut, { dateStyle: 'medium' }) : '-'}</span>
                  </div>
                  {!formulaireRemplaceBase && (
                    <div className="flex justify-between">
                      {/* Avant : « Personnes 1 » (libellé au pluriel fixe) ; le nombre porte maintenant l'accord (audit V11 UX-31) */}
                      <span>{t('event.registration.nombrePersonnesLabel', 'Nombre de personnes')}</span>
                      <span>{t('event.registration.nbPersonnes', { count: nombrePersonnes, defaultValue_one: '{{count}} personne', defaultValue_other: '{{count}} personnes', defaultValue: '{{count}} personnes' })}</span>
                    </div>
                  )}
                  {selectedOeuvres.length > 0 && (
                    <div className="flex justify-between">
                      <span>{t('event.registration.worksSubmitted', 'Œuvres soumises')}</span>
                      <span className="font-medium text-primary">{selectedOeuvres.length}</span>
                    </div>
                  )}
                  <Separator />
                  <div className="flex justify-between font-medium">
                    <span>{t('event.registration.total', 'Total')}</span>
                    <span className="text-primary">
                      {montant === null
                        ? '—'
                        : montant === 0 ? t('events.free', 'Gratuit') : formatPrice(montant, devise)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Sans compte : accord aux conditions et contrôle anti-robots, juste avant l'envoi */}
              {inscriptionDirecte && (
                <div className="space-y-3">
                  <AccordConditions
                    accepte={accepte}
                    onChange={(v) => {
                      setAccepte(v);
                      setErreursVisiteur(prev => {
                        if (!prev.accepte) return prev;
                        const { accepte: _corrigee, ...reste } = prev;
                        return reste;
                      });
                    }}
                    erreur={!!erreursVisiteur.accepte}
                  />
                  <AntiRobot ref={antiRobot.ref} action="inscription_evenement" onJeton={antiRobot.setJeton} attente={antiRobot.attente} />
                </div>
              )}

              <SaisieConserveeAvis visible={restauree} />
              {submitError && (
                <div className="w-full p-3 bg-destructive/10 rounded-lg text-sm text-destructive" role="alert">
                  {submitError}
                </div>
              )}

              <DialogFooter>
                <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                  {t('common.cancel', 'Annuler')}
                </Button>
                <Button onClick={handleSubmit} disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 me-2 animate-spin" />
                      {t('common.loading', 'Chargement...')}
                    </>
                  ) : (
                    <>
                      <CheckCircle className="h-4 w-4 me-2" />
                      {inscriptionDirecte
                        ? t('event.registration.direct.envoyer', 'Envoyer mon inscription')
                        : t('event.registration.confirm', 'Confirmer l\'inscription')}
                    </>
                  )}
                </Button>
              </DialogFooter>
              </>)}
            </DialogContent>
          </Dialog>
          {/* Sans compte : favoris gardés à côté de l'inscription */}
          {inscriptionDirecte && onToggleFavorite && (
            <Button variant="favorite" data-active={isFavorite} className="w-full" onClick={onToggleFavorite}>
              <Heart className={cn('h-4 w-4 me-2', isFavorite && 'fill-current')} />
              {isFavorite
                ? t('event.registration.removeFromFavorites', 'Retirer des favoris')
                : t('event.registration.addToFavorites', 'Ajouter aux favoris')}
            </Button>
          )}
          </>
        ) : (
          <Button disabled className="w-full">
            {t('event.registration.unavailable', 'Inscription non disponible')}
          </Button>
        )}

        {/* Contact */}
        {(event.contact_email || event.contact_telephone) && (
          <div className="w-full pt-2 border-t">
            <p className="text-xs text-muted-foreground text-center mb-2">
              {t('event.registration.questions', 'Des questions ?')}
            </p>
            <div className="flex justify-center gap-2">
              {event.contact_email && (
                <Button variant="ghost" size="sm" asChild>
                  <a
                    href={`mailto:${event.contact_email}`}
                    aria-label={t('event.registration.contactByEmail', "Contacter l'organisateur par e-mail")}
                  >
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  </a>
                </Button>
              )}
              {event.contact_telephone && (
                <Button variant="ghost" size="sm" asChild>
                  <a
                    href={`tel:${event.contact_telephone}`}
                    aria-label={t('event.registration.contactByPhone', "Appeler l'organisateur")}
                  >
                    <Phone className="h-4 w-4" aria-hidden="true" />
                  </a>
                </Button>
              )}
            </div>
          </div>
        )}
      </CardFooter>

      {/* Dialog confirmation désinscription */}
      <Dialog open={showCancelConfirm} onOpenChange={setShowCancelConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('event.registration.cancelTitle', 'Annuler mon inscription')}</DialogTitle>
            <DialogDescription>
              {t('event.registration.cancelConfirm', 'Êtes-vous sûr(e) de vouloir annuler votre inscription à cet événement ? Cette action est irréversible.')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCancelConfirm(false)}>
              {t('common.back', 'Retour')}
            </Button>
            <Button
              variant="destructive"
              onClick={async () => {
                setShowCancelConfirm(false);
                if (onUnregister) await onUnregister();
              }}
            >
              <UserMinus className="h-4 w-4 me-2" />
              {t('event.registration.confirmCancel', 'Confirmer l\'annulation')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
};

export default EventRegistration;
