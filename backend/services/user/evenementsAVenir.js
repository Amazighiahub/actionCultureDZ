/**
 * Événements à venir d'un compte qu'on supprime. Sans annulation, ils restaient publiés au nom
 * d'« Utilisateur supprimé », le rappel partait et plus personne ne pouvait les annuler.
 */
const { Op } = require('sequelize');
const { pasTermine } = require('../../helpers/finEvenement');
const { EVENEMENT_OUVERT } = require('../../constants/statuts');

/** Événements publiés et pas encore terminés organisés par ce compte */
async function evenementsAVenir(models, userId) {
  const { Evenement } = models || {};
  if (!Evenement) return [];
  return Evenement.findAll({
    where: { id_user: userId, statut: EVENEMENT_OUVERT, [Op.and]: [pasTermine(new Date())] },
    attributes: ['id_evenement', 'nom_evenement']
  });
}

/** Annule ces événements et prévient les inscrits, avant l'effacement du compte */
async function annulerEvenementsAVenir(models, userId, adminId) {
  const aVenir = await evenementsAVenir(models, userId);
  if (!aVenir.length) return;
  const container = require('../serviceContainer');
  for (const ev of aVenir) {
    await container.evenementService.cancel(ev.id_evenement, adminId, 'Le compte de l’organisateur a été supprimé', { isAdmin: true });
  }
}

/**
 * Suspension ou bannissement (2026-12-12) : les événements à venir ne sont PAS annulés (une suspension peut
 * être courte) ; les nouvelles inscriptions sont bloquées et l'administration voit ce qui est en jeu pour
 * décider d'annuler ou non. Nombre d'inscriptions qui gardent une place, par événement.
 */
async function resumeEvenementsAVenir(models, userId) {
  const aVenir = await evenementsAVenir(models, userId);
  if (!aVenir.length || !models.EvenementUser) return aVenir.map((e) => ({ id_evenement: e.id_evenement, nom: e.nom_evenement, inscrits: 0 }));
  const { STATUTS_PLACE_PRISE } = require('../../utils/comptesEvenement');
  const ids = aVenir.map((e) => e.id_evenement);
  const lignes = await models.EvenementUser.findAll({
    attributes: ['id_evenement', [models.EvenementUser.sequelize.fn('COUNT', '*'), 'n']],
    where: { id_evenement: { [Op.in]: ids }, statut_participation: { [Op.in]: STATUTS_PLACE_PRISE } },
    group: ['id_evenement'], raw: true,
  });
  const parId = new Map(lignes.map((l) => [Number(l.id_evenement), Number(l.n) || 0]));
  return aVenir.map((e) => ({ id_evenement: e.id_evenement, nom: e.nom_evenement, inscrits: parId.get(Number(e.id_evenement)) || 0 }));
}

module.exports = { evenementsAVenir, annulerEvenementsAVenir, resumeEvenementsAVenir };
