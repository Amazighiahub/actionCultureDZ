/**
 * Inscription directe à un événement, sans être connecté (demande de la responsable, 2026-12-16 :
 * « au lieu de s'inscrire à Tala DZ, un formulaire directement : il s'inscrit à l'événement et à Tala DZ »).
 *
 * La personne remplit, sur la page de l'événement : prénom, nom, e-mail, téléphone (facultatif) et les
 * questions de l'événement. Puis :
 * - adresse inconnue : un compte est créé (sans mot de passe connu, invisible, comme pour une liste
 *   importée) et l'inscription est notée « invitation » (aucune place prise). Un seul e-mail : son lien
 *   « Confirmer mon inscription » fait choisir le mot de passe ; ce clic vérifie l'adresse, ouvre le compte
 *   ET confirme l'inscription (emailVerificationService.resetPassword) ;
 * - compte jamais activé (liste importée) : même e-mail ;
 * - compte actif : e-mail « connectez-vous et confirmez » (personne ne peut inscrire un tiers à sa place) ;
 * - compte suspendu, ou déjà inscrit : rien n'est envoyé.
 * La réponse est toujours la même (« vérifiez votre boîte ») : le formulaire ne dit jamais si une adresse
 * a un compte. Sans clic après 8 jours, la demande est effacée, et le compte s'il n'a jamais servi.
 *
 * Protections : anti-robots (Turnstile) et limite par adresse IP sur la route ; au plus 5 e-mails par jour
 * et par adresse e-mail (type « verification » du quota, services/quotaEmail.js).
 */
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const { montantEtDevise } = require('./tarification');
const { jamaisActive } = require('./compteImporte');
const { TYPE_USER_IDS } = require('../../constants/typeUserIds');
const { EVENEMENT_NON_PUBLIC } = require('../../constants/statuts');
const { erreurHttp } = require('../../utils/erreurHttp');

const DELAI_JOURS = 8;
const LIEN_HEURES = DELAI_JOURS * 24;
/** Marque, dans les réponses, d'une inscription faite par ce formulaire (effacée si jamais confirmée) */
const MARQUE = '_inscription_directe';

const texte = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

class InscriptionDirecte {
  /**
   * @param {object} models
   * @param {{ evenementService: object, emailService?: object, logger?: object }} deps
   */
  constructor(models, { evenementService, emailService = null, logger = console } = {}) {
    this.models = models;
    this.evenementService = evenementService;
    this.emailService = emailService;
    this.logger = logger;
  }

  /**
   * Demande d'inscription. Retourne toujours { email } (adresse à qui le message est parti, ou serait parti).
   * Refuse seulement ce que la personne peut corriger : événement fermé ou complet, réponses manquantes.
   */
  async demander(idEvenement, data = {}) {
    const { Evenement, TypeEvenement, User, EvenementUser } = this.models;
    const evenement = await Evenement.findByPk(idEvenement, {
      include: [{ model: TypeEvenement, as: 'TypeEvenement', attributes: ['config_inscription', 'accepte_soumissions', 'config_soumission'], required: false }]
    });
    if (!evenement || EVENEMENT_NON_PUBLIC.includes(evenement.statut)) throw erreurHttp('Événement introuvable', 404);
    this.evenementService._verifierInscriptionsOuvertes(evenement);
    await this.evenementService._verifierOrganisateurActif(evenement);

    // Œuvres à présenter : il faut choisir parmi les siennes, donc être connecté
    const soumission = evenement.TypeEvenement?.config_soumission;
    if (evenement.TypeEvenement?.accepte_soumissions && soumission?.requis) {
      throw erreurHttp('Pour présenter vos œuvres, connectez-vous à votre compte Tala DZ', 400, 'CONNEXION_REQUISE');
    }

    // Mêmes questions et mêmes contrôles que l'inscription d'un compte
    let reponses = await this.evenementService._reponsesInscription(evenement, data);
    // Résidence déclarée : pays de connexion gardé à côté, comme pour l'inscription d'un compte
    if (reponses?.residence && (data.connexion === 'algerie' || data.connexion === 'etranger')) {
      reponses = { ...reponses, _connexion: data.connexion };
    }

    // Aucune place n'est prise avant la confirmation ; un événement déjà complet est dit tout de suite
    if (evenement.capacite_max) {
      const demandees = Math.max(1, parseInt(reponses?.nombre_personnes, 10) || 1);
      const prises = await this.evenementService.repository.countParticipants(evenement.id_evenement);
      if (prises + demandees > evenement.capacite_max) {
        const restantes = Math.max(0, evenement.capacite_max - prises);
        throw erreurHttp(restantes ? `Il reste ${restantes} place(s) : réduisez le nombre de personnes` : 'L\'événement est complet', 400);
      }
    }

    const email = texte(data.email, 254).toLowerCase();
    const reponse = { email };
    let user = await User.findOne({ where: { email } });
    let nouveau = false;
    if (user && user.statut !== 'actif') {
      this.logger.info?.(`Inscription directe : compte ${user.id_user} non actif, rien envoyé (événement ${evenement.id_evenement})`);
      return reponse;
    }
    if (!user) {
      // Mot de passe aléatoire, jamais connu : la personne choisit le sien par le lien de l'e-mail.
      // Hooks désactivés : les conditions sont acceptées avec ce mot de passe (resetPassword)
      user = await User.create({
        nom: { fr: texte(data.nom, 100) },
        prenom: { fr: texte(data.prenom, 100) },
        email,
        password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10),
        telephone: texte(data.telephone, 20) || null,
        id_type_user: TYPE_USER_IDS.VISITEUR,
        statut: 'actif',
        email_verifie: false,
        accepte_conditions: false,
        profil_public: false
      }, { hooks: false });
      nouveau = true;
    }

    const existante = await EvenementUser.findOne({ where: { id_evenement: evenement.id_evenement, id_user: user.id_user } });
    // Déjà inscrit(e) (en attente, confirmé…) : rien à faire, rien d'envoyé
    if (existante && !['invitation', 'annule'].includes(existante.statut_participation)) return reponse;

    const { montant: montant_du, devise } = montantEtDevise(evenement, reponses || {});
    const donnees = {
      statut_participation: 'invitation',
      role_participation: 'participant',
      date_inscription: new Date(),
      reponses_inscription: { ...(reponses || {}), [MARQUE]: true },
      montant_du,
      devise: devise || 'DZD',
      valide_par: null,
      date_validation: null
    };
    if (existante) await existante.update(donnees);
    else await EvenementUser.create({ id_evenement: evenement.id_evenement, id_user: user.id_user, ...donnees });

    await this._envoyer(user, evenement, { activer: nouveau || jamaisActive(user) });
    return reponse;
  }

  /** E-mail « Confirmer mon inscription » (lien mot de passe si le compte est à ouvrir) */
  async _envoyer(user, evenement, { activer }) {
    if (!this.emailService?.sendInscriptionDirecte) return false;
    try {
      let lien = null;
      if (activer) {
        const jeton = await this.models.EmailVerification.createVerificationToken(
          user.id_user, 'password_reset', { invitation: true, inscription_evenement: evenement.id_evenement }, null, LIEN_HEURES
        );
        lien = `${process.env.FRONTEND_URL}/reset-password/${jeton.token}?premier=inscription`;
      }
      const envoi = await this.emailService.sendInscriptionDirecte(user, evenement, { lien });
      return envoi?.success !== false;
    } catch (e) {
      // L'inscription reste notée : la personne peut refaire la demande (même réponse)
      this.logger.error?.(`Inscription directe : e-mail non envoyé (compte ${user.id_user}) : ${e.message}`);
      return false;
    }
  }
}

/**
 * Lien « Confirmer mon inscription » cliqué (mot de passe choisi) : l'inscription est faite avec les
 * réponses déjà données (place, prix, validation par l'organisateur : comme une inscription normale).
 * Événement complet ou fermé entre-temps : l'inscription reste en attente de confirmation sur la page.
 * @returns {Promise<{ id_evenement: number, inscrit: boolean, statut?: string }|null>}
 */
async function terminerApresMotDePasse(evenementService, idEvenement, idUser, logger = console) {
  if (!idEvenement || !evenementService) return null;
  try {
    const inscription = await evenementService.registerParticipant(Number(idEvenement), idUser, {});
    return { id_evenement: Number(idEvenement), inscrit: true, statut: inscription?.statut_participation };
  } catch (e) {
    logger.warn?.(`Inscription directe : confirmation impossible après le mot de passe (événement ${idEvenement}) : ${e.message}`);
    return { id_evenement: Number(idEvenement), inscrit: false };
  }
}

/**
 * Tâche quotidienne : demandes jamais confirmées depuis 8 jours effacées, et les comptes créés pour elles
 * s'ils n'ont jamais servi (pas de mot de passe choisi, aucune connexion, plus aucune inscription).
 * Pas de lecture JSON dans la requête (lecture complète de la table) : les invitations anciennes sont
 * peu nombreuses, la marque est lue ici.
 */
async function purgerNonConfirmees(models, { maintenant = new Date(), logger = console } = {}) {
  const { EvenementUser, User } = models;
  if (!EvenementUser || !User) return { inscriptions: 0, comptes: 0 };
  const limite = new Date(maintenant.getTime() - DELAI_JOURS * 24 * 3600 * 1000);
  const anciennes = await EvenementUser.findAll({
    where: { statut_participation: 'invitation', date_inscription: { [Op.lt]: limite } },
    attributes: ['id_evenement', 'id_user', 'reponses_inscription'],
    limit: 2000
  });
  const directes = anciennes.filter((l) => {
    let r = l.reponses_inscription;
    if (typeof r === 'string') { try { r = JSON.parse(r); } catch { r = null; } }
    return r && r[MARQUE] === true;
  });
  let inscriptions = 0;
  for (const l of directes) {
    inscriptions += await EvenementUser.destroy({
      where: { id_evenement: l.id_evenement, id_user: l.id_user, statut_participation: 'invitation' }
    });
  }

  let comptes = 0;
  const UserRepository = require('../../repositories/userRepository');
  const depot = new UserRepository(models);
  for (const idUser of [...new Set(directes.map(l => l.id_user))]) {
    try {
      const user = await User.findByPk(idUser, { attributes: ['id_user', 'email', 'accepte_conditions', 'derniere_connexion', 'date_creation', 'id_type_user'] });
      if (!user || !jamaisActive(user) || user.id_type_user !== TYPE_USER_IDS.VISITEUR) continue;
      if (user.date_creation && new Date(user.date_creation) > limite) continue;
      if (await EvenementUser.count({ where: { id_user: idUser } })) continue;
      await depot.hardDeleteUser(idUser, { userEmail: user.email, userType: user.id_type_user });
      comptes += 1;
    } catch (e) {
      logger.warn?.(`Inscription directe : compte ${idUser} non supprimé : ${e.message}`);
    }
  }
  if (inscriptions || comptes) logger.info?.(`Inscriptions directes non confirmées : ${inscriptions} effacée(s), ${comptes} compte(s) supprimé(s)`);
  return { inscriptions, comptes };
}

module.exports = { InscriptionDirecte, terminerApresMotDePasse, purgerNonConfirmees, MARQUE, DELAI_JOURS };
