import { lienPropositionLieu } from '@/hooks/usePeutEnrichirLieu';
import LireAVoixHaute, { textesParLangue } from '@/components/shared/LireAVoixHaute';
import React, { useEffect, useRef, useState } from 'react';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useShare } from '@/hooks/useShare';
import { texteAvecLieu } from '@/utils/textePartage';
import SignalerContenu from '@/components/shared/SignalerContenu';
import AffichetteQR from '@/components/patrimoine/AffichetteQR';
import CompteurScansQr, { useSignalerScanQr } from '@/components/patrimoine/ScansQr';
import { getDateLocale } from '@/hooks/useFormatDate';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import {
  MapPin, Clock, Star, QrCode, ArrowLeft, Landmark, Building2,
  Camera, Calendar, Route, ChevronRight, Download, Share2, Pencil,
  CheckCircle2, Info, History, Image as ImageIcon, Play,
  Compass, TreePine, Utensils, Headphones, DoorOpen, ChevronLeft, Footprints,
  Leaf, Drama, Amphora, UserRound
} from 'lucide-react';
import { patrimoineService } from '@/services/patrimoine.service';
import { httpClient } from '@/services/httpClient';
import { useToast } from '@/hooks/use-toast';
import { getAssetUrl } from '@/helpers/assetUrl';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
// VisitePlanner chargé en lazy (inclut leaflet ~40KB, rendu conditionnel)
const VisitePlanner = React.lazy(() => import('@/components/patrimoine/VisitePlanner'));
import ServicesProximite from '@/components/shared/ServicesProximite';
import SectionEnrichissable from '@/components/patrimoine/SectionEnrichissable';
// Historique (administration et modération seulement) : chargé à part, pas pour chaque visiteur
const HistoriqueLieuDialog = React.lazy(() => import('@/components/patrimoine/HistoriqueLieuDialog'));
import SectionPersonnalites from '@/components/patrimoine/SectionPersonnalites';
import { patrimoineArticlesService, getPagesPatrimoine, type PatrimoineBlock, type PagePatrimoine } from '@/services/patrimoineArticles.service';
import SectionElements, { type PatrimoineElement } from '@/components/patrimoine/SectionElements';
import PointsVisite, { type PointVisite } from '@/components/patrimoine/PointsVisite';
import GuideAudio, { type MediaAudio } from '@/components/patrimoine/GuideAudio';
import { usePermissions } from '@/hooks/usePermissions';
import { jourProgramme, heureProgramme } from '@/utils/programmeHoraire';
import SEOHead, { buildPatrimoineJsonLd, buildBreadcrumbJsonLd } from '@/components/SEOHead';
import { ficheLieuRemplie } from '@/utils/ficheLieuRemplie';
import { descriptionAutoLieu } from '@/utils/descriptionLieu';
import { evenementPath, idFromSlug, lieuPath } from '@/utils/slug';
import { getLocalizedText } from '@/utils/getLocalizedText';
import type { TranslatableValue } from '@/types/common/multilingual.types';
import type { TypePatrimoine } from '@/utils/typesPatrimoine';
import { useChangementLangue } from '@/hooks/useChangementLangue';
import { mentionCredit } from '@/utils/creditPhoto';
import { OeuvresLieesLieu, DeLaRegion } from '@/components/patrimoine/OeuvresEtRegion';
import { PatrimoineVivantIci } from '@/components/patrimoineVivant/PatrimoineVivantIci';
import { BadgesProtection, type ProtectionDuLieu } from '@/components/patrimoine/ProtectionLieu';
import { saisieEnAttente } from '@/hooks/useSaisieConservee';
import ContenuIntrouvable from '@/components/shared/ContenuIntrouvable';
import { useUtilisateurOptionnel } from '@/providers/PermissionsProvider';
import CiterCettePage from '@/components/shared/CiterCettePage';
import TexteLocalise from '@/components/shared/TexteLocalise';

// Formulaires de chaque volet repliable (mêmes clés que les sections) : un texte conservé après une
// session expirée ouvre son volet au retour ; fermé, la section n'est pas affichée (audit V11 FRM-23)
const saisiesElements = (idLieu: number, kind: 'monument' | 'vestige') => [`lieu:${idLieu}:${kind}:ajout`, `lieu:${idLieu}:${kind}:modif`];
const SAISIES_PAR_VOLET: Record<string, (idLieu: number) => string[]> = {
  a_visiter: (idLieu) => [...saisiesElements(idLieu, 'monument'), ...saisiesElements(idLieu, 'vestige')],
  monuments: (idLieu) => saisiesElements(idLieu, 'monument'),
  vestiges: (idLieu) => saisiesElements(idLieu, 'vestige'),
  histoire: (idLieu) => ['histoire', 'referencesHistoriques'].flatMap((s) => [`lieu:${idLieu}:${s}`, `lieu:${idLieu}:blocs:${s}`]),
};

// ⚡ Configuration des onglets selon le type de patrimoine (l'histoire et ses références : tous les types)
const TABS_CONFIG: Record<TypePatrimoine, string[]> = {
  ville_village: ['a_visiter', 'histoire', 'services', 'parcours', 'programmes'],
  monument: ['programmes', 'services', 'galerie', 'histoire'],
  musee: ['programmes', 'collections', 'services', 'galerie', 'histoire'],
  site_archeologique: ['vestiges', 'programmes', 'services', 'histoire'],
  site_naturel: ['parcours', 'services', 'faune_flore', 'galerie', 'histoire'],
  edifice_religieux: ['programmes', 'services', 'histoire', 'galerie'],
  palais_forteresse: ['monuments', 'programmes', 'services', 'histoire'],
  autre: ['monuments', 'vestiges', 'histoire', 'services', 'programmes', 'parcours']
};

interface SitePatrimoineDetail extends ProtectionDuLieu {
  id_lieu: number;
  nom: string | TranslatableValue;
  adresse: string | TranslatableValue;
  latitude: number;
  longitude: number;
  typeLieu: string;
  typePatrimoine?: TypePatrimoine; // New field
  id_createur?: number | null;
  // Points de visite : site parent, chemin jusqu'au site principal, points du même site
  id_lieu_parent?: number | null;
  repere?: string | TranslatableValue | null;
  SousLieux?: PointVisite[];
  Ancetres?: Array<{ id_lieu: number; nom: string | TranslatableValue; id_createur?: number | null }>;
  Voisins?: Array<{ id_lieu: number; nom: string | TranslatableValue; ordre_visite?: number | null }>;
  Commune?: { id_commune: number; nom: string; Daira?: { id_daira: number; nom: string; Wilaya?: { id_wilaya: number; nom: string } } };
  DetailLieu?: {
    id_detailLieu: number;
    description?: string | TranslatableValue;
    horaires?: string | TranslatableValue;
    histoire?: string | TranslatableValue;
    referencesHistoriques?: string | TranslatableValue;
    gastronomie?: string | TranslatableValue;
    traditions?: string | TranslatableValue;
    artisanat_local?: string | TranslatableValue;
    personnalites?: string | TranslatableValue;
    architecture?: string | TranslatableValue;
    infos_pratiques?: string | TranslatableValue;
    noteMoyenne?: number;
    nb_contributions?: number;
  };
  medias?: Array<{ id: number; url: string; type: string; langue?: string | null; titre?: string | TranslatableValue; legende?: string | TranslatableValue; description?: string | TranslatableValue; credit?: string | null; licence?: string | null }>;
  services?: Array<{ id: number; nom: string | TranslatableValue; description?: string | TranslatableValue; disponible: boolean }>;
  monuments?: Array<{ id: number; nom: string | TranslatableValue; description?: string | TranslatableValue; type: string }>;
  vestiges?: Array<{ id: number; nom: string | TranslatableValue; description?: string | TranslatableValue; type: string }>;
  programmes?: Array<{
    id_programme: number;
    titre: string | TranslatableValue;
    description?: string | TranslatableValue;
    /** Jour de l'activité (« 2026-10-29 ») et heures seules (« 13:00:00 ») */
    date_programme?: string | null;
    heure_debut?: string | null;
    heure_fin?: string | null;
    Evenement?: {
      id_evenement: number;
      nom_evenement: string | TranslatableValue;
      date_debut: string;
      date_fin?: string;
      statut: string;
    };
  }>;
  parcours?: Array<{
    id_parcours: number;
    nom_parcours: string | TranslatableValue;
    description?: string | TranslatableValue;
    duree_estimee?: number;
    difficulte?: string;
    theme?: string;
    distance_km?: number;
  }>;
  qrcodes?: Array<{ id_qr_code: number; code_unique: string; url_destination: string; qr_image_url?: string }>;
  qrCodeGenerated?: string;
  wilaya?: { id_wilaya: number; nom: string; wilaya_name_ascii?: string };
  commune?: { id_commune: number; nom: string; commune_name_ascii?: string };
  daira?: { id_daira: number; nom: string; daira_name_ascii?: string };
  stats?: {
    totalMedias: number;
    totalServices: number;
    totalMonuments: number;
    totalVestiges: number;
    totalProgrammes: number;
    totalParcours: number;
    noteMoyenne: number | null;
  };
}

// Skeleton pour le chargement
const DetailSkeleton = () => (
  <div className="space-y-6">
    <Skeleton className="h-[400px] w-full rounded-lg" />
    <div className="grid md:grid-cols-3 gap-6">
      <div className="md:col-span-2 space-y-4">
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-32 w-full" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    </div>
  </div>
);

const PatrimoineDetail = () => {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const fromPath = typeof (location.state as any)?.from === 'string' ? (location.state as any).from : null;
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const navigate = useNavigate();
  const lang = i18n.language || 'fr';
  const { isAuthenticated, isAdmin, isValidatedProfessional, hasRole, isOwner } = usePermissions();

  const [site, setSite] = useState<SitePatrimoineDetail | null>(null);
  // Fiche ouverte depuis le QR imprimé : un scan compté (sans IP), avant le passage à l'adresse lisible
  useSignalerScanQr(site?.id_lieu);
  // Adresse lisible et partageable : /patrimoine/12 -> /patrimoine/12-casbah-d-alger
  const naviguerVersCanonique = useNavigate();
  useEffect(() => {
    if (!site?.id_lieu) return;
    const canonique = lieuPath(site.id_lieu, site.nom);
    if (`/patrimoine/${id}` !== canonique) naviguerVersCanonique(canonique + window.location.search + window.location.hash, { replace: true });
  }, [site, id, naviguerVersCanonique]);
  const [loading, setLoading] = useState(true);
  // Erreur reçue telle quelle : « introuvable » (404) et « pas pu répondre » ne disent pas la même chose
  const [error, setError] = useState<unknown>(null);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [showVisitePlanner, setShowVisitePlanner] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Volets repliables : ceux ouverts à l'affichage (avec contenu), puis ceux que la personne ouvre ou ferme
  const accordeonInitial = useRef<string[] | null>(null);
  const [voletsOuverts, setVoletsOuverts] = useState<string[] | null>(null);
  // Volets dont un formulaire a un texte conservé (session expirée) : ouverts pour qu'il réapparaisse
  const user = useUtilisateurOptionnel();
  const [voletsBrouillon, setVoletsBrouillon] = useState<string[]>([]);
  useEffect(() => {
    if (!site?.id_lieu) return;
    const idLieu = site.id_lieu;
    const avec = Object.keys(SAISIES_PAR_VOLET).filter((v) => SAISIES_PAR_VOLET[v](idLieu).some((c) => saisieEnAttente(c, user?.id_user)));
    setVoletsBrouillon(avec);
    if (avec.length) setVoletsOuverts((prev) => (prev ? Array.from(new Set([...prev, ...avec])) : prev));
  }, [site?.id_lieu, user?.id_user]);

  // Partager le site
  const share = useShare();

  // Charger les détails du site (de nouveau quand la langue change : noms et textes sont
  // traduits par le serveur ; avant, la fiche restait dans l'ancienne langue)
  // Fiche déjà vue (retour en arrière, autre langue revenue) : affichée tout de suite depuis la mémoire,
  // puis rechargée en arrière-plan ; une modification récente apparaît donc quand même
  const queryClient = useQueryClient();
  const loadSiteDetail = React.useCallback(async () => {
    if (!id) return;
    const cle = ['patrimoine', 'fiche', idFromSlug(id) ?? 0, i18n.language || 'fr'];
    const enMemoire = queryClient.getQueryData<SitePatrimoineDetail>(cle);
    // Les volets se replacent comme à l'affichage de la fiche (le chargement les remplace par l'attente)
    accordeonInitial.current = null;
    setVoletsOuverts(null);
    setError(null);
    if (enMemoire) {
      setSite(enMemoire);
      setLoading(false);
    } else {
      setLoading(true);
    }
    try {
      const response = await patrimoineService.getSiteDetail(idFromSlug(id) ?? 0);
      if (response.success && response.data) {
        const frais = response.data as unknown as SitePatrimoineDetail;
        queryClient.setQueryData(cle, frais);
        setSite(frais);
      } else {
        queryClient.removeQueries({ queryKey: cle });
        setError(response);
      }
    } catch (err) {
      // Avant : toute erreur, même un lieu retiré (404), devenait « Erreur de connexion au serveur »
      console.error('Erreur chargement site:', err);
      // Fiche déjà affichée depuis la mémoire : on la garde plutôt que de montrer une erreur réseau
      if (!enMemoire) setError(err);
    } finally {
      setLoading(false);
    }
  }, [id, i18n.language, queryClient]);

  useEffect(() => {
    window.scrollTo(0, 0);
    loadSiteDetail();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement au changement de site
  }, [id]);
  useChangementLangue(loadSiteDetail);

  // Articles des sections (« Écrire un article ») : une seule requête pour toute la page
  const [blocsArticles, setBlocsArticles] = useState<PatrimoineBlock[]>([]);
  const chargerArticles = React.useCallback(async (idLieu: number) => {
    const res = await patrimoineArticlesService.getBlocks(idLieu);
    setBlocsArticles(res.success && Array.isArray(res.data) ? res.data : []);
  }, []);
  useEffect(() => {
    if (site?.id_lieu) chargerArticles(site.id_lieu);
  }, [site?.id_lieu, chargerArticles]);
  // Pages détaillées (articles de l'éditeur avancé reliés aux sections) ; rechargées à la
  // connexion : l'auteur voit aussi ses articles en attente de validation
  const [pagesDetaillees, setPagesDetaillees] = useState<PagePatrimoine[]>([]);
  const chargerPages = React.useCallback(async (idLieu: number) => {
    setPagesDetaillees(await getPagesPatrimoine(idLieu));
  }, []);
  useEffect(() => {
    if (site?.id_lieu) chargerPages(site.id_lieu);
  }, [site?.id_lieu, isAuthenticated, chargerPages]);

  // Charger le QR code depuis l'API backend
  useEffect(() => {
    if (!site?.id_lieu) return;
    let mounted = true;
    // httpClient : adresse de l'API configurée (le fetch relatif l'ignorait)
    httpClient.get<{ qr_data_url?: string }>(`/patrimoine/${site.id_lieu}/qrcode`)
      .then(d => { if (mounted && d.success && d.data?.qr_data_url) setQrDataUrl(d.data.qr_data_url); })
      .catch(() => {});
    return () => { mounted = false; };
  }, [site?.id_lieu]);

  // Télécharger le QR Code : image déjà chargée (aucun aller-retour) ; échec signalé honnêtement
  const downloadQRCode = async () => {
    if (!site) return;
    if (!qrDataUrl) {
      toast({ title: t('common.error', 'Erreur'), description: t('qrcode.downloadError', 'Impossible de télécharger le QR Code'), variant: 'destructive' });
      return;
    }
    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = `taladz-patrimoine-${site.id_lieu}-qrcode.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast({ title: t('qrcode.success', 'QR Code téléchargé'), description: t('qrcode.checkDownloads', 'Vérifiez vos téléchargements') });
  };

  // Image principale (null sans photo : bandeau compact plutôt qu'une image de remplacement)
  const mediaPrincipal = site?.medias?.find(m => m.type === 'image' && m.url) || null;
  const mainImage = mediaPrincipal?.url || null;
  const getMainImage = (): string => mainImage || '/images/placeholder-patrimoine.svg';

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="container py-8">
          <DetailSkeleton />
        </main>
        <Footer />
      </div>
    );
  }

  if (error || !site) {
    return (
      <ContenuIntrouvable
        erreur={error}
        titre={t('patrimoine.notFound', 'Site non trouvé')}
        message={t('introuvable.lieu', 'Ce lieu n’existe pas ou n’est plus publié.')}
        lienListe={{ to: '/patrimoine', libelle: t('patrimoine.backToList', 'Retour à la liste') }}
        onReessayer={loadSiteDetail}
      />
    );
  }

  // Photos et vidéos d'un côté (galerie), enregistrements audio de l'autre (guide audio)
  const visuels = (site.medias || []).filter(m => m.type === 'image' || m.type === 'video');
  const audios = (site.medias || []).filter(m => m.type === 'audio') as MediaAudio[];

  // Points de visite
  const points = site.SousLieux || [];
  const ancetres = site.Ancetres || [];
  const siteParent = ancetres[ancetres.length - 1];
  const voisins = site.Voisins || [];
  const indexVoisin = voisins.findIndex(v => v.id_lieu === site.id_lieu);
  const pointPrecedent = indexVoisin > 0 ? voisins[indexVoisin - 1] : null;
  const pointSuivant = indexVoisin >= 0 && indexVoisin < voisins.length - 1 ? voisins[indexVoisin + 1] : null;
  const repere = getLocalizedText(site.repere, lang);
  const nomGeo = (o?: { nom?: string; commune_name_ascii?: string; daira_name_ascii?: string; wilaya_name_ascii?: string }) =>
    (lang === 'ar' && o?.nom) || o?.commune_name_ascii || o?.daira_name_ascii || o?.wilaya_name_ascii || o?.nom || '';
  const lieuLisible = [...new Set([nomGeo(site.commune), nomGeo(site.daira), nomGeo(site.wilaya)].filter(Boolean))].join(', ')
    || getLocalizedText(site.adresse, lang);
  // Partager le site : nom et localisation, prêts pour WhatsApp (audit V11 OUT-3)
  const handleShareSite = () => {
    const nom = getLocalizedText(site?.nom, lang) || '';
    share({ title: nom, text: texteAvecLieu(nom, lieuLisible) });
  };
  const itineraireUrl = `https://www.google.com/maps/dir/?api=1&destination=${Number(site.latitude)},${Number(site.longitude)}`;

  // Contenu du QR code, partagé par la carte (ordinateur) et le dialogue (téléphone)
  const contenuQr = (
    <CardContent className="text-center space-y-4">
      {qrDataUrl ? (
        <img
          src={qrDataUrl}
          alt={t('patrimoine.qrCode', 'QR Code')}
          className="w-40 h-40 mx-auto border rounded-lg bg-white p-2"
        />
      ) : (
        <div className="w-40 h-40 mx-auto border rounded-lg bg-muted flex items-center justify-center">
          <QrCode className="h-16 w-16 text-muted-foreground animate-pulse" />
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {t('patrimoine.scanQR', 'Scannez pour accéder aux informations')}
      </p>
      <div className="flex gap-2">
        <Button variant="outline" size="sm" className="flex-1" onClick={downloadQRCode}>
          <Download className="h-4 w-4 me-2" />
          {t('common.download', 'Télécharger')}
        </Button>
        <Button variant="outline" size="sm" className="flex-1" onClick={handleShareSite}>
          <Share2 className="h-4 w-4 me-2" />
          {t('common.share', 'Partager')}
        </Button>
      </div>
      {/* Affichette à poser sur place : nom en 4 écritures, QR, « écoutez l'histoire » (audit V11 OUT-12) */}
      <AffichetteQR idLieu={site.id_lieu} nom={getLocalizedText(site.nom, lang) || ''} qrDataUrl={qrDataUrl} lieu={lieuLisible} avecAudio={audios.length > 0} />
    </CardContent>
  );

  // Sections « Culture & Patrimoine vivant » : masquées pour un visiteur quand elles sont toutes vides
  const blocsDe = (section: string) => blocsArticles.filter(b => b.section_patrimoine === section);
  const pagesDe = (section: string) => pagesDetaillees.filter(pg => pg.section_patrimoine === section);
  const cultureRemplie = (['architecture', 'traditions', 'gastronomie', 'artisanat_local', 'personnalites', 'infos_pratiques'] as const)
    .some(k => getLocalizedText(site.DetailLieu?.[k], lang).trim() !== '' || blocsDe(k).length > 0 || pagesDe(k).length > 0);
  const canAddContent = isAdmin || isValidatedProfessional();
  // Même règle que usePeutEnrichirLieu, sans nouveau hook (on est après un retour anticipé)
  const peutEnrichir = canAddContent || hasRole('Moderateur') || hasRole('Modérateur');
  // « Écrire un article » : même règle que le serveur (modération et professionnels validés)
  const peutEcrireArticle = canAddContent || hasRole('Moderateur');
  const canReorderPoints = isAdmin || hasRole('Moderateur') || (!!site.id_createur && isOwner(site.id_createur));
  // Modifier la fiche, les photos et les audios : même règle que le serveur (créateur du site,
  // ou du site d'un point de visite, et modération)
  const parentDirect = site.Ancetres?.length ? site.Ancetres[site.Ancetres.length - 1] : null;
  const canEditSite = canReorderPoints || (!!parentDirect?.id_createur && isOwner(parentDirect.id_createur));

  // Libellé accessible d'un média (titre/légende sinon « Site – photo N »)
  const siteDisplayName = getLocalizedText(site.nom, lang);
  const getMediaLabel = (media: NonNullable<SitePatrimoineDetail['medias']>[number], idx: number): string =>
    getLocalizedText(media.titre, lang) || getLocalizedText(media.legende, lang)
    || `${siteDisplayName} – ${t('common.photo', 'photo')} ${idx + 1}`;
  const getVideoLabel = (media: NonNullable<SitePatrimoineDetail['medias']>[number], idx: number): string =>
    t('patrimoine.playVideo', 'Lire la vidéo : {{title}}', { title: getMediaLabel(media, idx) });
  const selectedMediaIndex = selectedImage ? visuels.findIndex(m => m.url === selectedImage) : -1;
  const selectedImageAlt = selectedMediaIndex >= 0
    ? getMediaLabel(visuels[selectedMediaIndex], selectedMediaIndex)
    : siteDisplayName;

  // Description pour les moteurs : le texte de la fiche, sinon une phrase propre au lieu (type, commune, wilaya,
  // points de visite). Avant : la même phrase pour ~1 000 fiches importées sans texte (2026-11-19)
  const parentSeo = ancetres.length ? getLocalizedText(ancetres[ancetres.length - 1].nom, lang) : null;
  const descriptionSeo = (getLocalizedText(site?.DetailLieu?.description, lang) || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().substring(0, 160)
    || descriptionAutoLieu(t, {
      type: site?.typePatrimoine, commune: nomGeo(site.commune), wilaya: nomGeo(site.wilaya),
      nbPoints: points.length, parent: parentSeo,
    });
  const seoKeywords = [
    getLocalizedText(site?.nom, lang), site?.typePatrimoine,
    site?.Commune?.Daira?.Wilaya?.nom, 'patrimoine algérien', 'site historique', 'Algérie',
    'tourisme culturel', 'histoire algérienne'
  ].filter(Boolean) as string[];

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={getLocalizedText(site?.nom, lang)}
        description={descriptionSeo}
        // Fiche sans texte ni photo : cachée à Google tant qu'elle est vide
        noindex={!ficheLieuRemplie(site as unknown as Parameters<typeof ficheLieuRemplie>[0], blocsArticles.length)}
        image={getMainImage()}
        type="place"
        keywords={seoKeywords}
        jsonLd={[
          buildPatrimoineJsonLd(site, { description: descriptionSeo }),
          buildBreadcrumbJsonLd([
            { name: 'Accueil', url: '/' },
            { name: 'Patrimoine', url: '/patrimoine' },
            ...ancetres.map(a => ({ name: getLocalizedText(a.nom, lang), url: `/patrimoine/${a.id_lieu}` })),
            { name: getLocalizedText(site?.nom, lang) || '', url: `/patrimoine/${site?.id_lieu}` },
          ]),
        ]}
      />
      <Header />

      <main className="container py-8">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 mb-6">
          <Button variant="ghost" size="sm" onClick={() => fromPath ? navigate(fromPath) : navigate('/patrimoine')} className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="h-4 w-4 me-1 rtl:-scale-x-100" />
            {t('common.back', 'Retour')}
          </Button>
          {canEditSite && (
            <Button variant="outline" size="sm" className="order-last ms-auto shrink-0" onClick={() => navigate(`/modifier-patrimoine/${site.id_lieu}`)}>
              <Pencil className="h-4 w-4 me-1" />
              {t('patrimoine.edit.button', 'Modifier')}
            </Button>
          )}
          {/* Historique des textes et retour en arrière : administration */}
          {(isAdmin || hasRole('Moderateur')) && (
            <React.Suspense fallback={null}>
            <HistoriqueLieuDialog
              lieuId={site.id_lieu}
              onRestaure={async () => {
                const res = await patrimoineService.getSiteDetail(site.id_lieu);
                if (res.success && res.data) {
                  queryClient.setQueryData(['patrimoine', 'fiche', site.id_lieu, i18n.language || 'fr'], res.data);
                  setSite(res.data as unknown as SitePatrimoineDetail);
                }
              }}
            />
            </React.Suspense>
          )}
          {/* Chemin d'un point de visite : Timgad › Musée de Timgad › Salle 3 */}
          <nav aria-label={t('patrimoine.points.breadcrumb', 'Emplacement dans le site')} className="flex flex-wrap items-center gap-2 min-w-0">
            {ancetres.map(a => (
              <React.Fragment key={a.id_lieu}>
                <ChevronRight className="h-4 w-4 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
                <Link to={`/patrimoine/${a.id_lieu}`} className="text-sm text-muted-foreground hover:text-foreground hover:underline">
                  {getLocalizedText(a.nom, lang)}
                </Link>
              </React.Fragment>
            ))}
            <ChevronRight className="h-4 w-4 text-muted-foreground rtl:-scale-x-100" aria-hidden="true" />
            <span className="text-sm text-foreground" aria-current="page">{getLocalizedText(site.nom, lang)}</span>
          </nav>
        </div>

        {/* Image principale et galerie */}
        <div className={`relative mb-8 rounded-xl overflow-hidden ${mainImage ? '' : 'h-56 md:h-64 bg-gradient-to-br from-stone-700 via-stone-800 to-stone-900'}`}>
          {mainImage ? (
            <>
              {/* Plusieurs largeurs : un téléphone télécharge ~85 Ko au lieu de ~200 Ko */}
              <img fetchPriority="high"
                src={getAssetUrl(mainImage, { width: 1280 })}
                srcSet={[640, 960, 1280].map(w => `${getAssetUrl(mainImage, { width: w })} ${w}w`).join(', ')}
                sizes="(min-width: 1280px) 1200px, 100vw"
                alt={getLocalizedText(site.nom, lang)}
                className="w-full h-[280px] sm:h-[360px] md:h-[420px] object-cover"
              />
              {/* Dégradé assez sombre pour que le titre reste lisible sur toute photo */}
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />
              {mediaPrincipal && mentionCredit(mediaPrincipal, t) && (
                <span className="absolute top-2 start-2 max-w-[70%] truncate rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-white/90" dir="auto">
                  {mentionCredit(mediaPrincipal, t)}
                </span>
              )}
            </>
          ) : (
            <Landmark className="absolute end-6 top-6 h-24 w-24 text-white/10" aria-hidden="true" />
          )}

          {/* Overlay info */}
          <div className="absolute bottom-0 start-0 end-0 p-5 md:p-6 text-white">
            {/* Téléphone : badges sous le titre (en colonne à droite, ils ne laissaient au titre que la moitié de la
                largeur : un nom long débordait en haut et les mots étaient coupés en leur milieu) */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
              <div className="min-w-0">
                {/* text-white explicite : la règle globale des h1 (index.css) impose la couleur du texte */}
                <TexteLocalise as="h1" valeur={site.nom} className={`${getLocalizedText(site.nom, lang).length > 30 ? 'text-2xl sm:text-3xl' : 'text-3xl'} md:text-4xl font-bold font-serif mb-2 text-white drop-shadow-sm break-words hyphens-auto`} />
                <div className="flex items-center gap-2 text-white/90 mb-1">
                  <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{lieuLisible}</span>
                </div>
                {repere && (
                  <div className="flex items-center gap-2 text-white/90 mb-1">
                    <DoorOpen className="h-4 w-4" aria-hidden="true" />
                    <span>{repere}</span>
                  </div>
                )}
              </div>
              <div className="flex flex-row flex-wrap sm:flex-col gap-2 items-start sm:items-end shrink-0">
                <BadgesProtection lieu={site} />
                {site.stats?.noteMoyenne && (
                  <Badge className="bg-yellow-500/90 text-white">
                    <Star className="h-4 w-4 me-1 fill-current" />
                    {site.stats.noteMoyenne.toFixed(1)}
                  </Badge>
                )}
                {/* ⚡ Afficher le type de patrimoine traduit avec icône */}
                <Badge variant="secondary" className="bg-white/90 text-stone-900 hover:bg-white/90">
                  {site.typePatrimoine === 'ville_village' && <Building2 className="h-3 w-3 me-1" aria-hidden="true" />}
                  {site.typePatrimoine === 'site_naturel' && <TreePine className="h-3 w-3 me-1" aria-hidden="true" />}
                  {(site.typePatrimoine === 'monument' || site.typePatrimoine === 'site_archeologique') && <Landmark className="h-3 w-3 me-1" aria-hidden="true" />}
                  {t(`patrimoine.types.${site.typePatrimoine || 'autre'}`, 'Site')}
                </Badge>
              </div>
            </div>
          </div>

          {/* Bouton galerie */}
          {visuels.length > 1 && (
            <Dialog>
              <DialogTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  className="absolute top-4 end-4"
                >
                  <Camera className="h-4 w-4 me-2" />
                  {visuels.length} {t('patrimoine.photos', 'photos')}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-4xl">
                <DialogHeader>
                  <DialogTitle>{t('patrimoine.gallery', 'Galerie')}</DialogTitle>
                </DialogHeader>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4 max-h-[60vh] overflow-y-auto">
                  {visuels.map((media, idx) => (
                    <div
                      key={idx}
                      className="relative aspect-video cursor-pointer overflow-hidden rounded-lg"
                      onClick={() => setSelectedImage(media.url)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedImage(media.url); } }}
                      aria-label={media.type === 'video' ? getVideoLabel(media, idx) : undefined}
                    >
                      {media.type === 'video' ? (
                        <div className="w-full h-full bg-muted flex items-center justify-center">
                          <Play className="h-8 w-8" aria-hidden="true" />
                        </div>
                      ) : (
                        <img loading="lazy" decoding="async"
                          src={getAssetUrl(media.url, { width: 480 })}
                          alt={getMediaLabel(media, idx)}
                          className="w-full h-full object-cover hover:scale-105 transition-transform"
                        />
                      )}
                      {mentionCredit(media, t) && (
                        <span className="absolute bottom-0 inset-x-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white" dir="auto">{mentionCredit(media, t)}</span>
                      )}
                    </div>
                  ))}
                </div>
              </DialogContent>
            </Dialog>
          )}
        </div>

        {/* Actions principales juste sous le titre. Avant : « Planifier votre visite » n'apparaissait qu'après
            environ 6 écrans sur téléphone (audit V11 UX-6). Le bloc du bas reste, en rappel. */}
        <div className="-mt-4 mb-8 flex flex-wrap gap-2">
          <Button onClick={() => setShowVisitePlanner(true)} className="gap-2">
            <Route className="h-4 w-4" aria-hidden="true" />
            {t('patrimoine.planVisit', 'Planifier votre visite')}
          </Button>
          {Number(site.latitude) !== 0 && Number(site.longitude) !== 0 && (
            <Button asChild variant="outline" className="gap-2">
              <a href={itineraireUrl} target="_blank" rel="noopener noreferrer">
                <MapPin className="h-4 w-4" aria-hidden="true" />
                {t('patrimoine.directions', 'Itinéraire')}
              </a>
            </Button>
          )}
          <Button variant="outline" onClick={handleShareSite} className="gap-2">
            <Share2 className="h-4 w-4" aria-hidden="true" />
            {t('common.share', 'Partager')}
          </Button>
        </div>

        {/* Contenu principal */}
        <div className="grid md:grid-cols-3 gap-8">
          {/* Colonne principale */}
          <div className="md:col-span-2 space-y-8 min-w-0">
            {/* Description */}
            <Card>
              <CardHeader>
                <CardTitle as="h2" className="flex items-center gap-2">
                  <Info className="h-5 w-5" />
                  {t('patrimoine.description', 'Description')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-muted-foreground leading-relaxed">
                  {getLocalizedText(site.DetailLieu?.description, lang) ||
                    t('patrimoine.noDescription', 'Aucune description disponible.')}
                </p>
              </CardContent>
            </Card>

            {/* Points de visite du site (Timgad : Arc de Trajan, Marché, Musée…) */}
            {(points.length > 0 || canAddContent) && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <Footprints className="h-5 w-5" />
                    {t('patrimoine.points.title', 'Points à visiter')}
                    {points.length > 0 && <Badge variant="secondary" className="font-normal">{points.length}</Badge>}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <PointsVisite
                    site={site}
                    points={points}
                    lang={lang}
                    canAdd={canAddContent}
                    canReorder={canReorderPoints}
                    onReordered={(nouveaux) => setSite(prev => prev ? { ...prev, SousLieux: nouveaux } : prev)}
                  />
                </CardContent>
              </Card>
            )}

            {/* Guide audio multilingue */}
            {/* Membre (ni équipe ni professionnel) : il propose ses informations à l'équipe. Visiteur : même invitation
                (formulaire de contact ouvert à tous ; 2026-11-19 : des centaines de fiches importées sont à compléter) */}
            {!peutEnrichir && (
              <div className="rounded-lg border border-dashed p-4 text-sm flex flex-wrap items-center justify-between gap-3">
                <span className="text-muted-foreground">{t('patrimoine.proposerInfo.texte', 'Vous connaissez l’histoire de ce lieu, une tradition, une photo ? Envoyez-la à l’équipe Tala DZ.')}</span>
                <Button asChild variant="outline" size="sm">
                  <Link to={lienPropositionLieu(getLocalizedText(site.nom, lang))}>
                    {t('patrimoine.proposerInfo.bouton', 'Proposer une information')}
                  </Link>
                </Button>
              </div>
            )}
            {/* Citer cette page (audit V11 OUT-6) */}
            <CiterCettePage source={{
              cle: `lieu_${site.id_lieu}`,
              titre: [getLocalizedText(site.nom, lang), lieuLisible].filter(Boolean).join(', '),
              url: `${window.location.origin}${window.location.pathname}`
            }} />
            {/* Erreur sur la fiche (date, nom, photo sans droit) : signalée à la modération (audit V11 OUT-2) */}
            {!canEditSite && (
              <div className="flex justify-end">
                <SignalerContenu type="lieu" id={site.id_lieu} idAuteur={site.id_createur} />
              </div>
            )}

            {(audios.length > 0 || canAddContent) && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <Headphones className="h-5 w-5" />
                    {t('patrimoine.audio.title', 'Écouter')}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <GuideAudio
                    lieuId={site.id_lieu}
                    medias={audios}
                    lang={lang}
                    canUpload={canAddContent}
                    onUploaded={(ajoutes) => setSite(prev => prev ? { ...prev, medias: [...(prev.medias || []), ...ajoutes] } : prev)}
                  />
                </CardContent>
              </Card>
            )}

            {/* Point d'un site : retour au site et point précédent / suivant de la visite */}
            {siteParent && (
              <Card className="bg-muted/30">
                <CardContent className="p-4 space-y-3">
                  <p className="text-sm">
                    {t('patrimoine.points.partOf', 'Fait partie de :')}{' '}
                    <Link to={`/patrimoine/${siteParent.id_lieu}`} className="font-medium hover:underline">{getLocalizedText(siteParent.nom, lang)}</Link>
                    {indexVoisin >= 0 && (
                      <span className="text-muted-foreground"> · {t('patrimoine.points.position', 'point {{n}} sur {{total}}', { n: indexVoisin + 1, total: voisins.length })}</span>
                    )}
                  </p>
                  {(pointPrecedent || pointSuivant) && (
                    <div className="flex flex-wrap justify-between gap-2">
                      {pointPrecedent ? (
                        <Button variant="outline" size="sm" asChild>
                          <Link to={`/patrimoine/${pointPrecedent.id_lieu}`}>
                            <ChevronLeft className="h-4 w-4 me-1 rtl:-scale-x-100" />
                            {getLocalizedText(pointPrecedent.nom, lang)}
                          </Link>
                        </Button>
                      ) : <span />}
                      {pointSuivant && (
                        <Button size="sm" asChild>
                          <Link to={`/patrimoine/${pointSuivant.id_lieu}`}>
                            {t('patrimoine.points.next', 'Point suivant :')} {getLocalizedText(pointSuivant.nom, lang)}
                            <ChevronRight className="h-4 w-4 ms-1 rtl:-scale-x-100" />
                          </Link>
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* ─────────────────────────────────────────────────────────── */}
            {/* SECTIONS DÉPLIABLES — adaptées au type de patrimoine      */}
            {/* ─────────────────────────────────────────────────────────── */}
            {(() => {
              const typePatrimoine = (site.typePatrimoine || 'autre') as TypePatrimoine;
              const availableSections = TABS_CONFIG[typePatrimoine] || TABS_CONFIG.autre;

              const counts: Record<string, number> = {
                a_visiter:   (site.monuments?.length || 0) + (site.vestiges?.length || 0),
                monuments:   site.monuments?.length || 0,
                vestiges:    site.vestiges?.length || 0,
                services:    site.services?.length || 0,
                programmes:  site.programmes?.length || 0,
                parcours:    site.parcours?.length || 0,
                galerie:     visuels.length,
                histoire:    getLocalizedText(site.DetailLieu?.histoire, lang) || getLocalizedText(site.DetailLieu?.referencesHistoriques, lang)
                  || blocsDe('histoire').length || blocsDe('referencesHistoriques').length
                  || pagesDe('histoire').length || pagesDe('referencesHistoriques').length ? 1 : 0,
                musees:      0,
                collections: 0,
                faune_flore: 0,
              };

              const SECTION_META: Record<string, { label: string; icon: React.ElementType }> = {
                a_visiter:   { label: t('patrimoine.toVisit', 'À Visiter'),     icon: Compass },
                monuments:   { label: t('patrimoine.monuments', 'Monuments'),   icon: Landmark },
                vestiges:    { label: t('patrimoine.vestiges', 'Vestiges'),     icon: Building2 },
                services:    { label: t('patrimoine.services', 'Services'),     icon: CheckCircle2 },
                programmes:  { label: t('patrimoine.programmes', 'Programmes'), icon: Calendar },
                parcours:    { label: t('patrimoine.parcours', 'Parcours'),     icon: Route },
                galerie:     { label: t('patrimoine.gallery', 'Galerie'),       icon: Camera },
                histoire:    { label: t('patrimoine.history', 'Histoire'),      icon: History },
                musees:      { label: t('patrimoine.museums', 'Musées'),        icon: Building2 },
                collections: { label: t('patrimoine.collections', 'Collections'), icon: ImageIcon },
                faune_flore: { label: t('patrimoine.wildlife', 'Faune & Flore'), icon: Info },
              };

              // Visiteur : seulement les sections qui ont du contenu ; contributeur : toutes, pour les compléter
              const sections = isAuthenticated ? availableSections : availableSections.filter(s => (counts[s] || 0) > 0);
              if (sections.length === 0) return null;
              const defaultOpen = sections.filter(s => (counts[s] || 0) > 0);
              const openValues = defaultOpen.length > 0 ? defaultOpen : [sections[0]];
              // Ouverture fixée au premier affichage (comme l'ancien defaultValue), plus les volets à texte conservé
              if (!accordeonInitial.current) accordeonInitial.current = openValues;
              const ouverts = voletsOuverts ?? Array.from(new Set([...accordeonInitial.current, ...voletsBrouillon]));

              return (
                <Accordion type="multiple" value={ouverts} onValueChange={setVoletsOuverts} className="w-full border rounded-xl overflow-hidden divide-y bg-card">
                  {sections.map((sectionKey) => {
                    const meta = SECTION_META[sectionKey];
                    if (!meta) return null;
                    const count = counts[sectionKey] || 0;
                    const Icon = meta.icon;

                    return (
                      <AccordionItem key={sectionKey} value={sectionKey} className="border-0">
                        <AccordionTrigger className="px-5 py-4 hover:no-underline hover:bg-muted/40 transition-colors">
                          <div className="flex items-center gap-3 flex-1 min-w-0">
                            <span className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 shrink-0">
                              <Icon className="h-4 w-4 text-primary" />
                            </span>
                            <span className="font-medium text-sm">{meta.label}</span>
                            <span className="ms-auto me-2 shrink-0">
                              {count > 0
                                ? <Badge variant="secondary" className="text-xs font-normal">{count}</Badge>
                                : <span className="text-xs text-muted-foreground italic font-normal">{t('patrimoine.sectionEmpty', 'à compléter')}</span>}
                            </span>
                          </div>
                        </AccordionTrigger>

                        <AccordionContent className="px-5 pb-5 pt-2">

                          {/* À Visiter — monuments + vestiges combinés (ville/village) */}
                          {sectionKey === 'a_visiter' && (
                            <div className="space-y-6">
                              <div>
                                <h4 className="text-sm font-semibold flex items-center gap-2 mb-3 text-primary">
                                  <Landmark className="h-4 w-4" />
                                  {t('patrimoine.monuments', 'Monuments')}
                                  {(site.monuments?.length || 0) > 0 && <Badge variant="secondary" className="font-normal">{site.monuments!.length}</Badge>}
                                </h4>
                                <SectionElements
                                  lieuId={site.id_lieu} kind="monument"
                                  items={(site.monuments || []) as PatrimoineElement[]} lang={lang}
                                  onItemAdded={(item) => setSite(prev => prev ? { ...prev, monuments: [...(prev.monuments || []), item as any] } : prev)}
                                  onItemUpdated={(item) => setSite(prev => prev ? { ...prev, monuments: (prev.monuments || []).map(m => m.id === item.id ? item as any : m) } : prev)}
                                  onItemDeleted={(id) => setSite(prev => prev ? { ...prev, monuments: (prev.monuments || []).filter(m => m.id !== id) } : prev)}
                                />
                              </div>
                              <div>
                                <h4 className="text-sm font-semibold flex items-center gap-2 mb-3 text-amber-600">
                                  <Building2 className="h-4 w-4" />
                                  {t('patrimoine.vestiges', 'Vestiges')}
                                  {(site.vestiges?.length || 0) > 0 && <Badge variant="secondary" className="font-normal">{site.vestiges!.length}</Badge>}
                                </h4>
                                <SectionElements
                                  lieuId={site.id_lieu} kind="vestige"
                                  items={(site.vestiges || []) as PatrimoineElement[]} lang={lang}
                                  onItemAdded={(item) => setSite(prev => prev ? { ...prev, vestiges: [...(prev.vestiges || []), item as any] } : prev)}
                                  onItemUpdated={(item) => setSite(prev => prev ? { ...prev, vestiges: (prev.vestiges || []).map(v => v.id === item.id ? item as any : v) } : prev)}
                                  onItemDeleted={(id) => setSite(prev => prev ? { ...prev, vestiges: (prev.vestiges || []).filter(v => v.id !== id) } : prev)}
                                />
                              </div>
                            </div>
                          )}

                          {/* Monuments */}
                          {sectionKey === 'monuments' && (
                            <SectionElements
                              lieuId={site.id_lieu} kind="monument"
                              items={(site.monuments || []) as PatrimoineElement[]} lang={lang}
                              onItemAdded={(item) => setSite(prev => prev ? { ...prev, monuments: [...(prev.monuments || []), item as any] } : prev)}
                              onItemUpdated={(item) => setSite(prev => prev ? { ...prev, monuments: (prev.monuments || []).map(m => m.id === item.id ? item as any : m) } : prev)}
                              onItemDeleted={(id) => setSite(prev => prev ? { ...prev, monuments: (prev.monuments || []).filter(m => m.id !== id) } : prev)}
                            />
                          )}

                          {/* Vestiges */}
                          {sectionKey === 'vestiges' && (
                            <SectionElements
                              lieuId={site.id_lieu} kind="vestige"
                              items={(site.vestiges || []) as PatrimoineElement[]} lang={lang}
                              onItemAdded={(item) => setSite(prev => prev ? { ...prev, vestiges: [...(prev.vestiges || []), item as any] } : prev)}
                              onItemUpdated={(item) => setSite(prev => prev ? { ...prev, vestiges: (prev.vestiges || []).map(v => v.id === item.id ? item as any : v) } : prev)}
                              onItemDeleted={(id) => setSite(prev => prev ? { ...prev, vestiges: (prev.vestiges || []).filter(v => v.id !== id) } : prev)}
                            />
                          )}

                          {/* Services */}
                          {sectionKey === 'services' && (
                            <ServicesProximite
                              lieuId={site.id_lieu}
                              lieuName={getLocalizedText(site.nom, lang)}
                              services={site.services}
                              variant="full"
                              showTitle={false}
                            />
                          )}

                          {/* Programmes */}
                          {sectionKey === 'programmes' && (
                            site.programmes && site.programmes.length > 0 ? (
                              <div className="space-y-4">
                                {site.programmes.map((programme, idx) => (
                                  <Card key={idx}>
                                    <CardHeader className="pb-2">
                                      <div className="flex items-center justify-between">
                                        <CardTitle className="text-base">{getLocalizedText(programme.titre, lang)}</CardTitle>
                                      </div>
                                      {programme.Evenement && (
                                        <p className="text-sm font-medium text-primary">{getLocalizedText(programme.Evenement.nom_evenement, lang)}</p>
                                      )}
                                      <CardDescription className="flex items-center gap-2">
                                        <Calendar className="h-4 w-4" aria-hidden="true" />
                                        {(() => {
                                          // Jour seul « AAAA-MM-JJ » : lu à midi pour ne pas changer de jour selon le fuseau
                                          const jour = jourProgramme(programme);
                                          const debut = heureProgramme(programme.heure_debut);
                                          const fin = heureProgramme(programme.heure_fin);
                                          return [
                                            jour && new Date(`${jour}T12:00:00`).toLocaleDateString(getDateLocale(lang), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
                                            debut && (fin ? `${debut} – ${fin}` : debut)
                                          ].filter(Boolean).join(' · ') || t('programme.noDate', 'Date non définie');
                                        })()}
                                      </CardDescription>
                                    </CardHeader>
                                    <CardContent>
                                      <p className="text-sm text-muted-foreground">{getLocalizedText(programme.description, lang) || t('common.noDescription', 'Aucune description')}</p>
                                      {programme.Evenement && (
                                        <Button variant="link" className="p-0 mt-2" asChild><Link to={evenementPath(programme.Evenement.id_evenement, programme.Evenement.nom_evenement)}>
                                            {t('patrimoine.viewEvent', "Voir l'événement")}
                                            <ChevronRight className="h-4 w-4 ms-1 rtl:-scale-x-100" />
                                          </Link></Button>
                                      )}
                                    </CardContent>
                                  </Card>
                                ))}
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noProgrammes', 'Aucun programme prévu pour le moment')}</p>
                            )
                          )}

                          {/* Parcours */}
                          {sectionKey === 'parcours' && (
                            site.parcours && site.parcours.length > 0 ? (
                              <div className="space-y-4">
                                {site.parcours.map((parcours, idx) => (
                                  <Card key={idx} className="hover:shadow-md transition-shadow">
                                    <CardHeader className="pb-2">
                                      <div className="flex items-center justify-between">
                                        <CardTitle className="text-base">{getLocalizedText(parcours.nom_parcours, lang)}</CardTitle>
                                        {parcours.difficulte && (
                                          <Badge variant={parcours.difficulte === 'facile' ? 'secondary' : parcours.difficulte === 'moyen' ? 'default' : 'destructive'}>
                                            {parcours.difficulte}
                                          </Badge>
                                        )}
                                      </div>
                                    </CardHeader>
                                    <CardContent>
                                      <p className="text-sm text-muted-foreground mb-3">{getLocalizedText(parcours.description, lang) || t('common.noDescription', 'Aucune description')}</p>
                                      <div className="flex flex-wrap gap-3 text-sm text-muted-foreground">
                                        {parcours.duree_estimee && <span className="flex items-center gap-1"><Clock className="h-4 w-4" aria-hidden="true" />{t('musique.minutes', '{{count}} min', { count: parcours.duree_estimee })}</span>}
                                        {parcours.distance_km && <span className="flex items-center gap-1"><Route className="h-4 w-4" />{parcours.distance_km} km</span>}
                                        {parcours.theme && <Badge variant="outline">{parcours.theme}</Badge>}
                                      </div>
                                    </CardContent>
                                  </Card>
                                ))}
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noParcours', 'Aucun parcours associé')}</p>
                            )
                          )}

                          {/* Galerie */}
                          {sectionKey === 'galerie' && (
                            visuels.length > 0 ? (
                              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                                {visuels.map((media, idx) => (
                                  <div key={idx} className="relative aspect-video cursor-pointer overflow-hidden rounded-lg" onClick={() => setSelectedImage(media.url)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedImage(media.url); } }} aria-label={media.type === 'video' ? getVideoLabel(media, idx) : undefined}>
                                    {media.type === 'video'
                                      ? <div className="w-full h-full bg-muted flex items-center justify-center"><Play className="h-8 w-8" aria-hidden="true" /></div>
                                      : <img loading="lazy" decoding="async" src={getAssetUrl(media.url, { width: 640 })} alt={getMediaLabel(media, idx)} className="w-full h-full object-cover hover:scale-105 transition-transform" />}
                                    {mentionCredit(media, t) && (
                                      <span className="absolute bottom-0 inset-x-0 truncate bg-black/55 px-1.5 py-0.5 text-[10px] text-white" dir="auto">{mentionCredit(media, t)}</span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noGallery', 'Aucune photo disponible')}</p>
                            )
                          )}

                          {/* Histoire */}
                          {sectionKey === 'histoire' && (
                            <div className="space-y-4">
                              {/* Écouter l'histoire du lieu (voix de l'appareil), en français, arabe ou anglais */}
                              <LireAVoixHaute textes={textesParLangue(site.DetailLieu?.histoire, site.nom)} langueDePreference={lang.slice(0, 2)}
                                libelle={t('lecture.ecouterHistoire', 'Écouter l’histoire')} />
                              <SectionEnrichissable icon={<History className="h-5 w-5 text-primary" />} title={t('patrimoine.sections.histoire', 'Histoire')} content={site.DetailLieu?.histoire} lang={lang} lieuId={site.id_lieu} fieldName="histoire" blocs={blocsDe('histoire')} pages={pagesDe('histoire')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, histoire: val } } : prev)} />
                              <SectionEnrichissable icon={<span className="text-xl">📚</span>} title={t('patrimoine.sections.references', 'Références historiques')} content={site.DetailLieu?.referencesHistoriques} lang={lang} lieuId={site.id_lieu} fieldName="referencesHistoriques" blocs={blocsDe('referencesHistoriques')} pages={pagesDe('referencesHistoriques')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, referencesHistoriques: val } } : prev)} />
                            </div>
                          )}

                          {sectionKey === 'musees' && <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noMuseums', 'Aucun musée répertorié')}</p>}
                          {sectionKey === 'collections' && <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noCollections', 'Aucune collection disponible')}</p>}
                          {sectionKey === 'faune_flore' && <p className="text-sm text-muted-foreground text-center py-4">{t('patrimoine.noWildlife', 'Informations sur la faune et flore à venir')}</p>}

                        </AccordionContent>
                      </AccordionItem>
                    );
                  })}
                </Accordion>
              );
            })()}

            {/* ════════════════════════════════════════════════════════════ */}
            {/* CULTURE & PATRIMOINE VIVANT                                 */}
            {/* ════════════════════════════════════════════════════════════ */}
            {(isAuthenticated || cultureRemplie) && <div className="space-y-6 mt-8">
              <div className="flex items-center gap-3 pb-3 border-b">
                <Leaf className="h-6 w-6 text-primary shrink-0" aria-hidden="true" />
                <div>
                  {/* Même taille que les titres de cartes : la section mère ne doit pas paraître plus petite (audit V11 UX-25) */}
                  <h2 className="text-2xl font-semibold font-serif">{t('patrimoine.sections.cultureVivante', 'Culture & Patrimoine vivant')}</h2>
                  <p className="text-sm text-muted-foreground">{t('patrimoine.sections.cultureVivanteDesc', 'Enrichissez ces sections avec vos connaissances')}</p>
                </div>
              </div>
              <SectionEnrichissable icon={<Building2 className="h-5 w-5 text-primary" />} title={t('patrimoine.sections.architecture', 'Architecture')} content={site.DetailLieu?.architecture} lang={lang} lieuId={site.id_lieu} fieldName="architecture" blocs={blocsDe('architecture')} pages={pagesDe('architecture')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, architecture: val } } : prev)} />
              <SectionEnrichissable icon={<Drama className="h-5 w-5 text-primary" aria-hidden="true" />} title={t('patrimoine.sections.traditions', 'Traditions & Coutumes')} content={site.DetailLieu?.traditions} lang={lang} lieuId={site.id_lieu} fieldName="traditions" blocs={blocsDe('traditions')} pages={pagesDe('traditions')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, traditions: val } } : prev)} />
              <SectionEnrichissable icon={<Utensils className="h-5 w-5 text-primary" />} title={t('patrimoine.sections.gastronomie', 'Gastronomie locale')} content={site.DetailLieu?.gastronomie} lang={lang} lieuId={site.id_lieu} fieldName="gastronomie" blocs={blocsDe('gastronomie')} pages={pagesDe('gastronomie')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, gastronomie: val } } : prev)} />
              <SectionEnrichissable icon={<Amphora className="h-5 w-5 text-primary" aria-hidden="true" />} title={t('patrimoine.sections.artisanat', 'Artisanat local')} content={site.DetailLieu?.artisanat_local} lang={lang} lieuId={site.id_lieu} fieldName="artisanat_local" blocs={blocsDe('artisanat_local')} pages={pagesDe('artisanat_local')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, artisanat_local: val } } : prev)} />
              <SectionPersonnalites icon={<UserRound className="h-5 w-5 text-primary" aria-hidden="true" />} title={t('patrimoine.sections.personnalites', 'Personnalités')} content={site.DetailLieu?.personnalites} lang={lang} lieuId={site.id_lieu} idCreateurSite={site.id_createur} blocs={blocsDe('personnalites')} pages={pagesDe('personnalites')} onPagesChange={() => chargerPages(site.id_lieu)} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, personnalites: val } } : prev)} />
              <SectionEnrichissable icon={<Info className="h-5 w-5 text-primary" />} title={t('patrimoine.sections.infosPratiques', 'Informations pratiques')} content={site.DetailLieu?.infos_pratiques} lang={lang} lieuId={site.id_lieu} fieldName="infos_pratiques" blocs={blocsDe('infos_pratiques')} pages={pagesDe('infos_pratiques')} onPagesChange={() => chargerPages(site.id_lieu)} peutEcrireArticle={peutEcrireArticle} onArticlesChange={() => chargerArticles(site.id_lieu)} onSaved={(val) => setSite(prev => prev ? { ...prev, DetailLieu: { ...prev.DetailLieu!, infos_pratiques: val } } : prev)} />
            </div>}

            <div className="mt-6 space-y-6">
              <PatrimoineVivantIci lieuId={site.id_lieu} />
              <OeuvresLieesLieu lieuId={site.id_lieu} />
              {(site.wilaya?.id_wilaya || site.Commune?.Daira?.Wilaya?.id_wilaya) && (
                <DeLaRegion
                  idWilaya={(site.wilaya?.id_wilaya || site.Commune?.Daira?.Wilaya?.id_wilaya) as number}
                  nomWilaya={nomGeo(site.wilaya || site.Commune?.Daira?.Wilaya)}
                />
              )}
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Informations pratiques */}
            <Card>
              <CardHeader>
                <CardTitle as="h2">{t('patrimoine.accesHoraires', 'Accès et horaires')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Horaires */}
                {site.DetailLieu?.horaires && (
                  <div className="flex items-start gap-3">
                    <Clock className="h-5 w-5 text-muted-foreground mt-0.5" />
                    <div>
                      <p className="font-medium">{t('patrimoine.hours', 'Horaires')}</p>
                      <p className="text-sm text-muted-foreground">
                        {getLocalizedText(site.DetailLieu.horaires, lang)}
                      </p>
                    </div>
                  </div>
                )}

                {/* Localisation */}
                <div className="flex items-start gap-3">
                  <MapPin className="h-5 w-5 text-muted-foreground mt-0.5" />
                  <div>
                    <p className="font-medium">{t('patrimoine.location', 'Localisation')}</p>
                    <p className="text-sm text-muted-foreground">
                      {getLocalizedText(site.adresse, lang)}
                    </p>
                    {repere && (
                      <p className="text-sm text-muted-foreground flex items-center gap-1">
                        <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        {repere}
                      </p>
                    )}
                    {site.commune && (
                      <p className="text-sm text-muted-foreground">{lieuLisible}</p>
                    )}
                  </div>
                </div>

                {/* Coordonnées GPS */}
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground bg-muted p-2 rounded">
                  <span dir="ltr">GPS : {Number(site.latitude).toFixed(6)}, {Number(site.longitude).toFixed(6)}</span>
                  <a href={itineraireUrl} target="_blank" rel="noopener noreferrer" className="inline-block py-3 -my-3 px-2 -mx-2 font-medium text-primary hover:underline whitespace-nowrap">
                    {t('patrimoine.directions', 'Itinéraire')}
                  </a>
                </div>
              </CardContent>
            </Card>

            {/* QR Code : carte sur ordinateur ; sur téléphone, un bouton ouvre le même contenu dans un dialogue
                (le visiteur est déjà sur la page, un grand QR n'y sert qu'à l'imprimer, audit V11 UX-19) */}
            <Card className="hidden md:block">
              <CardHeader>
                <CardTitle as="h2" className="flex items-center gap-2">
                  <QrCode className="h-5 w-5" aria-hidden="true" />
                  {t('patrimoine.qrCode', 'QR Code')}
                </CardTitle>
              </CardHeader>
              {contenuQr}
              {canEditSite && <CompteurScansQr idLieu={site.id_lieu} />}
            </Card>
            <div className="md:hidden">
              <Dialog>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    <QrCode className="h-4 w-4 me-2" aria-hidden="true" />
                    {t('qrcode.imprimer', 'QR code à imprimer')}
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-md" aria-describedby={undefined}>
                  <DialogHeader><DialogTitle>{t('patrimoine.qrCode', 'QR Code')}</DialogTitle></DialogHeader>
                  {contenuQr}
                  {canEditSite && <CompteurScansQr idLieu={site.id_lieu} />}
                </DialogContent>
              </Dialog>
            </div>

            {/* Statistiques */}
            {site.stats && (
              <Card>
                <CardHeader>
                  <CardTitle as="h2">{t('patrimoine.stats', 'Statistiques')}</CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-4 text-center">
                    <div className="p-3 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{site.stats.totalMonuments}</p>
                      <p className="text-xs text-muted-foreground">Monuments</p>
                    </div>
                    <div className="p-3 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{site.stats.totalVestiges}</p>
                      <p className="text-xs text-muted-foreground">Vestiges</p>
                    </div>
                    <div className="p-3 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{site.stats.totalMedias}</p>
                      <p className="text-xs text-muted-foreground">Photos</p>
                    </div>
                    <div className="p-3 bg-muted rounded-lg">
                      <p className="text-2xl font-bold">{site.stats.totalParcours}</p>
                      <p className="text-xs text-muted-foreground">Parcours</p>
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Actions */}
            <Card className="border-primary/20 bg-primary/5">
              <CardContent className="p-4 space-y-3">
                <div className="text-center">
                  <Route className="h-8 w-8 mx-auto text-primary mb-2" aria-hidden="true" />
                  <h3 className="font-semibold text-foreground">
                    {t('patrimoine.discoverArea', 'Découvrez les environs')}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {t('patrimoine.planVisitDesc', 'Créez un parcours personnalisé avec les sites à proximité')}
                  </p>
                </div>
                <Button 
                  size="lg"
                  className="w-full"
                  onClick={() => setShowVisitePlanner(true)}
                >
                  <Route className="h-5 w-5 me-2" />
                  {t('patrimoine.planVisit', 'Planifier votre visite')}
                </Button>
              </CardContent>
            </Card>
            
            {/* Lien pour les professionnels */}
            <Card>
              <CardContent className="p-3 text-center">
                <p className="text-sm text-muted-foreground mb-2">
                  {t('patrimoine.proService', 'Vous êtes professionnel ?')}
                </p>
                <Button 
                  variant="outline" 
                  size="sm"
                  className="w-full"
                  onClick={() => navigate(`/ajouter-mon-service?lieu=${site.id_lieu}`)}
                >
                  {t('patrimoine.addYourService', 'Proposez vos services ici')}
                </Button>
              </CardContent>
            </Card>
            
            <Button variant="outline" className="w-full" onClick={() => navigate('/patrimoine')}>
              <ArrowLeft className="h-4 w-4 me-2 rtl:-scale-x-100" />
              {t('patrimoine.backToList', 'Retour à la liste')}
            </Button>
          </div>
        </div>
      </main>

      <Footer />

      {/* Dialog pour image en grand */}
      {selectedImage && (
        <Dialog open={!!selectedImage} onOpenChange={() => setSelectedImage(null)}>
          <DialogContent className="max-w-4xl p-0" aria-describedby={undefined}>
            <DialogTitle className="sr-only">{siteDisplayName}</DialogTitle>
            {/* Vidéo de la galerie : lue dans un lecteur (avant : ouverte comme une image, cassée) */}
            {selectedMediaIndex >= 0 && visuels[selectedMediaIndex].type === 'video' ? (
              <video
                src={selectedImage}
                controls
                autoPlay
                className="w-full max-h-[80vh] rounded-lg bg-black"
                aria-label={selectedImageAlt}
              />
            ) : (
              <img
                // Version optimisée (format et qualité automatiques, 1400 px au plus) : ~110 Ko au lieu
                // de l'original (~450 Ko pour une photo Wikimedia de 1600 px)
                src={getAssetUrl(selectedImage, { width: 1400 })}
                alt={selectedImageAlt}
                className="w-full h-auto rounded-lg"
              />
            )}
            {selectedMediaIndex >= 0 && mentionCredit(visuels[selectedMediaIndex], t) && (
              <p className="px-4 pb-3 text-xs text-muted-foreground" dir="auto">{mentionCredit(visuels[selectedMediaIndex], t)}</p>
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* Modal Planificateur de visite — lazy loaded */}
      {showVisitePlanner && (
        <React.Suspense fallback={null}>
          <VisitePlanner
            isOpen={showVisitePlanner}
            onClose={() => setShowVisitePlanner(false)}
            siteId={site.id_lieu}
            siteName={getLocalizedText(site.nom, lang)}
            siteLatitude={site.latitude}
            siteLongitude={site.longitude}
            siteType={site.typePatrimoine}
          />
        </React.Suspense>
      )}
    </div>
  );
};

export default PatrimoineDetail;
