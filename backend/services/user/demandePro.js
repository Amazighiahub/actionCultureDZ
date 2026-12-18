/**
 * « Devenir professionnel » (2026-12-06, demande de la responsable).
 *
 * Un visiteur (inscrit par le formulaire ou avec Google / Facebook) demande à passer professionnel. Il remplit
 * les mêmes informations que l'inscription professionnelle : métier, présentation (50 caractères au moins),
 * téléphone, commune (ou résidence à l'étranger), site web facultatif.
 *
 * Son compte RESTE un compte visiteur actif pendant l'attente (un compte « en attente de validation » ne peut
 * pas se connecter) : la demande est notée à part (demande_pro_type, demande_pro_le) et l'équipe est prévenue.
 * La décision se prend dans l'administration, comme pour une inscription professionnelle
 * (userManagementService.validateUserAction) : validée = le compte devient professionnel actif ; refusée = la
 * demande est effacée et le compte reste visiteur.
 */
const { REGISTRABLE_TYPE_USER_IDS, TYPE_USER_IDS } = require('../../constants/typeUserIds');
const { mergeTranslations, texteLisible } = require('../../helpers/i18n');
const BaseDTO = require('../../dto/baseDTO');
const { erreurHttp } = require('../../utils/erreurHttp');
const { notifier } = require('../../utils/notifierModeration');

const BIO_MIN = 50;
const BIO_MAX = 5000;

const ATTRIBUTS = ['id_user', 'nom', 'prenom', 'id_type_user', 'statut', 'email_verifie', 'biographie',
  'demande_pro_type', 'demande_pro_le', 'raison_rejet'];

/** Site web saisi sans « http(s):// » (ex. www.monsite.dz) : https:// ajouté ; le reste inchangé */
function avecProtocole(site) {
  if (!site || /^[a-z][a-z0-9+.-]*:/i.test(site)) return site;
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(site) ? `https://${site}` : site;
}

/** Administrateurs (rôle Administrateur ou type administrateur) : ceux qui peuvent valider une demande */
async function idsDecideurs(models) {
  const { User, Role } = models;
  const parType = await User.findAll({ where: { id_type_user: TYPE_USER_IDS.ADMINISTRATEUR }, attributes: ['id_user'] });
  const parRole = Role ? await User.findAll({
    attributes: ['id_user'],
    include: [{ model: Role, as: 'Roles', where: { nom_role: 'Administrateur' }, attributes: [], through: { attributes: [] } }],
  }) : [];
  return [...new Set([...parType, ...parRole].map((x) => x.id_user))];
}

/** État de la demande pour la personne connectée */
async function etat(models, idUser) {
  const u = await models.User.findByPk(idUser, { attributes: ATTRIBUTS });
  if (!u) throw erreurHttp('Utilisateur non trouvé', 404);
  const visiteur = Number(u.id_type_user) === TYPE_USER_IDS.VISITEUR;
  return {
    professionnel: !visiteur,
    // Adresse pas encore confirmée : la page le dit avant que la personne remplisse tout (audit V14 B1)
    email_verifie: !!u.email_verifie,
    demande: u.demande_pro_le ? { id_type_user: u.demande_pro_type, le: u.demande_pro_le } : null,
    // Dernier refus (visiteur seulement) : la raison donnée par l'équipe, pour corriger la demande
    raison_refus: visiteur && !u.demande_pro_le ? (u.raison_rejet || null) : null,
    // Refus enregistré, même sans raison (raison vide) : la page le dit (audit V14 M13)
    refusee: visiteur && !u.demande_pro_le && u.raison_rejet !== null && u.raison_rejet !== undefined,
  };
}

/**
 * Dépôt de la demande.
 * @param {object} data { id_type_user, biographie, telephone, id_commune, a_l_etranger, site_web }
 */
async function deposer(models, notificationService, idUser, data = {}, lang = 'fr') {
  const u = await models.User.findByPk(idUser, { attributes: ATTRIBUTS });
  if (!u) throw erreurHttp('Utilisateur non trouvé', 404);
  if (Number(u.id_type_user) !== TYPE_USER_IDS.VISITEUR) throw erreurHttp('Votre compte est déjà un compte professionnel', 409, 'DEJA_PROFESSIONNEL');
  if (u.statut !== 'actif') throw erreurHttp('Votre compte doit être actif pour faire cette demande', 403, 'COMPTE_INACTIF');
  if (!u.email_verifie) throw erreurHttp('Confirmez d’abord votre adresse e-mail', 403, 'EMAIL_NON_VERIFIE');
  if (u.demande_pro_le) throw erreurHttp('Votre demande est déjà envoyée : l’équipe vous répondra bientôt', 409, 'DEMANDE_EN_COURS');

  const type = Number.parseInt(data.id_type_user, 10);
  if (!REGISTRABLE_TYPE_USER_IDS.has(type) || type === TYPE_USER_IDS.VISITEUR) throw erreurHttp('Choisissez votre métier', 400, 'METIER_REQUIS');

  const bio = typeof data.biographie === 'string' ? data.biographie.trim() : '';
  if (bio.length < BIO_MIN) throw erreurHttp(`Présentez-vous en ${BIO_MIN} caractères au moins`, 400, 'BIO_TROP_COURTE');
  if (bio.length > BIO_MAX) throw erreurHttp(`Présentation : ${BIO_MAX} caractères au plus`, 400, 'BIO_TROP_LONGUE');

  const telephone = typeof data.telephone === 'string' ? data.telephone.replace(/[\s.()-]/g, '') : '';
  if (!/^\+\d{7,15}$/.test(telephone)) throw erreurHttp('Numéro de téléphone invalide (format international, ex. +213…)', 400, 'TELEPHONE_INVALIDE');

  // « www.monsite.dz » : https:// ajouté (audit V14 M12, avant : refusé)
  const siteWeb = avecProtocole(typeof data.site_web === 'string' ? data.site_web.trim() : '');
  if (siteWeb && !BaseDTO.isHttpUrl(siteWeb)) throw erreurHttp('Adresse du site web invalide', 400, 'SITE_INVALIDE');

  // Résidence : commune obligatoire (comme à l'inscription professionnelle), sauf à l'étranger
  const etranger = data.a_l_etranger === true || data.a_l_etranger === 'true';
  let wilaya = null;
  let commune = null;
  if (!etranger) {
    commune = Number.parseInt(data.id_commune, 10);
    if (!Number.isInteger(commune) || commune <= 0) throw erreurHttp('La commune est obligatoire pour un compte professionnel', 400, 'COMMUNE_REQUISE');
    if (models.Commune) {
      const c = await models.Commune.findByPk(commune, {
        attributes: ['id_commune'], include: models.Daira ? [{ model: models.Daira, attributes: ['wilayaId'] }] : [],
      });
      if (!c) throw erreurHttp('Commune introuvable', 400, 'COMMUNE_REQUISE');
      wilaya = c.Daira?.wilayaId ?? null;
    }
  }

  // Écriture sous condition (aucune demande en cours) : deux envois simultanés n'en font qu'une, et
  // l'équipe n'est prévenue qu'une fois (audit V14 S4)
  const [ecrites] = await models.User.update({
    biographie: mergeTranslations(u.biographie, { [String(lang).split('-')[0] || 'fr']: bio }),
    telephone,
    site_web: siteWeb || null,
    wilaya_residence: wilaya,
    id_commune: commune,
    demande_pro_type: type,
    demande_pro_le: new Date(),
    raison_rejet: null,
  }, { where: { id_user: idUser, id_type_user: TYPE_USER_IDS.VISITEUR, statut: 'actif', demande_pro_le: null } });
  if (!ecrites) throw erreurHttp('Votre demande est déjà envoyée : l’équipe vous répondra bientôt', 409, 'DEMANDE_EN_COURS');

  // L'équipe est prévenue (une notification manquée n'annule jamais la demande)
  const nom = `${texteLisible(u.prenom)} ${texteLisible(u.nom)}`.trim();
  const libelle = models.TypeUser ? texteLisible((await models.TypeUser.findByPk(type, { attributes: ['nom_type'] }))?.nom_type) : '';
  try {
    // Seuls les administrateurs décident (requireAdmin) : les modérateurs ne sont pas prévenus (audit V14 M7)
    const ids = await idsDecideurs(models);
    await Promise.all(ids.map((id) => notifier(notificationService, id, {
      titre: 'Demande de compte professionnel',
      message: `${nom || 'Un visiteur'} demande à devenir professionnel${libelle ? ` (${libelle})` : ''}.`,
      url_action: '/admin/dashboard?tab=users',
      metadata: { id_user: idUser, demande_pro_type: type },
    })));
  } catch {
    // ignorée
  }
  return etat(models, idUser);
}

module.exports = { etat, deposer, avecProtocole, BIO_MIN, idsDecideurs };
