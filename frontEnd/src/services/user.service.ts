// services/user.service.ts
import { API_ENDPOINTS, ApiResponse } from '@/config/api';
import { BaseService } from './base.service';
import { httpClient } from './httpClient';
import { prepareImageForUpload } from '@/utils/prepareImageForUpload';

interface User {
  id: number;
  nom: string;
  prenom: string;
  email: string;
  type_user: string;
  statut: string;
  date_naissance?: string;
  sexe?: 'M' | 'F';
  telephone?: string;
  wilaya_residence?: number;
  photo_url?: string;
  biographie?: string;
  created_at: string;
  updated_at: string;
}

interface UpdateProfileData {
  nom?: string;
  prenom?: string;
  telephone?: string;
  biographie?: string;
  wilaya_residence?: number;
}

interface ChangePasswordData {
  ancien_mot_de_passe: string;
  nouveau_mot_de_passe: string;
  confirmation_mot_de_passe: string;
}

/** « Devenir professionnel » : mêmes informations que l'inscription professionnelle */
interface ProfessionalSubmissionData {
  id_type_user: number;
  biographie: string;
  telephone: string;
  id_commune?: number | null;
  a_l_etranger?: boolean;
  site_web?: string;
}

/** État de la demande : le compte reste visiteur actif pendant l'attente */
interface EtatDemandePro {
  professionnel: boolean;
  demande: { id_type_user: number; le: string } | null;
  raison_refus: string | null;
  /** Dernière demande refusée (avec ou sans raison) */
  refusee?: boolean;
  /** Adresse e-mail confirmée (obligatoire pour envoyer la demande) */
  email_verifie?: boolean;
}

interface UserStatistics {
  total_oeuvres: number;
  total_evenements: number;
  total_participations: number;
  total_favoris: number;
  derniere_activite: string;
}

interface UserPreferences {
  notifications_email: boolean;
  notifications_push: boolean;
  newsletter: boolean;
  langue_preferee: string;
  theme_prefere: 'light' | 'dark' | 'auto';
}

interface PrivacySettings {
  profil_public: boolean;
  afficher_email: boolean;
  afficher_telephone: boolean;
  afficher_localisation: boolean;
}

class UserService extends BaseService<User> {
  constructor() {
    super(API_ENDPOINTS.auth.me);
  }

  /**
   * Photo de profil : seul chemin d'envoi. Réduite avant l'envoi ; la route enregistre la photo
   * et met le profil à jour. (Avant : un envoi en POST vers /users/profile/photo, route en PATCH.)
   */
  async updateProfilePhoto(file: File): Promise<ApiResponse<{ url: string; filename?: string }>> {
    const formData = new FormData();
    formData.append('image', await prepareImageForUpload(file));
    // httpClient : jeton anti-CSRF, renouvellement de session et adresse de l'API
    return httpClient.upload<{ url: string; filename?: string }>('/upload/profile-photo', formData);
  }

  // Mot de passe et vérification
  /** RGPD : télécharge toutes les données du compte au format JSON */
  async exportMyData(): Promise<ApiResponse<Blob>> {
    const date = new Date().toISOString().slice(0, 10);
    return httpClient.download(API_ENDPOINTS.auth.exportData, `mes-donnees-${date}.json`);
  }

  /** RGPD : suppression définitive du compte, confirmée par le mot de passe */
  async deleteMyAccount(password: string): Promise<ApiResponse<void>> {
    return httpClient.delete<void>(API_ENDPOINTS.auth.deleteAccount, { password });
  }

  async changePassword(data: ChangePasswordData): Promise<ApiResponse<void>> {
    return httpClient.post<void>(API_ENDPOINTS.auth.changePassword, data);
  }

  /** Changer d'adresse : un lien de confirmation part vers la nouvelle adresse (l'actuelle est prévenue) */
  async requestEmailChange(newEmail: string, password: string): Promise<ApiResponse<{ newEmail: string }>> {
    return httpClient.post<{ newEmail: string }>(API_ENDPOINTS.auth.requestEmailChange, { newEmail, password });
  }

  async forgotPassword(email: string, turnstileToken?: string | null): Promise<ApiResponse<{ message: string }>> {
    return httpClient.post<{ message: string }>(API_ENDPOINTS.auth.forgotPassword, {
      email,
      ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
    });
  }

  async resetPassword(token: string, newPassword: string): Promise<ApiResponse<void>> {
    return httpClient.post<void>(API_ENDPOINTS.auth.resetPassword, {
      token,
      newPassword
    });
  }

  async sendVerificationEmail(): Promise<ApiResponse<void>> {
    return httpClient.post<void>(API_ENDPOINTS.auth.sendVerificationEmail);
  }

  // « Devenir professionnel » (2026-12-06)
  async demanderPro(data: ProfessionalSubmissionData): Promise<ApiResponse<EtatDemandePro>> {
    return httpClient.post<EtatDemandePro>(API_ENDPOINTS.auth.demandePro, data);
  }

  async etatDemandePro(): Promise<ApiResponse<EtatDemandePro>> {
    return httpClient.get<EtatDemandePro>(API_ENDPOINTS.auth.etatDemandePro);
  }

  // Préférences et confidentialité
  async updatePreferences(preferences: Partial<UserPreferences>): Promise<ApiResponse<UserPreferences>> {
    return httpClient.put<UserPreferences>(API_ENDPOINTS.auth.updatePreferences, preferences);
  }
}

export const userService = new UserService();
export type { User, UpdateProfileData, ChangePasswordData, ProfessionalSubmissionData, EtatDemandePro, UserStatistics, UserPreferences, PrivacySettings };