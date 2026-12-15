/**
 * Messages de l'organisateur à ses participants (organisateur de l'événement ou administration).
 *
 * Changement de programme, point de rencontre, programme en PDF, groupe WhatsApp, dossier Drive :
 * chaque participant visé reçoit une notification sur le site et un email (y compris les comptes
 * créés par import qui n'ont pas encore choisi leur mot de passe). Les emails partent un par un,
 * en arrière-plan ; le message est gardé avec le nombre d'emails envoyés.
 */
const crypto = require('crypto');
const { budgetEnvoiGroupe } = require('../quotaEmail');
const { Op } = require('sequelize');
const { erreurHttp: erreur } = require('../../utils/erreurHttp');

/** À qui : « tous » = toute personne inscrite sauf les annulés / refusés */
const CIBLES = {
  tous: ['inscrit', 'confirme', 'present', 'absent'],
  confirme: ['confirme', 'present'],
  en_attente: ['inscrit']
};
const LIMITES = { titre: 150, message: 5000, point_rencontre: 300, lien: 500 };
const LIENS = { lien_programme: 'Le lien du programme', lien_whatsapp: 'Le lien du groupe WhatsApp', lien_drive: 'Le lien du dossier Drive' };

/**
 * PDF mis en ligne depuis le formulaire (stockage Cloudinary « raw ») : Cloudinary le donne sans
 * extension ni type, et refuse les liens en « .pdf ». Le site le sert donc lui-même, sous le nom
 * « programme.pdf » ; les autres liens (Drive…) restent tels quels.
 */
/** Fichier mis en ligne par le site sur son compte Cloudinary ; ressource : 'raw' (PDF) ou 'image' */
const fichierDuSite = (url, ressource) => {
  const compte = process.env.CLOUDINARY_CLOUD_NAME;
  if (typeof url !== 'string' || !compte) return false;
  try {
    // Adresse normalisée : « /raw/upload/../../autre-compte/ » ne passe pas pour un fichier du site
    const adresse = new URL(url);
    return adresse.protocol === 'https:' && adresse.hostname === 'res.cloudinary.com'
      && adresse.pathname.startsWith(`/${compte}/${ressource}/upload/`);
  } catch {
    return false;
  }
};
const estPdfDuSite = (url) => fichierDuSite(url, 'raw');
const estImageDuSite = (url) => fichierDuSite(url, 'image');
// Le lien du PDF porte une signature : sans elle, les ids se suivent et n'importe qui
// pourrait lire le programme de tous les messages. Les messages envoyés avant la
// signature (date ci-dessous) gardent leur ancien lien, déjà dans les e-mails reçus.
const SIGNATURE_DEPUIS = new Date('2026-11-02T00:00:00Z');
const signaturePdf = (idMessage) => crypto
  .createHmac('sha256', process.env.JWT_SECRET || '').update(`programme-message:${idMessage}`).digest('hex').slice(0, 32);
const signatureValide = (idMessage, cle) => {
  if (typeof cle !== 'string' || !/^[a-f0-9]{32}$/.test(cle)) return false;
  return crypto.timingSafeEqual(Buffer.from(signaturePdf(idMessage)), Buffer.from(cle));
};
const lienPublicProgramme = (m) => (estPdfDuSite(m.lien_programme)
  ? `${process.env.FRONTEND_URL}/api/evenements/${m.id_evenement}/messages/${m.id_message}/programme.pdf?cle=${signaturePdf(m.id_message)}`
  : m.lien_programme);

const texte = (v) => (typeof v === 'string' ? v.trim() : '');

/** Lien http(s) complet, sinon erreur claire ; vide = pas de lien */
function lireLien(brut, libelle) {
  const v = texte(brut);
  if (!v) return null;
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
  } catch {
    throw erreur(`${libelle} n'est pas une adresse valide`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) {
    throw erreur(`${libelle} n'est pas une adresse valide`);
  }
  if (url.href.length > LIMITES.lien) throw erreur(`${libelle} est trop long`);
  return url.href;
}

/** Données du formulaire vérifiées et nettoyées */
function lireMessage(donnees = {}) {
  const cible = Object.prototype.hasOwnProperty.call(CIBLES, donnees.cible) ? donnees.cible : 'tous';
  const titre = texte(donnees.titre);
  const message = texte(donnees.message);
  const point_rencontre = texte(donnees.point_rencontre) || null;
  if (titre.length < 3) throw erreur('Écrivez l\'objet du message');
  if (titre.length > LIMITES.titre) throw erreur(`L'objet est trop long (${LIMITES.titre} caractères au plus)`);
  if (!message) throw erreur('Écrivez le message');
  if (message.length > LIMITES.message) throw erreur(`Le message est trop long (${LIMITES.message} caractères au plus)`);
  if (point_rencontre && point_rencontre.length > LIMITES.point_rencontre) {
    throw erreur(`Le point de rencontre est trop long (${LIMITES.point_rencontre} caractères au plus)`);
  }
  const liens = {};
  for (const [champ, libelle] of Object.entries(LIENS)) liens[champ] = lireLien(donnees[champ], libelle);
  return { cible, titre: titre.replace(/[\r\n]+/g, ' '), message, point_rencontre, ...liens };
}

/** Texte de la notification sur le site : le message suivi des informations pratiques */
function texteNotification(m) {
  const infos = [
    m.point_rencontre && `📍 Point de rencontre : ${m.point_rencontre}`,
    m.lien_programme && `📄 Programme (PDF) : ${m.lien_programme}`,
    m.lien_whatsapp && `💬 Groupe WhatsApp : ${m.lien_whatsapp}`,
    m.lien_drive && `📁 Dossier Drive : ${m.lien_drive}`
  ].filter(Boolean);
  return infos.length ? `${m.message}\n\n${infos.join('\n')}` : m.message;
}

class MessagesParticipants {
  constructor(models, { emailService, logger, pauseMs = 300 } = {}) {
    this.models = models;
    this.emailService = emailService;
    this.logger = logger || console;
    this.pauseMs = pauseMs;
  }

  async _evenement(idEvenement, utilisateur) {
    const evenement = await this.models.Evenement.findByPk(idEvenement, { attributes: ['id_evenement', 'nom_evenement', 'id_user'] });
    if (!evenement) throw erreur('Événement introuvable', 404);
    if (!utilisateur.isAdmin && Number(evenement.id_user) !== Number(utilisateur.id_user)) {
      throw erreur('Seul l\'organisateur de l\'événement peut écrire à ses participants', 403);
    }
    return evenement;
  }

  async _destinataires(idEvenement, cible) {
    const inscriptions = await this.models.EvenementUser.findAll({
      where: { id_evenement: idEvenement, statut_participation: { [Op.in]: CIBLES[cible] } },
      attributes: ['id_user'],
      include: [{ model: this.models.User, as: 'User', attributes: ['id_user', 'email', 'prenom', 'nom'], required: true }]
    });
    return inscriptions.map(i => i.User);
  }

  /** Nombre de personnes pour chaque choix, et messages déjà envoyés (les plus récents d'abord) */
  async lister(idEvenement, utilisateur) {
    const evenement = await this._evenement(idEvenement, utilisateur);
    const lignes = await this.models.EvenementUser.findAll({
      where: { id_evenement: evenement.id_evenement },
      attributes: ['statut_participation'],
      raw: true
    });
    const nombres = Object.fromEntries(Object.entries(CIBLES).map(([cible, statuts]) =>
      [cible, lignes.filter(l => statuts.includes(l.statut_participation)).length]));
    const messages = this.models.MessageEvenement ? await this.models.MessageEvenement.findAll({
      where: { id_evenement: evenement.id_evenement },
      order: [['date_creation', 'DESC']],
      limit: 30,
      raw: true
    }) : [];
    return { nombres, messages: messages.map(m => ({ ...m, lien_programme: lienPublicProgramme(m) })) };
  }

  /**
   * Envoie le message : notifications tout de suite, emails en arrière-plan.
   * @returns {{ message: object, destinataires: number, email_etat: string }}
   */
  async envoyer(idEvenement, utilisateur, donnees) {
    const evenement = await this._evenement(idEvenement, utilisateur);
    const m = lireMessage(donnees);
    const destinataires = await this._destinataires(evenement.id_evenement, m.cible);
    if (!destinataires.length) throw erreur('Personne à prévenir pour ce choix de participants');

    const enregistre = await this.models.MessageEvenement.create({
      ...m, id_evenement: evenement.id_evenement, id_user: utilisateur.id_user, nb_destinataires: destinataires.length
    });
    const envoye = { ...m, lien_programme: lienPublicProgramme({ ...m, id_evenement: evenement.id_evenement, id_message: enregistre.id_message }) };

    await this.models.Notification.bulkCreate(destinataires.map(u => ({
      id_user: u.id_user,
      type_notification: 'message_evenement',
      titre: m.titre.slice(0, 255),
      message: texteNotification(envoye),
      id_evenement: evenement.id_evenement,
      url_action: `/evenements/${evenement.id_evenement}`,
      priorite: 'haute',
      lu: false,
      email_envoye: false
    })));

    const avecEmail = destinataires.filter(u => u.email);
    if (avecEmail.length && this.emailService) {
      this._envoyerEmails(enregistre, avecEmail, evenement, envoye)
        .catch(err => this.logger.error('Envoi des emails aux participants interrompu:', err.message));
    }

    return {
      message: enregistre,
      destinataires: destinataires.length,
      emails: avecEmail.length,
      // En pause, les emails sont seulement simulés : l'organisateur le voit
      email_etat: typeof this.emailService?.etatEnvoi === 'function' ? this.emailService.etatEnvoi() : 'actif'
    };
  }

  /** Adresse Cloudinary du PDF d'un message (servi par le site) ; 404 si ce message n'en a pas */
  async programme(idEvenement, idMessage, cle) {
    const m = await this.models.MessageEvenement.findOne({
      where: { id_message: idMessage, id_evenement: idEvenement }, attributes: ['lien_programme', 'date_creation'], raw: true
    });
    if (!m || !estPdfDuSite(m.lien_programme)) throw erreur('Programme introuvable', 404);
    const ancien = m.date_creation && new Date(m.date_creation) < SIGNATURE_DEPUIS;
    if (!signatureValide(idMessage, cle)) {
      if (!ancien) throw erreur('Programme introuvable', 404);
      // Ancien lien sans signature : seulement si l'événement est public (pas un brouillon ni un refus)
      const ev = this.models.Evenement ? await this.models.Evenement.findByPk(idEvenement, { attributes: ['statut'] }) : null;
      const { STATUTS_EVENEMENT_PUBLICS } = require('../liensExternes');
      if (!ev || !STATUTS_EVENEMENT_PUBLICS.includes(ev.statut)) throw erreur('Programme introuvable', 404);
    }
    return m.lien_programme;
  }

  /**
   * Notifications d'un message (une par destinataire, créées à l'envoi) : même événement, même objet,
   * enregistrées dans les 2 minutes. Leur case « email_envoye » dit qui a reçu l'e-mail (2026-12-15).
   */
  _ouNotificationsDuMessage(msg) {
    const t0 = new Date(msg.date_creation || Date.now()).getTime();
    return {
      id_evenement: msg.id_evenement,
      type_notification: 'message_evenement',
      titre: String(msg.titre || '').slice(0, 255),
      date_creation: { [Op.between]: [new Date(t0 - 5000), new Date(t0 + 120000)] }
    };
  }

  /**
   * Message dont des e-mails ne sont pas partis (limite du jour, panne) : personnes à qui le renvoyer.
   * Avant le 2026-12-15, le site ne notait pas qui avait reçu l'e-mail (`suivi: false`) : on ne peut
   * alors que proposer de le renvoyer à toutes les personnes visées encore inscrites.
   */
  async _aRenvoyer(evenement, msg) {
    const notifs = await this.models.Notification.findAll({
      where: this._ouNotificationsDuMessage(msg), attributes: ['id_user', 'email_envoye'], raw: true
    });
    const recus = new Set(notifs.filter(n => n.email_envoye).map(n => Number(n.id_user)));
    const suivi = recus.size > 0 || Number(msg.nb_emails_envoyes) === 0;
    const visees = new Set(notifs.map(n => Number(n.id_user)));
    const encoreInscrits = await this._destinataires(evenement.id_evenement, CIBLES[msg.cible] ? msg.cible : 'tous');
    const personnes = encoreInscrits.filter(u => u.email && visees.has(Number(u.id_user)) && !recus.has(Number(u.id_user)));
    return { personnes, suivi };
  }

  /** Nombre de personnes à qui renvoyer un message (affiché sous le message) */
  async aRenvoyer(idEvenement, idMessage, utilisateur) {
    const evenement = await this._evenement(idEvenement, utilisateur);
    const msg = await this._message(evenement, idMessage);
    const { personnes, suivi } = await this._aRenvoyer(evenement, msg);
    return { a_renvoyer: personnes.length, suivi };
  }

  async _message(evenement, idMessage) {
    const msg = await this.models.MessageEvenement.findOne({ where: { id_message: idMessage, id_evenement: evenement.id_evenement } });
    if (!msg) throw erreur('Message introuvable', 404);
    return msg;
  }

  /**
   * Renvoie l'e-mail d'un message aux personnes qui ne l'ont pas reçu (demande de la responsable,
   * 2026-12-15 : 12 inscrits du chantier-école Ghoufi sans le message). Les e-mails partent en arrière-plan,
   * dans la même limite du jour que le premier envoi ; un renvoi à la fois par message.
   */
  async renvoyer(idEvenement, idMessage, utilisateur) {
    const evenement = await this._evenement(idEvenement, utilisateur);
    const msg = await this._message(evenement, idMessage);
    if (RENVOIS_EN_COURS.has(msg.id_message)) throw erreur('Ce message est déjà en cours de renvoi', 409);
    const { personnes, suivi } = await this._aRenvoyer(evenement, msg);
    if (!personnes.length) throw erreur('Toutes les personnes inscrites ont déjà reçu ce message', 409);
    const plat = msg.get ? msg.get({ plain: true }) : msg;
    const m = { ...plat, lien_programme: lienPublicProgramme(plat) };
    RENVOIS_EN_COURS.add(msg.id_message);
    this._envoyerEmails(msg, personnes, evenement, m, { renvoi: true })
      .catch(err => this.logger.error('Renvoi des emails aux participants interrompu:', err.message))
      .finally(() => RENVOIS_EN_COURS.delete(msg.id_message));
    return {
      a_renvoyer: personnes.length,
      suivi,
      email_etat: typeof this.emailService?.etatEnvoi === 'function' ? this.emailService.etatEnvoi() : 'actif'
    };
  }

  /** E-mail reçu par cette personne : noté sur sa notification ; un échec ici ne change pas le bilan */
  async _marquerRecu(ou, idUser) {
    try {
      await this.models.Notification.update({ email_envoye: true }, { where: { ...ou, id_user: idUser } });
    } catch { /* l'e-mail est parti : seul le renvoi saura moins bien qui l'a reçu */ }
  }

  /**
   * Un email après l'autre (avec une courte pause) ; le bilan est gardé avec le message, et chaque
   * personne qui a reçu l'e-mail est notée sur sa notification (pour un renvoi plus tard).
   */
  async _envoyerEmails(enregistre, tousLesDestinataires, evenement, m, { renvoi = false } = {}) {
    // S'arrête à la part du quota qui ne sert pas aux e-mails importants ; le reste compte en échecs
    const destinataires = tousLesDestinataires.slice(0, await budgetEnvoiGroupe());
    let envoyes = 0;
    let echecs = tousLesDestinataires.length - destinataires.length;
    const ou = this._ouNotificationsDuMessage({ ...m, id_evenement: evenement.id_evenement, date_creation: enregistre.date_creation });
    for (const [index, user] of destinataires.entries()) {
      try {
        const res = await this.emailService.sendMessageParticipant(user, { evenement, ...m });
        if (res && res.success === false) echecs++;
        else {
          envoyes++;
          await this._marquerRecu(ou, user.id_user);
        }
      } catch {
        echecs++;
      }
      if (this.pauseMs && index < destinataires.length - 1) await new Promise(r => setTimeout(r, this.pauseMs));
    }
    // Renvoi : les e-mails déjà partis s'ajoutent ; les échecs sont ceux qui restent
    await enregistre.update(renvoi
      ? { nb_emails_envoyes: Number(enregistre.nb_emails_envoyes || 0) + envoyes, nb_emails_echoues: echecs }
      : { nb_emails_envoyes: envoyes, nb_emails_echoues: echecs });
    this.logger.info(`Message « ${m.titre} » (événement ${evenement.id_evenement})${renvoi ? ' renvoyé' : ''} : ${envoyes} email(s) envoyé(s), ${echecs} échec(s)`);
    return { envoyes, echecs };
  }
}

/** Messages en cours de renvoi (un seul renvoi à la fois : pas d'e-mail en double) */
const RENVOIS_EN_COURS = new Set();

module.exports = { MessagesParticipants, lireMessage, lireLien, texteNotification, lienPublicProgramme, estPdfDuSite, estImageDuSite, CIBLES };
