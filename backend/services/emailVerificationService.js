/**
 * EmailVerificationService - Service pour la verification d'email
 * Architecture: Controller -> Service -> Models/EmailService
 *
 * Encapsule toute la logique metier et les acces Sequelize.
 * Le controller ne fait que deleguer et formater les reponses.
 */
const { Op } = require('sequelize');
const emailService = require('./emailService');
const logger = require('../utils/logger');
const { invalidateUserSession } = require('../utils/sessionCache');

class EmailVerificationService {
  constructor(models) {
    this.models = models;
  }

  // ============================================================================
  // ENVOI DE VERIFICATION
  // ============================================================================

  /**
   * Envoie un email de verification a l'utilisateur
   * @param {number} userId
   * @param {string} ip - Adresse IP de la requete
   * @returns {Promise<{email: string, expiresIn: string}>}
   */
  async sendVerificationEmail(userId, ip) {
    if (!userId) {
      const err = new Error('Données invalides');
      err.statusCode = 400;
      err.code = 'BAD_REQUEST';
      throw err;
    }

    const user = await this.models.User.findByPk(userId);

    if (!user) {
      const err = new Error('Utilisateur introuvable');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    if (user.email_verifie) {
      const err = new Error('Votre adresse e-mail est déjà confirmée.');
      err.statusCode = 400;
      err.code = 'ALREADY_VERIFIED';
      throw err;
    }

    // Un nouvel envoi est possible 2 minutes après le précédent (l'ancien lien est alors annulé).
    // Avant : refusé tant que le premier lien restait valable (24 h) — un e-mail perdu bloquait le compte.
    const envoiRecent = await this.models.EmailVerification.count({
      where: {
        id_user: userId,
        type: 'email_verification',
        used_at: null,
        created_at: { [Op.gt]: new Date(Date.now() - 2 * 60 * 1000) }
      }
    });

    if (envoiRecent > 0) {
      const err = new Error('Un lien vient déjà d’être envoyé : attendez quelques minutes avant d’en demander un autre.');
      err.statusCode = 429;
      err.code = 'RATE_LIMITED';
      throw err;
    }

    const verification = await this.models.EmailVerification.createVerificationToken(
      userId,
      'email_verification',
      {},
      ip
    );

    // Compte créé avec Facebook : avertissement dans l'e-mail (lecture impossible : e-mail sans avertissement)
    let viaFacebook = false;
    try {
      viaFacebook = (await this.models.User.unscoped().count({ where: { id_user: userId, facebook_id: { [Op.ne]: null } } })) > 0;
    } catch { /* colonne absente ou modèle simulé */ }
    const emailResult = await emailService.sendVerificationEmail(user, verification.token, { viaFacebook });

    if (!emailResult.success) {
      await verification.destroy();
      const err = new Error('Email send failed');
      err.statusCode = 500;
      err.code = 'EMAIL_SEND_ERROR';
      throw err;
    }

    return {
      email: user.email,
      expiresIn: '24 heures'
    };
  }

  // ============================================================================
  // VERIFICATION DE TOKEN EMAIL
  // ============================================================================

  /**
   * Verifie un token de verification d'email
   * @param {string} token
   * @param {string} ip
   * @returns {Promise<{user: object}>}
   */
  async verifyEmail(token, ip) {
    if (!token) {
      const err = new Error('Lien incomplet : ouvrez le lien reçu par e-mail.');
      err.statusCode = 400;
      err.code = 'BAD_REQUEST';
      throw err;
    }

    const result = await this.models.EmailVerification.verifyToken(
      token,
      'email_verification',
      ip
    );

    if (!result.success) {
      const err = new Error('Ce lien n’est plus valable : il a déjà servi ou il est trop ancien.');
      err.statusCode = 400;
      err.code = 'INVALID_TOKEN';
      throw err;
    }

    // Session en cache (15 min) : sans cela, le compte restait vu « non vérifié » après le clic sur le lien
    await invalidateUserSession(result.user.id_user);

    return {
      user: {
        id_user: result.user.id_user,
        email: result.user.email,
        nom: result.user.nom,
        prenom: result.user.prenom
      },
      message: result.message
    };
  }

  // ============================================================================
  // PASSWORD RESET
  // ============================================================================

  /**
   * Demande un reset de mot de passe
   * @param {string} email
   * @param {string} ip
   * @returns {Promise<{expiresIn: string}>}
   */
  /**
   * @param {{ enArrierePlan?: boolean }} options enArrierePlan (formulaire public) : réponse immédiate,
   *   e-mail envoyé ensuite. Sinon, un compte existant répondait après l'envoi SMTP (des centaines de
   *   ms) et une adresse inconnue tout de suite : le délai révélait qui a un compte (analyse 2026-11-30).
   */
  async requestPasswordReset(email, ip, { enArrierePlan = false } = {}) {
    if (!email) {
      const err = new Error('L\'email est requis');
      err.statusCode = 400;
      err.code = 'BAD_REQUEST';
      throw err;
    }

    const user = await this.models.User.findOne({ where: { email } });

    // Ne pas reveler si l'email existe ou non (securite)
    if (!user) {
      return { userNotFound: true };
    }

    const hasActive = await this.models.EmailVerification.hasActiveToken(
      user.id_user,
      'password_reset'
    );

    // Lien déjà envoyé : réponse identique à celle d'un email inconnu (pas d'énumération)
    if (hasActive && (user.email_verifie || user.accepte_conditions)) {
      return { rateLimited: true };
    }

    // Compte importé jamais activé : son invitation dure 8 jours et il l'a peut-être perdue. Le même lien
    // lui est renvoyé : n'importe qui peut saisir son adresse ici, cela ne doit pas annuler ce lien.
    const lienExistant = hasActive ? await this.models.EmailVerification.lienActif(user.id_user, 'password_reset') : null;
    if (lienExistant) {
      // Même lien renvoyé : pas plus d'une fois toutes les 15 minutes (avant : à chaque demande)
      const { premiereFoisPendant } = require('./quotaEmail');
      if (!(await premiereFoisPendant(`reinit-renvoi:${user.id_user}`, 15 * 60))) return { expiresIn: '2 heures' };
      const renvoyer = async () => {
        try {
          await emailService.sendPasswordResetEmail(user, lienExistant.token);
        } catch (error) {
          logger.error('Envoi email de réinitialisation échoué:', error.message);
        }
      };
      if (enArrierePlan) setImmediate(() => { renvoyer().catch(() => {}); });
      else await renvoyer();
      return { expiresIn: '2 heures' };
    }
    // Lien valable mais non renvoyable (créé avant le passage aux empreintes, ou secret du serveur changé) :
    // un nouveau lien remplace l'ancien, mais pas plus d'une fois toutes les 15 minutes (sinon n'importe qui,
    // en tapant l'adresse, annulerait à volonté le lien que la personne vient de recevoir)
    if (hasActive) {
      const { premiereFoisPendant } = require('./quotaEmail');
      if (!(await premiereFoisPendant(`reinit-renvoi:${user.id_user}`, 15 * 60))) return { expiresIn: '2 heures' };
    }

    // Compte jamais activé : lien renvoyable tel quel (copie chiffrée), comme une invitation
    const jamaisActive = !user.email_verifie && !user.accepte_conditions;
    const verification = await this.models.EmailVerification.createVerificationToken(
      user.id_user,
      'password_reset',
      jamaisActive ? { renvoyable: true } : {},
      ip
    );

    const envoyer = async () => {
      let envoye = false;
      try {
        envoye = (await emailService.sendPasswordResetEmail(user, verification.token))?.success !== false;
      } catch (error) {
        // Un échec d'envoi ne doit pas produire une erreur visible propre aux comptes existants
        logger.error('Envoi email de réinitialisation échoué:', error.message);
      }
      // Lien jamais reçu : on le retire, sinon une nouvelle demande resterait bloquée 2 h
      if (!envoye) await verification.destroy?.().catch(() => {});
      return envoye;
    };
    if (enArrierePlan) {
      setImmediate(() => { envoyer().catch(() => {}); });
      return { expiresIn: '2 heures' };
    }
    if (!(await envoyer())) return { expiresIn: '2 heures', envoiEchoue: true };
    return { expiresIn: '2 heures' };
  }

  /**
   * Verifie le token de reset et change le mot de passe
   * @param {string} token
   * @param {string} newPassword
   * @param {string} ip
   * @returns {Promise<{email: string}>}
   */
  async resetPassword(token, newPassword, ip) {
    if (!token || !newPassword) {
      const err = new Error('Indiquez le nouveau mot de passe.');
      err.statusCode = 400;
      err.code = 'BAD_REQUEST';
      throw err;
    }

    // Validation du mot de passe
    if (newPassword.length < 12) {
      const err = new Error('Le mot de passe doit contenir au moins 12 caractères');
      err.statusCode = 400;
      err.code = 'PASSWORD_MIN_LENGTH';
      throw err;
    }
    if (!/[a-z]/.test(newPassword)) {
      const err = new Error('Le mot de passe doit contenir au moins une minuscule');
      err.statusCode = 400;
      err.code = 'PASSWORD_LOWERCASE';
      throw err;
    }
    if (!/[A-Z]/.test(newPassword)) {
      const err = new Error('Le mot de passe doit contenir au moins une majuscule');
      err.statusCode = 400;
      err.code = 'PASSWORD_UPPERCASE';
      throw err;
    }
    if (!/[0-9]/.test(newPassword)) {
      const err = new Error('Le mot de passe doit contenir au moins un chiffre');
      err.statusCode = 400;
      err.code = 'PASSWORD_DIGIT';
      throw err;
    }
    if (!/[^A-Za-z0-9]/.test(newPassword)) {
      const err = new Error('Le mot de passe doit contenir au moins un caractère spécial');
      err.statusCode = 400;
      err.code = 'PASSWORD_SPECIAL';
      throw err;
    }

    const result = await this.models.EmailVerification.verifyToken(
      token,
      'password_reset',
      ip
    );

    if (!result.success) {
      const err = new Error('Ce lien n’est plus valable : il a déjà servi ou il est trop ancien.');
      err.statusCode = 400;
      err.code = 'INVALID_TOKEN';
      throw err;
    }

    // Compte ouvert pour la personne (liste importée ou inscription sans compte) qu'elle active ici pour la
    // première fois : pas d'alerte « Mot de passe modifié », elle n'en avait pas (2026-12-18)
    const { jamaisActive } = require('./evenement/compteImporte');
    const premiereActivation = jamaisActive(result.user);

    const bcrypt = require('bcrypt');
    const rounds = parseInt(process.env.BCRYPT_ROUNDS) || 12;
    const hashedPassword = await bcrypt.hash(newPassword, rounds);
    // La personne qui prouve qu'elle reçoit les e-mails reprend le compte seule : Google et Facebook sont
    // détachés, même si l'adresse était déjà vérifiée (audit V13, puis V14 S1 : l'e-mail « Connexion avec
    // Google ajoutée » renvoie ici si ce n'est pas elle). Elle les relie de nouveau en se connectant avec eux.
    const liaisonsNonProuvees = { google_id: null, facebook_id: null };

    // Nouveau mot de passe => toutes les sessions existantes sont coupées :
    // refresh token effacé (plus de renouvellement) et cache de session invalidé.
    // Le lien est arrivé dans sa boîte : l'email est vérifié. Un compte créé pour lui (liste
    // d'inscription importée) accepte ici les conditions d'utilisation, rappelées sur la page.
    await result.user.update({
      password: hashedPassword,
      password_changed_at: new Date(),
      refresh_token: null,
      refresh_token_expires: null,
      email_verifie: true,
      accepte_conditions: true,
      ...liaisonsNonProuvees,
      ...(result.user.accepte_conditions ? {} : { date_acceptation_conditions: new Date() })
    });
    if (this.models.SessionConnexion) await this.models.SessionConnexion.couper({ id_user: result.user.id_user });
    await invalidateUserSession(result.user.id_user);

    await this.models.EmailVerification.invalidateUserTokens(result.user.id_user);

    if (!premiereActivation) await emailService.sendPasswordChangedEmail(result.user);

    // Lien « Confirmer mon inscription » d'une inscription faite sans compte depuis la page d'un événement
    // (2026-12-16) : ce même clic confirme l'inscription, avec les réponses déjà données
    const idEvenement = result.verification?.metadata?.inscription_evenement;
    if (idEvenement) {
      let evenementService = null;
      try { evenementService = require('./serviceContainer').evenementService; } catch { evenementService = null; }
      const { terminerApresMotDePasse } = require('./evenement/inscriptionDirecte');
      const inscription = await terminerApresMotDePasse(evenementService, idEvenement, result.user.id_user);
      return { email: result.user.email, inscription };
    }

    return { email: result.user.email };
  }

  // ============================================================================
  // EMAIL CHANGE
  // ============================================================================

  /**
   * Demande un changement d'email
   * @param {number} userId
   * @param {string} newEmail
   * @param {string} password
   * @param {string} ip
   * @returns {Promise<{currentEmail: string, newEmail: string, expiresIn: string}>}
   */
  async requestEmailChange(userId, newEmail, password, ip) {
    if (!newEmail || !password) {
      const err = new Error('Indiquez la nouvelle adresse et votre mot de passe.');
      err.statusCode = 400;
      err.code = 'BAD_REQUEST';
      throw err;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newEmail)) {
      const err = new Error('Format d\'email invalide');
      err.statusCode = 400;
      err.code = 'INVALID_EMAIL';
      throw err;
    }

    // unscoped : le mot de passe est exclu par défaut, et la comparaison échouait toujours
    const user = await this.models.User.unscoped().findByPk(userId);

    const bcrypt = require('bcrypt');
    const isValidPassword = await bcrypt.compare(password, user.password);

    if (!isValidPassword) {
      const err = new Error('Mot de passe incorrect');
      err.statusCode = 401;
      err.code = 'WRONG_PASSWORD';
      throw err;
    }

    const emailExists = await this.models.User.findOne({
      where: {
        email: newEmail,
        id_user: { [Op.ne]: userId }
      }
    });

    if (emailExists) {
      const err = new Error('Cet email est déjà utilisé');
      err.statusCode = 409;
      err.code = 'EMAIL_CONFLICT';
      throw err;
    }

    const verification = await this.models.EmailVerification.createVerificationToken(
      userId,
      'email_change',
      { newEmail },
      ip
    );

    await Promise.all([
      emailService.sendEmailChangeNotification(user, newEmail),
      emailService.sendEmailChangeConfirmation(newEmail, user, verification.token)
    ]);

    return {
      currentEmail: user.email,
      newEmail,
      expiresIn: '24 heures'
    };
  }

  /**
   * Confirme le changement d'email
   * @param {string} token
   * @param {string} ip
   * @returns {Promise<{newEmail: string}>}
   */
  async confirmEmailChange(token, ip) {
    const result = await this.models.EmailVerification.verifyToken(
      token,
      'email_change',
      ip
    );

    if (!result.success) {
      const err = new Error('Ce lien n’est plus valable : il a déjà servi ou il est trop ancien.');
      err.statusCode = 400;
      err.code = 'INVALID_TOKEN';
      throw err;
    }

    // Adresse changée : les connexions ouvertes ailleurs sont coupées (un voleur de session ne garde
    // pas l'accès) et la session en cache est effacée (analyse sécurité 2026-11-30)
    await result.user.update({ refresh_token: null, refresh_token_expires: null });
    // Connexions de tous les appareils (table session_connexion ; avant, seule l'ancienne colonne était vidée)
    if (this.models.SessionConnexion) await this.models.SessionConnexion.couper({ id_user: result.user.id_user });
    await invalidateUserSession(result.user.id_user);

    return { newEmail: result.user.email };
  }

  // ============================================================================
  // ADMIN
  // ============================================================================

  /**
   * Obtient les statistiques de verification
   * @returns {Promise<object>}
   */
  async getVerificationStats() {
    return this.models.EmailVerification.getStats();
  }

  /**
   * Nettoie les tokens expires
   * @returns {Promise<number>} Nombre de tokens nettoyes
   */
  async cleanupTokens() {
    return this.models.EmailVerification.cleanExpiredTokens();
  }
}

module.exports = EmailVerificationService;
