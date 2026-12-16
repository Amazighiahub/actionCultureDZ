/**
 * Import d'une liste d'inscriptions (classeur Excel d'un formulaire en ligne) dans un événement.
 * Sert le bouton « Importer une liste » de Gérer › Participants (aperçu, puis import).
 *
 * Pour chaque ligne cochée :
 * - un compte visiteur est créé si l'email n'en a pas (sinon le compte existant est repris) ;
 *   sans mot de passe utilisable ni conditions acceptées : la personne les accepte en choisissant
 *   son mot de passe, grâce au lien d'invitation (valable 8 jours) ; compte non visible dans la
 *   recherche de membres (profil non public) ;
 * - elle n'est PAS inscrite d'office (audit V7 E2) : son inscription est une « invitation », sans place
 *   prise, qu'elle confirme ou refuse elle-même sur la page de l'événement ; une fois confirmée,
 *   l'organisateur la confirme ou la refuse comme une inscription faite sur le site ;
 * - ses réponses sont reprises dans les questions du formulaire de l'événement (colonnes reconnues
 *   par leur titre), le montant est calculé comme pour une inscription faite sur le site.
 * Relançable : une personne déjà inscrite à l'événement est laissée telle quelle.
 */
const ExcelJS = require('exceljs');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { Op } = require('sequelize');
const AppError = require('../../utils/appError');
const { listerChamps, verifierReponses } = require('./formulaireInscription');
const { configAvecProfil, tarificationDe, montantEtDevise } = require('./tarification');
const { configDeLEvenement } = require('./formulaireEvenement');
const { TYPE_USER_IDS } = require('../../constants/typeUserIds');
const { sansAccent: sansAccentBase } = require('../../utils/texte');
const { budgetEnvoiGroupe } = require('../quotaEmail');
const { erreurHttp } = require('../../utils/erreurHttp');

const LIGNES_MAX = 500;
const PLAFOND_INVITATIONS_JOUR = 1000;
const STATUTS_SANS_IMPORT = ['brouillon', 'en_attente', 'annule', 'termine'];
const INVITATION_HEURES = 8 * 24;
const { jamaisActive, comptesCorrigeables } = require('./compteImporte');
// Par clic : l'envoi se fait pendant la requête, qui doit répondre avant le délai de nginx (60 s)
const RELANCE_MAX_PAR_ENVOI = 40;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

/** Clé de comparaison : sans accents ni ponctuation (lettres latines, chiffres et lettres arabes) */
const sansAccent = (t) => sansAccentBase(t).replace(/[’']/g, ' ').replace(/[^a-z0-9؀-ۿ]+/g, ' ').trim();

/** Valeur lisible d'une cellule exceljs (texte riche, lien, formule, date) */
const texte = (cell) => {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(r => r.text).join('').trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.result !== undefined) return String(v.result).trim();
    return '';
  }
  return String(v).trim();
};

// Colonnes du compte, reconnues par leur titre (sans accent ni casse)
const COLONNES_COMPTE = {
  date: ['date d inscription', 'horodateur', 'timestamp', 'date'],
  nom: ['nom et prenom', 'nom complet', 'prenom et nom', 'nom'],
  email: ['e mail', 'email', 'adresse e mail', 'adresse email', 'courriel']
};
// Titres courts d'un tableau d'inscriptions → questions du formulaire (clé)
const SYNONYMES = {
  tel: ['telephone whatsapp', 'telephone', 'tel', 'whatsapp'],
  age: ['age'],
  ville: ['ville ou wilaya', 'ville', 'wilaya'],
  profil: ['profil', 'vous etes'],
  profil_autre: ['precisez votre categorie', 'categorie'],
  metier: ['metier ou etudes', 'metier ou domaine d etudes', 'metier'],
  experience: ['experience', 'experience en construction traditionnelle'],
  interets: ['centres d interet', 'ce qui vous interesse'],
  presence: ['presence'],
  dates: ['dates si partielle', 'quelles dates', 'dates'],
  jours: ['nombre de jours', 'combien de jours'],
  hebergement: ['hebergement', 'besoin d hebergement'],
  sante: ['sante alimentation', 'sante'],
  urgence: ['contact d urgence', 'personne a contacter en cas d urgence'],
  motivation: ['motivation', 'pourquoi souhaitez vous participer'],
  photos: ['accord photos', 'photos'],
  frais: ['frais acceptes', 'frais'],
  engagement: ['engagement', 'consignes de securite'],
  competences: ['competences', 'competences que vous pouvez apporter'],
  idees: ['idees d amenagement', 'idees'],
  residence: ['ou residez vous', 'vous residez', 'lieu de residence', 'pays de residence', 'residence', 'pays']
};

/**
 * Réponse libre à « Vous résidez » (« Algérie », « Alger », « France », « à l'étranger »…) → choix du
 * formulaire. Vide : rien. Une mention de l'Algérie (ou d'une wilaya écrite « DZ ») : en Algérie ;
 * tout autre pays : à l'étranger.
 */
function residenceDe(valeur) {
  // Arabe lu sur le texte d'origine (la normalisation des accents change les lettres arabes)
  if (/جزائر|الجزاير/.test(String(valeur || ''))) return 'algerie';
  const v = sansAccent(valeur);
  if (!v) return null;
  if (/\b(etranger|abroad|exterieur|hors algerie|diaspora)\b/.test(v)) return 'etranger';
  if (/\b(algerie|algeria|alger|dz|dinars?)\b/.test(v)) return 'algerie';
  return 'etranger';
}

/** Lit la première feuille : une ligne de titres, puis une inscription par ligne */
async function lireClasseur(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) throw erreurHttp('Le classeur est vide', 400);
  const titres = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => { titres[col] = texte(cell); });
  const lignes = [];
  for (let r = 2; r <= ws.rowCount && lignes.length < LIGNES_MAX; r++) {
    const row = ws.getRow(r);
    const valeurs = {};
    let vide = true;
    titres.forEach((titre, col) => {
      if (!titre) return;
      const cell = row.getCell(col);
      const v = cell?.value instanceof Date ? cell.value : texte(cell);
      if (v !== '') vide = false;
      valeurs[titre] = v;
    });
    if (!vide) lignes.push({ numero: r, valeurs });
  }
  return { titres: titres.filter(Boolean), lignes };
}

/** Colonne du classeur → clé (compte ou question du formulaire) */
function associerColonnes(titres, champs) {
  const parTitre = {};
  const libelleChamp = (c) => sansAccent(typeof c.label === 'string' ? c.label : c.label?.fr);
  for (const titre of titres) {
    const t = sansAccent(titre);
    const compte = Object.entries(COLONNES_COMPTE).find(([, noms]) => noms.includes(t));
    if (compte) { parTitre[titre] = { compte: compte[0] }; continue; }
    const champ = champs.find(c => libelleChamp(c) === t || (SYNONYMES[c.cle] || []).includes(t));
    if (champ) parTitre[titre] = { champ: champ.cle };
  }
  return parTitre;
}

const optionProche = (champ, valeur) => {
  // « Vous résidez » : réponse libre (pays) ramenée aux deux choix
  if (champ.cle === 'residence') {
    const r = residenceDe(valeur);
    return r ? (champ.options || []).find(o => o.valeur === r) : undefined;
  }
  const v = sansAccent(valeur);
  return (champ.options || []).find(o => sansAccent(o.valeur) === v || sansAccent(typeof o.label === 'string' ? o.label : o.label?.fr) === v);
};

/** Email du classeur : minuscules ; une faute fréquente (« gmail.coml.com ») est corrigée et signalée */
function lireEmail(brut) {
  let email = String(brut || '').trim().toLowerCase().replace(/\s+/g, '');
  const avant = email;
  email = email.replace(/@(gmail|yahoo|hotmail|outlook|icloud)\.(com|fr)[a-z.]+$/, '@$1.$2');
  return { email, corrige: email !== avant ? avant : null, valide: EMAIL_RE.test(email) };
}

/** Date « 16/10/2026 18:01:25 » (ou date Excel) → Date, sinon null */
function lireDate(v) {
  if (v instanceof Date) return v;
  const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], (+m[4] || 0) - 1, +m[5] || 0, +m[6] || 0)); // heure d'Algérie (UTC+1)
}

/**
 * Une ligne → réponses au formulaire de l'événement, avec les remarques à montrer dans l'aperçu.
 * Un profil absent des choix (« Amateur du patrimoine ») n'est pas deviné : l'organisateur choisit
 * le vrai profil dans l'aperçu (`profilChoisi`) ; `profilInconnu` garde ce qui était écrit.
 */
function convertirLigne(ligne, colonnes, config, profilChoisi = null) {
  const champs = listerChamps(config);
  const brutes = {};
  const compte = {};
  const remarques = [];
  let profilInconnu = null;
  for (const [titre, cible] of Object.entries(colonnes)) {
    const valeur = ligne.valeurs[titre];
    if (valeur === '' || valeur === undefined || valeur === null) continue;
    if (cible.compte) { compte[cible.compte] = valeur; continue; }
    const champ = champs.find(c => c.cle === cible.champ);
    const v = String(valeur).trim();
    if (champ.type === 'choix') {
      const opt = optionProche(champ, v);
      if (opt) brutes[champ.cle] = opt.valeur;
      else if (champ.cle === 'profil') {
        profilInconnu = v;
        const choisi = profilChoisi && optionProche(champ, profilChoisi);
        if (choisi) brutes.profil = choisi.valeur;
        remarques.push(choisi ? `Profil « ${v} » → ${choisi.valeur}` : `« ${v} » n'est pas un profil : choisissez le sien`);
      } else remarques.push(`« ${v} » n'est pas un choix de « ${typeof champ.label === 'string' ? champ.label : champ.label?.fr} » : ignoré`);
    } else if (champ.type === 'choix_multiple') {
      const choisis = [];
      for (const morceau of v.split(/\s*,\s*(?![^()]*\))/)) {
        const opt = optionProche(champ, morceau);
        if (opt) choisis.push(opt.valeur);
        else if (morceau) remarques.push(`« ${morceau} » ignoré`);
      }
      if (choisis.length) brutes[champ.cle] = choisis;
    } else if (champ.type === 'accord') {
      brutes[champ.cle] = /^(oui|yes|true|1|x)$/i.test(v) ? 'Oui' : 'Non';
    } else if (champ.type === 'nombre') {
      const n = v.match(/-?\d+/);
      if (n) brutes[champ.cle] = n[0];
    } else {
      brutes[champ.cle] = v;
    }
  }
  const { reponses, erreurs } = verifierReponses(config, brutes);
  for (const e of erreurs) {
    if (e.cle === 'profil' && profilInconnu) continue; // déjà signalé : profil à choisir
    remarques.push(e.raison === 'requis' ? `Sans réponse : ${e.label}` : `Réponse non valable : ${e.label}`);
  }
  return { compte, reponses, remarques, profilInconnu };
}

class ImportInscriptions {
  constructor(models, { emailService, logger } = {}) {
    this.models = models;
    this.emailService = emailService;
    this.logger = logger || console;
  }

  async _evenement(idEvenement, utilisateur) {
    const { Evenement, TypeEvenement } = this.models;
    const evenement = await Evenement.findByPk(idEvenement, {
      include: [{ model: TypeEvenement, as: 'TypeEvenement', attributes: ['config_inscription'], required: false }]
    });
    if (!evenement) throw erreurHttp('Événement introuvable', 404);
    if (!utilisateur.isAdmin && Number(evenement.id_user) !== Number(utilisateur.id_user)) {
      throw erreurHttp('Seul l\'organisateur de l\'événement peut importer ses inscriptions', 403);
    }
    // Formulaire de l'événement (créé par l'organisateur), sinon celui du type
    const config = configAvecProfil(configDeLEvenement(evenement), tarificationDe(evenement));
    return { evenement, config };
  }

  /**
   * Aperçu : une ligne par inscription, ce qui sera fait, et les remarques ; rien n'est écrit.
   * `profils` : profil choisi par l'organisateur, par numéro de ligne, quand celui du classeur
   * n'est pas un des choix du formulaire.
   */
  async apercu(buffer, idEvenement, utilisateur, { profils = {} } = {}) {
    const { evenement, config } = await this._evenement(idEvenement, utilisateur);
    const { titres, lignes } = await lireClasseur(buffer);
    const colonnes = associerColonnes(titres, listerChamps(config));
    const reconnues = Object.values(colonnes);
    if (!reconnues.some(c => c.compte === 'email')) {
      throw erreurHttp('Colonne « E-mail » introuvable dans la première ligne du classeur', 400);
    }

    const emails = [];
    const resultat = [];
    for (const ligne of lignes) {
      const { compte, reponses, remarques, profilInconnu } = convertirLigne(ligne, colonnes, config, profils[ligne.numero]);
      const mail = lireEmail(compte.email);
      if (mail.corrige) remarques.unshift(`Email corrigé : ${mail.corrige} → ${mail.email}`);
      // « inviter » pour tout email valide : l'aperçu ne dit pas si l'adresse a déjà un compte
      let action = 'inviter';
      if (!mail.valide) action = 'invalide';
      else if (emails.includes(mail.email)) action = 'doublon';
      emails.push(mail.email);
      resultat.push({
        ligne: ligne.numero,
        nom: String(compte.nom || '').trim(),
        email: mail.email,
        date: lireDate(compte.date),
        reponses,
        // En euros si le classeur dit « à l'étranger » et que l'événement a un prix pour l'étranger
        ...(({ montant, devise }) => ({ montant, devise }))(montantEtDevise(evenement, reponses)),
        remarques,
        action,
        // Profil du classeur absent des choix : à choisir par l'organisateur avant l'import
        profil_inconnu: profilInconnu
      });
    }

    // Personnes déjà inscrites (ou invitées) à cet événement : déjà visibles par l'organisateur
    const valides = resultat.filter(r => r.action === 'inviter').map(r => r.email);
    if (valides.length) {
      const existants = await this.models.User.findAll({ where: { email: { [Op.in]: valides } }, attributes: ['id_user', 'email'] });
      const parEmail = new Map(existants.map(u => [u.email.toLowerCase(), u.id_user]));
      const inscrits = existants.length ? await this.models.EvenementUser.findAll({
        where: { id_evenement: evenement.id_evenement, id_user: { [Op.in]: existants.map(u => u.id_user) } }, attributes: ['id_user']
      }) : [];
      const dejaInscrits = new Set(inscrits.map(i => i.id_user));
      for (const r of resultat) {
        const id = parEmail.get(r.email);
        if (r.action === 'inviter' && id && dejaInscrits.has(id)) r.action = 'deja_inscrit';
      }
    }

    const champProfil = listerChamps(config).find(c => c.cle === 'profil');
    return {
      evenement: { id: evenement.id_evenement, nom: evenement.nom_evenement },
      profils: (champProfil?.options || []).map(o => ({ valeur: o.valeur, label: o.label })),
      colonnes: titres.map(t => ({ titre: t, cible: colonnes[t] ? (colonnes[t].compte || colonnes[t].champ) : null })),
      lignes: resultat
    };
  }

  /**
   * Import des lignes choisies (numéros de ligne du classeur) : une invitation par personne (e-mail
   * « choisir mon mot de passe » pour un compte créé, « confirmez votre inscription » sinon, si
   * `inviter`). Retourne le bilan.
   */
  async importer(buffer, idEvenement, utilisateur, { lignes: choisies, inviter = true, profils = {} } = {}) {
    const { evenement } = await this._evenement(idEvenement, utilisateur);
    // Les e-mails mèneraient à une page invisible ou fermée
    if (STATUTS_SANS_IMPORT.includes(evenement.statut)) {
      throw erreurHttp('Publiez d\'abord l\'événement : les invitations mènent à sa page', 400);
    }
    const apercu = await this.apercu(buffer, idEvenement, utilisateur, { profils });
    const aFaire = apercu.lignes.filter(l => (!choisies || choisies.includes(l.ligne)) && l.action === 'inviter');
    if (!utilisateur.isAdmin) await this._verifierPlafondJour(utilisateur.id_user, aFaire.length);
    // inscrits : invitations créées (la personne confirme ensuite elle-même). Pas de nombre de comptes
    // créés dans le bilan : il dirait à l'organisateur quelles adresses ont déjà un compte.
    const bilan = { inscrits: 0, invitations: 0, erreurs: [] };
    // Pas d'inscription sans vrai profil : la personne reste à inscrire une fois son profil choisi
    for (const l of aFaire.filter(x => x.profil_inconnu && !x.reponses.profil)) {
      bilan.erreurs.push(`Ligne ${l.ligne} (${l.nom || l.email}) : profil à choisir, non inscrite`);
    }
    aFaire.splice(0, aFaire.length, ...aFaire.filter(x => !(x.profil_inconnu && !x.reponses.profil)));

    // Part « envois groupés » du jour : au-delà, l'inscription est créée et l'invitation reste à relancer
    let budget = inviter ? await budgetEnvoiGroupe() : 0;
    let aRelancer = 0;
    // Mot de passe des comptes créés : aléatoire, jamais connu de personne (remplacé via l'invitation).
    // Chiffré une seule fois par import : bcrypt prend ~0,1 s, soit près d'une minute pour 500 lignes.
    let mdpInutilisable = null;
    for (const l of aFaire) {
      try {
        let user = await this.models.User.findOne({ where: { email: l.email } });
        let nouveau = false;
        if (!user) {
          mdpInutilisable = mdpInutilisable || await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
          // Hooks désactivés : les conditions d'utilisation seront acceptées avec le mot de passe
          user = await this.models.User.create({
            nom: { fr: l.nom || l.email.split('@')[0] },
            prenom: { fr: '' },
            email: l.email,
            password: mdpInutilisable,
            telephone: typeof l.reponses.tel === 'string' ? l.reponses.tel.slice(0, 20) : null,
            id_type_user: TYPE_USER_IDS.VISITEUR,
            statut: 'actif',
            email_verifie: false,
            accepte_conditions: false,
            // Pas dans la recherche de membres : la personne n'a encore rien accepté
            profil_public: false
          }, { hooks: false });
          nouveau = true;
        }
        const [, cree] = await this.models.EvenementUser.findOrCreate({
          where: { id_evenement: evenement.id_evenement, id_user: user.id_user },
          defaults: {
            statut_participation: 'invitation',
            role_participation: 'participant',
            date_inscription: l.date || new Date(),
            // _nom_import : le nom du classeur, seul nom montré tant que la personne n'a pas confirmé
            reponses_inscription: { ...l.reponses, _nom_import: l.nom || null },
            montant_du: l.montant,
            devise: l.devise || 'DZD'
          }
        });
        if (cree) bilan.inscrits += 1;
        if (cree && inviter && this.emailService && budget <= 0) aRelancer += 1;
        if (cree && inviter && this.emailService && budget > 0) {
          budget -= 1;
          // Compte importé jamais activé (par un autre organisateur, par exemple) : il faut encore choisir
          // un mot de passe. « Confirmez » seul mènerait à une connexion impossible.
          const aActiver = nouveau || jamaisActive(user);
          const envoye = aActiver ? await this._inviter(user, evenement, { reprendre: !nouveau }) : await this._demanderConfirmation(user, evenement);
          if (envoye) bilan.invitations += 1;
          else bilan.erreurs.push(`${l.email} : invitation non envoyée`);
        }
      } catch (e) {
        this.logger.error?.(`Import inscription ligne ${l.ligne}: ${e.message}`);
        bilan.erreurs.push(`Ligne ${l.ligne} (${l.email}) : ${e.message}`);
      }
    }
    if (aRelancer) {
      bilan.erreurs.push(`${aRelancer} invitation(s) non envoyée(s) aujourd’hui (limite d’envoi du jour) : relancez-les demain depuis la liste des participants, ou écrivez-leur avec votre messagerie.`);
    }
    return bilan;
  }

  /**
   * Plafond d'invitations par organisateur et par 24 h : chaque ligne envoie un e-mail signé Tala DZ.
   * Sans plafond, un compte pouvait en envoyer 10 000 par heure et faire blacklister le domaine.
   */
  async _verifierPlafondJour(idUser, nombre) {
    const { Evenement, EvenementUser } = this.models;
    const evenements = await Evenement.findAll({ where: { id_user: idUser }, attributes: ['id_evenement'], raw: true });
    const deja = await EvenementUser.count({
      where: {
        id_evenement: evenements.map(e => e.id_evenement),
        statut_participation: 'invitation',
        date_creation: { [Op.gte]: new Date(Date.now() - 24 * 60 * 60 * 1000) }
      }
    });
    if (deja + nombre > PLAFOND_INVITATIONS_JOUR) {
      throw erreurHttp(`${PLAFOND_INVITATIONS_JOUR} invitations au plus par 24 heures (déjà ${deja} envoyées) : importez le reste demain, ou contactez l'équipe Tala DZ`, 429);
    }
  }

  /** Email « Choisir mon mot de passe » (lien valable 8 jours) ; true si envoyé */
  async _inviter(user, evenement, { reprendre = false } = {}) {
    // Lien encore valable : il n'est pas annulé, le premier e-mail continue de marcher, et il repart
    // pour 8 jours afin que l'e-mail de relance dise vrai
    const actif = reprendre ? await this.models.EmailVerification.lienActif(user.id_user, 'password_reset') : null;
    let jeton = actif;
    if (actif?.metadata?.invitation) {
      await actif.update({ expires_at: new Date(Date.now() + INVITATION_HEURES * 3600 * 1000) });
    } else {
      jeton = await this.models.EmailVerification.createVerificationToken(user.id_user, 'password_reset', { invitation: true }, null, INVITATION_HEURES);
    }
    const envoi = await this.emailService.sendInvitationInscription(user, jeton.token, evenement);
    return envoi?.success !== false;
  }

  /** Compte existant : e-mail « confirmez ou refusez votre inscription » ; true si envoyé */
  async _demanderConfirmation(user, evenement) {
    const envoi = await this.emailService.sendDemandeConfirmationInscription(user, evenement);
    return envoi?.success !== false;
  }

  /**
   * Relance en une fois les participants qui n'ont pas fini : mot de passe non choisi, ou invitation
   * sans réponse. Un lien encore valable est repris : celui du premier e-mail continue de marcher.
   * @returns {Promise<{ concernes: number, envoyes: number, echecs: number, restants: number }>}
   */
  async renvoyerInvitations(idEvenement, utilisateur) {
    const { evenement } = await this._evenement(idEvenement, utilisateur);
    if (STATUTS_SANS_IMPORT.includes(evenement.statut)) {
      throw erreurHttp('Cet événement n\'est pas ouvert : l\'invitation mènerait à une impasse', 400);
    }
    const inscriptions = await this.models.EvenementUser.findAll({
      where: { id_evenement: evenement.id_evenement, statut_participation: { [Op.ne]: 'annule' } },
      include: [{ model: this.models.User, as: 'User', required: true }]
    });
    const concernes = inscriptions.filter(i => !i.User.email_verifie || jamaisActive(i.User) || i.statut_participation === 'invitation');
    // Part du quota du jour qui ne sert pas aux e-mails importants
    const limite = Math.min(RELANCE_MAX_PAR_ENVOI, await budgetEnvoiGroupe());
    const lot = concernes.slice(0, limite);
    let envoyes = 0;
    let echecs = 0;
    for (const { User: user } of lot) {
      try {
        const ok = user.email_verifie && !jamaisActive(user)
          ? await this._demanderConfirmation(user, evenement)
          : await this._inviter(user, evenement, { reprendre: true });
        if (ok) envoyes++; else echecs++;
      } catch {
        echecs++;
      }
    }
    return { concernes: concernes.length, envoyes, echecs, restants: concernes.length - lot.length };
  }

  /**
   * Renvoie l'invitation à un participant inscrit qui n'a pas encore choisi son mot de passe
   * (email perdu, lien expiré). Un nouveau lien remplace l'ancien pour 8 jours.
   */
  async renvoyerInvitation(idEvenement, idUser, utilisateur) {
    const { evenement } = await this._evenement(idEvenement, utilisateur);
    if (STATUTS_SANS_IMPORT.includes(evenement.statut)) {
      throw erreurHttp('Cet événement n\'est pas ouvert : l\'invitation mènerait à une impasse', 400);
    }
    const inscription = await this.models.EvenementUser.findOne({ where: { id_evenement: evenement.id_evenement, id_user: idUser } });
    if (!inscription) throw erreurHttp('Cette personne n\'est pas inscrite à l\'événement', 404);
    const user = await this.models.User.findByPk(idUser);
    if (!user) throw erreurHttp('Compte introuvable', 404);
    if (user.email_verifie && !jamaisActive(user)) {
      // Compte actif dont l'invitation attend sa réponse : nouvelle demande de confirmation
      if (inscription.statut_participation === 'invitation') {
        if (!this.emailService || !(await this._demanderConfirmation(user, evenement))) {
          throw new AppError("L'email n'a pas pu être envoyé, réessayez plus tard", 502, 'EMAIL_NON_ENVOYE');
        }
        return { email: user.email };
      }
      throw erreurHttp('Cette personne a déjà choisi son mot de passe', 400);
    }
    if (!this.emailService || !(await this._inviter(user, evenement))) {
      throw new AppError('L\'email n\'a pas pu être envoyé, réessayez plus tard', 502, 'EMAIL_NON_ENVOYE');
    }
    return { email: user.email };
  }

  /**
   * Corrige l'e-mail d'un participant dont le compte, créé par l'import, n'a jamais été activé
   * (adresse mal tapée dans le formulaire en ligne), puis lui envoie l'invitation à la bonne adresse.
   * Le lien parti à la mauvaise adresse cesse de marcher : son destinataire ne peut plus prendre le compte.
   * Compte activé : la personne change son adresse elle-même (ou l'administration).
   */
  async corrigerEmail(idEvenement, idUser, brut, utilisateur) {
    const { evenement } = await this._evenement(idEvenement, utilisateur);
    if (STATUTS_SANS_IMPORT.includes(evenement.statut)) {
      throw erreurHttp('Cet événement n\'est pas ouvert : l\'invitation mènerait à une impasse', 400);
    }
    const inscription = await this.models.EvenementUser.findOne({ where: { id_evenement: evenement.id_evenement, id_user: idUser } });
    if (!inscription) throw erreurHttp('Cette personne n\'est pas inscrite à l\'événement', 404);
    const user = await this.models.User.findByPk(idUser);
    if (!user) throw erreurHttp('Compte introuvable', 404);
    if (!jamaisActive(user)) {
      throw erreurHttp('Cette personne a déjà activé son compte : elle change son adresse elle-même, depuis son profil', 400);
    }
    // Compte lié à un autre événement : pas à cet organisateur d'en changer l'adresse (il recevrait le
    // lien et prendrait le compte, avec ses autres inscriptions)
    if (!(await comptesCorrigeables(this.models, evenement.id_evenement, [user])).has(Number(user.id_user))) {
      throw erreurHttp('L’adresse de cette personne ne peut pas être corrigée ici : écrivez à l’équipe Tala DZ', 403);
    }
    const { email, valide } = lireEmail(brut);
    if (!valide) throw erreurHttp('Adresse e-mail invalide', 400);
    if (email === String(user.email || '').toLowerCase()) {
      throw erreurHttp('C\'est déjà son adresse : utilisez « Renvoyer l\'email »', 400);
    }
    const autre = await this.models.User.findOne({ where: { email } });
    if (autre) {
      // Message neutre : il ne dit pas si l'adresse a un compte (comme l'aperçu de l'import)
      throw erreurHttp('Cette adresse ne peut pas être utilisée : vérifiez-la, ou demandez à la personne de s’inscrire elle-même', 409);
    }
    const ancien = user.email;
    // Nouvelle adresse pas encore confirmée : elle le sera quand la personne choisira son mot de passe
    await user.update({ email, email_verifie: false });
    // Tous les liens envoyés à l'ancienne adresse sont annulés (choix du mot de passe, confirmation)
    await this.models.EmailVerification.invalidateUserTokens(user.id_user);
    this.logger.info?.(`Import inscriptions : e-mail corrigé pour le compte ${user.id_user} (événement ${evenement.id_evenement}) par ${utilisateur.id_user}`);
    if (!this.emailService || !(await this._inviter(user, evenement))) {
      throw new AppError('Adresse corrigée, mais l\'email n\'a pas pu être envoyé : réessayez avec « Renvoyer l\'email »', 502, 'EMAIL_NON_ENVOYE');
    }
    return { email, ancien };
  }
}

module.exports = { ImportInscriptions, lireClasseur, associerColonnes, convertirLigne, lireEmail, lireDate, residenceDe, INVITATION_HEURES };
