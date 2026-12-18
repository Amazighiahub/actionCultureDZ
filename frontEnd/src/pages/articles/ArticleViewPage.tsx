// pages/articles/ArticleViewPage.tsx
import { SaisieConserveeAvis, useSaisieConservee } from '@/hooks/useSaisieConservee';
import { echecCommentaire } from '@/utils/envoiCommentaire';
import CouvertureAuto from '@/components/article/CouvertureAuto';
import { directionTexte, paragrapheNettoye } from '@/utils/directionTexte';
import { classesBlocTexte, formeDuBloc, ressembleAPoeme } from '@/utils/poeme';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useRetour } from '@/hooks/useRetour';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle } from
"@/components/ui/dialog";
import {
  ArrowLeft,
  Calendar,
  Clock,
  Share2,
  Heart,
  MessageCircle,
  Printer,
  CheckCircle,
  Award,
  Globe,
  FileText,
  Loader2,
  Star,
  ChevronUp,
  Send,
  Image as ImageIcon,
  GitPullRequestArrow } from
'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import ImagesReseaux from '@/components/shared/ImagesReseaux';
import { slugify } from '@/utils/slug';

// Services
import { oeuvreService } from '@/services/oeuvre.service';
import { LiensDuContenu } from '@/components/shared/LiensExternes';
import { articleBlockService } from '@/services/articleBlock.service';
import { useFavoriCheck } from '@/hooks/useFavoris';
import { commentaireService } from '@/services/commentaire.service';
import ActionsCommentaire from '@/components/shared/ActionsCommentaire';
import { Pencil } from 'lucide-react';
import { authService } from '@/services/auth.service';
import { getAssetUrl } from '@/helpers/assetUrl';
import SEOHead, { buildArticleJsonLd, buildBreadcrumbJsonLd } from '@/components/SEOHead';
import { getContexteArticle, cleSectionPatrimoine, type ContexteArticle } from '@/services/patrimoineArticles.service';
import { getAllowedEmbedUrl } from '@/utils/safeUrl';
import { blocDansLaLangue, langueOrigine, languesTraduites, LANGUES_ARTICLE } from '@/utils/traductionBlocs';
import '@/styles/article-magazine.css';
import PropositionsArticle from '@/components/article/PropositionsArticle';
import { useAuth } from '@/hooks/useAuth';

// Types
import type { Oeuvre } from '@/types/models/oeuvre.types';
import type { ArticleBlock } from '@/types/models/articles.types';
import type { Commentaire } from '@/types/models/tracking.types';
import type { Article, ArticleScientifique } from '@/types/models/oeuvres-specialisees.types';

// Helpers pour gérer les types d'articles
import { useTranslation } from "react-i18next";
import { useShare } from '@/hooks/useShare';
import { useFormatDate } from '@/hooks/useFormatDate';
import { getLocalizedText } from '@/utils/getLocalizedText';type ArticleData =
{type: 'article';data: Article;} |
{type: 'article_scientifique';data: ArticleScientifique;} |
{type: 'none';data: null;};
import Header from '@/components/Header';
import { useInviterConnexion } from '@/hooks/useInviterConnexion';
import { idFromSlug, oeuvrePath } from '@/utils/slug';
import { messageErreurServeur } from '@/utils/erreurServeur';
// Nom de chaque langue écrit dans cette langue (liste commune, audit V11 COD-6)
import { nomLangue } from '@/types/common/multilingual.types';

import LectureAudio from '@/components/article/LectureAudio';
function getArticleData(oeuvre: Oeuvre, isScientific: boolean): ArticleData {
  if (isScientific && oeuvre?.ArticleScientifique) {
    return { type: 'article_scientifique', data: oeuvre.ArticleScientifique };
  } else if (!isScientific && oeuvre?.Article) {
    return { type: 'article', data: oeuvre.Article };
  }
  return { type: 'none', data: null };
}

const articleHelpers = {
  // Propriétés communes
  getResume: (articleData: ArticleData): string | undefined => {
    switch (articleData.type) {
      case 'article':
        return articleData.data.resume;
      case 'article_scientifique':
        return articleData.data.resume;
      default:
        return undefined;
    }
  },

  // Propriétés spécifiques aux articles normaux
  getAuteur: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article' ? articleData.data.auteur : undefined;
  },

  getSousTitre: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article' ? articleData.data.sous_titre : undefined;
  },

  getSource: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article' ? articleData.data.source : undefined;
  },

  isFactChecked: (articleData: ArticleData): boolean => {
    return articleData.type === 'article' ? articleData.data.fact_checked : false;
  },

  // Propriétés spécifiques aux articles scientifiques
  getJournal: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.journal : undefined;
  },

  isPeerReviewed: (articleData: ArticleData): boolean => {
    return articleData.type === 'article_scientifique' ? articleData.data.peer_reviewed : false;
  },

  isOpenAccess: (articleData: ArticleData): boolean => {
    return articleData.type === 'article_scientifique' ? articleData.data.open_access : false;
  },

  getDoi: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.doi : undefined;
  },

  getVolume: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.volume : undefined;
  },

  getNumero: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.numero : undefined;
  },

  getPages: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.pages : undefined;
  },

  getIssn: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.issn : undefined;
  },

  getImpactFactor: (articleData: ArticleData): number | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.impact_factor : undefined;
  },

  getCitationApa: (articleData: ArticleData): string | undefined => {
    return articleData.type === 'article_scientifique' ? articleData.data.citation_apa : undefined;
  }
};

// Composant de barre de progression de lecture
const ReadingProgress: React.FC = () => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    // Un calcul par image affichée (requestAnimationFrame) au lieu d'un à chaque événement de
    // défilement ; page plus courte que l'écran : 0 (avant : division par zéro)
    let image = 0;
    const updateProgress = () => {
      if (image) return;
      image = requestAnimationFrame(() => {
        image = 0;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        setProgress(docHeight > 0 ? Math.min(100, Math.max(0, window.scrollY / docHeight * 100)) : 0);
      });
    };

    window.addEventListener('scroll', updateProgress, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateProgress);
      if (image) cancelAnimationFrame(image);
    };
  }, []);

  return (
    <div className="fixed top-0 start-0 end-0 z-50 h-1 bg-background">
      <div
        className="h-full bg-primary transition-all duration-150"
        style={{ width: `${progress}%` }} />
      
    </div>);

};



const ArticleViewPage: React.FC = () => {
  const { id } = useParams<{id: string;}>();
  const navigate = useNavigate();
  // Retour sûr : rubrique « /oeuvres » si la personne est arrivée directement sur cette page
  const retour = useRetour('/oeuvres');
  const inviterConnexion = useInviterConnexion();

  // États
  // image_url : image principale ajoutée par le serveur (OeuvreDTO._addComputedFields), absente du type Oeuvre
  const [oeuvre, setOeuvre] = useState<(Oeuvre & { image_url?: string }) | null>(null);
  const [blocks, setBlocks] = useState<ArticleBlock[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Image prête à publier sur Instagram / Facebook (comme pour les œuvres)
  const [imagesOpen, setImagesOpen] = useState(false);
  const [commentaires, setCommentaires] = useState<Commentaire[]>([]);
  const [showComments, setShowComments] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [scrollToTop, setScrollToTop] = useState(false);

  // États pour le système de commentaires amélioré
  const [showCommentModal, setShowCommentModal] = useState(false);
  const [commentContent, setCommentContent] = useState('');
  const [commentLoading, setCommentLoading] = useState(false);
  const [replyToComment, setReplyToComment] = useState<number | null>(null);
  const [contexte, setContexte] = useState<ContexteArticle | null>(null);
  // Lien d'une notification (?proposition=…) : ouvre la proposition à examiner
  const [searchParams] = useSearchParams();
  const propositionAOuvrir = parseInt(searchParams.get('proposition') || '', 10) || null;
  const { user, isAdmin } = useAuth();
  const { t, i18n } = useTranslation();
  const { formatDate: hookFormatDate } = useFormatDate();

  const articleId = idFromSlug(id) ?? 0;
  // Favori : outil commun (vérification, ajout/retrait, message, invitation à se connecter)
  const { isFavorite, toggle: handleToggleFavorite } = useFavoriCheck('oeuvre', articleId);
  // Commentaire : erreur dans la fenêtre (avant : bandeau de 5 s avec le texte brut, audit V11 FRM-14) et
  // texte conservé si la session expire pendant l'écriture, fenêtre rouverte au retour (FRM-23)
  const [erreurCommentaire, setErreurCommentaire] = useState<string | null>(null);
  const { restauree: commentaireRestaure, oublier: oublierCommentaire } = useSaisieConservee({
    cle: articleId ? `commentaire-article:${articleId}` : null,
    valeur: { texte: commentContent, parent: replyToComment },
    restaurer: (v) => { setCommentContent(v.texte || ''); setReplyToComment(v.parent ?? null); setShowCommentModal(true); },
    actif: showCommentModal && !!commentContent.trim(),
  });
  // Adresse lisible et partageable : /articles/40 -> /articles/40-titre-de-l-article
  useEffect(() => {
    if (!oeuvre || ![4, 5].includes(oeuvre.id_type_oeuvre as number)) return;
    const canonique = oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre, 4);
    if (`/articles/${id}` !== canonique) navigate(canonique + window.location.search + window.location.hash, { replace: true });
  }, [oeuvre, id, navigate]);
  const isScientific = oeuvre?.id_type_oeuvre === 5;
  const articleData = oeuvre ? getArticleData(oeuvre, isScientific) : { type: 'none' as const, data: null };

  // Vérifier l'authentification
  useEffect(() => {
    setIsAuthenticated(authService.isAuthenticated());
  }, []);

  // Gérer le bouton retour en haut
  useEffect(() => {
    const handleScroll = () => {
      setScrollToTop(window.scrollY > 300);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Charger l'article et ses blocs
  useEffect(() => {
    if (articleId) {
      loadArticle();
      // Lieux et personnalités auxquels l'article est relié (fil en haut, liens en bas)
      getContexteArticle(articleId).then(setContexte);
    }
  }, [articleId]);

  // Changement de langue : titre et chapeau rechargés dans la nouvelle langue (les blocs, eux,
  // portent déjà toutes leurs traductions)
  const langueChargee = useRef(i18n.language);
  useEffect(() => {
    if (!articleId || langueChargee.current === i18n.language) return;
    langueChargee.current = i18n.language;
    oeuvreService.getOeuvreById(articleId).then(res => { if (res.success && res.data) setOeuvre(res.data); });
  }, [articleId, i18n.language]);


  const loadArticle = async () => {
    try {
      setLoading(true);

      // Charger l'œuvre
      const oeuvreResponse = await oeuvreService.getOeuvreById(articleId);

      if (!oeuvreResponse.success || !oeuvreResponse.data) {
        throw new Error(t('articles_articleviewpage.article_introuvable', 'Article introuvable'));
      }

      const oeuvreData = oeuvreResponse.data;

      // Vérifier que c'est bien un article
      if (oeuvreData.id_type_oeuvre !== 4 && oeuvreData.id_type_oeuvre !== 5) {
        navigate(`/oeuvres/${articleId}`);
        return;
      }

      setOeuvre(oeuvreData);

      // Extraire l'ID spécifique de l'article (pas l'oeuvreId)
      const isScientificType = oeuvreData.id_type_oeuvre === 5;
      const specificArticleId = isScientificType
        ? oeuvreData.ArticleScientifique?.id_article_scientifique
        : oeuvreData.Article?.id_article;


      // Charger les blocs avec l'ID spécifique de l'article
      const blocksResponse = specificArticleId
        ? await articleBlockService.getBlocksByArticle(
            specificArticleId,
            isScientificType ? 'article_scientifique' : 'article'
          )
        : { success: false, data: [] as ArticleBlock[] };

      if (blocksResponse.success && blocksResponse.data) {
        setBlocks(blocksResponse.data.sort((a, b) => (a.ordre || 0) - (b.ordre || 0)));
      }

      await chargerCommentaires();

      // Tracker la vue
      oeuvreService.trackView(articleId);

    } catch (err: unknown) {
      console.error('Erreur chargement article:', err);
      setError(messageErreurServeur(err, t('errors.loadingFailed', 'Erreur lors du chargement')));
    } finally {
      setLoading(false);
    }
  };


  const share = useShare();
  const handleShare = () => share({ title: oeuvre?.titre || 'Article' });

  const handlePrint = () => {
    window.print();
  };

  const scrollToTopFunc = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Fonctions pour le système de commentaires
  // (la réponse est paginée : en attendant un tableau, aucun commentaire d'article ne s'affichait)
  async function chargerCommentaires() {
    const reponse = await commentaireService.getCommentairesOeuvre(articleId);
    if (reponse.success && reponse.data) {
      setCommentaires((reponse.data.items || []) as unknown as Commentaire[]);
    }
  }

  const handleSubmitComment = async () => {
    if (!oeuvre || !commentContent.trim()) return;

    setCommentLoading(true);
    setErreurCommentaire(null);
    try {
      const result = await commentaireService.createCommentaireOeuvre(oeuvre.id_oeuvre, {
        contenu: commentContent.trim(),
        commentaire_parent_id: replyToComment || undefined
      });

      if (result.success && result.data) {
        if (replyToComment) {
          // Si c'est une réponse, mettre à jour le commentaire parent
          setCommentaires((prevComments) =>
          prevComments.map((comment) => {
            if (comment.id_commentaire === replyToComment) {
              return {
                ...comment,
                Reponses: [...(comment.Reponses || []), result.data as Commentaire]
              };
            }
            return comment;
          })
          );
        } else {
          // Si c'est un nouveau commentaire, l'ajouter au début
          setCommentaires((prevComments) => [result.data as Commentaire, ...prevComments]);
        }

        setCommentContent('');
        setShowCommentModal(false);
        setReplyToComment(null);
        oublierCommentaire();
      } else {
        setErreurCommentaire(echecCommentaire(result, t).erreur || null);
      }
    } catch (err) {
      setErreurCommentaire(echecCommentaire(err, t).erreur || null);
    } finally {
      setCommentLoading(false);
    }
  };

  const openCommentModal = (parentId: number | null = null) => {
    if (!isAuthenticated) {
      inviterConnexion(t('auth.loginToComment', 'Connectez-vous pour commenter'));
      return;
    }

    setReplyToComment(parentId);
    setShowCommentModal(true);
    setCommentContent('');
    setErreurCommentaire(null);
  };

  // Texte des blocs dans la langue du visiteur (texte d'origine là où la traduction manque)
  const blocsLangue = useMemo(() => blocks.map(b => blocDansLaLangue(b, i18n.language)), [blocks, i18n.language]);
  // Langues dans lesquelles l'article peut se lire (texte d'origine + traductions)
  const languesLecture = useMemo(() => {
    if (!blocks.length) return [];
    const dispo = new Set([langueOrigine(blocks), ...languesTraduites(blocks)]);
    return LANGUES_ARTICLE.filter(l => dispo.has(l));
  }, [blocks]);

  // Calculer les statistiques
  const contentStats = {
    wordCount: blocks.reduce((acc, block) => {
      if (block.type_block === 'text' && block.contenu) {
        return acc + block.contenu.split(/\s+/).length;
      }
      return acc;
    }, 0),
    readingTime: Math.ceil(
      blocks.reduce((acc, block) => {
        if (block.type_block === 'text' && block.contenu) {
          return acc + block.contenu.split(/\s+/).length;
        }
        return acc;
      }, 0) / 250
    )
  };

  // Extraire les contributeurs
  interface ContributeurInfo {
    id?: number;
    nom: string;
    role: string;
    principal: boolean;
    photo?: string;
    organisation?: string;
  }

  const extractContributeurs = (): ContributeurInfo[] => {
    const contributeurs: ContributeurInfo[] = [];

    if (oeuvre?.OeuvreIntervenants) {
      oeuvre.OeuvreIntervenants.forEach((oi) => {
        if (oi.Intervenant) {
          contributeurs.push({
            nom: `${getLocalizedText(oi.Intervenant.prenom)} ${getLocalizedText(oi.Intervenant.nom)}`,
            // nom_type est multilingue côté serveur ; « nom » n'existait pas : toujours « Contributeur »
            role: getLocalizedText(oi.TypeUser?.nom_type, i18n.language) || 'Contributeur',
            principal: oi.role_principal,
            photo: oi.Intervenant.photo_url,
            organisation: oi.Intervenant.organisation
          });
        }
      });
    }

    return contributeurs.sort((a, b) => {
      if (a.principal && !b.principal) return -1;
      if (!a.principal && b.principal) return 1;
      return 0;
    });
  };

  const formatDate = (date?: string) => {
    if (!date) return t('common.dateUndefined', 'Date non définie');

    return hookFormatDate(date, {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  };

  // Photo d'ouverture : le premier bloc, s'il s'agit d'une image en pleine largeur
  // (une image « centrée » ou « flottante », un portrait par exemple, reste dans le texte)
  const blocOuverture = blocsLangue[0]?.type_block === 'image' && blocsLangue[0].media
    && ['full-width', 'full', undefined].includes(blocsLangue[0].metadata?.layout) ? blocsLangue[0] : null;
  const blocsCorps = blocOuverture ? blocsLangue.slice(1) : blocsLangue;
  // Article sans aucun bloc de texte (texte saisi dans le seul « résumé ») : le résumé devient le corps.
  // Avant, la page restait vide alors que le texte existait (ex. un poème écrit dans le résumé).
  const texteDansBlocs = blocsCorps.some(b => ['text', 'heading', 'citation', 'list', 'table'].includes(b.type_block)
    && (!!String(b.contenu ?? '').trim() || !!b.contenu_json));
  const resumeArticle = !isScientific ? articleHelpers.getResume(articleData)?.trim() : undefined;
  const resumeEnCorps = !texteDansBlocs && resumeArticle ? resumeArticle : undefined;
  // Sens d'écriture du texte affiché (arabe : de droite à gauche, quelle que soit la langue du site)
  const sensContenu = directionTexte([
    typeof oeuvre?.titre === 'string' ? oeuvre.titre : '',
    ...blocsCorps.filter(b => b.type_block === 'text' || b.type_block === 'heading').slice(0, 6).map(b => b.contenu),
    resumeEnCorps,
  ]);
  const langueContenu = sensContenu === 'rtl' ? 'ar' : undefined;
  // Lettrine : pas en arabe (elle détachait la première lettre du mot, alors que les lettres se lient)
  // (seulement sur un texte normal : sur un poème ou un proverbe, la lettre agrandie casserait la ligne)
  const premierTexte = sensContenu === 'rtl' ? -1 : blocsCorps.findIndex(b => b.type_block === 'text' && !!b.contenu);
  const lettrine = (index: number, block: ArticleBlock) => index === premierTexte && !formeDuBloc(block.metadata);

  // Mise en page des images : valeurs de l'éditeur (pleine largeur, centrée, flottante).
  // « À gauche » veut dire à gauche dans toutes les langues, comme dans l'aperçu de l'éditeur
  // (avant, en arabe, l'image « à gauche » partait à droite : début du sens de lecture).
  const classeFigure = (layout?: string) => ({
    'full-width': 'mag-large', full: 'mag-large', 'float-left': 'mag-flottante-gauche', 'float-right': 'mag-flottante-droite'
  } as Record<string, string>)[layout || 'full-width'] || '';

  // Rendu des blocs
  const renderBlock = (block: ArticleBlock, index: number) => {
    const cle = block.id_block || index;
    switch (block.type_block) {
      case 'heading': {
        // Le titre de l'article est le h1 : les intertitres commencent au h2
        const niveau = Math.min(Math.max(Number(block.metadata?.level) || 2, 2), 4);
        const HeadingTag = `h${niveau}` as keyof JSX.IntrinsicElements;
        return <HeadingTag key={cle} dir="auto">{block.contenu}</HeadingTag>;
      }

      case 'text':
        return (
          <p key={cle} dir="auto" className={[classesBlocTexte(block.metadata), lettrine(index, block) ? 'mag-premier' : ''].filter(Boolean).join(' ') || undefined}>
            {/* Sans les retours à la ligne en trop au début et à la fin (grands blancs entre les paragraphes) */}
            {paragrapheNettoye(block.contenu)}
          </p>);

      case 'image':
        return block.media ?
        <figure key={cle} className={`mag-figure ${classeFigure(block.metadata?.layout)}`}>
            <img src={getAssetUrl(block.media.url, { width: 1200 })} alt={block.metadata?.caption || ''} loading="lazy" decoding="async" />
            {block.metadata?.caption && <figcaption dir="auto">{block.metadata.caption}</figcaption>}
          </figure> :
        null;

      case 'video':
      case 'embed': {
        // Adresse vérifiée (https, hôte autorisé) : aucun HTML du bloc n'est injecté
        const src = getAllowedEmbedUrl(block.contenu);
        return src ?
        <div key={cle} className="mag-video">
            <iframe
            src={src}
            title={block.metadata?.caption || t('article.video', 'Vidéo')}
            allowFullScreen
            loading="lazy"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            referrerPolicy="strict-origin-when-cross-origin" />
          </div> :
        null;
      }

      case 'citation':
        return (
          <blockquote key={cle} className="mag-citation">
            <p>{block.contenu}</p>
            {block.metadata?.author && <cite>{block.metadata.author}</cite>}
          </blockquote>);

      case 'list':
        return block.contenu_json ?
        block.metadata?.listType === 'ordered' ?
        <ol key={cle}>{block.contenu_json.map((item: string, idx: number) => <li key={idx}>{item}</li>)}</ol> :
        <ul key={cle}>{block.contenu_json.map((item: string, idx: number) => <li key={idx}>{item}</li>)}</ul> :
        null;

      case 'code':
        return (
          <pre key={cle} className="mag-code"><code>{block.contenu}</code></pre>);

      case 'separator':
        return <hr key={cle} className="mag-separateur" />;

      case 'table':
        return block.contenu_json ?
        <div key={cle} className="mag-tableau">
            <table>
              <thead>
                <tr>{block.contenu_json.headers.map((header: string, idx: number) => <th key={idx}>{header}</th>)}</tr>
              </thead>
              <tbody>
                {block.contenu_json.rows.map((row: string[], rowIdx: number) =>
              <tr key={rowIdx}>{row.map((cell: string, cellIdx: number) => <td key={cellIdx}>{cell}</td>)}</tr>
              )}
              </tbody>
            </table>
          </div> :
        null;

      default:
        return null;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-4" />
          <p className="text-lg text-muted-foreground">{t("articles_articleviewpage.chargement_larticle")}</p>
        </div>
      </div>);

  }

  if (error || !oeuvre) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        {/* Page introuvable : exclue de l'index (sinon page vide indexée) */}
        <SEOHead title={t('article.notFoundTitle', 'Article introuvable')} noindex />
        <Card className="max-w-md w-full">
          <CardContent className="p-6 text-center">
            <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">{t("articles_articleviewpage.article_introuvable")}</h3>
            <p className="text-muted-foreground mb-4">{error || t('article.notFound', "L'article demandé n'existe pas.")}</p>
            <Button onClick={() => navigate('/oeuvres')} variant="outline">{t("articles_articleviewpage.retour_aux_uvres")}

            </Button>
          </CardContent>
        </Card>
      </div>);

  }

  const contributeurs = extractContributeurs();
  // Compléter ou corriger l'article de quelqu'un d'autre : proposition validée par l'auteur ou l'administration
  const peutProposer = !!user && oeuvre.statut === 'publie' && user.id_user !== oeuvre.saisi_par && !isAdmin;
  // L'auteur et l'administration corrigent directement, même après la publication
  const peutModifier = !!user && (user.id_user === oeuvre.saisi_par || !!isAdmin);
  // Le résumé sert de chapeau seulement s'il n'est pas déjà affiché comme corps de l'article
  const chapeau = getLocalizedText(oeuvre.description)?.trim()
    || (!isScientific && !resumeEnCorps ? articleHelpers.getResume(articleData) : undefined);
  // Image pour les réseaux : l'image principale de l'article (première image), sinon une image sans photo
  const imagePartage = blocOuverture?.media?.url
    || blocsCorps.find(b => b.type_block === 'image' && b.media?.url)?.media?.url
    || (oeuvre.Media || []).find((m: { type_media?: string; url?: string }) => (m.type_media || 'image') === 'image' && m.url)?.url;
  const auteurPartage = articleHelpers.getAuteur(articleData)?.trim()
    || contributeurs.map(c => c.nom.trim()).filter(Boolean).slice(0, 3).join(', ');

  return (
    <div className="min-h-screen bg-background">
      {oeuvre && (
        <SEOHead
          title={getLocalizedText(oeuvre.titre, i18n.language) || 'Article'}
          description={getLocalizedText(oeuvre.description, i18n.language).substring(0, 160) || undefined}
          image={oeuvre.image_url || undefined}
          type="article"
          keywords={oeuvre.Tags?.map((tag) => getLocalizedText(tag.nom, i18n.language)) || []}
          jsonLd={[
            buildArticleJsonLd(oeuvre),
            buildBreadcrumbJsonLd([
              { name: 'Accueil', url: '/' },
              { name: 'Oeuvres', url: '/oeuvres' },
              { name: getLocalizedText(oeuvre.titre, i18n.language) || 'Article', url: oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre, 4) },
            ]),
          ]}
        />
      )}
      <ReadingProgress />
      {/* En-tête du site (navigation) ; la barre de lecture se colle juste en dessous */}
      <Header />

      {/* Barre de lecture, sous l'en-tête. Pas de « sticky » : avec overflow-x: hidden sur le body,
          elle ne restait pas collée et chevauchait le titre ; la barre de progression suit la lecture. */}
      <div className="bg-background border-b">
        <div className="container max-w-4xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => retour()}
              className="gap-2">
              
              <ArrowLeft className="h-4 w-4 rtl:-scale-x-100" />{t("articles_articleviewpage.retour")}

            </Button>
            
            <div className="flex items-center gap-2">
              <Button
                size="icon"
                variant="ghost"
                onClick={handleToggleFavorite}
                aria-pressed={isFavorite}
                aria-label={t("articles_articleviewpage.title_ajouter_aux_favoris")}
                title={t("articles_articleviewpage.title_ajouter_aux_favoris")}>
                
                <Heart className={`h-4 w-4 ${isFavorite ? 'fill-red-500 text-red-500' : ''}`} />
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={t("articles_articleviewpage.title_partager")}
                    title={t("articles_articleviewpage.title_partager")}>
                    <Share2 className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={handleShare}>
                    <Share2 className="h-4 w-4 me-2" aria-hidden="true" />
                    {t('share.lien', 'Partager le lien')}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setImagesOpen(true)}>
                    <ImageIcon className="h-4 w-4 me-2 text-pink-600" aria-hidden="true" />
                    {t('share.images.menu', 'Image Instagram / Facebook')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <ImagesReseaux open={imagesOpen} onOpenChange={setImagesOpen}
                contenu={{ titre: getLocalizedText(oeuvre.titre, i18n.language), sousTitre: auteurPartage || undefined, image: imagePartage ? getAssetUrl(imagePartage) : undefined }}
                lien={`${window.location.origin}${oeuvrePath(oeuvre.id_oeuvre, oeuvre.titre, 4)}`}
                resume={chapeau || resumeArticle || undefined}
                nomFichier={`taladz-${slugify(getLocalizedText(oeuvre.titre, 'fr')) || 'article'}`}
                etiquettes={[auteurPartage, ...((oeuvre as { Categories?: Array<{ nom?: unknown }> }).Categories || []).map((c) => getLocalizedText(c.nom, i18n.language)), getLocalizedText((oeuvre as { Langue?: { nom?: unknown } }).Langue?.nom, i18n.language)]} />
              {peutModifier &&
              <Button asChild size="sm" variant="outline" className="me-1">
                  <Link to={`/editer-article/${oeuvre.id_oeuvre}`}>
                    <Pencil className="h-4 w-4 sm:me-1.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('article_articleeditor.modifierArticle', 'Modifier l\'article')}</span>
                  </Link>
                </Button>
              }
              {peutProposer &&
              <Button asChild size="sm" variant="outline" className="me-1">
                  <Link to={`/articles/${oeuvre.id_oeuvre}/proposer`}>
                    <GitPullRequestArrow className="h-4 w-4 me-1.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('revisions.titre', 'Proposer une modification')}</span>
                    <span className="sm:hidden">{t('revisions.court', 'Modifier')}</span>
                  </Link>
                </Button>
              }
              <Button aria-label={t("articles_articleviewpage.title_imprimer")}
                size="icon"
                variant="ghost"
                onClick={handlePrint}
                title={t("articles_articleviewpage.title_imprimer")}>
                
                <Printer className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Article sans aucune image : couverture dessinée avec son titre (pas d'image inventée) */}
      {!blocOuverture?.media && !blocsCorps.some(b => b.type_block === 'image' && b.media) &&
        !(oeuvre.Media || []).some((m: { type_media?: string; url?: string }) => (m.type_media || 'image') === 'image' && m.url) &&
      <CouvertureAuto titre={getLocalizedText(oeuvre.titre, i18n.language)} auteur={articleHelpers.getAuteur(articleData) || undefined} rtl={sensContenu === 'rtl'} />
      }

      {/* Photo d'ouverture */}
      {blocOuverture?.media &&
      <figure className="mag-hero">
          <img src={getAssetUrl(blocOuverture.media.url, { width: 1600 })} alt={blocOuverture.metadata?.caption || ''} />
          {blocOuverture.metadata?.caption && <figcaption dir="auto">{blocOuverture.metadata.caption}</figcaption>}
        </figure>
      }

      {/* En-tête : fil (lieux, personnalités), titre, chapeau, signature */}
      <header className="mag-entete">
        <div className="mag-fil">
          {contexte && (contexte.lieux.length > 0 || contexte.personnalites.length > 0) ?
          <>
              {contexte.lieux.map((l) =>
            <Link key={`l${l.id_lieu}-${l.section_patrimoine}`} to={`/patrimoine/${l.id_lieu}`}>
                  {getLocalizedText(l.nom, i18n.language)} › {t(`patrimoine.sections.${cleSectionPatrimoine(l.section_patrimoine)}`)}
                </Link>
            )}
              {contexte.personnalites.map((p) =>
            <Link key={`p${p.id_intervenant}`} to={`/personnalites/${p.id_intervenant}`}>
                  {`${getLocalizedText(p.prenom, i18n.language)} ${getLocalizedText(p.nom, i18n.language)}`.trim()}
                </Link>
            )}
            </> :
          <span>{isScientific ? t('article.scientific', 'Article Scientifique') : t('article.article', 'Article')}</span>
          }
        </div>

        <h1 className="mag-titre" dir={sensContenu} lang={langueContenu}>{getLocalizedText(oeuvre.titre, i18n.language)}</h1>

        {languesLecture.length > 1 &&
        <nav className="mb-4 flex flex-wrap items-center gap-2 text-sm" aria-label={t('article.lireEn', 'Lire en')}>
            <span className="text-muted-foreground">{t('article.lireEn', 'Lire en')} :</span>
            {languesLecture.map(l =>
          <Button key={l} type="button" size="sm" variant={l === i18n.language ? 'default' : 'outline'} className="h-7 px-2 text-xs"
          aria-pressed={l === i18n.language} onClick={() => i18n.changeLanguage(l)}>
                {nomLangue(l)}
              </Button>
          )}
          </nav>
        }

        {articleHelpers.getSousTitre(articleData) &&
        <p className="mag-chapeau font-medium" dir="auto">{articleHelpers.getSousTitre(articleData)}</p>
        }
        {chapeau && <p className="mag-chapeau" dir="auto">{chapeau}</p>}

        <div className="mag-signature">
          {articleHelpers.getAuteur(articleData) &&
          <span className="mag-auteur">
              <span className="mag-initiale" aria-hidden="true">{articleHelpers.getAuteur(articleData)?.trim().charAt(0)}</span>
              {articleHelpers.getAuteur(articleData)}
            </span>
          }
          {oeuvre.annee_creation &&
          <span className="inline-flex items-center gap-1.5"><Calendar className="h-4 w-4" aria-hidden="true" />{oeuvre.annee_creation}</span>
          }
          <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4" aria-hidden="true" />{contentStats.readingTime} {t("articles_articleviewpage.min_lecture")}</span>
          {articleHelpers.isPeerReviewed(articleData) &&
          <Badge variant="secondary"><Award className="h-3 w-3 me-1" />{t("articles_articleviewpage.valu_par_les")}</Badge>
          }
          {articleHelpers.isOpenAccess(articleData) &&
          <Badge variant="secondary"><Globe className="h-3 w-3 me-1" />{t("articles_articleviewpage.accs_libre")}</Badge>
          }
          {articleHelpers.isFactChecked(articleData) &&
          <Badge variant="secondary"><CheckCircle className="h-3 w-3 me-1" />{t("articles_articleviewpage.vrifi")}</Badge>
          }
        </div>

        {/* Source/Journal */}
        {(articleHelpers.getSource(articleData) || articleHelpers.getJournal(articleData)) &&
        <p className="mt-3 text-sm text-muted-foreground">{t("articles_articleviewpage.publi_dans")}{' '}
            <span className="font-medium text-foreground">
              {articleHelpers.getJournal(articleData) || articleHelpers.getSource(articleData)}
            </span>
            {articleHelpers.getVolume(articleData) && ` • ${t('article.volume', 'Volume')} ${articleHelpers.getVolume(articleData)}`}
            {articleHelpers.getNumero(articleData) && ` • ${t('article.numero', 'Numéro')} ${articleHelpers.getNumero(articleData)}`}
            {articleHelpers.getPages(articleData) && ` • ${t('article.pages', 'Pages')} ${articleHelpers.getPages(articleData)}`}
          </p>
        }

        {/* Résumé d'un article scientifique (abstract) */}
        {isScientific && articleHelpers.getResume(articleData) &&
        <Card className="mt-8">
            <CardHeader>
              <CardTitle className="text-lg">{t("articles_articleviewpage.rsum")}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-base leading-relaxed">{articleHelpers.getResume(articleData)}</p>
            </CardContent>
          </Card>
        }
      </header>

      {/* Écouter le texte (lecture à voix haute) ; l'auteur peut l'ajouter (section Tamazight, 2026-11-20) */}
      <LectureAudio idOeuvre={Number(oeuvre.id_oeuvre)} medias={(oeuvre.Media || []) as Array<{ id_media?: number; url?: string; type_media?: string }>}
        peutModifier={peutModifier}
        onAjoute={() => { oeuvreService.getOeuvreById(articleId).then(res => { if (res.success && res.data) setOeuvre(res.data); }); }} />

      {/* Contenu de l'article */}
      <article className="mag-corps" dir={sensContenu} lang={langueContenu}>
        {blocsCorps.length > 0 && blocsCorps.map((block, index) => renderBlock(block, index))}
        {resumeEnCorps &&
        <p dir="auto" className={ressembleAPoeme(resumeEnCorps) ? 'mag-poeme' : undefined}>{paragrapheNettoye(resumeEnCorps)}</p>
        }
        {blocsCorps.length === 0 && !resumeEnCorps &&
        <div className="text-center py-12">
            <FileText className="h-16 w-16 mx-auto text-muted-foreground/50 mb-4" />
            <p className="text-xl text-muted-foreground">{t("articles_articleviewpage.contenu_cet_article")}</p>
          </div>
        }
      </article>

      {oeuvre?.id_oeuvre && <LiensDuContenu type="oeuvre" id={oeuvre.id_oeuvre} className="max-w-3xl mx-auto mt-10 px-4" />}

      {/* Retour vers les lieux et personnalités de l'article */}
      {contexte && (contexte.lieux.length > 0 || contexte.personnalites.length > 0) &&
      <nav className="mag-fin" aria-label={t('article.voirAussi', 'Voir aussi')}>
          <h2>{t('article.voirAussi', 'Voir aussi')}</h2>
          <div className="flex flex-wrap gap-2">
            {contexte.lieux.map((l) =>
          <Button key={`fl${l.id_lieu}-${l.section_patrimoine}`} asChild variant="outline" size="sm">
                <Link to={`/patrimoine/${l.id_lieu}`}>{getLocalizedText(l.nom, i18n.language)}</Link>
              </Button>
          )}
            {contexte.personnalites.map((p) =>
          <Button key={`fp${p.id_intervenant}`} asChild variant="outline" size="sm">
                <Link to={`/personnalites/${p.id_intervenant}`}>{`${getLocalizedText(p.prenom, i18n.language)} ${getLocalizedText(p.nom, i18n.language)}`.trim()}</Link>
              </Button>
          )}
          </div>
        </nav>
      }

      <main className="container max-w-4xl mx-auto px-4 py-8">
        {peutProposer &&
        <div className="mb-6 rounded-xl border border-dashed p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">{t('revisions.invitation', 'Vous connaissez ce sujet ? Complétez ou corrigez cet article : son auteur validera votre proposition.')}</p>
            <Button asChild variant="outline" size="sm">
              <Link to={`/articles/${oeuvre.id_oeuvre}/proposer`}><GitPullRequestArrow className="h-4 w-4 me-1.5" aria-hidden="true" />{t('revisions.titre', 'Proposer une modification')}</Link>
            </Button>
          </div>
        }

        <PropositionsArticle
          idOeuvre={oeuvre.id_oeuvre}
          blocsActuels={blocks}
          titreActuel={oeuvre.titre}
          descriptionActuelle={oeuvre.description}
          propositionAOuvrir={propositionAOuvrir}
          onAcceptee={() => { loadArticle(); getContexteArticle(articleId).then(setContexte); }} />

        {/* Informations bibliographiques */}
        {isScientific && articleData.type === 'article_scientifique' &&
        <Card className="mt-12">
            <CardHeader>
              <CardTitle>{t("articles_articleviewpage.informations_bibliographiques")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {articleHelpers.getDoi(articleData) &&
            <div>
                  <span className="font-medium">{t("articles_articleviewpage.doi")}</span>
                  <a
                href={`https://doi.org/${articleHelpers.getDoi(articleData)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline">
                
                    {articleHelpers.getDoi(articleData)}
                  </a>
                </div>
            }
              {articleHelpers.getIssn(articleData) &&
            <div>
                  <span className="font-medium">{t("articles_articleviewpage.issn")}</span>
                  <span>{articleHelpers.getIssn(articleData)}</span>
                </div>
            }
              {articleHelpers.getImpactFactor(articleData) &&
            <div>
                  <span className="font-medium">{t("articles_articleviewpage.impact_factor")}</span>
                  <span>{articleHelpers.getImpactFactor(articleData)}</span>
                </div>
            }
              {articleHelpers.getCitationApa(articleData) &&
            <div>
                  <p className="font-medium mb-2">{t("articles_articleviewpage.citation_apa")}</p>
                  <Card className="bg-muted">
                    <CardContent className="p-4">
                      <p className="text-sm font-mono">
                        {articleHelpers.getCitationApa(articleData)}
                      </p>
                    </CardContent>
                  </Card>
                </div>
            }
            </CardContent>
          </Card>
        }

        {/* Contributeurs */}
        {contributeurs.length > 0 &&
        <Card className="mt-12">
            <CardHeader>
              <CardTitle>{t("articles_articleviewpage.contributeurs")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                {contributeurs.map((contributeur) =>
              <div key={contributeur.id || contributeur.nom} className="flex items-center gap-4">
                    <Avatar>
                      <AvatarImage src={contributeur.photo} />
                      <AvatarFallback>
                        {contributeur.nom.split(' ').map((n: string) => n[0]).join('')}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1">
                      <p className="font-medium">{contributeur.nom}</p>
                      <p className="text-sm text-muted-foreground">
                        {contributeur.role}
                        {contributeur.organisation && ` • ${contributeur.organisation}`}
                      </p>
                    </div>
                    {contributeur.principal &&
                <Badge variant="secondary">{t("articles_articleviewpage.principal")}</Badge>
                }
                  </div>
              )}
              </div>
            </CardContent>
          </Card>
        }

        {/* Section commentaires améliorée */}
        <Card className="mt-12">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5" />{t("articles_articleviewpage.commentaires")} ({commentaires.length})
              </CardTitle>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowComments(!showComments)}>
                  
                  {showComments ? t('common.hide', 'Masquer') : t('common.show', 'Afficher')}
                </Button>
                <Button
                  size="sm"
                  onClick={() => openCommentModal()}>
                  
                  <MessageCircle className="h-4 w-4 me-2" />{t("articles_articleviewpage.commenter")}

                </Button>
              </div>
            </div>
          </CardHeader>
          {showComments &&
          <CardContent>
              {commentaires.length > 0 ?
            <div className="space-y-6">
                  {commentaires.map((comment) =>
              <div key={comment.id_commentaire} className="border-b last:border-0 pb-6 last:pb-0">
                      <div className="flex items-start space-x-4 rtl:space-x-reverse">
                        <Avatar>
                          <AvatarImage
                      src={comment.User?.photo_url}
                      alt={`${getLocalizedText(comment.User?.prenom)} ${getLocalizedText(comment.User?.nom)}`} />
                    
                          <AvatarFallback>
                            {getLocalizedText(comment.User?.prenom)?.[0]}{getLocalizedText(comment.User?.nom)?.[0]}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1">
                          <div className="flex items-start justify-between">
                            <div>
                              <h4 className="font-semibold">
                                {comment.User ? `${getLocalizedText(comment.User.prenom)} ${getLocalizedText(comment.User.nom)}` : 'Utilisateur'}
                              </h4>
                              <p className="text-sm text-muted-foreground">
                                {formatDate(comment.date_creation)}
                              </p>
                            </div>
                            <ActionsCommentaire commentaire={comment} onChange={chargerCommentaires} />
                            {comment.note_qualite &&
                      <div className="flex items-center space-x-1 rtl:space-x-reverse">
                                {[...Array(5)].map((_, i) =>
                        <Star
                          key={i}
                          className={`h-4 w-4 ${
                          i < Math.floor(comment.note_qualite!) ?
                          'fill-yellow-400 text-yellow-400' :
                          'text-muted-foreground/40'}`
                          } />

                        )}
                              </div>
                      }
                          </div>
                          <p className="mt-3 text-sm leading-relaxed">{comment.contenu}</p>
                          
                          <Button
                      variant="ghost"
                      size="sm"
                      className="mt-2 text-xs"
                      onClick={() => openCommentModal(comment.id_commentaire)}>
                      
                            <MessageCircle className="h-3 w-3 me-1" />{t("articles_articleviewpage.rpondre")}

                    </Button>

                          {/* Afficher les réponses */}
                          {comment.Reponses && comment.Reponses.length > 0 &&
                    <div className="mt-4 ms-8 space-y-4">
                              {comment.Reponses.map((reponse) =>
                      <div key={reponse.id_commentaire} className="flex items-start space-x-3 rtl:space-x-reverse">
                                  <Avatar className="h-8 w-8">
                                    <AvatarImage src={reponse.User?.photo_url} />
                                    <AvatarFallback className="text-xs">
                                      {getLocalizedText(reponse.User?.prenom)?.[0]}{getLocalizedText(reponse.User?.nom)?.[0]}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="flex-1">
                                    <div className="flex items-center gap-2">
                                      <p className="text-sm font-medium">
                                        {getLocalizedText(reponse.User?.prenom)} {getLocalizedText(reponse.User?.nom)}
                                      </p>
                                      <span className="text-xs text-muted-foreground">
                                        {formatDate(reponse.date_creation)}
                                      </span>
                                      <ActionsCommentaire commentaire={reponse} onChange={chargerCommentaires} />
                                    </div>
                                    <p className="text-sm mt-1">{reponse.contenu}</p>
                                  </div>
                                </div>
                      )}
                            </div>
                    }
                        </div>
                      </div>
                    </div>
              )}
                </div> :

            <div className="text-center py-12">
                  <MessageCircle className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
                  <p className="text-muted-foreground">{t("articles_articleviewpage.aucun_commentaire_pour")}

              </p>
                </div>
            }
            </CardContent>
          }
        </Card>

        {/* Catégories et tags */}
        {(oeuvre.Categories && oeuvre.Categories.length > 0 ||
        oeuvre.Tags && oeuvre.Tags.length > 0) &&
        <Card className="mt-12">
            <CardHeader>
              <CardTitle>{t("articles_articleviewpage.classification")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {oeuvre.Categories && oeuvre.Categories.length > 0 &&
            <div>
                  <p className="text-sm font-medium mb-2">{t("articles_articleviewpage.catgories")}</p>
                  <div className="flex flex-wrap gap-2">
                    {oeuvre.Categories.map((cat) =>
                <Badge key={cat.id_categorie} variant="secondary">
                        {cat.nom}
                      </Badge>
                )}
                  </div>
                </div>
            }
              {oeuvre.Tags && oeuvre.Tags.length > 0 &&
            <div>
                  <p className="text-sm font-medium mb-2">{t("articles_articleviewpage.tags")}</p>
                  <div className="flex flex-wrap gap-2">
                    {oeuvre.Tags.map((tag) =>
                <Badge key={tag.id_tag} variant="outline">
                        #{getLocalizedText(tag.nom, i18n.language)}
                      </Badge>
                )}
                  </div>
                </div>
            }
            </CardContent>
          </Card>
        }
      </main>

      {/* Bouton retour en haut */}
      {scrollToTop &&
      <Button
        className="fixed bottom-6 end-6 z-50 rounded-full shadow-lg"
        size="icon"
        aria-label={t('common.backToTop', 'Retour en haut')}
        onClick={scrollToTopFunc}>
        
          <ChevronUp className="h-4 w-4" />
        </Button>
      }

      {/* Modal d'ajout de commentaire */}
      <Dialog open={showCommentModal} onOpenChange={setShowCommentModal}>
        <DialogContent className="sm:max-w-[525px]">
          <DialogHeader>
            <DialogTitle>
              {replyToComment ? t('article.replyToComment', 'Répondre au commentaire') : t('article.addComment', 'Ajouter un commentaire')}
            </DialogTitle>
            <DialogDescription>{t("articles_articleviewpage.partagez_votre_avis")}

            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="comment">{t("articles_articleviewpage.votre_commentaire")}</Label>
              <Textarea
                id="comment"
                placeholder={t("articles_articleviewpage.placeholder_crivez_votre_commentaire")}
                className="min-h-[120px] resize-none"
                value={commentContent}
                onChange={(e) => { setCommentContent(e.target.value); setErreurCommentaire(null); }}
                disabled={commentLoading}
                aria-invalid={!!erreurCommentaire || undefined}
                aria-describedby={erreurCommentaire ? 'article-comment-erreur' : undefined} />

              <p className="text-xs text-muted-foreground text-end">
                {commentContent.length} / 500 {t('common.characters', 'caractères')}
              </p>
              <SaisieConserveeAvis visible={commentaireRestaure} />
              {erreurCommentaire && <p id="article-comment-erreur" role="alert" className="text-sm text-destructive">{erreurCommentaire}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setShowCommentModal(false);
                setCommentContent('');
                setReplyToComment(null);
                oublierCommentaire();
              }}
              disabled={commentLoading}>{t("articles_articleviewpage.annuler")}


            </Button>
            <Button
              onClick={handleSubmitComment}
              disabled={!commentContent.trim() || commentContent.length > 500 || commentLoading}>
              
              {commentLoading ?
              <>
                  <Loader2 className="h-4 w-4 me-2 animate-spin" />{t("articles_articleviewpage.envoi")}

              </> :

              <>
                  <Send className="h-4 w-4 me-2" />{t("articles_articleviewpage.envoyer")}

              </>
              }
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
        </div>);


};

export default ArticleViewPage;