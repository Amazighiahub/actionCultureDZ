/**
 * OeuvreDetailPage.tsx - Page détail œuvre
 * Utilise HeroSection avec effet flip 3D pour les livres
 */
import React, { Suspense, useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link, useLocation, Navigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { libelleRole } from '@/utils/rolesOeuvre';
import { useLocalizedNumber } from '@/hooks/useLocalizedNumber';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Info, Users, Image, MessageCircle, Calendar, ArrowLeft,
  BookOpen, Sparkles, ThumbsUp, Send, Loader2,
  Share2, MapPin, CalendarCheck, ImageIcon,
  Palette, Ruler, Frame, PenTool, Weight, Tag
} from 'lucide-react';

// Composants partagés
import { LoadingSkeleton } from '@/components/shared';
import ErrorBoundary from '@/components/shared/ErrorBoundary';
import SEOHead, { buildOeuvreJsonLd, buildBreadcrumbJsonLd } from '@/components/SEOHead';
import { getLocalizedText, initiales } from '@/utils/getLocalizedText';

// ✅ Import du HeroSection avec effet flip 3D
import { HeroSection, enTeteAfficheDescription } from '@/components/oeuvre/HeroSection';
import { getAssetUrl } from '@/helpers/assetUrl';
import { getMainImage } from '@/types/models/media-extended.types';
import { EVENEMENT_LIRE_EXTRAIT, extraitsFichiers } from '@/components/oeuvre/HeroLivre';
import CommanderOeuvre from '@/components/commande/CommanderOeuvre';

// Hook personnalisé
import { useOeuvreDetails } from '@/hooks/useOeuvreDetails';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useAuth } from '@/hooks/useAuth';

// Services
import { oeuvreService } from '@/services/oeuvre.service';
import { evenementService } from '@/services/evenement.service';

// Types
import type { Oeuvre } from '@/types/models/oeuvre.types';
import type { Evenement } from '@/types/models/evenement.types';
import type { MediaExtended } from '@/types/models/media-extended.types';
import type { Intervenant } from '@/types/models/intervenant.types';
import { getSafeRedirectPath } from '@/utils/safeUrl';
import { evenementPath, professionnelPath } from '@/utils/slug';
import LieuxDeOeuvre from '@/components/oeuvre/LieuxDeOeuvre';
import { LiensDuContenu } from '@/components/shared/LiensExternes';
import { idFromSlug, oeuvrePath, artisanatPath, pageEditeur } from '@/utils/slug';
import { SaisieConserveeAvis, saisieEnAttente, useSaisieConservee } from '@/hooks/useSaisieConservee';
import { useUtilisateurOptionnel } from '@/providers/PermissionsProvider';
import ContenuIntrouvable from '@/components/shared/ContenuIntrouvable';
import SignalerContenu from '@/components/shared/SignalerContenu';
import CiterCettePage from '@/components/shared/CiterCettePage';

/** Extended Oeuvre with API-injected properties not in the base type */
interface OeuvreWithExtras extends Oeuvre {
  Intervenants?: (Intervenant & { OeuvreIntervenant?: { TypeUser?: { nom?: string }; role_principal?: boolean; personnage?: string; description_role?: string } })[];
  nb_vues?: number;
  image_url?: string;
  couverture_url?: string;
  Genre?: { nom?: string };
}

/** Contributeur extracted from oeuvre relations */
interface ContributeurInfo {
  id: string;
  id_user?: number;
  id_intervenant?: number;
  nom: string;
  prenom: string;
  photo_url?: string;
  type: 'user' | 'intervenant';
  role: string;
  TypeUser?: { nom?: string; nom_type?: string };
  role_principal?: boolean;
  personnage?: string;
  description_role?: string;
  biographie?: string;
  isInscrit: boolean;
}

// ✅ LAZY LOADING des autres sections (pas HeroSection)
const OeuvreInfo = React.lazy(() => import('./oeuvre/OeuvreInfo'));
const OeuvreGallery = React.lazy(() => import('./oeuvre/OeuvreGallery'));
const OeuvreContributeurs = React.lazy(() => import('./oeuvre/OeuvreContributeurs'));
const OeuvreComments = React.lazy(() => import('./oeuvre/OeuvreComments'));
const RelatedOeuvres = React.lazy(() => import('./oeuvre/RelatedOeuvres'));

// Fallback
const SectionFallback: React.FC = () => (
  <LoadingSkeleton type="card" count={1} />
);

// extractContributeurs supprimé — on utilise contributeurs du hook useOeuvreDetails

// Onglets de la fiche œuvre : colonne icône + libellé sur téléphone, ligne à partir de sm
const classeOngletOeuvre = 'flex-col sm:flex-row gap-1 sm:gap-0 text-xs sm:text-sm whitespace-normal text-center leading-tight';

const OeuvreDetailPage: React.FC = () => {
  const { formatPrice } = useLocalizedNumber();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { t, i18n } = useTranslation();
  const { isAuthenticated } = useAuth();
  const { formatDate: hookFormatDate } = useFormatDate();
  const lang = i18n.language || 'fr';

  // Page d'origine transmise par la navigation : chemin interne uniquement
  const fromPath = getSafeRedirectPath(location.state?.from);

  const handleBackNavigation = () => {
    if (fromPath) {
      navigate(fromPath);
      return;
    }

    if (window.history.length > 2) {
      navigate(-1);
      return;
    }

    navigate('/oeuvres');
  };

  const [activeTab, setActiveTab] = useState('description');
  const [showCommentModal, setShowCommentModal] = useState(false);
  const [showShareModal, setShowShareModal] = useState(false);
  const [commentContent, setCommentContent] = useState('');
  const [commentLoading, setCommentLoading] = useState(false);
  const [erreurCommentaire, setErreurCommentaire] = useState<string | null>(null);
  const [favoriteLoading, setFavoriteLoading] = useState(false);

  // États additionnels pour les fonctionnalités complètes
  const [auteurInfo, setAuteurInfo] = useState<ContributeurInfo | null>(null);
  const [oeuvresAuteur, setOeuvresAuteur] = useState<Oeuvre[]>([]);
  const [evenementsCreateur, setEvenementsCreateur] = useState<Evenement[]>([]);
  const [viewCount, setViewCount] = useState(0);

  // Hook pour charger les données principales
  const {
    oeuvre,
    medias,
    contributeurs,
    comments,
    loading,
    error,
    erreurChargement,
    recharger,
    isFavorite,
    toggleFavorite,
    addComment,
    rafraichirCommentaires
  } = useOeuvreDetails(idFromSlug(id) ?? 0);

  // Session expirée pendant l'écriture : texte conservé et fenêtre rouverte au retour (audit V11 FRM-23)
  const user = useUtilisateurOptionnel();
  const idOeuvre = idFromSlug(id);
  const { restauree: commentaireRestaure, oublier: oublierCommentaire } = useSaisieConservee({
    cle: idOeuvre ? `commentaire-oeuvre:${idOeuvre}` : null,
    valeur: { texte: commentContent },
    restaurer: (v) => { setCommentContent(v.texte || ''); setShowCommentModal(true); },
    actif: showCommentModal && !!commentContent.trim(),
  });
  // Avis en cours dans l'onglet des avis : l'onglet s'ouvre pour que le texte réapparaisse
  useEffect(() => {
    if (oeuvre?.id_oeuvre && saisieEnAttente(`avis-oeuvre:${oeuvre.id_oeuvre}`, user?.id_user)) setActiveTab('comments');
  }, [oeuvre?.id_oeuvre, user?.id_user]);

  // Mémoriser seoKeywords et seoJsonLd pour stabiliser les références entre renders
  // (sinon SEOHead boucle son useEffect et bloque la navigation entre pages)
  // Les hooks DOIVENT être appelés inconditionnellement (Rules of Hooks)
  const seoKeywords = useMemo(() => {
    if (!oeuvre) return [];
    return [
      getLocalizedText(oeuvre.titre, lang),
      getLocalizedText(oeuvre.TypeOeuvre?.nom_type, lang),
      getLocalizedText((oeuvre as OeuvreWithExtras).Genre?.nom, lang),
      'culture algérienne', 'littérature algérienne', 'œuvre algérienne'
    ].filter(Boolean) as string[];
  }, [oeuvre, lang]);

  const seoJsonLd = useMemo(() => {
    if (!oeuvre) return undefined;
    return [
      buildOeuvreJsonLd(oeuvre),
      buildBreadcrumbJsonLd([
        { name: t('nav.home', 'Accueil'), url: '/' },
        { name: t('nav.oeuvres', 'Œuvres'), url: '/oeuvres' },
        { name: getLocalizedText(oeuvre.titre, lang) || '', url: oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre) },
      ]),
    ];
  }, [oeuvre, lang, t]);

  // Scroll en haut et reset des états locaux quand l'ID change (navigation entre oeuvres)
  useEffect(() => {
    window.scrollTo(0, 0);
    setActiveTab('description');
    setAuteurInfo(null);
    setOeuvresAuteur([]);
    setEvenementsCreateur([]);
    setViewCount(0);
  }, [id]);

  // Rediriger vers ArticleViewPage pour les articles (type 4 et 5), et vers la fiche artisanat
  // pour un artisanat (type 7) : une seule adresse par contenu
  useEffect(() => {
    if (oeuvre && (oeuvre.id_type_oeuvre === 4 || oeuvre.id_type_oeuvre === 5)) {
      navigate(oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre, oeuvre.id_type_oeuvre), { replace: true });
    }
    const idArtisanat = (oeuvre as { Artisanat?: { id_artisanat?: number } } | null)?.Artisanat?.id_artisanat;
    if (oeuvre && oeuvre.id_type_oeuvre === 7 && idArtisanat) {
      navigate(artisanatPath(idArtisanat, oeuvre.titre), { replace: true });
    }
    // Adresse lisible et partageable : /oeuvres/125 -> /oeuvres/125-zajeljazz
    if (oeuvre && ![4, 5, 7].includes(oeuvre.id_type_oeuvre)) {
      const canonique = oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre);
      if (`/oeuvres/${id}` !== canonique) navigate(canonique + window.location.search + window.location.hash, { replace: true });
    }
  }, [oeuvre, navigate]);

  // Charger les données additionnelles quand l'œuvre est chargée
  useEffect(() => {
    if (oeuvre) {
      loadOeuvresAuteur(oeuvre);
      loadEvenementsCreateur(oeuvre);
      setViewCount((oeuvre as OeuvreWithExtras).nb_vues || 0);
    }
  }, [oeuvre]);

  // Extraire l'auteur principal depuis les contributeurs du hook
  useEffect(() => {
    if (contributeurs && contributeurs.length > 0) {
      const auteur = contributeurs.find((c) => c.role_principal) || contributeurs[0];
      if (auteur) {
        setAuteurInfo({
          id: `${auteur.id_user ? 'user' : 'intervenant'}-${auteur.id_user || auteur.id_intervenant}`,
          id_user: auteur.id_user,
          id_intervenant: auteur.id_intervenant,
          nom: auteur.nom,
          prenom: auteur.prenom || '',
          photo_url: auteur.photo_url,
          type: auteur.id_user ? 'user' : 'intervenant',
          // Rôle traduit dans la langue de la page (avant : code brut « redacteur » ou « Contributeur » en dur)
          role: libelleRole(t, String(auteur.type_user || auteur.TypeUser?.nom_type || auteur.role || 'contributeur')),
          TypeUser: auteur.TypeUser,
          role_principal: auteur.role_principal,
          personnage: auteur.personnage,
          description_role: auteur.description_role,
          isInscrit: !!auteur.id_user
        });
      }
    }
  }, [contributeurs]);

  // Charger les autres œuvres de l'auteur réel (contributeur principal)
  const loadOeuvresAuteur = async (oeuvre: Oeuvre) => {
    try {
      if (!contributeurs || contributeurs.length === 0) return;
      const auteur = contributeurs.find((c) => c.role_principal) || contributeurs[0];
      if (!auteur) return;

      const query = `${auteur.prenom || ''} ${auteur.nom}`.trim();
      const result = await oeuvreService.searchOeuvres({ q: query, limit: 10 });
      if (result.success && result.data) {
        const oeuvresData = result.data.oeuvres || result.data;
        const filtered = (Array.isArray(oeuvresData) ? oeuvresData : [])
          .filter((o: Oeuvre) => o.id_oeuvre !== oeuvre.id_oeuvre);
        setOeuvresAuteur(filtered.slice(0, 6));
      }
    } catch (err) {
      console.error('Erreur chargement œuvres auteur:', err);
    }
  };

  // Charger les événements liés
  const loadEvenementsCreateur = async (oeuvre: Oeuvre) => {
    try {
      const result = await evenementService.getByOeuvre(oeuvre.id_oeuvre);
      if (result.success && result.data) {
        const events = Array.isArray(result.data) ? result.data : [];
        const upcomingEvents = events.filter((e: Evenement) =>
          e.statut === 'planifie' || e.statut === 'en_cours'
        );
        setEvenementsCreateur(upcomingEvents.slice(0, 3));
      }
    } catch (err) {
      console.error('Erreur chargement événements:', err);
    }
  };

  // Toggle favori avec loading
  const handleToggleFavorite = async () => {
    setFavoriteLoading(true);
    try {
      await toggleFavorite();
    } finally {
      setFavoriteLoading(false);
    }
  };

  // Ajouter un commentaire
  const handleSubmitComment = async () => {
    if (!oeuvre || !commentContent.trim()) return;

    setCommentLoading(true);
    setErreurCommentaire(null);
    try {
      const resultat = await addComment(commentContent.trim());
      if (resultat.ok) {
        setCommentContent('');
        setShowCommentModal(false);
        oublierCommentaire();
      } else if (resultat.erreur) {
        // Dans la fenêtre, qui reste ouverte avec le texte (audit V11 FRM-14)
        setErreurCommentaire(resultat.erreur);
      }
    } catch {
      setErreurCommentaire(t('comments.nonEnvoye', 'Votre commentaire n’est pas parti. Il est toujours dans la case : réessayez.'));
    } finally {
      setCommentLoading(false);
    }
  };

  // Ouvrir modal commentaire
  const openCommentModal = () => {
    if (!isAuthenticated) {
      // Retour sur cette fiche après la connexion (audit V11 UX-29)
      navigate(`/auth?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
      return;
    }
    setShowCommentModal(true);
    setCommentContent('');
  };

  // Recommander l'œuvre (partage)
  const handleRecommander = async () => {
    // Titre multilingue { fr, ar } : dans la langue du site (avant : « [object Object] » dans le partage)
    const title = getLocalizedText(oeuvre?.titre, i18n.language);
    const url = window.location.href;
    try {
      if (typeof navigator.share !== 'function') throw new Error('no-share');
      await navigator.share({ title, text: t('oeuvre.shareText', 'Découvrez cette œuvre : {{title}}', { title }), url });
    } catch (err) {
      // Annulation de la feuille de partage : ne pas ouvrir la fenêtre de repli
      if ((err as DOMException)?.name !== 'AbortError') setShowShareModal(true);
    }
  };

  // Lire un extrait : la fenêtre de l'extrait, en haut de la page
  const extraitsLivre = extraitsFichiers(oeuvre, (medias || []) as Array<{ id_media?: number; url?: string }>);
  // L'extrait PDF et audio s'ouvre par « Lire un extrait », pas dans la galerie
  const mediasGalerie = (medias || []).filter(m => m.id_media !== extraitsLivre.pdf?.id_media && m.id_media !== extraitsLivre.audio?.id_media);
  // Texte, PDF ou lecture audio : le bouton « Lire un extrait » ouvre la même fenêtre
  const extraitLivre = !!(String((oeuvre?.Livre as unknown as { extrait?: string | null } | undefined)?.extrait || '').trim()
    || extraitsLivre.pdf || extraitsLivre.audio);
  const handleLireExtrait = () => {
    window.dispatchEvent(new Event(EVENEMENT_LIRE_EXTRAIT));
  };

  // Format date
  const formatDate = (date?: string) => {
    if (!date) return t('common.dateUndefined', 'Date non définie');
    return hookFormatDate(date, {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  };

  // Retour si pas d'ID — utiliser <Navigate> au lieu de navigate() pendant le render
  if (!id) {
    return <Navigate to="/oeuvres" replace />;
  }

  // État de chargement
  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="container py-8">
          {/* Titre de page pendant le chargement (lecteurs d'écran) */}
          <h1 className="sr-only">{t('common.loading', 'Chargement…')}</h1>
          <LoadingSkeleton type="profile" />
          <div className="mt-8">
            <LoadingSkeleton type="card" count={3} />
          </div>
        </main>
      </div>
    );
  }

  // Erreur
  if (error || !oeuvre) {
    return (
      <ContenuIntrouvable
        erreur={erreurChargement}
        titre={t('oeuvre.notFound', 'Œuvre non trouvée')}
        message={t('introuvable.oeuvre', 'Cette œuvre n’existe pas ou n’est plus publiée.')}
        lienListe={{ to: '/oeuvres', libelle: t('oeuvre.backToList', 'Retour à la liste') }}
        onReessayer={recharger}
      />
    );
  }

  const allContributeurs = contributeurs || [];

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-primary/5">
      <SEOHead
        title={getLocalizedText(oeuvre.titre, lang)}
        description={getLocalizedText(oeuvre.description, lang)?.substring(0, 160) || t('oeuvre.seoDescription', 'Découvrez {{title}} — œuvre culturelle algérienne', { title: getLocalizedText(oeuvre.titre, lang) })}
        image={(oeuvre as OeuvreWithExtras).image_url || (oeuvre as OeuvreWithExtras).couverture_url}
        type="article"
        keywords={seoKeywords}
        jsonLd={seoJsonLd}
      />
      <Header />

      <main>
        {/* Bouton retour */}
        <div className="container pt-4">
          {fromPath ? (
            <a href={fromPath} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-md hover:bg-accent transition-colors">
              <ArrowLeft className="h-4 w-4 me-1 rtl:-scale-x-100" />
              {t('common.back', 'Retour')}
            </a>
          ) : (
            <Button variant="ghost" size="sm" onClick={handleBackNavigation} className="text-muted-foreground hover:text-foreground">
              <ArrowLeft className="h-4 w-4 me-1 rtl:-scale-x-100" />
              {t('common.back', 'Retour')}
            </Button>
          )}
        </div>
        {/* ════════════════════════════════════════════════════════════════════
            ✅ HERO SECTION AVEC EFFET FLIP 3D POUR LES LIVRES
            ════════════════════════════════════════════════════════════════════ */}
        <HeroSection
          oeuvre={oeuvre}
          medias={(medias || []) as MediaExtended[]}
          contributeurs={allContributeurs}
          viewCount={viewCount}
          commentsCount={comments?.length || 0}
          isFavorite={isFavorite}
          favoriteLoading={favoriteLoading}
          onToggleFavorite={handleToggleFavorite}
        />

        {/* Lien vers le créateur : les visiteurs et les moteurs de recherche relient l'œuvre à sa fiche */}
        {(() => {
          const createur = (oeuvre as { Saiseur?: { id_user: number; nom?: unknown; prenom?: unknown; id_type_user?: number } }).Saiseur;
          if (!createur || !createur.id_type_user || [1, 29].includes(createur.id_type_user)) return null;
          const nomCreateur = `${getLocalizedText(createur.prenom, lang) || ''} ${getLocalizedText(createur.nom, lang) || ''}`.trim();
          return (
            <div className="container max-w-6xl pt-6">
              <Link to={professionnelPath(createur.id_user, getLocalizedText(createur.prenom, 'fr'), getLocalizedText(createur.nom, 'fr'))}
                className="inline-flex items-center gap-2 rounded-lg border bg-card px-4 py-2 text-sm hover:border-primary">
                {t('oeuvre.parCreateur', 'Une œuvre de {{nom}}', { nom: nomCreateur })}
                <span className="font-medium text-primary">· {t('oeuvre.voirPortfolio', 'Voir son portfolio')}</span>
              </Link>
            </div>
          );
        })()}

        {/* Section détaillée style galerie pour Œuvre d'Art et Artisanat */}
        {(oeuvre.id_type_oeuvre === 6 || oeuvre.id_type_oeuvre === 7) && (() => {
          const allImages = (medias || []).filter(m => m.type_media === 'image');
          const mainImg = getMainImage((medias || []) as MediaExtended[]);
          const artData = (oeuvre as OeuvreWithExtras).OeuvreArt;
          const artisanatData = (oeuvre as OeuvreWithExtras).Artisanat;
          const auteurNom = allContributeurs.length > 0
            ? allContributeurs.map(c => `${getLocalizedText(c.prenom, lang) || ''} ${getLocalizedText(c.nom, lang) || ''}`.trim()).filter(Boolean).join(', ')
            : undefined;

          return (
            <div className="container max-w-6xl py-8">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Gauche — Galerie */}
                <div className="space-y-4">
                  {/* Image principale */}
                  <div className="aspect-[4/3] rounded-xl overflow-hidden bg-muted border">
                    {mainImg ? (
                      <img fetchPriority="high"
                        src={getAssetUrl(mainImg)}
                        alt={getLocalizedText(oeuvre.titre, lang)}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Palette className="h-16 w-16 text-muted-foreground/30" />
                      </div>
                    )}
                  </div>
                  {/* Miniatures */}
                  {allImages.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-2">
                      {allImages.map((media, idx) => (
                        <button
                          key={media.id_media || idx}
                          className="w-16 h-16 rounded-lg overflow-hidden border-2 border-transparent hover:border-primary transition-colors flex-shrink-0 bg-muted"
                          onClick={() => {
                            // Scroll to gallery tab
                            setActiveTab('description');
                          }}
                        >
                          <img loading="lazy" decoding="async"
                            src={getAssetUrl(media.url, { width: 160 })}
                            alt={media.titre || `Image ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Droite — Infos détaillées */}
                <div className="space-y-6">
                  {/* Titre et artiste */}
                  <div>
                    <h2 className="text-2xl font-bold mb-1">
                      {getLocalizedText(oeuvre.titre, lang)}
                      {oeuvre.annee_creation && <span className="text-muted-foreground font-normal">, {oeuvre.annee_creation}</span>}
                    </h2>
                    {auteurNom && (
                      <p className="text-lg text-primary font-medium">{auteurNom}</p>
                    )}
                  </div>

                  {/* Section "À propos de l'œuvre" */}
                  <div>
                    <h3 className="text-lg font-semibold mb-4 border-b pb-2">
                      {oeuvre.id_type_oeuvre === 6
                        ? t('oeuvre.aboutArt', "À propos de l'œuvre")
                        : t('oeuvre.aboutCraft', "À propos de l'artisanat")}
                    </h3>

                    <div className="space-y-4">
                      {/* Technique */}
                      {(artData?.technique || artisanatData?.Technique?.nom) && (
                        <div className="flex items-start gap-3">
                          <PenTool className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.technique', 'Technique')}</p>
                            <p className="font-medium">{artData?.technique || getLocalizedText(artisanatData?.Technique?.nom, lang)}</p>
                          </div>
                        </div>
                      )}

                      {/* Support (Art) */}
                      {artData?.support && (
                        <div className="flex items-start gap-3">
                          <Frame className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.support', 'Support')}</p>
                            <p className="font-medium">{artData.support}</p>
                          </div>
                        </div>
                      )}

                      {/* Matériau (Artisanat) */}
                      {artisanatData?.Materiau?.nom && (
                        <div className="flex items-start gap-3">
                          <Sparkles className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.material', 'Matériau')}</p>
                            <p className="font-medium">{getLocalizedText(artisanatData.Materiau.nom, lang)}</p>
                          </div>
                        </div>
                      )}

                      {/* Dimensions */}
                      {(artData?.dimensions || artisanatData?.dimensions) && (
                        <div className="flex items-start gap-3">
                          <Ruler className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.dimensions', 'Dimensions')}</p>
                            <p className="font-medium">{artData?.dimensions || artisanatData?.dimensions}</p>
                          </div>
                        </div>
                      )}

                      {/* Poids (Artisanat) */}
                      {artisanatData?.poids && (
                        <div className="flex items-start gap-3">
                          <Weight className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.weight', 'Poids')}</p>
                            <p className="font-medium">{t('unites.kg', '{{v}} kg', { v: artisanatData.poids })}</p>
                          </div>
                        </div>
                      )}

                      {/* Prix */}
                      {(oeuvre.prix || artisanatData?.prix) && (
                        <div className="flex items-start gap-3">
                          <Tag className="h-5 w-5 text-muted-foreground mt-0.5" />
                          <div>
                            <p className="text-sm text-muted-foreground">{t('oeuvre.price', 'Prix')}</p>
                            <p className="font-semibold text-xl text-primary">{formatPrice(Number(oeuvre.prix || artisanatData?.prix), undefined, false)}</p>
                          </div>
                        </div>
                      )}
                      {/* Commande : paiement direct à l'artiste */}
                      <CommanderOeuvre idOeuvre={oeuvre.id_oeuvre} className="w-full sm:w-auto" editeur={oeuvre.Editeurs?.[0] ? { nom: getLocalizedText(oeuvre.Editeurs[0].nom, i18n.language), page: pageEditeur(oeuvre.Editeurs[0]) } : null} />

                      {/* Plus de mention « Œuvre vérifiée et publiée » : toute œuvre visible du public l'est (audit V11 UX-17) */}
                    </div>
                  </div>

                  {/* Plus de description courte ici : l'onglet « Description », juste en dessous, la donne en entier (audit V11 UX-18) */}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Contenu principal avec Tabs */}
        <div className="container max-w-6xl py-8">
          {/* Sur téléphone, icône au-dessus du libellé et retour à la ligne : « Auteur & Œuvres » et
              « Commentaires (n) » ne débordent plus des trois colonnes (audit V11 UX-21) */}
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full" dir={i18n.dir()}>
            <TabsList aria-label={t('oeuvre.tabs.label', 'Rubriques de l’œuvre')} className="grid w-full grid-cols-3 h-auto">
              <TabsTrigger value="description" className={classeOngletOeuvre}>
                <Info className="h-4 w-4 sm:me-2 shrink-0" aria-hidden="true" />
                {t('oeuvre.tabs.info', 'Description')}
              </TabsTrigger>
              <TabsTrigger value="auteur" className={classeOngletOeuvre}>
                <BookOpen className="h-4 w-4 sm:me-2 shrink-0" aria-hidden="true" />
                {t('oeuvre.tabs.author', 'Auteur & Œuvres')}
              </TabsTrigger>
              <TabsTrigger value="comments" className={classeOngletOeuvre}>
                <MessageCircle className="h-4 w-4 sm:me-2 shrink-0" aria-hidden="true" />
                <span>
                  {t('oeuvre.tabs.comments', 'Commentaires')}
                  {comments && comments.length > 0 && ` (${comments.length})`}
                </span>
              </TabsTrigger>
            </TabsList>

            {/* Tab Description */}
            <TabsContent value="description" className="mt-6">
              <ErrorBoundary>
                <Suspense fallback={<SectionFallback />}>
                  <OeuvreInfo oeuvre={oeuvre} descriptionDansEnTete={enTeteAfficheDescription(oeuvre.id_type_oeuvre)} />
                </Suspense>
              </ErrorBoundary>

              {/* Contributeurs */}
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle as="h2" className="flex items-center gap-2">
                    <Users className="h-5 w-5 text-primary" />
                    {t('oeuvre.team', 'Équipe de création')}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <ErrorBoundary>
                    <Suspense fallback={<SectionFallback />}>
                      <OeuvreContributeurs contributeurs={allContributeurs} />
                    </Suspense>
                  </ErrorBoundary>
                </CardContent>
              </Card>

              {/* Galerie */}
              {mediasGalerie.length > 0 && (
                <Card className="mt-6">
                  <CardHeader>
                    <CardTitle as="h2" className="flex items-center gap-2">
                      <Image className="h-5 w-5 text-primary" />
                      {t('oeuvre.tabs.gallery', 'Galerie')}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ErrorBoundary>
                      <Suspense fallback={<SectionFallback />}>
                        <OeuvreGallery medias={mediasGalerie} />
                      </Suspense>
                    </ErrorBoundary>
                  </CardContent>
                </Card>
              )}
            </TabsContent>

            {/* Tab Auteur & Œuvres */}
            <TabsContent value="auteur" className="mt-6">
              {/* Bibliographie de l'auteur */}
              <Card className="mb-6">
                <CardHeader>
                  <CardTitle as="h2" className="text-xl flex items-center">
                    <BookOpen className="h-5 w-5 me-2 text-primary" />
                    {oeuvre.OeuvreArt ? t('oeuvre.artistPresentation', "Présentation de l'artiste") : t('oeuvre.authorBibliography', "Bibliographie de l'auteur")}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {auteurInfo ? (
                    <div className="space-y-6">
                      <div className="flex items-start space-x-4 rtl:space-x-reverse">
                        <Avatar className="h-20 w-20">
                          <AvatarImage src={auteurInfo.photo_url} alt={`${auteurInfo.prenom} ${auteurInfo.nom}`} />
                          <AvatarFallback className="text-lg">
                            {initiales(auteurInfo.prenom, auteurInfo.nom, i18n.language)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1">
                          <h3 className="text-lg font-semibold">{auteurInfo.prenom} {auteurInfo.nom}</h3>
                          <p className="text-sm text-muted-foreground mb-2">{auteurInfo.role}</p>
                          {auteurInfo.biographie && (
                            <p className="text-sm leading-relaxed">{auteurInfo.biographie}</p>
                          )}
                          {auteurInfo.description_role && (
                            <p className="text-sm leading-relaxed mt-2">{auteurInfo.description_role}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">{t('oeuvre.noAuthorInfo', "Aucune information sur l'auteur disponible.")}</p>
                  )}
                </CardContent>
              </Card>

              {/* Autres œuvres de l'auteur */}
              <Card>
                <CardHeader>
                  <CardTitle as="h2" className="text-xl flex items-center">
                    <Sparkles className="h-5 w-5 me-2 text-primary" />
                    {oeuvre.OeuvreArt ? t('oeuvre.discoverArtistWorks', "Découvrir d'autres œuvres de l'artiste") : t('oeuvre.discoverAuthorWorks', "Découvrir d'autres œuvres de l'auteur")}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {oeuvresAuteur.length > 0 ? (
                    <div className="grid gap-4">
                      {oeuvresAuteur.map((oeuvreAuteur) => (
                        <Link
                          key={oeuvreAuteur.id_oeuvre}
                          to={oeuvrePath(oeuvreAuteur.id_oeuvre, oeuvreAuteur.titre, oeuvreAuteur.id_type_oeuvre)}
                          className="group"
                        >
                          <div className="flex items-start space-x-4 rtl:space-x-reverse p-4 rounded-lg border hover:bg-muted transition-all duration-200">
                            <div className="w-24 h-24 rounded-lg overflow-hidden bg-muted flex-shrink-0">
                              {oeuvreAuteur.Media && oeuvreAuteur.Media.length > 0 ? (
                                <img loading="lazy" decoding="async"
                                  src={getAssetUrl(oeuvreAuteur.Media[0]?.url, { width: 200 })}
                                  alt={getLocalizedText(oeuvreAuteur.titre, lang)}
                                  className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                                />
                              ) : (
                                <div className="w-full h-full flex items-center justify-center">
                                  <ImageIcon className="h-8 w-8 text-muted-foreground/50" />
                                </div>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="font-semibold line-clamp-1 group-hover:text-primary transition-colors">
                                {getLocalizedText(oeuvreAuteur.titre, lang)}
                              </h4>
                              <div className="flex items-center gap-2 mt-1">
                                <Badge variant="secondary" className="text-xs">
                                  {getLocalizedText(oeuvreAuteur.TypeOeuvre?.nom_type, lang)}
                                </Badge>
                                {oeuvreAuteur.annee_creation && (
                                  <span className="text-xs text-muted-foreground">
                                    {oeuvreAuteur.annee_creation}
                                  </span>
                                )}
                              </div>
                              {oeuvreAuteur.description && (
                                <p className="text-sm text-muted-foreground mt-2 line-clamp-2">
                                  {getLocalizedText(oeuvreAuteur.description, lang)}
                                </p>
                              )}
                            </div>
                          </div>
                        </Link>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-12">
                      <BookOpen className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
                      <p className="text-muted-foreground">
                        {oeuvre.OeuvreArt ? t('oeuvre.noOtherArtistWorks', "Aucune autre œuvre de cet artiste disponible.") : t('oeuvre.noOtherAuthorWorks', "Aucune autre œuvre de cet auteur disponible.")}
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* Tab Commentaires */}
            <TabsContent value="comments" className="mt-6">
              <ErrorBoundary>
                <Suspense fallback={<SectionFallback />}>
                  <OeuvreComments
                    comments={comments || []}
                    onAddComment={addComment}
                    oeuvreId={oeuvre.id_oeuvre}
                    onChange={rafraichirCommentaires}
                  />
                </Suspense>
              </ErrorBoundary>
            </TabsContent>
          </Tabs>

          <LiensDuContenu type="oeuvre" id={oeuvre.id_oeuvre} className="mt-12" />
          <LieuxDeOeuvre oeuvreId={oeuvre.id_oeuvre} />

          {/* Section Actions - Toujours visible */}
          <Card className="mt-6">
            <CardHeader>
              <CardTitle as="h2" className="text-lg flex items-center">
                <Share2 className="h-5 w-5 me-2 text-primary" />
                {t('oeuvredetailpage.actions', 'Actions')}
              </CardTitle>
            </CardHeader>
            <CardContent className="pb-6">
              <div className={`grid gap-4 ${extraitLivre ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                <Button size="lg" className="w-full" variant="default" onClick={handleRecommander}>
                  <ThumbsUp className="h-5 w-5 me-2" />
                  {t('oeuvredetailpage.recommander', 'Recommander')}
                </Button>
                <Button variant="outline" size="lg" className="w-full" onClick={openCommentModal}>
                  <MessageCircle className="h-5 w-5 me-2" />
                  {t('oeuvredetailpage.crire_avis', 'Écrire un avis')}
                </Button>
                {extraitLivre && (
                  <Button variant="outline" size="lg" className="w-full" onClick={handleLireExtrait}>
                    <BookOpen className="h-5 w-5 me-2" />
                    {t('oeuvredetailpage.lire_extrait', 'Lire un extrait')}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Événements du créateur */}
          {evenementsCreateur.length > 0 && (
            <Card className="mt-8">
              <CardHeader>
                <CardTitle as="h2" className="text-lg flex items-center">
                  <CalendarCheck className="h-5 w-5 me-2 text-primary" />
                  {t('oeuvredetailpage.prochains_vnements', 'Prochains événements')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {evenementsCreateur.map((event) => (
                    <Link
                      key={event.id_evenement}
                      to={evenementPath(event.id_evenement, event.nom_evenement)}
                      className="block p-4 rounded-lg border hover:bg-muted transition-colors"
                    >
                      <h4 className="font-medium">{getLocalizedText(event.nom_evenement, lang)}</h4>
                      <div className="flex items-center gap-2 mt-2 text-sm text-muted-foreground">
                        <Calendar className="h-3 w-3" />
                        <span>{formatDate(event.date_debut)}</span>
                      </div>
                      {event.Lieu && (
                        <div className="flex items-center gap-2 mt-1 text-sm text-muted-foreground">
                          <MapPin className="h-3 w-3" />
                          <span className="line-clamp-1">{getLocalizedText(event.Lieu.nom, lang)}</span>
                        </div>
                      )}
                    </Link>
                  ))}
                </div>
                <div className="mt-4 text-center">
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/evenements">{t('oeuvredetailpage.voir_tous_les', 'Voir tous les événements')}</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Citer cette page (étudiants, enseignants, chercheurs ; audit V11 OUT-6). Pas d'auteur : la personne
              qui publie la fiche n'est pas toujours l'auteur de l'œuvre */}
          <div className="mt-8">
            <CiterCettePage source={{
              cle: `oeuvre_${oeuvre.id_oeuvre}`,
              titre: getLocalizedText(oeuvre.titre, i18n.language) || '',
              annee: oeuvre.annee_creation || null,
              url: `${window.location.origin}${oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre)}`
            }} />
          </div>

          {/* Signaler une erreur sur la fiche à l'équipe de modération (audit V11 OUT-2) */}
          <div className="mt-6 flex justify-end">
            <SignalerContenu type="oeuvre" id={oeuvre.id_oeuvre} idAuteur={oeuvre.saisi_par} />
          </div>

          {/* Œuvres similaires */}
          <div className="mt-12">
            <ErrorBoundary>
              <Suspense fallback={<LoadingSkeleton type="card" count={3} />}>
                <RelatedOeuvres oeuvreId={oeuvre.id_oeuvre} typeId={oeuvre.id_type_oeuvre} />
              </Suspense>
            </ErrorBoundary>
          </div>
        </div>
      </main>

      {/* Modal d'ajout de commentaire */}
      <Dialog open={showCommentModal} onOpenChange={setShowCommentModal}>
        <DialogContent className="sm:max-w-[525px]">
          <DialogHeader>
            <DialogTitle>{t('oeuvredetailpage.commentaires', 'Ajouter un commentaire')}</DialogTitle>
            <DialogDescription>
              {t('oeuvredetailpage.partagez_votre_avis', 'Partagez votre avis sur cette œuvre')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="comment">{t('oeuvredetailpage.votre_commentaire', 'Votre commentaire')}</Label>
              <Textarea
                id="comment"
                placeholder={t('oeuvredetailpage.placeholder_crivez_votre_commentaire', 'Écrivez votre commentaire ici...')}
                className="min-h-[120px] resize-none"
                value={commentContent}
                onChange={(e) => { setCommentContent(e.target.value); setErreurCommentaire(null); }}
                disabled={commentLoading}
                aria-invalid={!!erreurCommentaire || undefined}
                aria-describedby={erreurCommentaire ? 'comment-erreur' : undefined}
              />
              <p className="text-xs text-muted-foreground text-end">
                {commentContent.length} / 500 {t('common.characters', 'caractères')}
              </p>
              <SaisieConserveeAvis visible={commentaireRestaure} />
              {erreurCommentaire && <p id="comment-erreur" role="alert" className="text-sm text-destructive">{erreurCommentaire}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowCommentModal(false);
                setCommentContent('');
                oublierCommentaire();
              }}
              disabled={commentLoading}
            >
              {t('oeuvredetailpage.annuler', 'Annuler')}
            </Button>
            <Button
              onClick={handleSubmitComment}
              disabled={!commentContent.trim() || commentContent.length > 500 || commentLoading}
            >
              {commentLoading ? (
                <>
                  <Loader2 className="h-4 w-4 me-2 animate-spin" />
                  {t('oeuvredetailpage.envoi', 'Envoi...')}
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 me-2" />
                  {t('oeuvredetailpage.envoyer', 'Envoyer')}
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de partage / recommandation */}
      <Dialog open={showShareModal} onOpenChange={setShowShareModal}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('oeuvredetailpage.recommander', 'Recommander cette œuvre')}</DialogTitle>
            <DialogDescription>
              {t('oeuvredetailpage.partager_desc', 'Partagez cette œuvre sur vos réseaux')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 py-4">
            <Button variant="outline" className="w-full" asChild>
              <a href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(window.location.href)}`} target="_blank" rel="noopener noreferrer">
                Facebook
              </a>
            </Button>
            <Button variant="outline" className="w-full" asChild>
              <a href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(getLocalizedText(oeuvre?.titre, lang) + ' - ')}${encodeURIComponent(window.location.href)}`} target="_blank" rel="noopener noreferrer">
                Twitter / X
              </a>
            </Button>
            <Button variant="outline" className="w-full" asChild>
              <a href={`https://wa.me/?text=${encodeURIComponent(getLocalizedText(oeuvre?.titre, lang) + ' ' + window.location.href)}`} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
            </Button>
            <Button variant="outline" className="w-full" onClick={() => { navigator.clipboard.writeText(window.location.href); setShowShareModal(false); }}>
              {t('common.copyLink', 'Copier le lien')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Footer />
    </div>
  );
};

export default OeuvreDetailPage;