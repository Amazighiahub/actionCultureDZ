import type { TagMotCle, Editeur, TypeOeuvre, Langue, Categorie, Materiau, Technique } from '@/types/models/references.types';
import type { ArticleBlock, ArticleFormData } from '@/types/models/articles.types';
import type {
  IntervenantExistant,
  NouvelIntervenant,
  ContributeurOeuvre,
  EditeurOeuvre,
} from '@/types/api/oeuvre-creation.types';
import { TypeUser } from '@/types/models/type-user.types';

// Type pour les médias
export interface MediaUpload {
  id: string;
  file: File;
  preview?: string;
  type: 'image' | 'video' | 'audio' | 'document';
  isPrincipal: boolean;
  titre?: string;
  description?: string;
  uploadProgress?: number;
}

// Type pour les métadonnées étendues
export interface ExtendedMetadata {
  types_oeuvres?: TypeOeuvre[];
  langues?: Langue[];
  categories?: Categorie[];
  materiaux?: Materiau[];
  techniques?: Technique[];
  editeurs?: Editeur[];
  tags?: TagMotCle[];
  types_users?: TypeUser[];
}

// Un titre de l'album (musique)
export interface PisteAlbum {
  titre: string;
  duree?: string;
  compositeur?: string;
}

// Type pour le formulaire
export interface FormData {
  // Champs généraux
  titre: { fr: string; ar: string; en: string; 'tz-ltn'?: string; 'tz-tfng'?: string };
  description: { fr: string; ar: string; en: string; 'tz-ltn'?: string; 'tz-tfng'?: string };
  id_type_oeuvre: number;
  id_langue: number;
  annee_creation?: number;
  prix?: number;
  /** Vente : prix pour l'étranger (€), liens d'achat, commande sur Tala DZ */
  prix_eur?: number;
  liens_achat?: { libelle: string; url: string }[];
  vente_sur_site?: boolean;
  categories: number[];
  tags: string[];

  // Section Tamazight (œuvre en tamazight) : variante, écrit par une personne, accord de partage ouvert
  variante_amazighe?: import('@/utils/tamazight').ChampsTamazight['variante_amazighe'];
  ecrit_par_humain?: boolean | null;
  partage_ouvert?: boolean;

  // Auteur
  je_suis_auteur?: boolean;

  // Traduction
  is_traduction?: boolean;
  id_oeuvre_originale?: number;
  oeuvre_originale_titre?: string;

  // Champs spécifiques selon le type
  isbn?: string;
  /** Extrait du livre, quelques pages */
  extrait?: string;
  nb_pages?: number;
  duree_minutes?: number;
  realisateur?: string;
  duree_album?: string;
  label?: string;
  nb_pistes?: number;
  format_album?: string;
  pistes?: PisteAlbum[];
  liens_ecoute?: string[];
  instruments?: string[];
  auteur?: string;
  source?: string;
  resume_article?: string;
  url_source?: string;
  journal?: string;
  doi?: string;
  pages?: string;
  volume?: string;
  numero?: string;
  peer_reviewed?: boolean;
  id_materiau?: number;
  id_technique?: number;
  dimensions?: string;
  poids?: number;
  technique_art?: string;
  dimensions_art?: string;
  support?: string;
}

// Type for the article editor save response
export interface ArticleEditorSavePayload {
  article: {
    formData: ArticleFormData;
    blocks: ArticleBlock[];
    contributeurs?: {
      existants?: IntervenantExistant[];
      contributeurs?: ContributeurOeuvre[];
      nouveaux?: NouvelIntervenant[];
    };
    editeurs?: Array<EditeurOeuvre | number>;
    id_oeuvre?: number;
    titre?: string;
    [key: string]: unknown;
  };
  blocks?: ArticleBlock[];
}

// Type for the media upload response
export interface MediaUploadResult {
  id_media: number;
  url?: string;
  [key: string]: unknown;
}

// Type for an article block as saved to the backend
export interface ArticleBlockToSave {
  type_block: 'text' | 'heading' | 'image' | 'video' | 'citation' | 'code' | 'list' | 'table' | 'separator' | 'embed';
  contenu?: string;
  contenu_json?: Record<string, unknown> | unknown[] | null;
  metadata?: Record<string, string | number | boolean | null>;
  id_media?: number | null;
  ordre: number;
  visible: boolean;
  id_article?: number;
}

// État initial du formulaire
export const INITIAL_FORM_DATA: FormData = {
  titre: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
  description: { fr: '', ar: '', en: '', 'tz-ltn': '', 'tz-tfng': '' },
  id_type_oeuvre: 0,
  id_langue: 0,
  categories: [],
  tags: []
};

// Constantes pour les champs Art
export const TECHNIQUES_ART = [
  "Peinture à l'huile", "Aquarelle", "Acrylique", "Gouache", "Pastel",
  "Fusain", "Encre", "Gravure", "Sérigraphie", "Lithographie",
  "Sculpture", "Céramique", "Mosaïque", "Calligraphie",
  "Art numérique", "Photographie", "Art mixte"
];

// Musique : formats et instruments proposés (codes traduits par `musique.formats.*` et `instruments.*` ;
// un instrument hors liste est enregistré tel que saisi)
export const FORMATS_MUSIQUE = ['album', 'ep', 'single', 'live', 'compilation'] as const;

export const INSTRUMENTS_MUSIQUE = [
  'mandole', 'oud', 'guembri', 'imzad', 'kouitra', 'rbab', 'qanoun', 'violon', 'tar', 'bendir',
  'derbouka', 'tbel', 'karkabou', 'gasba', 'ghaita', 'zorna', 'nay', 'guitare', 'piano', 'synthetiseur'
] as const;

export const SUPPORTS_ART = [
  "Toile", "Papier", "Bois", "Métal", "Verre",
  "Pierre", "Argile", "Tissu", "Cuir", "Numérique"
];
