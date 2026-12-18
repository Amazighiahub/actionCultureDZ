// services/EmailService.js - Service email refactorisé avec templates externes
const logger = require('../utils/logger');
const { lienPourEmail } = require('../utils/lienEnLigne');
const { maskEmail } = require('../utils/maskPII');
const { compterEnvoi, reserverEnvoi, rendreEnvoi } = require('./quotaEmail');
/** Envois non reportés au lendemain quand la limite du jour est atteinte */
const NON_REPORTABLES = ['groupe', 'rappel', 'newsletter'];
const nodemailer = require('nodemailer');
const fs = require('fs').promises;
const path = require('path');
const handlebars = require('handlebars');
const { texteLisible } = require('../helpers/i18n');
const { escapeHtml } = require('../utils/sanitize');

class EmailService {
  constructor() {
    this.transporter = null;
    this.isPaused = process.env.EMAIL_PAUSED === 'true' || false;
    this.compiledTemplates = {}; // Cache pour les templates compilés

    // Initialiser le transporter si les emails ne sont pas en pause
    if (!this.isPaused) {
      this.initializeTransporter();
    }
  }

  /**
   * État de l'envoi réel : 'pause' (EMAIL_PAUSED : envois simulés, rien ne part),
   * 'non_configure' (adresse ou mot de passe SMTP manquant) ou 'actif'.
   * @returns {'pause'|'non_configure'|'actif'}
   */
  etatEnvoi() {
    if (this.isPaused) return 'pause';
    return this.transporter ? 'actif' : 'non_configure';
  }

  /**
   * Échappe les caractères HTML pour prévenir les injections XSS dans les emails.
   * @param {string} str - La chaîne à échapper.
   * @returns {string} La chaîne échappée.
   */
  _escapeHtml(str) {
    return escapeHtml(str);
  }

  /**
   * Envoie à une liste par petits paquets (5 à la fois, courte pause entre deux) au lieu de tout
   * d'un coup : la messagerie refusait une partie des envois groupés sans que personne ne le voie.
   * Résultats dans l'ordre de la liste, comme Promise.all.
   */
  async _parPaquets(elements, envoyer, { taille = 5, pauseMs = 300 } = {}) {
    const resultats = [];
    for (let i = 0; i < elements.length; i += taille) {
      resultats.push(...await Promise.all(elements.slice(i, i + taille).map(envoyer)));
      if (pauseMs && i + taille < elements.length) await new Promise(r => setTimeout(r, pauseMs));
    }
    return resultats;
  }

  /** Texte d'un champ multilingue (prénom, nom, nom d'événement…) : français, sinon la langue remplie */
  _texte(val) {
    return texteLisible(val);
  }

  /** Prénom pour « Bonjour … » ; le nom quand le prénom est vide (comptes créés par import) */
  _prenom(user) {
    return this._texte(user?.prenom) || this._texte(user?.nom);
  }

  /**
   * Initialise le transporteur Nodemailer.
   */
  initializeTransporter() {
    // Délais maximum et connexions réutilisées : un serveur d'e-mails figé bloquait plusieurs minutes
    // l'inscription et « mot de passe oublié » (attente sans fin), et chaque e-mail ouvrait une connexion
    const delaisEtPool = {
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000,
      pool: true,
      maxConnections: 3
    };
    if (process.env.EMAIL_SERVICE === 'gmail') {
      this.transporter = nodemailer.createTransport({
        ...delaisEtPool,
        service: 'gmail',
        auth: {
          user: process.env.EMAIL_USER,
          pass: process.env.EMAIL_PASSWORD,
        },
      });
    } else {
      // Configuration SMTP (supporte EMAIL_* et SMTP_* variables)
      const smtpHost = process.env.SMTP_HOST || process.env.EMAIL_HOST;
      const smtpUser = process.env.SMTP_USER || process.env.EMAIL_USER;
      const smtpPass = process.env.SMTP_PASS || process.env.SMTP_PASSWORD || process.env.EMAIL_PASSWORD;
      const smtpPort = process.env.SMTP_PORT || process.env.EMAIL_PORT || 587;

      logger.info(`📧 SMTP config: host=${smtpHost} port=${smtpPort} user=${smtpUser ? smtpUser.substring(0, 5) + '...' : 'MISSING'}`);

      if (!smtpHost || !smtpUser || !smtpPass) {
        logger.error('❌ Configuration SMTP incomplète — emails désactivés');
        return;
      }

      this.transporter = nodemailer.createTransport({
        ...delaisEtPool,
        host: smtpHost,
        port: parseInt(smtpPort),
        secure: (process.env.SMTP_SECURE || process.env.EMAIL_SECURE) === 'true',
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
    }
    this.verifyConnection();
  }

  /**
   * Vérifie la connexion au serveur SMTP.
   */
  async verifyConnection() {
    if (this.isPaused || !this.transporter) return;
    try {
      await this.transporter.verify();
      logger.info('✅ Service email prêt à envoyer.');
    } catch (error) {
      logger.error('❌ Erreur de configuration du service email:', error);
    }
  }

  /**
   * Récupère, compile et met en cache un template HTML.
   * @param {string} templateName - Le nom du fichier de template (sans .html).
   * @returns {Function} - La fonction de template Handlebars compilée.
   */
  async getTemplate(templateName) {
    // Si le template est déjà compilé, on le retourne depuis le cache.
    if (this.compiledTemplates[templateName]) {
      return this.compiledTemplates[templateName];
    }

    try {
      const templatePath = path.join(__dirname, `../templates/emails/${templateName}.html`);
      const templateSource = await fs.readFile(templatePath, 'utf-8');
      
      // Compilation et mise en cache.
      this.compiledTemplates[templateName] = handlebars.compile(templateSource);
      return this.compiledTemplates[templateName];
    } catch (error) {
      logger.error(`❌ Erreur lors du chargement du template email "${templateName}":`, error);
      throw new Error(`Le template ${templateName} est introuvable.`);
    }
  }

  /**
   * Sanitise un sujet d'email : supprime CRLF, tab, tronque à 200 chars.
   * @private
   */
  _sanitizeSubject(str) {
    return String(str || '').replace(/[\r\n\t]/g, ' ').trim().substring(0, 200);
  }

  /**
   * Méthode d'envoi d'email principale et générique.
   */
  async sendEmail(to, subject, html, attachments = null, text = null, options = {}) {
    const headers = options.headers || null;
    // Protection contre l'injection CRLF dans les en-têtes email
    if (/[\r\n]/.test(to) || /[\r\n]/.test(subject)
        || (headers && Object.values(headers).some(v => /[\r\n]/.test(String(v))))) {
      logger.error(`Tentative d'injection email détectée — to: ${maskEmail(to)}`);
      return { success: false, error: 'Invalid email headers' };
    }

    if (this.isPaused) {
      logger.info(`\n📧 [SIMULATION] Envoi à: ${maskEmail(to)} | Sujet: ${subject}`);
      return { success: true, messageId: 'simulated-' + Date.now() };
    }

    // Quota : part du type d'e-mail et limite par destinataire (une seule fois : pas pour une relance)
    let reservation = null;
    if (!options.dejaReserve) {
      const r = await reserverEnvoi(to, options.type || 'transactionnel', { sansLimiteDestinataire: !!options.sansLimiteDestinataire });
      reservation = r;
      if (!r.ok) {
        logger.warn(`Email non envoyé (limite du jour : ${r.raison}, type ${options.type || 'transactionnel'}) → ${maskEmail(to)}`);
        // Limite du jour (totale ou du type) : un e-mail adressé à une personne repart le lendemain, au lieu
        // d'être perdu sans que personne le sache (analyse 2026-12-18). Pas les envois groupés ni les rappels
        // (« c'est demain » n'a plus de sens le lendemain ; l'organisateur peut renvoyer aux manquants), ni la
        // limite par destinataire (protection contre les envois en rafale vers une même adresse).
        if ((r.raison === 'quota' || r.raison === 'type') && !NON_REPORTABLES.includes(options.type)
            && !options.sansRelance && !attachments
            && await this._reporterAuLendemain({ to, subject, html, texteBrut: text, headers, type: options.type })) {
          return { success: true, enAttente: true, reporte: true };
        }
        return { success: false, error: 'Limite d’envoi du jour atteinte', limite: r.raison };
      }
    }

    try {
      const mailOptions = {
        from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
        to,
        subject,
        html,
        ...(text ? { text } : {}),
        ...(headers ? { headers } : {}),
        attachments,
      };

      const result = await this.transporter.sendMail(mailOptions);
      // Compté à la réservation ; seul un envoi non réservé (cas exceptionnel) est compté ici
      if (options.dejaReserve === undefined && !reservation) await compterEnvoi();
      logger.info(`Email envoyé. ID: ${result.messageId} → ${maskEmail(to)}`);
      return { success: true, messageId: result.messageId };
    } catch (error) {
      logger.error('Erreur envoi email:', error.message);
      if (!options.sansRelance && !attachments && await this._relancerPlusTard({ to, subject, html, texteBrut: text, headers, dejaReserve: true, type: options.type })) {
        return { success: true, enAttente: true };
      }
      // Pas envoyé et pas remis en file : les places du quota sont rendues
      await rendreEnvoi(reservation).catch(() => {});
      return { success: false, error: error.message };
    }
  }

  /**
   * Limite du jour atteinte : l'e-mail repart après minuit (heure des compteurs), étalé sur une heure ;
   * s'il est encore refusé, nouveaux essais espacés (la file).
   * @returns {Promise<boolean>} vrai si l'e-mail est bien en file
   */
  async _reporterAuLendemain(donnees) {
    try {
      const file = require('./emailQueueService');
      if (!file?.isInitialized) return false;
      const demain = new Date();
      demain.setUTCHours(24, 5, 0, 0);
      const delay = demain.getTime() - Date.now() + Math.floor(Math.random() * 60 * 60 * 1000);
      const res = await file.addEmail({ ...donnees, dejaReserve: false }, { delay, attempts: 4, backoff: { type: 'exponential', delay: 2 * 60 * 60 * 1000 } });
      return !!res?.jobId;
    } catch (err) {
      logger.warn(`Report au lendemain impossible pour ${maskEmail(donnees.to)}: ${err.message}`);
      return false;
    }
  }

  /**
   * Refus de la messagerie (panne, quota du jour atteint) : l'e-mail repart plus tard par la file, pendant
   * environ 2 h 30. Avant : perdu, un lien de validation ou de mot de passe oublié n'arrivait jamais.
   * @returns {Promise<boolean>} vrai si l'e-mail est bien en file
   */
  async _relancerPlusTard(donnees) {
    try {
      const file = require('./emailQueueService');
      if (!file?.isInitialized) return false;
      const res = await file.addEmail(donnees, { delay: 5 * 60 * 1000, attempts: 6, backoff: { type: 'exponential', delay: 5 * 60 * 1000 } });
      return !!res?.jobId;
    } catch (err) {
      logger.warn(`Relance impossible pour ${maskEmail(donnees.to)}: ${err.message}`);
      return false;
    }
  }

  // ========================================================================
  // MÉTHODES SPÉCIFIQUES UTILISANT LES TEMPLATES
  // ========================================================================

  /**
   * Envoie l'email de vérification de compte.
   * @param {object} user - L'objet utilisateur (doit contenir prenom, email).
   * @param {string} token - Le jeton de vérification.
   */
  async sendVerificationEmail(user, token, { viaFacebook = false } = {}) {
    try {
      const verificationUrl = `${process.env.FRONTEND_URL}/verify-email/${token}`;
      
      const template = await this.getTemplate('user-verification');
      const html = template({
        prenom: this._prenom(user),
        verificationUrl: verificationUrl,
        // Compte créé avec Facebook (adresse non certifiée par Facebook) : la personne qui reçoit le lien
        // est prévenue, pour ne pas confirmer un compte créé par quelqu'un d'autre (audit V13)
        viaFacebook,
      });

      return await this.sendEmail(user.email, 'Vérifiez votre compte Tala DZ', html, null, null, { type: 'verification' });
    } catch (error) {
      logger.error("Erreur dans sendVerificationEmail:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Invitation d'une personne inscrite par un organisateur (liste importée) : sa demande est
   * reçue, son espace est prêt, elle choisit son mot de passe (lien valable 8 jours).
   */
  async sendInvitationInscription(user, token, evenement) {
    try {
      const lien = `${process.env.FRONTEND_URL}/reset-password/${token}?premier=invitation`;
      const pageEvenement = `${process.env.FRONTEND_URL}/evenements/${evenement?.id_evenement}`;
      const nomEvenement = this._texte(evenement?.nom_evenement);
      const nom = this._prenom(user);
      const connexion = `${process.env.FRONTEND_URL}/auth`;
      // Pas d'inscription d'office (audit V7 E2) : la personne choisit son mot de passe (elle accepte
      // alors Tala DZ), puis confirme elle-même son inscription sur la page de l'événement
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2b2a26;">
          <h2 style="color: #3A4224;">Votre accès à Tala DZ et votre inscription</h2>
          <p>Bonjour ${this._escapeHtml(nom)},</p>
          <p>L'organisateur de <b>${this._escapeHtml(nomEvenement || "l'événement")}</b> a transmis votre demande d'inscription
          sur <b>Tala DZ</b>, la plateforme de la culture algérienne. <b>Rien n'est fait sans votre accord</b> :</p>
          <ol>
            <li>choisissez le mot de passe de votre compte Tala DZ (vous acceptez ainsi les <a href="${encodeURI(process.env.FRONTEND_URL + '/a-propos#conditions')}">conditions d'utilisation</a> de Tala DZ) ;</li>
            <li>connectez-vous à Tala DZ avec ce mot de passe, puis, sur la <a href="${encodeURI(pageEvenement)}">page de l'événement</a>, confirmez ou refusez votre inscription.</li>
          </ol>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${encodeURI(lien)}" style="background-color: #3A4224; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold;">Choisir mon mot de passe Tala DZ</a>
          </p>
          <div style="background: #f4efe3; border-radius: 8px; padding: 12px 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px;"><b>Ce mot de passe sert aussi à vous connecter à Tala DZ</b>, à chaque visite, pour retrouver votre compte et vos inscriptions. Gardez-le précieusement.</p>
            <p style="margin: 0;">Pour vous connecter, allez sur <a href="${encodeURI(connexion)}">taladz.com</a> et saisissez :<br>
            • votre adresse e-mail : <b>${this._escapeHtml(user.email)}</b><br>
            • le mot de passe que vous aurez choisi.</p>
          </div>
          <p>Une fois votre inscription confirmée, l'organisateur l'étudie et vous serez prévenu(e) de sa décision.</p>
          <p style="font-size: 14px; color: #6b6a63;">Ce lien est personnel et valable 8 jours. Ce mot de passe sert uniquement sur taladz.com : ce n'est pas celui de votre boîte e-mail.</p>
          <p style="font-size: 14px; color: #6b6a63;">Vous ne souhaitez pas de compte ? Ne faites rien, ou écrivez-nous à contact@taladz.com et nous le supprimerons.</p>
          <p>L'équipe Tala DZ</p>
        </div>`;
      return await this.sendEmail(user.email, `Votre accès à Tala DZ et votre inscription : ${this._sanitizeSubject(nomEvenement) || 'Tala DZ'}`, html, null, null, { type: 'groupe' });
    } catch (error) {
      logger.error('Erreur dans sendInvitationInscription:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Compte existant ajouté par l'organisateur (import d'une liste) : il confirme ou refuse lui-même
   * son inscription sur la page de l'événement. Il n'est jamais inscrit d'office.
   */
  async sendDemandeConfirmationInscription(user, evenement) {
    try {
      const pageEvenement = `${process.env.FRONTEND_URL}/evenements/${evenement?.id_evenement}`;
      const nomEvenement = this._texte(evenement?.nom_evenement);
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2b2a26;">
          <h2 style="color: #3A4224;">Confirmez votre inscription</h2>
          <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
          <p>L'organisateur de <b>${this._escapeHtml(nomEvenement || "l'événement")}</b> a transmis votre demande d'inscription sur Tala DZ.
          Vous n'êtes inscrit(e) que si vous le confirmez.</p>
          <p style="text-align: center; margin: 28px 0;">
            <a href="${encodeURI(pageEvenement)}" style="background-color: #3A4224; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold;">Confirmer ou refuser</a>
          </p>
          <p>Pour répondre, connectez-vous à <b>Tala DZ</b> (taladz.com) avec votre adresse e-mail <b>${this._escapeHtml(user.email)}</b> et votre mot de passe Tala DZ. Si vous l'avez oublié, utilisez « Mot de passe oublié » sur la page de connexion.</p>
          <p style="font-size: 14px; color: #6b6a63;">Vous n'êtes pas à l'origine de cette demande ? Cliquez sur « Refuser » sur la page de l'événement, ou ignorez ce message.</p>
          <p>L'équipe Tala DZ</p>
        </div>`;
      return await this.sendEmail(user.email, `Confirmez votre inscription : ${this._sanitizeSubject(nomEvenement) || 'Tala DZ'}`, html, null, null, { type: 'groupe' });
    } catch (error) {
      logger.error('Erreur dans sendDemandeConfirmationInscription:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Inscription faite depuis la page de l'événement sans être connecté (2026-12-16). `lien` : adresse
   * « choisir mon mot de passe » (compte créé pour elle, ou jamais activé) ; un seul clic confirme alors
   * l'adresse, ouvre le compte et l'inscription. Sans `lien` (compte déjà actif) : se connecter et confirmer.
   * Type « verification » : au plus 5 par jour et par adresse, une personne ne peut pas en inonder une autre.
   */
  async sendInscriptionDirecte(user, evenement, { lien = null } = {}) {
    try {
      const pageEvenement = `${process.env.FRONTEND_URL}/evenements/${evenement?.id_evenement}`;
      const nomEvenement = this._texte(evenement?.nom_evenement) || "l'événement";
      const esc = (v) => this._escapeHtml(v);
      const bouton = (href, texte) => `<p style="text-align: center; margin: 28px 0;">
            <a href="${encodeURI(href)}" style="background-color: #3A4224; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold;">${texte}</a>
          </p>`;
      const corps = lien
        ? `<p>Pour terminer votre inscription à <b>${esc(nomEvenement)}</b>, choisissez le mot de passe de votre compte <b>Tala DZ</b>, la plateforme de la culture algérienne.
          Ce seul clic confirme votre adresse, ouvre votre compte et confirme votre inscription.</p>
          ${bouton(lien, 'Confirmer mon inscription')}
          <p>Vous acceptez ainsi les <a href="${encodeURI(process.env.FRONTEND_URL + '/a-propos#conditions')}">conditions d'utilisation</a> de Tala DZ.
          Ce mot de passe vous servira à vous connecter à taladz.com avec votre adresse <b>${esc(user.email)}</b> : ce n'est pas celui de votre boîte e-mail.</p>
          <p style="font-size: 14px; color: #6b6a63;">Ce lien est personnel et valable 8 jours. Sans clic, la demande est effacée, et le compte aussi s'il n'a jamais servi.</p>`
        : `<p>Une inscription à <b>${esc(nomEvenement)}</b> a été demandée avec votre adresse sur <b>Tala DZ</b>.
          Vous avez déjà un compte : connectez-vous, puis confirmez votre inscription sur la page de l'événement.</p>
          ${bouton(pageEvenement, 'Confirmer mon inscription')}
          <p>Mot de passe oublié ? Utilisez « Mot de passe oublié » sur la page de connexion.</p>
          <p style="font-size: 14px; color: #6b6a63;">Sans confirmation de votre part, vous n'êtes pas inscrit(e) ; la demande est effacée après 8 jours.</p>`;
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2b2a26;">
          <h2 style="color: #3A4224;">Confirmez votre inscription</h2>
          <p>Bonjour ${esc(this._prenom(user))},</p>
          ${corps}
          <p style="font-size: 14px; color: #6b6a63;">Vous n'êtes pas à l'origine de cette demande ? Ignorez ce message : rien ne sera fait.</p>
          <p>L'équipe Tala DZ</p>
        </div>`;
      return await this.sendEmail(user.email, `Confirmez votre inscription : ${this._sanitizeSubject(nomEvenement) || 'Tala DZ'}`, html, null, null, { type: 'verification' });
    } catch (error) {
      logger.error('Erreur dans sendInscriptionDirecte:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Inscription reçue : la personne sait que c'est enregistré et que l'organisateur va confirmer
   * (le message « confirmée » n'arrive qu'à la confirmation, par notifierValidationProfessionnel)
   */
  async sendInscriptionRecue(user, evenement, { montant = null } = {}) {
    try {
      const pageEvenement = `${process.env.FRONTEND_URL}/evenements/${evenement?.id_evenement}`;
      const nomEvenement = this._texte(evenement?.nom_evenement);
      const esc = (v) => this._escapeHtml(v);
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2b2a26;">
          <h2 style="color: #3A4224;">Inscription reçue</h2>
          <p>Bonjour ${esc(this._prenom(user))},</p>
          <p>Votre inscription à <b>${esc(nomEvenement || "l'événement")}</b> est bien enregistrée.</p>
          <p>L'organisateur va maintenant la confirmer. Vous recevrez un message à ce moment-là.</p>
          ${montant ? `<p style="background-color: #f6f4ec; padding: 12px 16px; border-radius: 8px;">Montant de votre participation : <b>${esc(montant)}</b>, à régler directement auprès de l'organisateur. Tala DZ ne perçoit aucune somme.</p>` : ''}
          <p style="text-align: center; margin: 28px 0;">
            <a href="${encodeURI(pageEvenement)}" style="background-color: #3A4224; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold;">Voir l'événement</a>
          </p>
          <p style="font-size: 14px; color: #6b6a63;">Vous pouvez annuler votre inscription à tout moment sur la page de l'événement.</p>
          <p>L'équipe Tala DZ</p>
        </div>`;
      // Adressé à une seule personne : part « transactionnel » (avant : « groupe », vidée par une newsletter)
      return await this.sendEmail(user.email, `Inscription reçue : ${this._sanitizeSubject(nomEvenement) || 'Tala DZ'}`, html, null, null, { type: 'transactionnel' });
    } catch (error) {
      logger.error('Erreur dans sendInscriptionRecue:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Message de l'organisateur à un participant : texte (liens cliquables), point de rencontre,
   * boutons programme PDF / groupe WhatsApp / dossier Drive, lien vers la page de l'événement.
   */
  async sendMessageParticipant(user, { evenement, titre, message, point_rencontre, lien_programme, lien_whatsapp, lien_drive }) {
    try {
      const esc = (v) => this._escapeHtml(String(v ?? ''));
      const avecLiens = (t) => esc(t).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}" style="color:#3A4224">${url}</a>`);
      const nomEvenement = this._texte(evenement?.nom_evenement);
      const prenom = this._prenom(user);
      const pageEvenement = `${process.env.FRONTEND_URL}/evenements/${evenement.id_evenement}`;
      const bouton = (lien, libelle, couleur) => lien
        ? `<a href="${esc(lien)}" style="display:inline-block;margin:6px;background-color:${couleur};color:white;padding:12px 22px;text-decoration:none;border-radius:8px;font-weight:bold;">${libelle}</a>`
        : '';
      const boutons = [
        bouton(lien_programme, '📄 Programme (PDF)', '#3A4224'),
        bouton(lien_whatsapp, '💬 Groupe WhatsApp', '#1f8f4e'),
        bouton(lien_drive, '📁 Dossier Drive', '#2f5f9e')
      ].join('');
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #2b2a26;">
          <p style="color: #6b6a63; font-size: 14px; margin-bottom: 4px;">${esc(nomEvenement || 'Votre événement')}</p>
          <h2 style="color: #3A4224; margin-top: 0;">${esc(titre)}</h2>
          ${prenom ? `<p>Bonjour ${esc(prenom)},</p>` : ''}
          <p dir="auto" style="line-height: 1.6; white-space: pre-wrap;">${avecLiens(message)}</p>
          ${point_rencontre ? `<p dir="auto" style="background: #f4efe3; border-radius: 8px; padding: 12px 16px;"><b>📍 Point de rencontre :</b> ${avecLiens(point_rencontre)}</p>` : ''}
          ${boutons ? `<p style="text-align: center; margin: 24px 0;">${boutons}</p>` : ''}
          <p style="font-size: 14px;"><a href="${encodeURI(pageEvenement)}" style="color: #3A4224;">Voir l'événement sur Tala DZ</a></p>
          <p style="font-size: 13px; color: #6b6a63;">Message envoyé par l'organisateur aux participants inscrits, via Tala DZ.</p>
        </div>`;
      const texte = [
        nomEvenement, titre, '', message,
        point_rencontre ? `\nPoint de rencontre : ${point_rencontre}` : '',
        lien_programme ? `Programme (PDF) : ${lien_programme}` : '',
        lien_whatsapp ? `Groupe WhatsApp : ${lien_whatsapp}` : '',
        lien_drive ? `Dossier Drive : ${lien_drive}` : '',
        `\nL'événement : ${pageEvenement}`
      ].filter(l => l !== '').join('\n');
      const sujet = `${titre} — ${nomEvenement || 'Tala DZ'}`.replace(/[\r\n]+/g, ' ');
      return await this.sendEmail(user.email, sujet, html, null, texte, { type: 'groupe' });
    } catch (error) {
      logger.error('Erreur dans sendMessageParticipant:', error);
      return { success: false, error: error.message };
    }
  }

  async sendPasswordResetEmail(user, token) {
    try {
      const resetUrl = `${process.env.FRONTEND_URL}/reset-password/${token}`;

      // Utiliser un template simple si le template dédié n'existe pas
      let html;
      try {
        const template = await this.getTemplate('password-reset');
        html = template({
          prenom: this._prenom(user),
          resetUrl: resetUrl,
          email: user.email,
          loginUrl: `${process.env.FRONTEND_URL}/auth`,
        });
      } catch {
        // Template de secours
        html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Le mot de passe de votre compte Tala DZ</h2>
            <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
            <p>Ce message concerne votre compte sur <b>Tala DZ (taladz.com)</b>, la plateforme de la culture algérienne. Cliquez sur le lien ci-dessous pour choisir le mot de passe qui vous permettra d'accéder à votre compte sur taladz.com :</p>
            <p><a href="${encodeURI(resetUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Choisir mon mot de passe Tala DZ</a></p>
            <p>Ce lien est valable pendant 2 heures. Votre identifiant est votre adresse e-mail : ${this._escapeHtml(user.email)}.</p>
            <p><b>Ce mot de passe sert uniquement sur taladz.com.</b> Ce n'est pas celui de votre boîte e-mail.</p>
            <p>Si vous n'êtes pas à l'origine de ce message, ignorez-le : votre mot de passe Tala DZ actuel ne change pas.</p>
            <p>L'équipe Tala DZ</p>
          </div>
        `;
      }

      return await this.sendEmail(user.email, 'Votre mot de passe pour accéder à Tala DZ (taladz.com)', html, null, null, { type: 'reinitialisation' });
    } catch (error) {
      logger.error("Erreur dans sendPasswordResetEmail:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Envoie un email de confirmation après changement de mot de passe
   * @param {object} user - L'objet utilisateur
   */
  async sendPasswordChangedEmail(user) {
    try {
      let html;
      try {
        const template = await this.getTemplate('password-changed');
        html = template({
          prenom: this._prenom(user),
          email: user.email,
          date: new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' })
        });
      } catch {
        html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2>Mot de passe modifié</h2>
            <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
            <p>Votre mot de passe a été modifié avec succès le ${new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' })}.</p>
            <p>Si vous n'êtes pas à l'origine de cette modification, veuillez nous contacter immédiatement.</p>
            <p>L'équipe Tala DZ</p>
          </div>
        `;
      }

      return await this.sendEmail(user.email, 'Votre mot de passe a été modifié', html, null, null, { type: 'securite' });
    } catch (error) {
      logger.error("Erreur dans sendPasswordChangedEmail:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Avertit la personne qu'un compte Google ou Facebook vient d'être relié à son compte (audit V14 S1) :
   * si ce n'est pas elle, elle reprend la main avec « Mot de passe oublié ».
   * @param {object} user - L'utilisateur
   * @param {'google'|'facebook'} fournisseur
   */
  async sendCompteRelie(user, fournisseur) {
    try {
      const nom = fournisseur === 'facebook' ? 'Facebook' : 'Google';
      const date = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Algiers' });
      const lien = `${process.env.FRONTEND_URL || 'https://taladz.com'}/forgot-password`;
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>Connexion avec ${nom} ajoutée</h2>
          <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
          <p>Le ${date}, un compte ${nom} a été relié à votre compte Tala DZ (${this._escapeHtml(user.email)}). Vous pouvez maintenant vous connecter avec ${nom}.</p>
          <p><strong>Si ce n'est pas vous</strong>, choisissez tout de suite un nouveau mot de passe : <a href="${encodeURI(lien)}">${this._escapeHtml(lien)}</a>. Toutes les connexions ouvertes seront fermées. Puis écrivez-nous en répondant à cet e-mail.</p>
          <p>L'équipe Tala DZ</p>
        </div>
      `;
      return await this.sendEmail(user.email, `Connexion avec ${nom} ajoutée à votre compte Tala DZ`, html, null, null, { type: 'securite' });
    } catch (error) {
      logger.error('Erreur dans sendCompteRelie:', error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Notifie l'utilisateur qu'une demande de changement d'email a été faite
   * @param {object} user - L'utilisateur actuel
   * @param {string} newEmail - Le nouvel email demandé
   */
  async sendEmailChangeNotification(user, newEmail) {
    try {
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>Demande de changement d'email</h2>
          <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
          <p>Une demande de changement d'adresse email a été effectuée sur votre compte.</p>
          <p><strong>Ancien email :</strong> ${this._escapeHtml(user.email)}</p>
          <p><strong>Nouvel email demandé :</strong> ${this._escapeHtml(newEmail)}</p>
          <p>Un email de confirmation a été envoyé à la nouvelle adresse.</p>
          <p>Si vous n'êtes pas à l'origine de cette demande, veuillez nous contacter immédiatement.</p>
          <p>L'équipe Tala DZ</p>
        </div>
      `;

      return await this.sendEmail(user.email, 'Demande de changement d\'email', html, null, null, { type: 'securite' });
    } catch (error) {
      logger.error("Erreur dans sendEmailChangeNotification:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Envoie un email de confirmation au nouvel email
   * @param {string} newEmail - Le nouvel email
   * @param {object} user - L'utilisateur
   * @param {string} token - Le token de confirmation
   */
  async sendEmailChangeConfirmation(newEmail, user, token) {
    try {
      const confirmUrl = `${process.env.FRONTEND_URL}/confirm-email-change/${token}`;

      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2>Confirmez votre nouvelle adresse email</h2>
          <p>Bonjour ${this._escapeHtml(this._prenom(user))},</p>
          <p>Pour confirmer que ${this._escapeHtml(newEmail)} est bien votre nouvelle adresse email, cliquez sur le lien ci-dessous :</p>
          <p><a href="${encodeURI(confirmUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Confirmer mon email</a></p>
          <p>Ce lien est valable pendant 24 heures.</p>
          <p>L'équipe Tala DZ</p>
        </div>
      `;

      return await this.sendEmail(newEmail, 'Confirmez votre nouvelle adresse email', html, null, null, { type: 'securite' });
    } catch (error) {
      logger.error("Erreur dans sendEmailChangeConfirmation:", error);
      return { success: false, error: error.message };
    }
  }

  // ========================================================================
  // MÉTHODES POUR LES ÉVÉNEMENTS
  // ========================================================================

  /**
   * Envoie une confirmation d'inscription à un événement
   * @param {Object} params
   * @param {string} params.email - Email du destinataire
   * @param {string} params.prenom - Prénom du participant
   * @param {string} params.nomEvenement - Nom de l'événement
   * @param {string} params.dateDebut - Date de début
   * @param {string} [params.dateFin] - Date de fin
   * @param {string} [params.heureDebut] - Heure de début
   * @param {string} [params.heureFin] - Heure de fin
   * @param {string} [params.lieu] - Nom du lieu
   * @param {string} [params.adresse] - Adresse du lieu
   * @param {string} [params.typeEvenement] - Type d'événement
   * @param {number} [params.nombrePersonnes] - Nombre de personnes inscrites
   * @param {string} [params.reference] - Référence de l'inscription
   * @param {Array} [params.oeuvresSoumises] - Liste des œuvres soumises
   * @param {string} [params.qrCodeUrl] - URL du QR code
   * @param {string} params.eventUrl - URL de la page événement
   * @param {string} [params.calendarUrl] - URL pour ajouter au calendrier
   * @param {boolean} [params.isPaid] - Si l'événement est payant
   * @param {string} [params.montantTotal] - Montant total
   * @param {string} [params.paymentInstructions] - Instructions de paiement
   * @param {string} [params.contactEmail] - Email de contact de l'organisateur
   * @param {string} [params.contactTelephone] - Téléphone de contact
   */
  async sendEventRegistrationConfirmation(params) {
    try {
      const {
        email,
        prenom,
        nomEvenement,
        dateDebut,
        dateFin,
        heureDebut,
        heureFin,
        lieu,
        adresse,
        typeEvenement,
        nombrePersonnes,
        reference,
        oeuvresSoumises,
        qrCodeUrl,
        eventUrl,
        calendarUrl,
        isPaid,
        montantTotal,
        paymentInstructions,
        contactEmail,
        contactTelephone
      } = params;

      let html;
      try {
        const template = await this.getTemplate('event-registration-confirmation');
        html = template({
          prenom,
          nomEvenement,
          dateDebut,
          dateFin,
          heureDebut,
          heureFin,
          lieu,
          adresse,
          typeEvenement,
          nombrePersonnes,
          reference,
          oeuvresSoumises,
          nombreOeuvres: oeuvresSoumises?.length || 0,
          qrCodeUrl,
          eventUrl,
          calendarUrl,
          isPaid,
          montantTotal,
          paymentInstructions,
          contactEmail,
          contactTelephone
        });
      } catch {
        // Template de secours
        const esc = this._escapeHtml.bind(this);
        html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #2c3e50;">Inscription Confirmée ✓</h2>
            <p>Bonjour ${esc(prenom)},</p>
            <p>Votre inscription à l'événement <strong>${esc(nomEvenement)}</strong> a été confirmée !</p>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p><strong>Date :</strong> ${esc(dateDebut)}${dateFin ? ' - ' + esc(dateFin) : ''}</p>
              ${lieu ? `<p><strong>Lieu :</strong> ${esc(lieu)}</p>` : ''}
              ${adresse ? `<p><strong>Adresse :</strong> ${esc(adresse)}</p>` : ''}
              ${reference ? `<p><strong>Référence :</strong> ${esc(reference)}</p>` : ''}
            </div>
            ${oeuvresSoumises && oeuvresSoumises.length > 0 ? `
              <div style="background-color: #e8f4f8; padding: 15px; border-radius: 8px; margin: 20px 0;">
                <h4>Vos œuvres soumises (${oeuvresSoumises.length})</h4>
                <ul>${oeuvresSoumises.map(o => `<li>${esc(o.titre)}</li>`).join('')}</ul>
              </div>
            ` : ''}
            <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Voir l'événement</a></p>
            <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
          </div>
        `;
      }

      return await this.sendEmail(
        email,
        `Confirmation d'inscription : ${this._sanitizeSubject(nomEvenement)}`,
        html
      );
    } catch (error) {
      logger.error("Erreur dans sendEventRegistrationConfirmation:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Envoie un rappel d'événement
   * @param {Object} params
   * @param {string} params.email - Email du destinataire
   * @param {string} params.prenom - Prénom du participant
   * @param {string} params.nomEvenement - Nom de l'événement
   * @param {string} params.dateDebut - Date de l'événement
   * @param {string} params.heureDebut - Heure de début
   * @param {string} params.lieu - Lieu de l'événement
   * @param {string} params.eventUrl - URL de la page événement
   */
  /**
   * Notifier la validation/refus d'un professionnel pour un événement
   * @param {object} professionnel - L'utilisateur professionnel
   * @param {object} evenement - L'événement concerné
   * @param {string} statut - 'confirme' | 'refuse'
   * @param {string} notes - Notes optionnelles
   */
  async notifierValidationProfessionnel(professionnel, evenement, statut, notes = '') {
    try {
      const prenomStr = texteLisible(professionnel.prenom);
      const nomEvenementStr = texteLisible(evenement.nom_evenement);
      const statutText = statut === 'confirme' ? 'acceptée' : 'refusée';
      const statusColor = statut === 'confirme' ? '#27ae60' : '#e74c3c';
      const eventUrl = `${process.env.FRONTEND_URL}/evenements/${evenement.id_evenement}`;
      // Événement en ligne : le lien de la réunion part avec l'acceptation, jamais avec un refus
      const lienReunion = statut === 'confirme' ? lienPourEmail(evenement) : null;

      const esc = this._escapeHtml.bind(this);
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: ${statusColor};">Participation ${statutText}</h2>
          <p>Bonjour ${esc(prenomStr)},</p>
          <p>Votre demande de participation à l'événement <strong>${esc(nomEvenementStr)}</strong> a été <strong style="color: ${statusColor};">${statutText}</strong>.</p>
          ${notes ? `
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p><strong>Message de l'organisateur :</strong></p>
              <p style="font-style: italic;">${esc(notes)}</p>
            </div>
          ` : ''}
          ${lienReunion ? `
            <div style="background-color: #f0f8f4; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p><strong>Lien de la réunion en ligne :</strong></p>
              <p><a href="${esc(lienReunion)}" style="background-color: #27ae60; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px; display: inline-block;">Rejoindre la réunion</a></p>
              <p style="word-break: break-all;">${esc(lienReunion)}</p>
              <p style="font-size: 12px; color: #666;">Ce lien vous est personnellement destiné : merci de ne pas le transmettre.</p>
            </div>
          ` : ''}
          <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Voir l'événement</a></p>
          <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
        </div>
      `;

      return await this.sendEmail(
        professionnel.email,
        `Participation ${statutText} : ${this._sanitizeSubject(nomEvenementStr)}`,
        html
      );
    } catch (error) {
      logger.error("Erreur dans notifierValidationProfessionnel:", error);
      return { success: false, error: error.message };
    }
  }

  /**
   * Notifier l'annulation d'un événement à tous les participants
   * @param {Array} participants - Liste des EvenementUser avec User inclus
   * @param {object} evenement - L'événement annulé
   * @param {string} raison - Raison de l'annulation
   * @returns {Array} Résultats d'envoi par participant
   */
  /** Date ou lieu d'un événement changés : e-mail aux inscrits */
  async notifierChangementEvenement(participants, evenement, nouveautes) {
    // nouveautes : liste commune, ou fonction par participant (le lien de réunion n'est pas pour tous)
    const lignesPour = (participant) => (typeof nouveautes === 'function' ? nouveautes(participant) : nouveautes);
    const nomEvenementStr = texteLisible(evenement.nom_evenement);
    const eventUrl = `${process.env.FRONTEND_URL}/evenements/${evenement.id_evenement}`;
    const esc = this._escapeHtml.bind(this);

    return this._parPaquets(participants, async (participant) => {
      try {
        const user = participant.User;
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #f39c12;">Événement modifié</h2>
            <p>Bonjour ${esc(this._prenom(user))},</p>
            <p>L'événement <strong>${esc(nomEvenementStr)}</strong>, auquel vous êtes inscrit(e), a changé :</p>
            <div style="background-color: #fff3cd; border: 1px solid #ffc107; padding: 15px; border-radius: 8px; margin: 20px 0;">
              ${lignesPour(participant).map(n => `<p style="margin: 4px 0;"><strong>${esc(n)}</strong></p>`).join('')}
            </div>
            <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Voir l'événement</a></p>
            <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
          </div>
        `;
        const result = await this.sendEmail(user.email, `Événement modifié : ${this._sanitizeSubject(nomEvenementStr)}`, html, null, null, { type: 'groupe' });
        return { email: user.email, result };
      } catch (error) {
        logger.error(`Erreur envoi changement d'événement à ${maskEmail(participant.User?.email)}:`, error);
        return { email: participant.User?.email, result: { success: false, error: error.message } };
      }
    });
  }

  async notifierAnnulationEvenement(participants, evenement, raison) {
    const nomEvenementStr = texteLisible(evenement.nom_evenement);

    const results = await this._parPaquets(participants, async (participant) => {
      try {
        const user = participant.User;
        const prenomStr = this._prenom(user);

        const esc = this._escapeHtml.bind(this);
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #e74c3c;">⚠️ Événement annulé</h2>
            <p>Bonjour ${esc(prenomStr)},</p>
            <p>Nous sommes au regret de vous informer que l'événement <strong>${esc(nomEvenementStr)}</strong> a été annulé.</p>
            ${raison ? `
              <div style="background-color: #fff3cd; border: 1px solid #ffc107; padding: 15px; border-radius: 8px; margin: 20px 0;">
                <p><strong>Raison :</strong> ${esc(raison)}</p>
              </div>
            ` : ''}
            <p>Nous nous excusons pour la gêne occasionnée.</p>
            <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
          </div>
        `;

        const result = await this.sendEmail(user.email, `Événement annulé : ${this._sanitizeSubject(nomEvenementStr)}`, html, null, null, { type: 'annulation' });
        return { email: user.email, result };
      } catch (error) {
        logger.error(`Erreur envoi annulation à ${maskEmail(participant.User?.email)}:`, error);
        return { email: participant.User?.email, result: { success: false, error: error.message } };
      }
    });

    return results;
  }

  /**
   * Notifier la modification d'un programme aux participants
   * @param {Array} participants - Liste des EvenementUser avec User inclus
   * @param {object} evenement - L'événement concerné
   * @param {object} programme - Le programme modifié
   * @param {string} typeModification - 'general' | 'annule' | 'reporte' | 'nouveau'
   * @returns {Array} Résultats d'envoi par participant
   */
  async notifierModificationProgramme(participants, evenement, programme, typeModification = 'general') {
    const nomEvenementStr = texteLisible(evenement.nom_evenement);
    const titreProgramme = texteLisible(programme.titre);

    const titres = {
      'general': 'Programme modifié',
      'annule': 'Programme annulé',
      'reporte': 'Programme reporté',
      'nouveau': 'Nouveau programme ajouté'
    };
    const sujet = titres[typeModification] || 'Programme modifié';

    const results = await this._parPaquets(participants, async (participant) => {
      try {
        const user = participant.User;
        const prenomStr = this._prenom(user);
        const eventUrl = `${process.env.FRONTEND_URL}/evenements/${evenement.id_evenement}`;
        const esc = this._escapeHtml.bind(this);

        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #f39c12;">📋 ${sujet}</h2>
            <p>Bonjour ${esc(prenomStr)},</p>
            <p>Le programme <strong>"${esc(titreProgramme)}"</strong> de l'événement <strong>${esc(nomEvenementStr)}</strong> a été modifié.</p>
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin: 20px 0;">
              <p><strong>Type de modification :</strong> ${sujet}</p>
              ${programme.date_debut ? `<p><strong>Date :</strong> ${new Date(programme.date_debut).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers' })}</p>` : ''}
              ${programme.heure_debut ? `<p><strong>Heure :</strong> ${esc(programme.heure_debut)}</p>` : ''}
            </div>
            <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Voir les détails</a></p>
            <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
          </div>
        `;

        const result = await this.sendEmail(user.email, `${this._sanitizeSubject(sujet)} : ${this._sanitizeSubject(nomEvenementStr)}`, html, null, null, { type: 'groupe' });
        return { email: user.email, result };
      } catch (error) {
        logger.error(`Erreur envoi modification programme à ${maskEmail(participant.User?.email)}:`, error);
        return { email: participant.User?.email, result: { success: false, error: error.message } };
      }
    });

    return results;
  }

  /**
   * Notifier un nouvel événement aux utilisateurs intéressés
   * @param {Array} users - Liste des utilisateurs à notifier
   * @param {object} evenement - Le nouvel événement
   * @returns {Array} Résultats d'envoi par utilisateur
   */
  async notifierNouvelEvenement(users, evenement) {
    const nomEvenementStr = texteLisible(evenement.nom_evenement);
    const descriptionStr = texteLisible(evenement.description);
    const eventUrl = `${process.env.FRONTEND_URL}/evenements/${evenement.id_evenement}`;

    const results = await this._parPaquets(users, async (user) => {
      try {
        const prenomStr = this._prenom(user);

        const esc = this._escapeHtml.bind(this);
        const lieuNom = evenement.Lieu?.nom ? (typeof evenement.Lieu.nom === 'object' ? (evenement.Lieu.nom.fr || '') : evenement.Lieu.nom) : '';
        const html = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
            <h2 style="color: #27ae60;">🎉 Nouvel événement</h2>
            <p>Bonjour ${esc(prenomStr)},</p>
            <p>Un nouvel événement vient d'être publié : <strong>${esc(nomEvenementStr)}</strong></p>
            ${descriptionStr ? `<p>${esc(descriptionStr.substring(0, 200))}${descriptionStr.length > 200 ? '...' : ''}</p>` : ''}
            <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin: 20px 0;">
              ${evenement.date_debut ? `<p><strong>📅 Date :</strong> ${new Date(evenement.date_debut).toLocaleDateString('fr-FR', { timeZone: 'Africa/Algiers' })}</p>` : ''}
              ${lieuNom ? `<p><strong>📍 Lieu :</strong> ${esc(lieuNom)}</p>` : ''}
              ${evenement.TypeEvenement?.nom_type ? `<p><strong>🏷️ Type :</strong> ${esc(evenement.TypeEvenement.nom_type)}</p>` : ''}
            </div>
            <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Découvrir l'événement</a></p>
            <p style="margin-top: 30px; font-size: 12px; color: #666;">L'équipe Tala DZ</p>
          </div>
        `;

        const result = await this.sendEmail(user.email, `Nouvel événement : ${this._sanitizeSubject(nomEvenementStr)}`, html, null, null, { type: 'groupe' });
        return { email: user.email, result };
      } catch (error) {
        logger.error(`Erreur envoi nouvel événement à ${maskEmail(user.email)}:`, error);
        return { email: user.email, result: { success: false, error: error.message } };
      }
    });

    return results;
  }

  async sendEventReminder(params) {
    try {
      const { email, prenom, nomEvenement, dateDebut, heureDebut, lieu, eventUrl } = params;

      const esc = this._escapeHtml.bind(this);
      const html = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #f39c12;">⏰ Rappel : Événement demain !</h2>
          <p>Bonjour ${esc(prenom)},</p>
          <p>Nous vous rappelons que l'événement <strong>${esc(nomEvenement)}</strong> aura lieu demain !</p>
          <div style="background-color: #f8f9fa; padding: 15px; border-radius: 8px; margin: 20px 0;">
            <p><strong>📅 Date :</strong> ${esc(dateDebut)}</p>
            ${heureDebut ? `<p><strong>🕐 Heure :</strong> ${esc(heureDebut)}</p>` : ''}
            ${lieu ? `<p><strong>📍 Lieu :</strong> ${esc(lieu)}</p>` : ''}
          </div>
          <p><a href="${encodeURI(eventUrl)}" style="background-color: #3498db; color: white; padding: 12px 25px; text-decoration: none; border-radius: 5px;">Voir les détails</a></p>
          <p style="margin-top: 30px;">À demain !</p>
          <p style="font-size: 12px; color: #666;">L'équipe Tala DZ</p>
        </div>
      `;

      return await this.sendEmail(
        email,
        `Rappel : ${this._sanitizeSubject(nomEvenement)} - Demain !`,
        html,
        null,
        null,
        // Rappels : leur propre part du quota (2026-12-18)
        { type: 'rappel' }
      );
    } catch (error) {
      logger.error("Erreur dans sendEventReminder:", error);
      return { success: false, error: error.message };
    }
  }
}

// Singleton: une seule instance du service pour toute l'application.
const emailService = new EmailService();
module.exports = emailService;