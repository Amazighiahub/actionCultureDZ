/**
 * Services montrés au public : ceux d'un professionnel une fois validés par l'équipe,
 * et les équipements d'un site (parking, toilettes…, sans propriétaire) saisis avec le site.
 * Un service en attente ou refusé reste visible de son propriétaire et de la modération seulement.
 *
 * Audit V14 S5 (2026-12-11, décision de la responsable) : le service d'un professionnel dont le compte
 * n'est pas actif (suspendu, banni, refusé…) est caché aussi : son téléphone et son WhatsApp ne sont plus
 * donnés aux visiteurs (annuaire, carte, « autour de moi », fiche du lieu). Il revient tout seul si le
 * compte est réactivé. Règle unique : toutes les lectures publiques passent par ce fichier.
 */
const { Op, literal } = require('sequelize');

/** Comptes actifs (sous-requête : pas de jointure, utilisable dans un include) */
const COMPTES_ACTIFS_SQL = "(SELECT u_actif.id_user FROM `user` u_actif WHERE u_actif.statut = 'actif')";

const proprietaireActif = () => ({ id_user: { [Op.in]: literal(COMPTES_ACTIFS_SQL) } });

/** Services visibles : équipements d'un site, ou service validé d'un professionnel actif */
const whereServicesVisibles = () => ({
  [Op.or]: [{ id_user: null }, { [Op.and]: [{ statut: 'valide' }, proprietaireActif()] }],
});

/** Services validés seulement (annuaire, recherche, listes) : propriétaire actif, ou aucun propriétaire */
const whereServicesValides = () => ({
  [Op.and]: [{ statut: 'valide' }, { [Op.or]: [{ id_user: null }, proprietaireActif()] }],
});

/** Même règle en SQL écrit à la main (« autour de moi ») ; `alias` = alias fixe de la table services */
const sqlProprietaireActif = (alias) => `(${alias}.id_user IS NULL OR ${alias}.id_user IN ${COMPTES_ACTIFS_SQL})`;

/** Fiche d'un service : le propriétaire est-il actif ? (sans propriétaire : oui) */
async function proprietaireVisible(models, idUser) {
  if (!idUser || !models?.User?.count) return true;
  return (await models.User.count({ where: { id_user: idUser, statut: 'actif' } })) > 0;
}

module.exports = { whereServicesVisibles, whereServicesValides, sqlProprietaireActif, proprietaireVisible };
