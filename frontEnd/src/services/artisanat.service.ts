// services/artisanat.service.ts
import { API_ENDPOINTS, ApiResponse, PaginatedResponse, FilterParams } from '@/config/api';
import { BaseService } from './base.service';
import { httpClient } from './httpClient';
import { prepareFilesForUpload } from '@/utils/prepareImageForUpload';

interface Artisanat {
  id: number;
  nom: string;
  description: string;
  id_materiau: number;
  id_technique: number;
  artisan_id: number;
  wilaya_id: number;
  prix_min?: number;
  prix_max?: number;
  delai_fabrication?: number;
  sur_commande: boolean;
  en_stock?: number;
  medias?: MediaArtisanat[];
  tags?: string[];
  note_moyenne?: number;
  nombre_avis?: number;
  created_at: string;
  updated_at: string;
  // Données étendues pour la page détail
  Oeuvre?: {
    id_oeuvre: number;
    titre: { fr: string; ar: string; en: string };
    description?: { fr: string; ar: string; en: string };
    annee_creation?: number;
    statut: string;
    date_creation: string;
    Saiseur?: {
      id_user: number;
      nom: string;
      prenom: string;
      photo_url?: string;
      email?: string;
      telephone?: string;
      biographie?: string;
      role?: string;
      Wilaya?: { nom: string; code: string };
    };
    Media?: Array<{
      id_media: number;
      url: string;
      type_media: string;
      thumbnail_url?: string;
      ordre?: number;
    }>;
    TypeOeuvre?: { id_type_oeuvre: number; nom_type: string };
    Commentaires?: Array<{
      id_commentaire: number;
      id_user: number;
      nom_user: string;
      prenom_user: string;
      photo_url?: string;
      commentaire: string;
      note?: number;
      date_creation: string;
    }>;
  };
  Materiau?: { id_materiau: number; nom: string; description?: string };
  Technique?: { id_technique: number; nom: string; description?: string };
  statistiques?: {
    vues: number;
    favoris: number;
    commentaires: number;
  };
  similaires?: Artisanat[];
  autres_oeuvres_artisan?: Artisanat[];
}

interface CreateArtisanatData {
  nom: string;
  description: string;
  id_materiau: number;
  id_technique: number;
  /** null : valeur vidée, effacée en modification */
  prix_min?: number | null;
  prix_max?: number | null;
  delai_fabrication?: number | null;
  sur_commande?: boolean;
  en_stock?: number | null;
  tags?: string[];
  /** Vente (portée par l'œuvre) : prix pour l'étranger, liens d'achat, commande sur Tala DZ */
  prix_eur?: number | null;
  liens_achat?: { libelle: string; url: string }[];
  vente_sur_site?: boolean;
}

type UpdateArtisanatData = Partial<CreateArtisanatData>;

interface MediaArtisanat {
  id: number;
  url: string;
  type: string;
  titre?: string;
  ordre: number;
  is_principale: boolean;
}

interface Artisan {
  id: number;
  user_id: number;
  nom: string;
  prenom: string;
  specialites: string[];
  wilaya: string;
  experience_annees: number;
  certifications?: string[];
  photo_url?: string;
}

interface SearchArtisanatParams extends FilterParams {
  q?: string;
  materiau_id?: number;
  technique_id?: number;
  wilaya_id?: number;
  prix_min?: number;
  prix_max?: number;
  sur_commande?: boolean;
  en_stock?: boolean;
  artisan_id?: number;
}

// Réponse de GET /artisanat/statistics : total, total_artisans, byMateriau, byTechnique
interface ArtisanatStatistics {
  total?: number;
  total_produits?: number;
  total_artisans: number;
  produits_par_materiau: Record<string, number>;
  produits_par_technique: Record<string, number>;
  artisans_par_wilaya: Array<{ wilaya: string; count: number }>;
  moyenne_prix: number;
}

class ArtisanatService extends BaseService<Artisanat, CreateArtisanatData, UpdateArtisanatData> {
  constructor() {
    super(API_ENDPOINTS.artisanat.list);
  }

  // Recherche et listing
  async search(params: SearchArtisanatParams): Promise<ApiResponse<PaginatedResponse<Artisanat>>> {
    return httpClient.getPaginated<Artisanat>(API_ENDPOINTS.artisanat.search, params);
  }

  /** Visite d'un produit (tri « Populaires ») ; une panne n'empêche jamais l'affichage */
  async enregistrerVue(id: number): Promise<void> {
    try {
      await httpClient.post(`/tracking/artisanat/${id}/view`);
    } catch { /* sans effet pour le visiteur */ }
  }

  // Détails
  async getDetail(id: number): Promise<ApiResponse<Artisanat>> {
    return httpClient.get<Artisanat>(API_ENDPOINTS.artisanat.detail(id));
  }

  // Médias
  async uploadMedias(
    artisanatId: number, 
    files: File[]
  ): Promise<ApiResponse<MediaArtisanat[]>> {
    // POST /artisanat/:id/medias (champ « medias », 10 fichiers max) ; délai long pour les vidéos
    const formData = new FormData();
    (await prepareFilesForUpload(files)).forEach((file) => formData.append('medias', file));
    return httpClient.postFormData<MediaArtisanat[]>(`/artisanat/${artisanatId}/medias`, formData);
  }

  // Statistiques
  async getStatistics(): Promise<ApiResponse<ArtisanatStatistics>> {
    return httpClient.get<ArtisanatStatistics>(API_ENDPOINTS.artisanat.statistics);
  }
}

export const artisanatService = new ArtisanatService();
export type { 
  Artisanat, CreateArtisanatData, UpdateArtisanatData, 
  MediaArtisanat, Artisan, SearchArtisanatParams, ArtisanatStatistics 
};