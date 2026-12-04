/**
 * Comptes créés par l'import d'une liste d'inscrits, que la personne n'a jamais pris en main.
 *
 * - jamaisActive : pas de mot de passe choisi (les conditions s'acceptent avec lui) et aucune
 *   connexion. « E-mail vérifié » ne suffit pas à le dire : l'administration peut le cocher à la
 *   main, sans que la personne ait de mot de passe.
 * - e-mail corrigeable par un organisateur : compte jamais activé ET lié à aucun autre événement.
 *   Sinon, un organisateur pourrait importer l'adresse d'un compte créé par un autre organisateur,
 *   la remplacer par la sienne, recevoir le lien et prendre le compte (et ses autres inscriptions).
 */
const { Op } = require('sequelize');

const jamaisActive = (user) => !!user && !user.accepte_conditions && !user.derniere_connexion;

/** Parmi `users`, ceux dont l'organisateur de `idEvenement` peut corriger l'e-mail (Set d'id) */
async function comptesCorrigeables(models, idEvenement, users) {
  const candidats = (users || []).filter(jamaisActive).map(u => Number(u.id_user));
  if (!candidats.length) return new Set();
  const ailleurs = await models.EvenementUser.findAll({
    where: { id_user: { [Op.in]: candidats }, id_evenement: { [Op.ne]: idEvenement } },
    attributes: ['id_user'],
    raw: true
  });
  const exclus = new Set(ailleurs.map(l => Number(l.id_user)));
  return new Set(candidats.filter(id => !exclus.has(id)));
}

/**
 * « Confirmer » sur une invitation (personne importée qui n'a pas encore répondu) : l'organisateur
 * l'accepte D'AVANCE. Elle reste invitée (rien n'est fait sans son accord) ; dès qu'elle accepte son
 * invitation, elle est confirmée sans autre clic (evenementService.registerParticipant). Noté dans
 * valide_par / date_validation, champs déjà prévus pour la validation.
 * @returns {Promise<boolean>} true si une invitation a été marquée
 */
async function confirmerInvitationDavance(models, idEvenement, idUser, idOrganisateur) {
  const [n] = await models.EvenementUser.update(
    { valide_par: idOrganisateur, date_validation: new Date() },
    { where: { id_evenement: idEvenement, id_user: idUser, statut_participation: 'invitation' } }
  );
  return n > 0;
}

module.exports = { jamaisActive, comptesCorrigeables, confirmerInvitationDavance };
