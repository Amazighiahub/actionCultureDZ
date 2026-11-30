// types/api/create-oeuvre-backend.dto.ts
/* eslint-disable @typescript-eslint/no-explicit-any */
import { 
  NouvelIntervenant,
  EditeurOeuvre,
  IntervenantExistant,
  ContributeurOeuvre
} from './oeuvre-creation.types';
import type { TranslatableValue } from '@/types/common/multilingual.types';
import { champsTamazightEnvoi } from '@/utils/tamazight';
import { venteAEnvoyer } from '@/components/oeuvre/VenteEnLigneFields';

/**
 * Type DTO pour la création d'œuvre qui correspond exactement
 * à ce que le backend attend
 */
export interface CreateOeuvreBackendDTO {
  // Informations de base de l'œuvre
  titre: string | TranslatableValue;
  description: string | TranslatableValue;
  id_type_oeuvre: number;
  id_langue: number;
  annee_creation?: number | null;
  prix?: number | null;
  /** Vente : prix pour l'étranger (€), liens d'achat, commande sur Tala DZ */
  prix_eur?: number | null;
  liens_achat?: { libelle: string; url: string }[];
  vente_sur_site?: boolean;
  id_oeuvre_originale?: number;
  je_suis_auteur?: boolean;
  categories: number[];
  tags: Array<string | number>;
  
  // Contributeurs : utilisateurs inscrits
  utilisateurs_inscrits?: Array<{
    id_user: number;
    id_type_user: number;
    personnage?: string;
    ordre_apparition?: number;
    role_principal?: boolean;
    description_role?: string;
  }>;
  
  // Contributeurs : intervenants existants (non-inscrits)
  intervenants_non_inscrits?: Array<{
    id_intervenant: number;
    id_type_user: number;
    personnage?: string;
    ordre_apparition?: number;
    role_principal?: boolean;
    description_role?: string;
  }>;
  
  // Contributeurs : nouveaux intervenants à créer
  nouveaux_intervenants?: NouvelIntervenant[];
  
  // Éditeurs
  editeurs?: EditeurOeuvre[];
  
  // Détails spécifiques selon le type d'œuvre
  details_specifiques?: any;
}

/**
 * Fonction helper pour mapper les données du frontend vers le backend
 */
export function mapToBackendDTO(
  formData: any,
  contributeurs: ContributeurOeuvre[],
  intervenantsExistants: IntervenantExistant[],
  nouveauxIntervenants: NouvelIntervenant[],
  editeurs: EditeurOeuvre[],
  detailsSpecifiques: any
): CreateOeuvreBackendDTO {
  return {
    // Données de base
    titre: formData.titre,
    description: formData.description,
    id_type_oeuvre: formData.id_type_oeuvre,
    id_langue: formData.id_langue,
    // Vidé : null efface la valeur en modification (avant : champ omis, l'ancienne valeur revenait)
    annee_creation: formData.annee_creation ?? null,
    prix: formData.prix ?? null,
    // Un article ne se vend pas : pas de prix en €, ni de liens d'achat
    ...([4, 5].includes(Number(formData.id_type_oeuvre)) ? {} : venteAEnvoyer(formData)),
    id_oeuvre_originale: formData.id_oeuvre_originale || undefined,
    je_suis_auteur: formData.je_suis_auteur,
    categories: formData.categories,
    tags: formData.tags,
    // Section Tamazight : seulement pour une œuvre en tamazight
    ...((formData.id_langue === 1 || formData.id_langue === 2) ? champsTamazightEnvoi(formData) : {}),
    
    // Mapper les contributeurs utilisateurs
    utilisateurs_inscrits: contributeurs
      .filter(c => c.id_user)
      .map(c => ({
        id_user: c.id_user,
        id_type_user: c.id_type_user,
        personnage: c.personnage,
        ordre_apparition: c.ordre_apparition,
        role_principal: c.role_principal,
        description_role: c.description_role
      })),
    
    // Mapper les intervenants existants (attention au nom du champ backend)
    intervenants_non_inscrits: intervenantsExistants.map(ie => ({
      id_intervenant: ie.id_intervenant,
      id_type_user: ie.id_type_user,
      personnage: ie.personnage,
      ordre_apparition: ie.ordre_apparition,
      role_principal: ie.role_principal,
      description_role: ie.description_role
    })),
    
    // Nouveaux intervenants (déjà au bon format)
    nouveaux_intervenants: nouveauxIntervenants,
    
    // Éditeurs
    editeurs: editeurs.length > 0 ? editeurs : undefined,
    
    // Détails spécifiques
    details_specifiques: detailsSpecifiques
  };
}