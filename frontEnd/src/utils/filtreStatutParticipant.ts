/**
 * Filtre « Statut » de l'écran des participants, partagé par la liste, « Copier les adresses » et
 * « Écrire avec ma messagerie » (le téléchargement Excel suit la même règle côté serveur :
 * professionnelService.filtreStatutParticipants).
 *
 * « Confirmé » prend aussi les invitations acceptées d'avance (2026-12-11) : l'organisatrice les a
 * confirmées, seule la réponse de la personne manque ; elles doivent recevoir les mêmes messages.
 */
export interface ParticipantStatut {
  statut_participation: string;
  valide_par?: number | null;
}

export const accepteeDavance = (p: ParticipantStatut): boolean =>
  p.statut_participation === 'invitation' && !!p.valide_par;

export const correspondAuStatut = (p: ParticipantStatut, filtre?: string): boolean => {
  if (!filtre || filtre === 'all') return true;
  if (filtre === 'confirme') return p.statut_participation === 'confirme' || accepteeDavance(p);
  return p.statut_participation === filtre;
};
