import { detailsDesChamps, messageErreurServeur, useDefilerVersErreur } from '@/utils/erreurServeur';

/** Champ dans la réponse du serveur → clé de fieldErrors du formulaire (pour placer l'erreur dessous) */
const CHAMP_EVENEMENT_DU_SERVEUR: Record<string, string> = {
  nom_evenement: 'nom', id_type_evenement: 'type', date_debut: 'dateDebut', date_fin: 'dateFin',
  id_lieu: 'lieu', id_organisation: 'organisation', url_virtuel: 'urlVirtuel', affiche: 'affiche',
  contact_email: 'contactEmail', date_limite_inscription: 'dateLimite', tarif: 'tarif', tarification: 'tarif',
  partenaires: 'partenaires', config_inscription: 'formulaire',
};

/** Rôles d'une organisation partenaire (l'organisation principale est choisie à part) */
const ROLES_PARTENAIRES = ['co_organisateur', 'partenaire', 'sponsor', 'media_partner', 'soutien'] as const;
type RolePartenaire = typeof ROLES_PARTENAIRES[number];
type Partenaire = { id_organisation: number; role: RolePartenaire; nom?: unknown };
const PARTENAIRES_MAX = 10;
import React, { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { prepareImageForUpload } from '@/utils/prepareImageForUpload';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from "react-i18next";
import { avecEffacements } from '@/utils/effacementLangues';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RequiredLabel } from '@/components/ui/required-label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Upload, Save, Calendar, Building2, Globe, AlertCircle, Plus, Loader2, Tag } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/components/ui/use-toast';
import MultiLangInput from '@/components/MultiLangInput';

// Import des hooks de localisation
import { useRTL } from '@/hooks/useRTL';
import { useSaisieConservee } from '@/hooks/useSaisieConservee';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';

// Import des services
import { metadataService } from '@/services/metadata.service';
import { authService } from '@/services/auth.service';
import { evenementService } from '@/services/evenement.service';
import { httpClient } from '@/services/httpClient';
import { API_ENDPOINTS } from '@/config/api';

// Import des types
import { Wilaya } from '@/types';
import { partiesEvenement, aujourdhuiAlger } from '@/utils/dateHeureEvenement';
import EvenementDejaAuxDates from '@/components/event/EvenementDejaAuxDates';
import FormPageHeader from '@/components/shared/FormPageHeader';
import MotsClesInput from '@/components/shared/MotsClesInput';
import TarifEvenementFields, { type ValeurTarif } from '@/components/event/TarifEvenementFields';
import { PROFILS_DEFAUT, PROFIL_AUTRE, aPresencePartielle, optionsProfilDuFormulaire, tarificationDe } from '@/utils/tarifEvenement';
import type { ConfigInscription } from '@/utils/formulaireInscription';
import EditeurFormulaireInscription from '@/components/event/EditeurFormulaireInscription';
import { erreursFormulaire, preparerEnvoi, versEdition, type FormulaireEdition } from '@/utils/editeurFormulaire';
import { aDuTexte, getLocalizedText } from '@/utils/getLocalizedText';
import { emailValide, lienWebValide } from '@/utils/validationChamps';
import { rafraichirTableauDeBord, rafraichirEvenement } from '@/lib/queryClient';
import DocumentsEvenementChoix, { envoyerDocumentsEvenement, type DocumentChoisi } from '@/components/event/DocumentsEvenementChoix';
import DocumentsEvenementGestion from '@/components/event/DocumentsEvenementGestion';
import ConseilReferencement from '@/components/pro/ConseilReferencement';
import { lienGuidePour } from '@/utils/lienGuide';
import type { Evenement } from '@/types/models/evenement.types';

/** Fiche reçue pour la modification : colonnes du modèle absentes du type partagé Evenement */
type EvenementEdition = Evenement & { image_partage_url?: string | null; tarification?: unknown; config_inscription?: ConfigInscription | null };

type TextesFormulaire = { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string };
/** Texte enregistré (multilingue, ancien texte simple ou null) → les cinq langues du formulaire */
const textesFormulaire = (valeur: unknown): TextesFormulaire => {
  const v: Record<string, unknown> = valeur && typeof valeur === 'object'
    ? valeur as Record<string, unknown>
    : { fr: typeof valeur === 'string' ? valeur : '' };
  const lire = (cle: string): string => {
    const texte = v[cle];
    return typeof texte === 'string' ? texte : '';
  };
  return { fr: lire('fr'), ar: lire('ar'), en: lire('en'), 'tz-ltn': lire('tz-ltn'), 'tz-tfng': lire('tz-tfng') };
};

// LieuSelector chargé en lazy (inclut leaflet ~40KB)
const LieuSelector = React.lazy(() =>
  import('@/components/LieuSelector').then(m => ({ default: m.LieuSelector }))
);

const AjouterEvenement = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams<{ id: string }>();
  const isEditMode = !!id;
  const editId = id ? parseInt(id) : null;
  const { t, i18n } = useTranslation();
  const textesCharges = useRef<Record<string, unknown>>({});
  const { rtlClasses, direction } = useRTL();
  const { toast } = useToast();
  // Administration : peut rattacher un événement à n'importe quelle organisation (le serveur l'autorise déjà)
  const { isAdmin } = usePermissions();
  const queryClient = useQueryClient();

  const [isDirty, setIsDirty] = useState(false);
  useUnsavedChanges(isDirty);

  // Tarif : à choisir (gratuit, payant, selon le profil) — plus rien n'est gratuit par défaut
  const [tarifForm, setTarifForm] = useState<ValeurTarif>({ mode: '', prix: '', profils: [], partiel: '' });
  // Formulaire d'inscription propre à l'événement (null : celui du type) ; envoyé seulement s'il a changé
  const [formulairePropre, setFormulairePropre] = useState<FormulaireEdition | null>(null);
  const formulaireModifie = useRef(false);
  const [wilayas, setWilayas] = useState<Wilaya[]>([]);
  const [typesEvenements, setTypesEvenements] = useState<Array<{ id_type_evenement: number; nom_type: string | Record<string, string>; config_inscription?: ConfigInscription | null }>>([]);
  
  // État pour l'organisation
  const [organisations, setOrganisations] = useState<Array<Record<string, unknown>>>([]);
  const [selectedOrganisationId, setSelectedOrganisationId] = useState<number | undefined>();
  // Organisations partenaires (co-organisateur, partenaire, sponsor…), en plus de l'organisation principale
  const [partenaires, setPartenaires] = useState<Partenaire[]>([]);
  const [orgsPartenaires, setOrgsPartenaires] = useState<Array<Record<string, unknown>>>([]);
  // Administration : événement ajouté au nom d'un compte (son numéro), qui en devient l'organisateur
  const [idOrganisateur, setIdOrganisateur] = useState('');
  const [hasOrganisation, setHasOrganisation] = useState(false);
  const [loadingOrganisations, setLoadingOrganisations] = useState(true);

  // État pour le dialog de création d'organisation
  const [showOrgDialog, setShowOrgDialog] = useState(false);
  const [orgTypes, setOrgTypes] = useState<Array<{ id_type_organisation: number; nom: string | Record<string, string> }>>([]);
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [orgForm, setOrgForm] = useState({
    nom: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
    description: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
    id_type_organisation: '',
    site_web: '',
  });
  const [orgFormErrors, setOrgFormErrors] = useState<Record<string, string>>({});

  // État pour événement virtuel
  const [isVirtual, setIsVirtual] = useState(false);
    
  // État pour le lieu sélectionné
  const [selectedLieuId, setSelectedLieuId] = useState<number | undefined>();
  const [selectedWilayaId, setSelectedWilayaId] = useState<number | undefined>();
  
  // État pour le formulaire multilingue (FR, AR, EN, Tamazight Latin, Tamazight Tifinagh)
  const [formData, setFormData] = useState<{
    nom: { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string };
    description: { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string };
    idTypeEvenement: string;
    dateDebut: string;
    dateFin: string;
    heureDebut: string;
    heureFin: string;
    maxParticipants: string;
    dateLimite: string;
    contactEmail: string;
    contactTelephone: string;
    tarif: string;
    urlVirtuel: string;
    tags: string[];
  }>({
    nom: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
    description: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
    idTypeEvenement: '',
    dateDebut: '',
    dateFin: '',
    heureDebut: '',
    heureFin: '',
    maxParticipants: '',
    dateLimite: '',
    contactEmail: '',
    contactTelephone: '',
    tarif: '',
    urlVirtuel: '',
    tags: []
  });

  // État pour les fichiers
  const [affiche, setAffiche] = useState<File | null>(null);
  // PDF choisis à la création : envoyés juste après l'enregistrement de l'événement
  const [documentsChoisis, setDocumentsChoisis] = useState<DocumentChoisi[]>([]);
  const [affichePreview, setAffichePreview] = useState<string | null>(null);
  // Image de partage (aperçu Facebook, WhatsApp…), facultative : carrée de préférence
  const [imagePartage, setImagePartage] = useState<File | null>(null);
  const [imagePartagePreview, setImagePartagePreview] = useState<string | null>(null);
  const [imagePartageRetiree, setImagePartageRetiree] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  // Brouillon de l'événement : gardé quand la session expire pendant la saisie (httpClient émet
  // « auth:expired », puis la connexion ramène ici) et avant d'aller créer une organisation. Mécanisme
  // commun, la personne est dans la clé (avant : clé fixe recopiée dans useAjouterOeuvre ; audit V11 FRM-23)
  const { garder: garderBrouillon, oublier: oublierBrouillon } = useSaisieConservee({
    cle: isEditMode ? null : 'evenement:nouveau',
    valeur: { formData, selectedLieuId, selectedWilayaId, selectedOrganisationId, tarifForm, isVirtual, partenaires },
    restaurer: (draft) => {
      if (draft.formData) setFormData(draft.formData);
      if (draft.selectedLieuId) setSelectedLieuId(draft.selectedLieuId);
      if (draft.selectedWilayaId) setSelectedWilayaId(draft.selectedWilayaId);
      if (draft.selectedOrganisationId) setSelectedOrganisationId(draft.selectedOrganisationId);
      if (draft.tarifForm) setTarifForm(draft.tarifForm);
      if (draft.isVirtual !== undefined) setIsVirtual(draft.isVirtual);
      if (Array.isArray(draft.partenaires)) setPartenaires(draft.partenaires);
      setIsDirty(true);
      toast({ title: t('events.create.draftRestored', 'Brouillon restauré'), description: t('events.create.draftRestoredDesc', 'Vos données précédentes ont été restaurées.') });
    },
    actif: !isEditMode && isDirty,
  });

  const saveDraftAndNavigate = (path: string) => {
    garderBrouillon();
    navigate(path);
  };

  useEffect(() => {
    checkAuthAndLoadData();
  }, []);

  // Charger les données existantes en mode édition
  useEffect(() => {
    if (isEditMode && editId) {
      loadExistingEvent();
    }
  }, [isEditMode, editId]);

  const loadExistingEvent = async () => {
    if (!editId) return;
    try {
      const response = await evenementService.getForEdit(editId);
      if (response.success && response.data) {
        const evt: EvenementEdition = response.data;
        const charge = {
          nom: textesFormulaire(evt.nom_evenement),
          description: textesFormulaire(evt.description),
          idTypeEvenement: evt.id_type_evenement?.toString() || '',
          dateDebut: partiesEvenement(evt.date_debut).date,
          dateFin: partiesEvenement(evt.date_fin).date,
          heureDebut: partiesEvenement(evt.date_debut).heure,
          heureFin: partiesEvenement(evt.date_fin).heure,
          maxParticipants: evt.capacite_max?.toString() || '',
          dateLimite: evt.date_limite_inscription ? partiesEvenement(evt.date_limite_inscription).date : '',
          contactEmail: evt.contact_email || '',
          contactTelephone: evt.contact_telephone || '',
          tarif: evt.tarif?.toString() || '',
          urlVirtuel: evt.lien_en_ligne || '',
          // Mots-clés : nom dans la langue de l'interface, sinon le premier renseigné
          tags: (Array.isArray(evt.Tags) ? evt.Tags as Array<{ nom?: Record<string, string> | string }> : [])
            .map(tg => (typeof tg.nom === 'string' ? tg.nom : (tg.nom?.[i18n.language] || tg.nom?.fr || Object.values(tg.nom || {}).find(Boolean) || '')))
            .filter(Boolean),
        };
        setFormData(charge);
        // Textes chargés : une langue vidée ensuite est effacée à l’enregistrement (2026-11-27)
        textesCharges.current = charge;
        if (evt.image_url) setAffichePreview(evt.image_url);
        // Image de partage : montrée même sans affiche
        if (typeof evt.image_partage_url === 'string' && evt.image_partage_url) setImagePartagePreview(evt.image_partage_url);
        if (evt.id_lieu) setSelectedLieuId(evt.id_lieu);
        // Organisation : la fiche envoie la liste Organisations (avec le rôle), pas id_organisation
        const orgs = (Array.isArray(evt.Organisations) ? evt.Organisations : []) as Array<{ id_organisation: number; nom?: unknown; EvenementOrganisation?: { role?: string } }>;
        const orgPrincipale = orgs.find(o => o.EvenementOrganisation?.role === 'organisateur_principal') || orgs[0];
        const idOrg = evt.id_organisation ?? orgPrincipale?.id_organisation;
        if (idOrg) setSelectedOrganisationId(idOrg);
        setPartenaires(orgs
          .filter(o => o.id_organisation !== idOrg)
          .map(o => {
            const role = o.EvenementOrganisation?.role;
            return { id_organisation: o.id_organisation, nom: o.nom, role: (ROLES_PARTENAIRES as readonly string[]).includes(role || '') ? role as RolePartenaire : 'partenaire' };
          }));
        if (typeof evt.statut === 'string') setStatutActuel(evt.statut);
        const tarification = tarificationDe(evt);
        setTarifForm({
          mode: tarification.mode,
          prix: tarification.mode === 'payant' ? String(evt.tarif ?? '') : '',
          prix_eur: tarification.mode === 'payant' && tarification.prix_eur != null ? String(tarification.prix_eur) : '',
          profils: (tarification.profils || []).map(pr => ({ ...pr, prix: String(pr.prix), prix_eur: pr.prix_eur != null ? String(pr.prix_eur) : '' })),
          partiel: tarification.partiel_pourcent ? String(tarification.partiel_pourcent) : '',
        });
        // Formulaire d'inscription propre (null : celui du type)
        setFormulairePropre(versEdition(evt.config_inscription));
        formulaireModifie.current = false;
        if (evt.en_ligne || evt.lien_en_ligne) setIsVirtual(true);
        // Data loaded for edit mode
      } else {
        toast({ title: t('toasts.error'), description: t('toasts.eventNotFound'), variant: 'destructive' });
        navigate('/dashboard-pro');
      }
    } catch (error: unknown) {
      toast({ title: t('toasts.error'), description: t('toasts.eventLoadFailed'), variant: 'destructive' });
    }
  };

  const checkAuthAndLoadData = async () => {
    // Vérifier l'authentification
    const authenticated = authService.isAuthenticated();
    
    if (!authenticated) {
      toast({
        title: t('auth.required'),
        description: t('auth.mustBeConnected'),
        variant: "destructive",
      });
      // Après la connexion, retour à ce formulaire (audit V11 UX-29)
      navigate(`/auth?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
      return;
    }

    // Charger les wilayas
    try {
      const wilayasResponse = await metadataService.getWilayas();
      if (wilayasResponse.success && wilayasResponse.data) {
        setWilayas(wilayasResponse.data);
      }
    } catch {
      toast({ title: t('toasts.error'), description: t('events.create.loadWilayasFailed', 'Erreur lors du chargement des wilayas'), variant: 'destructive' });
    }

    // Charger les types d'événements
    try {
      const typesResponse = await metadataService.getTypesEvenements();
      if (typesResponse.success && typesResponse.data) {
        setTypesEvenements(typesResponse.data);
      }
    } catch {
      toast({ title: t('toasts.error'), description: t('events.create.loadTypesFailed', 'Erreur lors du chargement des types d\'événements'), variant: 'destructive' });
    }

    // Charger les organisations de l'utilisateur ; pour l'administration, toutes celles qui ne sont pas
    // refusées (y compris en attente) : avant, la liste ne montrait que les siennes et l'administratrice
    // ne pouvait pas rattacher l'événement d'une association
    try {
      setLoadingOrganisations(true);
      const response = await httpClient.get<Array<Record<string, unknown>>>(
        isAdmin ? API_ENDPOINTS.organisations.adminListe : API_ENDPOINTS.organisations.me
      );
      if (response.success && response.data) {
        const liste = isAdmin ? response.data.filter((o) => o.statut !== 'rejete') : response.data;
        setOrganisations(liste);
        setHasOrganisation(liste.length > 0);
        if (!isAdmin && liste.length === 1) {
          setSelectedOrganisationId(liste[0].id_organisation as number);
        }
      }
    } catch {
      toast({ title: t('toasts.error'), description: t('events.create.loadOrgsFailed', 'Erreur lors du chargement des organisations'), variant: 'destructive' });
    } finally {
      setLoadingOrganisations(false);
    }
  };

  // Partenaires possibles : organisations vérifiées (annuaire) et les siennes ; pour l'administration,
  // toutes celles qui ne sont pas refusées (déjà chargées)
  useEffect(() => {
    if (isAdmin) { setOrgsPartenaires(organisations); return; }
    let actif = true;
    httpClient.get<{ organisations?: Array<Record<string, unknown>> }>(API_ENDPOINTS.organisations.annuaire)
      .then((r) => {
        if (!actif) return;
        const verifiees = (r.success && r.data?.organisations) || [];
        const ids = new Set(verifiees.map(o => o.id_organisation));
        setOrgsPartenaires([...verifiees, ...organisations.filter(o => !ids.has(o.id_organisation))]);
      })
      .catch(() => { if (actif) setOrgsPartenaires(organisations); });
    return () => { actif = false; };
  }, [isAdmin, organisations]);

  // Charger les types d'organisation pour le dialog de création
  const loadOrgTypes = async () => {
    if (orgTypes.length > 0) return; // déjà chargé
    try {
      const response = await httpClient.get<Array<{ id_type_organisation: number; nom: string | Record<string, string> }>>(API_ENDPOINTS.organisations.types);
      if (response.success && response.data) {
        setOrgTypes(response.data);
      }
    } catch {
      // Silently fail — error shown in dialog if types empty
    }
  };

  // Créer une organisation depuis le dialog
  const handleCreateOrg = async () => {
    const errs: Record<string, string> = {};
    if (!aDuTexte(orgForm.nom)) {
      errs.nom = t('organisations.create.nameRequired', 'Le nom est requis, dans au moins une langue');
    }
    if (!orgForm.id_type_organisation) {
      errs.id_type_organisation = t('organisations.create.typeRequired', 'Le type d\'organisation est requis');
    }
    setOrgFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setCreatingOrg(true);
    try {
      const response = await httpClient.post<Record<string, unknown>>(API_ENDPOINTS.organisations.create, {
        nom: orgForm.nom,
        id_type_organisation: parseInt(orgForm.id_type_organisation),
        description: orgForm.description,
        site_web: orgForm.site_web || undefined,
      });

      if (response.success && response.data) {
        const newOrg = response.data;
        setOrganisations(prev => [...prev, newOrg]);
        setSelectedOrganisationId(newOrg.id_organisation as number);
        setHasOrganisation(true);
        clearFieldError('organisation');
        setShowOrgDialog(false);
        // Réinitialiser le formulaire
        setOrgForm({
          nom: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
          description: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
          id_type_organisation: '',
          site_web: '',
        });
        setOrgFormErrors({});
        toast({
          title: t('common.success', 'Succès'),
          description: t('organisations.create.success', 'Organisation créée avec succès'),
        });
      } else {
        toast({
          title: t('common.error', 'Erreur'),
          description: messageErreurServeur(response, t('organisations.create.error', 'Erreur lors de la création')),
          variant: 'destructive',
        });
      }
    } catch (err) {
      // Le POST rejette un refus du serveur (nom déjà pris, champ invalide) : sa raison plutôt qu'un texte fixe
      toast({
        title: t('common.error', 'Erreur'),
        description: messageErreurServeur(err, t('organisations.create.error', 'Erreur lors de la création')),
        variant: 'destructive',
      });
    } finally {
      setCreatingOrg(false);
    }
  };

  // Profils du tarif : ceux de la question « Vous êtes » du formulaire du type (chantier-école),
  // sinon des profils libres (Étudiant, Professionnel, Retraité, Bénévole au départ)
  const configType = typesEvenements.find(ty => String(ty.id_type_evenement) === formData.idTypeEvenement)?.config_inscription;
  // Formulaire posé : celui de l'événement s'il en a un (ses questions du prix viennent du type), sinon celui du type
  const configPose = (formulairePropre as unknown as ConfigInscription | null) ?? configType;
  const profilsDuFormulaire = React.useMemo(() => optionsProfilDuFormulaire(configPose), [configPose]);
  const presencePartielle = aPresencePartielle(configPose);

  /** Formulaire du type dans toutes les langues : point de départ du formulaire propre */
  const chargerModeleFormulaire = async (): Promise<ConfigInscription | null> => {
    const reponse = await metadataService.getTypesEvenements({ toutesLangues: true });
    const type = (reponse.data || []).find(ty => String(ty.id_type_evenement) === formData.idTypeEvenement) as { config_inscription?: ConfigInscription | null } | undefined;
    return type?.config_inscription ?? null;
  };
  const changerFormulaire = (valeur: FormulaireEdition | null) => {
    formulaireModifie.current = true;
    clearFieldError('formulaire');
    setIsDirty(true);
    setFormulairePropre(valeur);
  };
  useEffect(() => {
    if (tarifForm.mode !== 'profil') return;
    setTarifForm(prev => {
      if (profilsDuFormulaire) {
        const memes = prev.profils.length === profilsDuFormulaire.length && profilsDuFormulaire.every((o, i) => prev.profils[i]?.valeur === o.valeur);
        if (memes) return prev;
        const prixDe = (v: string) => prev.profils.find(pr => pr.valeur === v)?.prix ?? '';
        const prixEurDe = (v: string) => prev.profils.find(pr => pr.valeur === v)?.prix_eur ?? '';
        return { ...prev, profils: profilsDuFormulaire.map(o => ({ ...o, prix: prixDe(o.valeur), prix_eur: prixEurDe(o.valeur) })), partiel: presencePartielle && prev.partiel === '' && !prev.profils.length ? '70' : prev.partiel };
      }
      return prev.profils.length ? prev : { ...prev, profils: PROFILS_DEFAUT.map(pr => ({ ...pr })) };
    });
  }, [tarifForm.mode, profilsDuFormulaire, presencePartielle]);

  /** Tarification envoyée au serveur (absente tant qu'aucun choix n'est fait : brouillon) */
  const tarificationAEnvoyer = () => {
    if (tarifForm.mode === 'gratuit') return { mode: 'gratuit' };
    // Prix pour l'étranger (€) : envoyé vide quand il est effacé (le serveur le retire)
    if (tarifForm.mode === 'payant') return { mode: 'payant', prix: Number(tarifForm.prix), prix_eur: tarifForm.prix_eur ? Number(tarifForm.prix_eur) : '' };
    if (tarifForm.mode === 'profil') return {
      mode: 'profil',
      profils: tarifForm.profils.map(pr => ({ valeur: pr.valeur.trim(), label: pr.label, prix: pr.prix === '' ? '' : Number(pr.prix), prix_eur: pr.prix_eur === '' || pr.prix_eur == null ? '' : Number(pr.prix_eur) })),
      partiel_pourcent: presencePartielle && tarifForm.partiel !== '' ? Number(tarifForm.partiel) : null,
    };
    return null;
  };

  const [isSubmitting, setIsSubmitting] = useState(false);
  // Statut de l'événement modifié : publié → un seul bouton « Enregistrer les modifications »
  const [statutActuel, setStatutActuel] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Refus du serveur à l'envoi : encadré près des boutons, la page y descend
  const [erreurEnvoi, setErreurEnvoi] = useState<string | null>(null);
  const refErreurEnvoi = useDefilerVersErreur(erreurEnvoi);

  const allerALaPremiereErreur = () => setTimeout(() => {
    const premier = document.querySelector<HTMLElement>('form [aria-invalid="true"]');
    premier?.focus();
    premier?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, 0);

  const clearFieldError = (field: string) => {
    setFieldErrors(prev => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const validateFieldOnBlur = (field: string) => {
    let error: string | undefined;
    switch (field) {
      case 'dateDebut':
        if (!formData.dateDebut) {
          error = t('events.create.startDateRequired', 'La date de début est requise');
        } else if (!isEditMode && formData.dateDebut < aujourdhuiAlger() && !(formData.dateFin && formData.dateFin >= aujourdhuiAlger())) {
          error = t('events.create.startDatePastEnCours', 'La date de début est passée : si l’événement est en cours, indiquez sa date de fin (aujourd’hui ou plus tard).');
        }
        break;
      case 'dateFin':
        if (formData.dateDebut && formData.dateFin && formData.dateFin < formData.dateDebut) {
          error = t('events.create.endDateAfterStart', 'La date de fin doit être après la date de début');
        }
        break;
    }
    setFieldErrors(prev => {
      if (!error) { const next = { ...prev }; delete next[field]; return next; }
      return { ...prev, [field]: error };
    });
  };

  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast({ title: t('common.error', 'Erreur'), description: t('validation.invalidFileType', 'Le fichier doit être une image'), variant: 'destructive' });
      return;
    }
    // Réduite à l'envoi (prepareImageForUpload) : une photo de téléphone de 4 à 10 Mo est acceptée
    if (file.size > 20 * 1024 * 1024) {
      toast({ title: t('common.error', 'Erreur'), description: t('validation.imageTropLourde', 'Image trop lourde (20 Mo au plus)'), variant: 'destructive' });
      return;
    }
    clearFieldError('affiche');
    setIsDirty(true);
    setAffiche(file);
    setAffichePreview(URL.createObjectURL(file));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleImageFile(file);
  };

  /**
   * Refus du serveur : message dans un encadré près des boutons, qui reste affiché, et sous le champ
   * quand le serveur le nomme (avant : bandeau de 5 secondes en haut de l'écran, audit V11 FRM-9)
   */
  const montrerRefus = (source: unknown, defaut: string) => {
    const parChamp: Record<string, string> = {};
    for (const d of detailsDesChamps(source)) {
      const champ = d.field ? CHAMP_EVENEMENT_DU_SERVEUR[d.field] : undefined;
      if (champ && d.message && !parChamp[champ]) parChamp[champ] = d.message;
    }
    if (Object.keys(parChamp).length) setFieldErrors((prev) => ({ ...prev, ...parChamp }));
    setErreurEnvoi(messageErreurServeur(source, defaut));
  };

  const submitEvent = async (statut: 'publie' | 'brouillon') => {
    if (isSubmitting) return;
    setErreurEnvoi(null);

    // Validation minimale même pour les brouillons : sous les champs (avant : bandeau de 5 secondes)
    if (statut === 'brouillon') {
      const erreursBrouillon: Record<string, string> = {};
      if (!aDuTexte(formData.nom)) {
        erreursBrouillon.nom = t('events.create.draftNameRequired', 'Le nom est requis même pour un brouillon (au moins une langue)');
      }
      if (!formData.idTypeEvenement) {
        erreursBrouillon.type = t('events.create.typeRequired', 'Le type d\'événement est requis');
      }
      if (Object.keys(erreursBrouillon).length) {
        setFieldErrors(erreursBrouillon);
        allerALaPremiereErreur();
        return;
      }
    }

    // Formulaire d'inscription : une question sans texte serait retirée par le serveur sans le dire
    if (formulairePropre && erreursFormulaire(formulairePropre).length) {
      setFieldErrors(prev => ({ ...prev, formulaire: t('events.formulaire.aCorriger', 'Complétez les questions signalées dans le formulaire d’inscription.') }));
      document.getElementById('formulaire-inscription')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    setIsSubmitting(true);
    const fd = new FormData();
    fd.append('nom_evenement', JSON.stringify(isEditMode ? avecEffacements(formData.nom, textesCharges.current.nom) : formData.nom));
    fd.append('description', JSON.stringify(isEditMode ? avecEffacements(formData.description, textesCharges.current.description) : formData.description));
    fd.append('id_type_evenement', formData.idTypeEvenement);
    fd.append('date_debut', formData.dateDebut);
    if (formData.dateFin || isEditMode) fd.append('date_fin', formData.dateFin || '');
    if (formData.heureDebut) fd.append('heure_debut', formData.heureDebut);
    if (formData.heureFin) fd.append('heure_fin', formData.heureFin);
    if (formData.maxParticipants || isEditMode) fd.append('capacite_max', formData.maxParticipants || '');
    // En modification, un champ vidé doit effacer la valeur : on l'envoie même vide
    for (const [cle, valeur] of [['date_limite_inscription', formData.dateLimite], ['contact_email', formData.contactEmail], ['contact_telephone', formData.contactTelephone]] as const) {
      if (valeur || isEditMode) fd.append(cle, valeur || '');
    }
    fd.append('tarif', tarifForm.mode === 'payant' && tarifForm.prix ? tarifForm.prix : '0');
    const tarification = tarificationAEnvoyer();
    if (tarification) fd.append('tarification', JSON.stringify(tarification));
    // Formulaire propre : à la création s'il existe ; en modification seulement s'il a changé ('null' : celui du type)
    if (formulaireModifie.current || (!isEditMode && formulairePropre)) {
      fd.append('config_inscription', formulairePropre ? JSON.stringify(preparerEnvoi(formulairePropre)) : 'null');
    }
    fd.append('tags', JSON.stringify(formData.tags));
    if (!isVirtual && selectedLieuId) fd.append('id_lieu', selectedLieuId.toString());
    if (!isVirtual && selectedOrganisationId) fd.append('id_organisation', selectedOrganisationId.toString());
    if (isAdmin && !isEditMode && idOrganisateur.trim()) fd.append('id_organisateur', idOrganisateur.trim());
    // En modification, la liste est toujours envoyée : un partenaire retiré doit disparaître
    if (partenaires.length || isEditMode) {
      fd.append('partenaires', JSON.stringify(partenaires.map(({ id_organisation, role }) => ({ id_organisation, role }))));
    }
    if (isEditMode) {
      if (!isVirtual || formData.urlVirtuel) fd.append('url_virtuel', isVirtual ? formData.urlVirtuel : '');
    }
    else if (isVirtual && formData.urlVirtuel) fd.append('url_virtuel', formData.urlVirtuel);
    fd.append('statut', statut);
    if (affiche) {
      const image = await prepareImageForUpload(affiche);
      // Le serveur refuse au-delà de 10 Mo : seule une image non réduite (GIF, ancien navigateur) y arrive
      if (image.size > 10 * 1024 * 1024) {
        toast({ title: t('common.error', 'Erreur'), description: t('validation.imageNonReduite', 'Cette image dépasse 10 Mo et ne peut pas être réduite. Choisissez-en une plus légère.'), variant: 'destructive' });
        setIsSubmitting(false);
        return;
      }
      fd.append('affiche', image);
    }
    if (imagePartage) {
      const image = await prepareImageForUpload(imagePartage);
      if (image.size > 10 * 1024 * 1024) {
        toast({ title: t('common.error', 'Erreur'), description: t('validation.imageNonReduite', 'Cette image dépasse 10 Mo et ne peut pas être réduite. Choisissez-en une plus légère.'), variant: 'destructive' });
        setIsSubmitting(false);
        return;
      }
      fd.append('image_partage', image);
    } else if (isEditMode && imagePartageRetiree) {
      fd.append('supprimer_image_partage', 'true');
    }

    try {
      let response;
      if (isEditMode && editId) {
        // Updating event
        response = await evenementService.update(editId, fd);
      } else {
        response = await evenementService.create(fd as unknown as Parameters<typeof evenementService.create>[0]);
      }

      if (response.success) {
        setIsDirty(false);
        oublierBrouillon();
        queryClient.invalidateQueries({ queryKey: ['evenements'] });
        queryClient.invalidateQueries({ queryKey: ['dashboard-pro-evenements'] });
        queryClient.invalidateQueries({ queryKey: ['evenement-stats'] });
        rafraichirTableauDeBord();
        if (id) rafraichirEvenement(id);
        // PDF choisis à la création : rattachés au nouvel événement
        const idCree = (response.data as { id_evenement?: number } | undefined)?.id_evenement;
        if (!isEditMode && idCree && documentsChoisis.length) {
          const echecs = await envoyerDocumentsEvenement(idCree, documentsChoisis);
          if (echecs) {
            toast({
              title: t('event.documents.echecTitre', 'Document non ajouté'),
              description: t('event.documents.echecDesc', 'Un ou plusieurs PDF n’ont pas pu être envoyés : ajoutez-les depuis « Gérer programmes et œuvres », onglet « Documents PDF ».'),
              variant: 'destructive',
            });
          }
        }
        // Événement d'un professionnel envoyé à l'équipe : publié après validation
        const envoye = statut === 'publie' && (response.data as { statut?: string } | undefined)?.statut === 'en_attente'
          && statutActuel !== 'en_attente';
        toast(envoye ? {
          title: t('events.create.sentTitle', 'Envoyé pour validation'),
          description: t('events.create.sentDesc', 'L’équipe Tala DZ va relire votre événement. Vous recevrez une notification dès qu’il sera publié.'),
        } : {
          title: t('common.success', 'Succès'),
          description: isEditMode
            ? t('events.create.updateSuccess', 'Événement mis à jour avec succès')
            : (statut === 'brouillon'
              ? t('events.create.draftSaved', 'Brouillon sauvegardé avec succès')
              : t('events.create.success', 'Événement créé avec succès!')),
        });
        navigate('/dashboard-pro');
      } else {
        montrerRefus(response, isEditMode ? t('toasts.updateError') : t('events.create.error', 'Erreur lors de la création'));
      }
    } catch (error: unknown) {
      // Vraie raison donnée par le serveur (avant : toujours le même texte, sans dire quel champ)
      montrerRefus(error, isEditMode ? t('toasts.updateError') : t('events.create.errorEvent', 'Erreur lors de la création de l\'événement'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const newErrors: Record<string, string> = {};

    // Validation: Nom requis — aligné sur le backend (fr OU ar)
    if (!aDuTexte(formData.nom)) {
      newErrors.nom = t('events.create.nameRequired', 'Le nom de l\'événement est requis, dans au moins une langue');
    }

    // Validation: Type requis
    if (!formData.idTypeEvenement) {
      newErrors.type = t('events.create.typeRequired', 'Le type d\'événement est requis');
    }

    // Validation: Date de début requise, et pas passée pour un nouvel événement (avant : vérifié seulement
    // à la sortie du champ et par la bulle du navigateur, retirée par noValidate)
    if (!formData.dateDebut) {
      newErrors.dateDebut = t('events.create.startDateRequired', 'La date de début est requise');
    } else if (!isEditMode && formData.dateDebut < aujourdhuiAlger() && !(formData.dateFin && formData.dateFin >= aujourdhuiAlger())) {
      // Déjà commencé : permis si la date de fin est aujourd'hui ou plus tard (exposition déjà ouverte)
      newErrors.dateDebut = t('events.create.startDatePastEnCours', 'La date de début est passée : si l’événement est en cours, indiquez sa date de fin (aujourd’hui ou plus tard).');
    }

    // Date limite d'inscription : au plus tard le jour du début
    if (formData.dateLimite && formData.dateDebut && formData.dateLimite > formData.dateDebut) {
      newErrors.dateLimite = t('events.create.dateLimiteApresDebut', 'La date limite d’inscription doit être au plus tard le jour du début');
    }

    // E-mail de contact : facultatif, mais bien écrit
    if (formData.contactEmail?.trim() && !emailValide(formData.contactEmail)) {
      newErrors.contactEmail = t('auth.errors.emailInvalid', 'Email invalide');
    }

    // Validation: Date de fin après date de début
    if (formData.dateDebut && formData.dateFin && formData.dateFin < formData.dateDebut) {
      newErrors.dateFin = t('events.create.endDateAfterStart', 'La date de fin doit être après la date de début');
    }

    // Validation: Organisation requise sauf pour événements virtuels
    if (!isVirtual && !selectedOrganisationId) {
      newErrors.organisation = t('events.create.organisationRequired', 'Une organisation est requise pour les événements en présentiel');
    }

    // Validation: Lieu requis sauf pour événements virtuels
    if (!isVirtual && !selectedLieuId) {
      newErrors.lieu = t('events.create.locationRequired');
    }

    // Validation: URL virtuel requis pour événements virtuels
    if (isVirtual && !formData.urlVirtuel?.trim()) {
      newErrors.urlVirtuel = t('events.create.virtualUrlRequired', 'Le lien de l\'événement virtuel est requis');
    } else if (isVirtual && !lienWebValide(formData.urlVirtuel)) {
      newErrors.urlVirtuel = t('events.create.virtualUrlInvalide', 'Le lien doit commencer par https:// (ex. https://meet.google.com/…)');
    }

    // Validation: Tarif choisi, et complet
    if (!tarifForm.mode) {
      newErrors.tarif = t('events.tarif.choisir', 'Choisissez le tarif : gratuit, payant ou selon le profil');
    } else if (tarifForm.mode === 'payant' && !(Number(tarifForm.prix) > 0)) {
      newErrors.tarif = t('events.tarif.prixRequis', 'Indiquez le prix par personne');
    } else if (tarifForm.mode === 'profil' && (!tarifForm.profils.length || tarifForm.profils.some(pr => !pr.valeur.trim() || (pr.prix === '' && pr.valeur !== PROFIL_AUTRE)))) {
      newErrors.tarif = t('events.tarif.profilsRequis', 'Indiquez le nom et le prix de chaque profil (0 pour gratuit)');
    }

    // Validation: Affiche requise (nouveau fichier OU image existante en mode édition)
    if (!affiche && !affichePreview) {
      newErrors.affiche = t('events.create.imageRequired', 'L\'image de l\'événement est requise');
    }

    setFieldErrors(newErrors);

    // Erreurs sous les champs, curseur sur la première (plus de bandeau en double)
    if (Object.keys(newErrors).length > 0) {
      setErreurEnvoi(null);
      allerALaPremiereErreur();
      return;
    }

    await submitEvent('publie');
  };

  return (
    <div className={`min-h-screen bg-background`} dir={direction}>
      <Header />
      
      <main className="container py-12">
        <div className="max-w-4xl mx-auto">
          <FormPageHeader
            aide={lienGuidePour('evenement', i18n.language)}
            backTo="/dashboard-pro"
            backLabel={t('common.backToDashboard')}
            title={isEditMode ? t('events.edit.title', 'Modifier l’événement') : t('events.create.title')}
            subtitle={isEditMode ? t('events.edit.subtitle', 'Les modifications sont visibles dès l’enregistrement.') : t('events.create.subtitle')}
          />
          <ConseilReferencement type="evenement" className="mb-6" />

          {/* noValidate : toutes les erreurs du site s'affichent d'un coup, traduites et sous les champs
              (avant : la bulle du navigateur ne signalait que la date, le reste au deuxième essai) */}
          <form className="space-y-8" onSubmit={handleSubmit} onChange={() => setIsDirty(true)} noValidate>
            <p className="text-sm text-muted-foreground">{t('common.requiredFieldsLegend')}</p>
            {/* Alerte si pas d'organisation et événement non-virtuel */}
            {!loadingOrganisations && !hasOrganisation && !isVirtual && (
              <Alert className="border-destructive/20 bg-destructive/10">
                <AlertCircle className="h-5 w-5 text-destructive" />
                <AlertDescription className="text-destructive">
                  <div className="flex flex-col gap-3">
                    <div className="font-semibold">
                      {t('events.create.organisationRequiredShort', 'Organisation requise')}
                    </div>
                    <p>
                      {t('events.create.noOrganisation', 'En tant que professionnel, vous devez créer une organisation pour organiser un événement en présentiel. Une organisation représente votre structure (association, entreprise, collectif, etc.).')}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="bg-red-600 hover:bg-red-700 text-white"
                        onClick={() => saveDraftAndNavigate('/ajouter-organisation?retour=evenement')}
                      >
                        <Plus className="h-4 w-4 me-1" />
                        {t('events.create.createOrganisation', 'Créer une organisation')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-red-400 text-red-700 hover:bg-red-100"
                        onClick={() => setIsVirtual(true)}
                      >
                        {t('events.create.switchToVirtual', 'Créer un événement virtuel')}
                      </Button>
                    </div>
                  </div>
                </AlertDescription>
              </Alert>
            )}

            {/* Type d'événement: Présentiel ou Virtuel */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Globe className="h-5 w-5" />
                  {t('events.create.eventFormat', 'Format de l\'événement')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => setIsVirtual(false)}
                    className={`flex flex-col items-start p-4 rounded-lg border-2 transition-all text-start ${
                      !isVirtual
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:border-primary/50'
                    }`}
                  >
                    <Building2 className={`h-6 w-6 mb-2 ${!isVirtual ? 'text-primary' : 'text-muted-foreground'}`} />
                    <h3 className="font-semibold">{t('events.create.inPerson', 'En présentiel')}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t('events.create.inPersonDesc', 'Événement physique avec un lieu et une organisation')}
                    </p>
                  </button>
                  
                  <button
                    type="button"
                    onClick={() => setIsVirtual(true)}
                    className={`flex flex-col items-start p-4 rounded-lg border-2 transition-all text-start ${
                      isVirtual
                        ? 'border-primary bg-primary/5'
                        : 'border-border hover:border-primary/50'
                    }`}
                  >
                    <Globe className={`h-6 w-6 mb-2 ${isVirtual ? 'text-primary' : 'text-muted-foreground'}`} />
                    <h3 className="font-semibold">{t('events.create.virtual', 'Virtuel / En ligne')}</h3>
                    <p className="text-sm text-muted-foreground">
                      {t('events.create.virtualDesc', 'Webinaire, streaming, conférence en ligne')}
                    </p>
                  </button>
                </div>
              </CardContent>
            </Card>

            {/* Organisation (requis pour présentiel) */}
            {!isVirtual && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="h-5 w-5" />
                    {t('events.create.organisation', 'Organisation')} *
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {loadingOrganisations ? (
                    <div className="text-center py-4 text-muted-foreground">
                      {t('common.loading', 'Chargement...')}
                    </div>
                  ) : organisations.length > 0 ? (
                    <div className="space-y-2">
                      <Label>{t('events.create.selectOrganisation', 'Sélectionnez votre organisation')}</Label>
                      <div className="flex gap-2">
                        <Select
                          value={selectedOrganisationId?.toString() ?? ''}
                          onValueChange={(value) => { if (!value) return; clearFieldError('organisation'); setSelectedOrganisationId(parseInt(value)); }}
                        >
                          <SelectTrigger className="flex-1" aria-invalid={!!fieldErrors.organisation} aria-describedby={fieldErrors.organisation ? 'organisation-error' : undefined}>
                            <SelectValue placeholder={t('events.create.selectOrganisationPlaceholder', 'Choisir une organisation')} />
                          </SelectTrigger>
                          <SelectContent>
                            {organisations.map((org) => (
                              <SelectItem key={org.id_organisation as number} value={(org.id_organisation as number).toString()}>
                                {getLocalizedText(org.nom, i18n.language)}
                                {isAdmin ? ` · n° ${org.id_organisation as number}` : ''}
                                {org.statut === 'en_attente' ? ` (${t('events.create.orgEnAttente', 'en attente de validation')})` : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => { loadOrgTypes(); setShowOrgDialog(true); }}
                        >
                          <Plus className="h-4 w-4 me-1" />
                          {t('events.create.createShort', 'Créer')}
                        </Button>
                      </div>
                      {fieldErrors.organisation && <p id="organisation-error" role="alert" className="text-sm text-destructive">{fieldErrors.organisation}</p>}
                    </div>
                  ) : (
                    <div className="text-center py-6 border-2 border-dashed rounded-lg">
                      <Building2 className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
                      <p className="text-muted-foreground mb-3">
                        {t('events.create.noOrganisationYet', 'Vous n\'avez pas encore d\'organisation')}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => { loadOrgTypes(); setShowOrgDialog(true); }}
                      >
                        <Plus className="h-4 w-4 me-2" />
                        {t('events.create.createOrganisation', 'Créer une organisation')}
                      </Button>
                    </div>
                  )}
                  {isAdmin && !isEditMode && (
                    <div className="space-y-2">
                      <Label htmlFor="id-organisateur">{t('events.create.idOrganisateur', 'Organisateur (n° de compte)')}</Label>
                      <Input
                        id="id-organisateur"
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={idOrganisateur}
                        onChange={(e) => setIdOrganisateur(e.target.value)}
                        aria-describedby="id-organisateur-aide"
                      />
                      <p id="id-organisateur-aide" className="text-sm text-muted-foreground">
                        {t('events.create.idOrganisateurAide', 'Laisser vide pour être l’organisateur. Sinon, ce compte devient l’organisateur et pourra modifier l’événement.')}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Organisations partenaires (facultatif) */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="h-5 w-5" />
                  {t('events.create.partenaires', 'Organisations partenaires')} <span className="text-muted-foreground font-normal text-base">({t('common.optional')})</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p id="partenaires-aide" className="text-sm text-muted-foreground">
                  {t('events.create.partenairesAide', 'Les organisations qui coorganisent, soutiennent ou parrainent l’événement. Elles apparaissent sur sa page.')}
                </p>
                {partenaires.length > 0 && (
                  <ul className="space-y-2">
                    {partenaires.map((p) => {
                      const nom = getLocalizedText(p.nom ?? orgsPartenaires.find(o => o.id_organisation === p.id_organisation)?.nom, i18n.language) || `n° ${p.id_organisation}`;
                      return (
                        <li key={p.id_organisation} className="flex flex-wrap items-center gap-2 rounded-lg border p-2">
                          <span className="flex-1 min-w-[10rem] font-medium">{nom}</span>
                          <Select
                            value={p.role}
                            onValueChange={(role) => {
                              if (!role) return;
                              setPartenaires(prev => prev.map(x => (x.id_organisation === p.id_organisation ? { ...x, role: role as RolePartenaire } : x)));
                              setIsDirty(true);
                            }}
                          >
                            <SelectTrigger className="w-48" aria-label={t('events.create.rolePartenaire', 'Rôle de {{nom}}', { nom })}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {ROLES_PARTENAIRES.map(r => (
                                <SelectItem key={r} value={r}>{t(`event.roles.${r}`, r)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-label={t('events.create.retirerPartenaire', 'Retirer {{nom}}', { nom })}
                            onClick={() => {
                              setPartenaires(prev => prev.filter(x => x.id_organisation !== p.id_organisation));
                              setIsDirty(true);
                            }}
                          >
                            ×
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {partenaires.length < PARTENAIRES_MAX && (
                  <div className="space-y-2">
                    <Label htmlFor="ajout-partenaire">{t('events.create.ajouterPartenaire', 'Ajouter une organisation partenaire')}</Label>
                    <Select
                      value=""
                      onValueChange={(value) => {
                        const id = Number(value);
                        if (!id) return;
                        const org = orgsPartenaires.find(o => o.id_organisation === id);
                        setPartenaires(prev => (prev.some(x => x.id_organisation === id) ? prev : [...prev, { id_organisation: id, role: 'partenaire', nom: org?.nom }]));
                        clearFieldError('partenaires');
                        setIsDirty(true);
                      }}
                    >
                      <SelectTrigger id="ajout-partenaire" aria-describedby={fieldErrors.partenaires ? 'partenaires-aide partenaires-error' : 'partenaires-aide'}>
                        <SelectValue placeholder={t('events.create.choisirPartenaire', 'Choisir une organisation')} />
                      </SelectTrigger>
                      <SelectContent>
                        {orgsPartenaires
                          .filter(o => o.id_organisation !== selectedOrganisationId && !partenaires.some(x => x.id_organisation === o.id_organisation))
                          .map(o => ({ id: o.id_organisation as number, nom: getLocalizedText(o.nom, i18n.language) || `n° ${o.id_organisation as number}`, statut: o.statut }))
                          .sort((a, b) => a.nom.localeCompare(b.nom, i18n.language))
                          .map(o => (
                            <SelectItem key={o.id} value={o.id.toString()}>
                              {o.nom}
                              {isAdmin ? ` · n° ${o.id}` : ''}
                              {o.statut === 'en_attente' ? ` (${t('events.create.orgEnAttente', 'en attente de validation')})` : ''}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <p className="text-sm text-muted-foreground">
                      {t('events.create.partenaireAbsent', 'Organisation absente de la liste ? Elle doit d’abord avoir sa page sur Tala DZ.')}
                    </p>
                  </div>
                )}
                {fieldErrors.partenaires && <p id="partenaires-error" role="alert" className="text-sm text-destructive">{fieldErrors.partenaires}</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('events.create.generalInfo')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <MultiLangInput
                    name="nom"
                    maxLength={200}
                    label={t('events.create.eventName')}
                    value={formData.nom}
                    onChange={(value) => { clearFieldError('nom'); setFormData(prev => ({ ...prev, nom: value as { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string } })); }}
                    required
                    requiredLanguages={[]}
                    placeholder={t('events.create.eventNamePlaceholder')}
                    // Message et marque rouge sur la zone de la langue ouverte : le curseur y va en premier
                    // (avant : aria-invalid passé ici était ignoré, le curseur sautait sur « Type », audit V11 FRM-20)
                    error={fieldErrors.nom}
                  />
                </div>

                <div className="space-y-2">
                  <MultiLangInput
                    name="description"
                    label={`${t('common.description')} (${t('common.optional')})`}
                    value={formData.description}
                    onChange={(value) => setFormData(prev => ({ ...prev, description: value as { fr: string; ar: string; en: string; 'tz-ltn': string; 'tz-tfng': string } }))}
                    type="textarea"
                    rows={4}
                    requiredLanguages={[]}
                    placeholder={t('events.create.descriptionPlaceholder')}
                  />
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                  <div className="space-y-2">
                    <RequiredLabel htmlFor="type" required>{t('events.create.eventType')}</RequiredLabel>
                    <Select
                      value={formData.idTypeEvenement}
                      onValueChange={(value) => {
                        // Radix renvoie '' quand les choix arrivent après la valeur (modification) : on l'ignore
                        if (!value) return;
                        clearFieldError('type'); setFormData(prev => ({ ...prev, idTypeEvenement: value }));
                      }}
                      required
                    >
                      <SelectTrigger id="type" aria-required="true" aria-invalid={!!fieldErrors.type} aria-describedby={fieldErrors.type ? 'type-error' : undefined}>
                        <SelectValue placeholder={t('common.selectType')} />
                      </SelectTrigger>
                      <SelectContent>
                        {typesEvenements.map((type) => (
                          <SelectItem key={type.id_type_evenement} value={type.id_type_evenement.toString()}>
                            {getLocalizedText(type.nom_type, i18n.language)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {fieldErrors.type && <p id="type-error" role="alert" className="text-sm text-destructive">{fieldErrors.type}</p>}
                  </div>
                  
                  {!isVirtual && (
                    <div className="space-y-2">
                      <Label htmlFor="wilaya">{t('common.wilaya')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                      <Select 
                        value={selectedWilayaId?.toString() ?? ''}
                        onValueChange={(value) => { if (value) setSelectedWilayaId(parseInt(value)); }}
                      >
                        <SelectTrigger id="wilaya">
                          <SelectValue placeholder={t('common.selectWilaya')} />
                        </SelectTrigger>
                        <SelectContent>
                          {wilayas.map((wilaya) => (
                            <SelectItem key={wilaya.id_wilaya} value={wilaya.id_wilaya.toString()}>
                              {String(wilaya.codeW).padStart(2, '0')} - {i18n.language === 'ar' && wilaya.nom ? wilaya.nom : wilaya.wilaya_name_ascii}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
                
                {/* Lieu pour événements en présentiel */}
                {!isVirtual && (
                  <div className="space-y-2">
                    <RequiredLabel required>{t('events.create.location')}</RequiredLabel>
                    <React.Suspense fallback={<div className="h-20 bg-muted animate-pulse rounded" />}>
                      <LieuSelector
                        value={selectedLieuId}
                        onChange={(lieuId) => {
                          clearFieldError('lieu');
                          setSelectedLieuId(lieuId);
                        }}
                        wilayaId={selectedWilayaId}
                        required
                      />
                    </React.Suspense>
                    {fieldErrors.lieu && (
                      <p id="lieu-error" role="alert" className="text-sm text-destructive mt-1">{fieldErrors.lieu}</p>
                    )}
                  </div>
                )}

                {/* URL pour événements virtuels */}
                {isVirtual && (
                  <div className="space-y-2">
                    <RequiredLabel htmlFor="url_virtuel" required>{t('events.create.virtualUrl', 'Lien de l\'événement')}</RequiredLabel>
                    <Input
                      id="url_virtuel"
                      type="url"
                      autoComplete="url"
                      maxLength={2048}
                      value={formData.urlVirtuel}
                      onChange={(e) => { clearFieldError('urlVirtuel'); setFormData(prev => ({ ...prev, urlVirtuel: e.target.value })); }}
                      placeholder={t('events.create.virtualUrlPlaceholder', 'https://zoom.us/j/... ou https://meet.google.com/...')}
                      required={isVirtual}
                      aria-invalid={!!fieldErrors.urlVirtuel}
                      aria-describedby={fieldErrors.urlVirtuel ? 'urlVirtuel-error' : undefined}
                    />
                    {fieldErrors.urlVirtuel && <p id="urlVirtuel-error" role="alert" className="text-sm text-destructive">{fieldErrors.urlVirtuel}</p>}
                    <p className="text-sm text-muted-foreground">
                      {t('events.create.virtualUrlHint', 'Lien Zoom, Google Meet, YouTube Live, etc.')}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Mots-clés : retrouver l'événement (poterie, conte, Béjaïa…), relier aux œuvres du même thème */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Tag className="h-5 w-5" aria-hidden="true" />
                  {t('events.create.tags', 'Mots-clés')}
                  <span className="text-sm font-normal text-muted-foreground">({t('common.optional', 'Optionnel')})</span>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <MotsClesInput
                  id="evenement-mots-cles"
                  value={formData.tags}
                  onChange={(tags) => setFormData(prev => ({ ...prev, tags }))}
                  placeholder={t('events.create.tagsPlaceholder', 'Ex. poterie, conte, Béjaïa (Entrée pour ajouter)')}
                  addLabel={t('events.create.addTag', 'Ajouter le mot-clé')}
                  removeLabel={(tag) => t('events.create.removeTag', 'Retirer le mot-clé {{tag}}', { tag })}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('events.create.datesAndTimes')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                  <div className="space-y-2">
                    <RequiredLabel htmlFor="date-debut" required>{t('events.create.startDate')}</RequiredLabel>
                    <Input
                      id="date-debut"
                      type="date"
                      value={formData.dateDebut}
                      onChange={(e) => { clearFieldError('dateDebut'); setFormData(prev => ({ ...prev, dateDebut: e.target.value })); }}
                      onBlur={() => validateFieldOnBlur('dateDebut')}
                      required
                      aria-invalid={!!fieldErrors.dateDebut}
                      aria-describedby={fieldErrors.dateDebut ? 'dateDebut-error' : undefined}
                    />
                    {fieldErrors.dateDebut && <p id="dateDebut-error" role="alert" className="text-sm text-destructive">{fieldErrors.dateDebut}</p>}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="date-fin">{t('events.create.endDate')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                    <Input
                      id="date-fin"
                      type="date"
                      value={formData.dateFin}
                      onChange={(e) => { clearFieldError('dateFin'); clearFieldError('dateDebut'); setFormData(prev => ({ ...prev, dateFin: e.target.value })); }}
                      onBlur={() => validateFieldOnBlur('dateFin')}
                      aria-invalid={!!fieldErrors.dateFin}
                      aria-describedby={fieldErrors.dateFin ? 'dateFin-error' : undefined}
                    />
                    {fieldErrors.dateFin && <p id="dateFin-error" role="alert" className="text-sm text-destructive">{fieldErrors.dateFin}</p>}
                  </div>
                </div>

                {/* Création seulement : un événement aux mêmes dates appelle peut-être une activité (2026-11-17) */}
                {!isEditMode && !isAdmin && <EvenementDejaAuxDates dateDebut={formData.dateDebut} dateFin={formData.dateFin} />}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                  <div className="space-y-2">
                    <Label htmlFor="heure-debut">{t('events.create.startTime')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                    <Input
                      id="heure-debut"
                      type="time"
                      value={formData.heureDebut}
                      onChange={(e) => setFormData(prev => ({ ...prev, heureDebut: e.target.value }))}
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="heure-fin">{t('events.create.endTime')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                    <Input
                      id="heure-fin"
                      type="time"
                      value={formData.heureFin}
                      onChange={(e) => setFormData(prev => ({ ...prev, heureFin: e.target.value }))}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('events.create.participationAndPricing')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <Label htmlFor="max-participants">{t('events.create.maxParticipants')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                  <Input
                    id="max-participants"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="100000"
                    value={formData.maxParticipants}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '' || (Number(val) >= 1 && Number(val) <= 100000)) setFormData(prev => ({ ...prev, maxParticipants: val }));
                    }}
                    placeholder={t('events.create.maxParticipantsPlaceholder')}
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="date-limite">{t('events.create.dateLimite', 'Date limite d’inscription')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                  <Input id="date-limite" type="date" max={formData.dateDebut || undefined} value={formData.dateLimite ?? ''}
                    aria-invalid={!!fieldErrors.dateLimite || undefined}
                    aria-describedby={fieldErrors.dateLimite ? 'dateLimite-error' : undefined}
                    onChange={(e) => { clearFieldError('dateLimite'); setFormData(prev => ({ ...prev, dateLimite: e.target.value })); }} />
                  {fieldErrors.dateLimite && <p id="dateLimite-error" role="alert" className="text-sm text-destructive">{fieldErrors.dateLimite}</p>}
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="contact-email">{t('events.create.contactEmail', 'E-mail de contact')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                    <Input id="contact-email" type="email" dir="ltr" maxLength={255} value={formData.contactEmail ?? ''}
                      aria-invalid={!!fieldErrors.contactEmail || undefined}
                      aria-describedby={fieldErrors.contactEmail ? 'contactEmail-error' : undefined}
                      onChange={(e) => { clearFieldError('contactEmail'); setFormData(prev => ({ ...prev, contactEmail: e.target.value })); }} />
                    {fieldErrors.contactEmail && <p id="contactEmail-error" role="alert" className="text-sm text-destructive">{fieldErrors.contactEmail}</p>}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="contact-telephone">{t('events.create.contactTelephone', 'Téléphone de contact')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                    <Input id="contact-telephone" type="tel" dir="ltr" maxLength={30} value={formData.contactTelephone ?? ''}
                      onChange={(e) => setFormData(prev => ({ ...prev, contactTelephone: e.target.value }))} />
                  </div>
                </div>
                
                <div className="space-y-2 pt-2">
                  <RequiredLabel required>{t('events.tarif.titre', 'Tarif')}</RequiredLabel>
                  <TarifEvenementFields
                    valeur={tarifForm}
                    onChange={(v) => { clearFieldError('tarif'); setTarifForm(v); }}
                    profilsDuFormulaire={profilsDuFormulaire}
                    presencePartielle={presencePartielle}
                    erreur={fieldErrors.tarif}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Formulaire d'inscription propre à l'événement (2026-12-16) */}
            <Card id="formulaire-inscription">
              <CardHeader>
                <CardTitle>{t('events.formulaire.titre', 'Formulaire d’inscription')}</CardTitle>
              </CardHeader>
              <CardContent>
                <EditeurFormulaireInscription
                  valeur={formulairePropre}
                  onChange={changerFormulaire}
                  formulairePropose={configType}
                  chargerModele={chargerModeleFormulaire}
                  erreur={fieldErrors.formulaire}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t('events.create.imageAndMedia')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div className="space-y-2">
                  <RequiredLabel htmlFor="affiche-upload" required>{t('events.create.eventImage')}</RequiredLabel>
                  <div
                    className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
                      isDragging ? 'border-primary bg-primary/10' : affichePreview ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/50'
                    }`}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                  >
                    {affichePreview ? (
                      <div className="relative">
                        <img
                          src={affichePreview}
                          alt={t('events.create.apercuAffiche', 'Aperçu de l’affiche')}
                          className="max-h-48 mx-auto rounded-lg object-cover"
                        />
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="absolute top-2 end-2"
                          onClick={() => {
                            setAffiche(null);
                            setAffichePreview(null);
                          }}
                        >
                          ×
                        </Button>
                      </div>
                    ) : (
                      <>
                        <Upload className={`h-12 w-12 mx-auto mb-4 ${isDragging ? 'text-primary' : 'text-muted-foreground'}`} />
                        <p className={`mb-2 ${isDragging ? 'text-primary font-medium' : 'text-muted-foreground'}`}>
                          {isDragging
                            ? t('common.dropImageHere', 'Déposez l\'image ici')
                            : t('common.dragOrClickImage', 'Glissez-déposez ou cliquez pour ajouter une image')}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          {t('common.imageFormats')} — {t('validation.maxFileSize', 'Max 5 Mo')}
                        </p>
                      </>
                    )}
                    <input
                      type="file"
                      id="affiche-upload"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handleImageFile(file);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-4"
                      onClick={() => document.getElementById('affiche-upload')?.click()}
                    >
                      {affichePreview ? t('common.changeImage', 'Changer l\'image') : t('common.chooseFile')}
                    </Button>
                  </div>
                  {fieldErrors.affiche && <p id="affiche-error" role="alert" className="text-sm text-destructive mt-2">{fieldErrors.affiche}</p>}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="image-partage-upload">
                    {t('events.create.imagePartage', 'Image pour les réseaux sociaux')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span>
                  </Label>
                  <p id="image-partage-aide" className="text-sm text-muted-foreground">
                    {t('events.create.imagePartageAide', 'Carrée, 1200 × 1200 conseillé. Elle s’affiche quand le lien est partagé sur Facebook, WhatsApp ou Messenger. Sans elle, l’affiche est utilisée.')}
                  </p>
                  <div className="flex items-center gap-4 flex-wrap">
                    {imagePartagePreview && (
                      <div className="relative">
                        <img
                          src={imagePartagePreview}
                          alt={t('events.create.apercuImagePartage', 'Aperçu de l’image pour les réseaux sociaux')}
                          className="h-32 w-32 rounded-lg object-cover border"
                        />
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="absolute top-1 end-1"
                          aria-label={t('events.create.retirerImagePartage', 'Retirer l’image pour les réseaux sociaux')}
                          onClick={() => {
                            setImagePartage(null);
                            setImagePartagePreview(null);
                            setImagePartageRetiree(true);
                            setIsDirty(true);
                          }}
                        >
                          ×
                        </Button>
                      </div>
                    )}
                    <input
                      type="file"
                      id="image-partage-upload"
                      accept="image/*"
                      className="hidden"
                      aria-describedby="image-partage-aide"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        if (!file.type.startsWith('image/')) {
                          toast({ title: t('common.error', 'Erreur'), description: t('validation.invalidFileType', 'Le fichier doit être une image'), variant: 'destructive' });
                          return;
                        }
                        if (file.size > 20 * 1024 * 1024) {
                          toast({ title: t('common.error', 'Erreur'), description: t('validation.imageTropLourde', 'Image trop lourde (20 Mo au plus)'), variant: 'destructive' });
                          return;
                        }
                        setImagePartage(file);
                        setImagePartagePreview(URL.createObjectURL(file));
                        setImagePartageRetiree(false);
                        setIsDirty(true);
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => document.getElementById('image-partage-upload')?.click()}
                    >
                      {imagePartagePreview ? t('common.changeImage', 'Changer l’image') : t('common.chooseFile')}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label>{t('events.create.postEventMedia')} <span className="text-muted-foreground font-normal">({t('common.optional')})</span></Label>
                  <div className="border-2 border-dashed border-border rounded-lg p-6 text-center">
                    <Upload className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm text-muted-foreground">
                      {t('events.create.postEventMediaDesc')}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('events.create.addAfterEvent')}
                    </p>
                    <Button variant="outline" size="sm" className="mt-2" disabled title={t('events.create.availableAfterCreation', 'Disponible après la création de l\'événement')}>
                      {t('common.chooseFiles')}
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Documents PDF (programme complet, présentation…) : en modification, envoi immédiat ;
                à la création, envoyés après l'enregistrement de l'événement */}
            {isEditMode && editId ? (
              <DocumentsEvenementGestion evenementId={editId} />
            ) : (
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">
                    {t('event.documents.gestionTitre', 'Documents PDF de l’événement')} <span className="text-sm text-muted-foreground font-normal">({t('common.optional')})</span>
                  </CardTitle>
                  <p className="text-sm text-muted-foreground">
                    {t('event.documents.gestionAide', 'Programme complet, présentation… Ils s’affichent sur la page de l’événement, à télécharger.')}
                  </p>
                </CardHeader>
                <CardContent>
                  <DocumentsEvenementChoix documents={documentsChoisis} onChange={(d) => { setDocumentsChoisis(d); setIsDirty(true); }} />
                </CardContent>
              </Card>
            )}

            {/* Message si organisation requise mais manquante */}
            {!isVirtual && !hasOrganisation && !loadingOrganisations && (
              <Alert variant="destructive" role="alert">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  {t('events.create.organisationRequiredMessage', 'Vous devez d\'abord créer une organisation pour publier un événement en présentiel.')}
                </AlertDescription>
              </Alert>
            )}

            {erreurEnvoi && (
              <Alert ref={refErreurEnvoi} variant="destructive" role="alert">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{erreurEnvoi}</AlertDescription>
              </Alert>
            )}

            {/* Téléphone : boutons l'un sous l'autre, « Publier » en premier */}
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end sm:gap-4">
              {!(isEditMode && statutActuel && statutActuel !== 'brouillon') && (
              <Button
                type="button"
                variant="outline"
                onClick={() => submitEvent('brouillon')}
                disabled={isSubmitting}
              >
                <Save className={`h-4 w-4 ${rtlClasses.marginEnd(2)}`} />
                {isSubmitting ? t('common.saving', 'Saving...') : t('events.create.saveAsDraft')}
              </Button>
              )}
              <span
                title={!isVirtual && !hasOrganisation ? t('events.create.organisationRequiredMessage') : undefined}
              >
                <Button
                  type="submit"
                  size="lg"
                  className="w-full"
                  disabled={isSubmitting || (!isVirtual && !hasOrganisation)}
                >
                  {isSubmitting
                    ? <Loader2 className={`h-4 w-4 animate-spin ${rtlClasses.marginEnd(2)}`} />
                    : <Calendar className={`h-4 w-4 ${rtlClasses.marginEnd(2)}`} />
                  }
                  {isSubmitting
                    ? t('common.publishing', 'Publication...')
                    : (isEditMode && statutActuel && statutActuel !== 'brouillon'
                      ? t('events.create.saveChanges', 'Enregistrer les modifications')
                      : t('events.create.publishEvent'))}
                </Button>
              </span>
            </div>
          </form>
        </div>
      </main>

      {/* Dialog de création d'organisation */}
      <Dialog open={showOrgDialog} onOpenChange={setShowOrgDialog}>
        <DialogContent className="sm:max-w-lg max-h-[90dvh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              {t('organisations.create.title', 'Créer une organisation')}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2 overflow-y-auto flex-1 pe-1">
            <div className="space-y-2">
              <RequiredLabel required>{t('organisations.create.name', 'Nom de l\'organisation')}</RequiredLabel>
              <MultiLangInput
                name="org-nom"
                label={t('organisations.create.name', 'Nom')}
                value={orgForm.nom}
                onChange={(value) => {
                  setOrgForm(prev => ({ ...prev, nom: value as typeof prev.nom }));
                  setOrgFormErrors(prev => { const next = { ...prev }; delete next.nom; return next; });
                }}
                required
                requiredLanguages={[]}
                placeholder={t('organisations.create.namePlaceholder', 'Ex: Association culturelle...')}
                error={orgFormErrors.nom}
              />
            </div>

            <div className="space-y-2">
              <RequiredLabel required>{t('organisations.create.type', 'Type d\'organisation')}</RequiredLabel>
              <Select
                value={orgForm.id_type_organisation}
                onValueChange={(value) => {
                  setOrgForm(prev => ({ ...prev, id_type_organisation: value }));
                  setOrgFormErrors(prev => { const next = { ...prev }; delete next.id_type_organisation; return next; });
                }}
              >
                <SelectTrigger
                  className={orgFormErrors.id_type_organisation ? 'border-destructive' : ''}
                  aria-invalid={!!orgFormErrors.id_type_organisation}
                >
                  <SelectValue placeholder={t('organisations.create.typePlaceholder', 'Choisir un type')} />
                </SelectTrigger>
                <SelectContent>
                  {orgTypes.map((type) => (
                    <SelectItem key={type.id_type_organisation} value={type.id_type_organisation.toString()}>
                      {getLocalizedText(type.nom, i18n.language)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {orgFormErrors.id_type_organisation && (
                <p className="text-sm text-destructive">{orgFormErrors.id_type_organisation}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label>{t('common.description', 'Description')} <span className="text-muted-foreground font-normal">({t('common.optional', 'Optionnel')})</span></Label>
              <MultiLangInput
                name="org-description"
                label={t('common.description', 'Description')}
                value={orgForm.description}
                onChange={(value) => setOrgForm(prev => ({ ...prev, description: value as typeof prev.description }))}
                type="textarea"
                rows={2}
                requiredLanguages={[]}
                placeholder={t('organisations.create.descriptionPlaceholder', 'Décrivez votre organisation...')}
              />
            </div>

            <div className="space-y-2">
              <Label>{t('organisations.create.website', 'Site web')} <span className="text-muted-foreground font-normal">({t('common.optional', 'Optionnel')})</span></Label>
              <Input
                type="url"
                value={orgForm.site_web}
                onChange={(e) => setOrgForm(prev => ({ ...prev, site_web: e.target.value }))}
                placeholder="https://www.example.com"
              />
            </div>
          </div>

          <DialogFooter className="border-t pt-4">
            <Button type="button" variant="outline" onClick={() => setShowOrgDialog(false)} disabled={creatingOrg}>
              {t('common.cancel', 'Annuler')}
            </Button>
            <Button type="button" onClick={handleCreateOrg} disabled={creatingOrg}>
              {creatingOrg && <Loader2 className="h-4 w-4 me-2 animate-spin" />}
              {t('common.create', 'Créer')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default AjouterEvenement;