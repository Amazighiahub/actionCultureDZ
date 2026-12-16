/**
 * ProfessionnelService - Service pour les professionnels de la culture
 * Gère : profils, œuvres, événements, artisanats, statistiques, exports
 */
const { Op, literal } = require('sequelize');
const { attributsComptes, verifierPlacePourRetablir, STATUTS_PLACE_PRISE, personnesSql } = require('../utils/comptesEvenement');
const { pasTermine, termine } = require('../helpers/finEvenement');
const { bornerPagination } = require('../utils/pagination');
const logger = require('../utils/logger');
const { listerChamps, libelle, valeurExport } = require('./evenement/formulaireInscription');
const { configAvecProfil, tarificationDe } = require('./evenement/tarification');
const { configDeLEvenement, configPourLecture } = require('./evenement/formulaireEvenement');

/** Statuts de participation qu'on peut demander dans un export (filtre de l'écran Participants) */
const STATUTS_EXPORT = ['invitation', 'inscrit', 'confirme', 'present', 'absent', 'annule'];

/**
 * Filtre de statut de l'écran des participants → condition de la base. « Confirmé » prend aussi les
 * invitations acceptées d'avance (2026-12-11, demande de la responsable) : l'organisatrice les a
 * confirmées, seule la réponse de la personne manque ; elles doivent recevoir les mêmes messages.
 */
function filtreStatutParticipants(statut) {
  if (!STATUTS_EXPORT.includes(statut)) return {};
  if (statut === 'confirme') {
    return { [Op.or]: [{ statut_participation: 'confirme' }, { statut_participation: 'invitation', valide_par: { [Op.ne]: null } }] };
  }
  return { statut_participation: statut };
}

class ProfessionnelService {
  constructor(models, { notificationService } = {}) {
    this.models = models;
    this.notificationService = notificationService;
    this.sequelize = models.sequelize || Object.values(models)[0]?.sequelize;
  }

  // ========================================================================
  // ŒUVRES
  // ========================================================================

  async getMyOeuvres(userId, { page = 1, limit = 20, statut, type }) {
    ({ page, limit } = bornerPagination(page, limit));
    const offset = (page - 1) * limit;
    const where = { saisi_par: userId };

    if (statut) {
      where.statut = statut;
    } else {
      where.statut = { [Op.ne]: 'archive' };
    }
    if (type) where.id_type_oeuvre = type;

    const { rows, count } = await this.models.Oeuvre.findAndCountAll({
      where,
      include: [
        { model: this.models.TypeOeuvre, attributes: ['id_type_oeuvre', 'nom_type'], required: false },
        { model: this.models.Media, limit: 1, required: false }
      ],
      limit: parseInt(limit),
      offset,
      order: [['date_creation', 'DESC']]
    });

    return {
      data: rows,
      total: count,
      pagination: { total: count, page: parseInt(page), pages: Math.ceil(count / parseInt(limit)), limit: parseInt(limit) }
    };
  }

  // ========================================================================
  // ARTISANATS
  // ========================================================================

  async getMyArtisanats(userId, { page = 1, limit = 20, statut }) {
    limit = Math.min(Math.max(parseInt(limit) || 20, 1), 100);
    if (!this.models.Artisanat) {
      return { data: [], total: 0, pagination: { total: 0, page: 1, pages: 0, limit } };
    }

    const offset = (page - 1) * limit;
    const oeuvreWhere = { saisi_par: userId };
    if (statut) oeuvreWhere.statut = statut;

    const { rows, count } = await this.models.Artisanat.findAndCountAll({
      include: [
        {
          model: this.models.Oeuvre,
          where: oeuvreWhere,
          attributes: ['id_oeuvre', 'titre', 'statut', 'date_creation'],
          include: [{ model: this.models.Media, limit: 1, required: false }]
        },
        { model: this.models.Materiau, attributes: ['id_materiau', 'nom'], required: false },
        { model: this.models.Technique, attributes: ['id_technique', 'nom'], required: false }
      ],
      limit: parseInt(limit),
      offset,
      order: [['date_creation', 'DESC']]
    });

    return {
      data: rows,
      total: count,
      pagination: { total: count, page: parseInt(page), pages: Math.ceil(count / parseInt(limit)), limit: parseInt(limit) }
    };
  }

  // ========================================================================
  // ÉVÉNEMENTS
  // ========================================================================

  async getMyEvenements(userId, { page = 1, limit = 20, statut }) {
    ({ page, limit } = bornerPagination(page, limit));
    const offset = (page - 1) * limit;
    const where = { id_user: userId };

    if (statut === 'avenir') {
      where.date_debut = { [Op.gte]: new Date() };
    } else if (statut === 'passe') {
      where[Op.and] = [termine(new Date(), 'Evenement')];
    } else if (statut === 'en_cours') {
      where.date_debut = { [Op.lte]: new Date() };
      where[Op.and] = [pasTermine(new Date(), 'Evenement')];
    }

    const { rows, count } = await this.models.Evenement.findAndCountAll({
      where,
      attributes: { include: attributsComptes() },
      include: [
        { model: this.models.TypeEvenement, as: 'TypeEvenement', attributes: ['id_type_evenement', 'nom_type'], required: false },
        { model: this.models.Lieu, as: 'Lieu', attributes: ['id_lieu', 'nom', 'adresse'], required: false }
      ],
      limit: parseInt(limit),
      offset,
      order: [['date_debut', 'DESC']]
    });

    return {
      data: rows,
      total: count,
      pagination: { total: count, page: parseInt(page), pages: Math.ceil(count / parseInt(limit)), limit: parseInt(limit) }
    };
  }

  async getEventCalendar(userId, { year, month }) {
    const currentYear = year || new Date().getFullYear();
    const currentMonth = month || new Date().getMonth() + 1;

    const startDate = new Date(currentYear, currentMonth - 1, 1);
    const endDate = new Date(currentYear, currentMonth, 0);

    const evenements = await this.models.Evenement.findAll({
      where: {
        id_user: userId,
        [Op.or]: [
          { date_debut: { [Op.between]: [startDate, endDate] } },
          { date_fin: { [Op.between]: [startDate, endDate] } }
        ]
      },
      attributes: ['id_evenement', 'titre', 'date_debut', 'date_fin', 'statut'],
      order: [['date_debut', 'ASC']]
    });

    return { year: parseInt(currentYear), month: parseInt(currentMonth), evenements };
  }

  // ========================================================================
  // STATISTIQUES
  // ========================================================================

  async getOeuvreStats(oeuvreId, userId) {
    const oeuvre = await this.models.Oeuvre.findOne({
      where: { id_oeuvre: oeuvreId, saisi_par: userId }
    });
    if (!oeuvre) return null;

    const [vues, favoris, commentaires] = await Promise.all([
      oeuvre.nb_vues || 0,
      this.models.Favori ? this.models.Favori.count({ where: { id_oeuvre: oeuvreId } }) : 0,
      this.models.Commentaire ? this.models.Commentaire.count({ where: { id_oeuvre: oeuvreId } }) : 0
    ]);

    return { vues, favoris, commentaires };
  }

  async getEvenementStats(evenementId, userId) {
    const evenement = await this.models.Evenement.findOne({
      where: { id_evenement: evenementId, id_user: userId }
    });
    if (!evenement) return null;

    const EvenementUser = this.models.EvenementUser;
    const [inscrits, confirmes, presents] = await Promise.all([
      // En personnes, sans les invitations ni les annulations : le même compte que la capacité de l'événement
      EvenementUser ? EvenementUser.findAll({
        where: { id_evenement: evenementId, statut_participation: STATUTS_PLACE_PRISE },
        attributes: [[literal(`COALESCE(SUM(${personnesSql('`EvenementUser`')}), 0)`), 'n']],
        raw: true
      }).then(([ligne]) => Number(ligne?.n) || 0) : 0,
      EvenementUser ? EvenementUser.count({ where: { id_evenement: evenementId, statut_participation: 'confirme' } }) : 0,
      EvenementUser ? EvenementUser.count({ where: { id_evenement: evenementId, statut_participation: 'present' } }) : 0
    ]);

    return {
      inscrits,
      confirmes,
      presents,
      places_restantes: evenement.capacite_max ? Math.max(0, evenement.capacite_max - inscrits) : null
    };
  }

  async getAnalyticsOverview(userId, period = 30) {
    const startDate = new Date();
    startDate.setDate(startDate.getDate() - parseInt(period));

    const [totalOeuvres, totalEvenements, oeuvresRecentes, evenementsRecents] = await Promise.all([
      this.models.Oeuvre.count({ where: { saisi_par: userId } }),
      this.models.Evenement.count({ where: { id_user: userId } }),
      this.models.Oeuvre.count({
        where: { saisi_par: userId, date_creation: { [Op.gte]: startDate } }
      }),
      this.models.Evenement.count({
        where: { id_user: userId, date_creation: { [Op.gte]: startDate } }
      })
    ]);

    return {
      period: parseInt(period),
      totaux: { oeuvres: totalOeuvres, evenements: totalEvenements },
      periode: { nouvelles_oeuvres: oeuvresRecentes, nouveaux_evenements: evenementsRecents }
    };
  }

  // ========================================================================
  // DASHBOARD
  // ========================================================================

  /**
   * Vues de tous les contenus du professionnel : œuvres et articles, événements, artisanat (table vues),
   * et fiches de ses services (service_stat). 2026-11-17 : la carte « Vues totales » restait à 0, le
   * serveur n'envoyait jamais ce chiffre.
   */
  async _vuesTotales(userId) {
    const { Vue, Oeuvre, Evenement, Artisanat, Service } = this.models;
    if (!Vue) return 0;
    const ids = (lignes, cle) => lignes.map((l) => l[cle]);
    const [oeuvres, evenements, artisanats, services] = await Promise.all([
      Oeuvre.findAll({ where: { saisi_par: userId }, attributes: ['id_oeuvre'], raw: true }),
      Evenement.findAll({ where: { id_user: userId }, attributes: ['id_evenement'], raw: true }),
      Artisanat ? Artisanat.findAll({ attributes: ['id_artisanat'], include: [{ model: Oeuvre, where: { saisi_par: userId }, attributes: [], required: true }], raw: true }) : [],
      Service ? Service.findAll({ where: { id_user: userId }, attributes: ['id'], raw: true }) : []
    ]);
    const cibles = [
      ['oeuvre', ids(oeuvres, 'id_oeuvre')], ['evenement', ids(evenements, 'id_evenement')], ['artisanat', ids(artisanats, 'id_artisanat')]
    ].filter(([, liste]) => liste.length).map(([type, liste]) => ({ type_entite: type, id_entite: liste }));
    const vues = cibles.length ? await Vue.count({ where: { [Op.or]: cibles } }) : 0;
    let vuesServices = 0;
    if (services.length) {
      const [[ligne]] = await Service.sequelize.query('SELECT COALESCE(SUM(vues), 0) AS n FROM service_stat WHERE id_service IN (:ids)',
        { replacements: { ids: ids(services, 'id') } }).catch(() => [[{ n: 0 }]]);
      vuesServices = Number(ligne?.n || 0);
    }
    return vues + vuesServices;
  }

  async getDashboard(userId) {
    const [
      totalOeuvres, oeuvresPubliees, oeuvresEnAttente,
      totalEvenements, evenementsAvenir,
      totalArtisanats,
      recentOeuvres, recentEvenements, vuesTotal
    ] = await Promise.all([
      this.models.Oeuvre.count({ where: { saisi_par: userId } }),
      this.models.Oeuvre.count({ where: { saisi_par: userId, statut: 'publie' } }),
      this.models.Oeuvre.count({ where: { saisi_par: userId, statut: 'en_attente' } }),
      this.models.Evenement.count({ where: { id_user: userId } }),
      this.models.Evenement.count({
        where: { id_user: userId, date_debut: { [Op.gte]: new Date() } }
      }),
      this.models.Artisanat ? this.models.Artisanat.count({
        include: [{ model: this.models.Oeuvre, where: { saisi_par: userId }, required: true }]
      }) : 0,
      this.models.Oeuvre.findAll({
        where: { saisi_par: userId },
        include: [{ model: this.models.TypeOeuvre, attributes: ['nom_type'], required: false }],
        limit: 5,
        order: [['date_creation', 'DESC']]
      }),
      this.models.Evenement.findAll({
        where: { id_user: userId },
        include: [{ model: this.models.TypeEvenement, as: 'TypeEvenement', attributes: ['nom_type'], required: false }],
        limit: 5,
        order: [['date_creation', 'DESC']]
      }),
      this._vuesTotales(userId).catch(() => 0)
    ]);

    return {
      statistiques: {
        vues_total: vuesTotal,
        oeuvres: { total: totalOeuvres, publiees: oeuvresPubliees, en_attente: oeuvresEnAttente },
        evenements: { total: totalEvenements, a_venir: evenementsAvenir },
        artisanats: { total: totalArtisanats, en_vente: 0 }
      },
      recent: { oeuvres: recentOeuvres, evenements: recentEvenements }
    };
  }

  // ========================================================================
  // GESTION PARTICIPANTS
  // ========================================================================

  async manageParticipants(evenementId, organisateurId, { userId, action, notes }) {
    const evenement = await this.models.Evenement.findOne({
      where: { id_evenement: evenementId, id_user: organisateurId }
    });
    if (!evenement) return { error: 'notFound' };

    const EvenementUser = this.models.EvenementUser;
    const participation = await EvenementUser.findOne({
      where: { id_evenement: evenementId, id_user: userId }
    });
    if (!participation) return { error: 'participantNotFound' };
    // Invitation (import d'une liste) : rien n'est fait sans l'accord de la personne. « Confirmer » l'accepte
    // d'avance (confirmée dès qu'elle répond) ; présent / absent attendent sa réponse.
    if (participation.statut_participation === 'invitation' && action === 'confirmer') {
      const { confirmerInvitationDavance } = require('./evenement/compteImporte');
      await confirmerInvitationDavance(this.models, evenementId, userId, organisateurId);
      await participation.reload?.();
      return { participation, participant: null, davance: true };
    }
    if (participation.statut_participation === 'invitation' && ['marquer_present', 'marquer_absent'].includes(action)) {
      return { error: 'invitationEnAttente' };
    }

    const statutAvant = participation.statut_participation;
    if (action === 'confirmer' || action === 'marquer_present') {
      await verifierPlacePourRetablir(this.models, evenementId, participation);
    }
    const updates = { date_validation: new Date(), valide_par: organisateurId };

    switch (action) {
      case 'confirmer':
        updates.statut_participation = 'confirme';
        break;
      case 'rejeter':
        updates.statut_participation = 'annule';
        break;
      case 'marquer_present':
        updates.statut_participation = 'present';
        updates.presence_confirmee = true;
        break;
      case 'marquer_absent':
        updates.statut_participation = 'absent';
        updates.presence_confirmee = false;
        break;
    }

    if (notes) updates.notes = notes;
    await participation.update(updates);

    // Acceptation / refus : e-mail, notification, SMS/WhatsApp
    // (best effort, sans bloquer la réponse — comme evenementService.validateParticipation)
    if ((action === 'confirmer' || action === 'rejeter') && this.models.Notification
      && statutAvant !== updates.statut_participation) {
      // Service partagé (avec ses repositories) ; instance locale seulement à défaut (tests)
      (this.notificationService || new (require('./notificationService'))(this.models))
        .notifierValidationParticipation(evenementId, userId, action === 'confirmer' ? 'confirme' : 'refuse', notes || '')
        .catch(err => logger.error('Erreur notification validation participation:', err));
    }

    const participant = await this.models.User.findByPk(userId, {
      attributes: ['id_user', 'nom', 'prenom', 'email']
    });

    return { participation, participant };
  }

  // ========================================================================
  // PROFIL PROFESSIONNEL
  // ========================================================================

  // La mise à jour du profil passe par userService.update (contrôles du DTO).

  // ========================================================================
  // EXPORT
  // ========================================================================

  async getExportData(userId, type, { evenementId, statut } = {}) {
    const EXPORT_LIMIT = 10000;
    switch (type) {
      case 'participants':
        return this._exportParticipants(userId, evenementId, EXPORT_LIMIT, statut);
      case 'oeuvres':
        return this.models.Oeuvre.findAll({ where: { saisi_par: userId }, raw: true, limit: EXPORT_LIMIT });
      case 'evenements':
        return this.models.Evenement.findAll({ where: { id_user: userId }, raw: true, limit: EXPORT_LIMIT });
      case 'artisanats':
        if (!this.models.Artisanat) return [];
        return this.models.Artisanat.findAll({
          include: [{ model: this.models.Oeuvre, where: { saisi_par: userId }, required: true }],
          raw: true,
          limit: EXPORT_LIMIT
        });
      default:
        return null;
    }
  }

  /**
   * Participants d'un événement de l'organisateur, une colonne par question du formulaire.
   * Les en-têtes sont en français, comme les valeurs des choix.
   */
  /**
   * Participants d'un événement en tableau. `statut` (facultatif) : seulement ce statut, comme le filtre de
   * l'écran (2026-12-07, demande de la responsable : « télécharger seulement les confirmés »).
   */
  async _exportParticipants(userId, evenementId, limit, statut) {
    const evenement = await this.models.Evenement.findOne({
      where: { id_evenement: evenementId, id_user: userId },
      attributes: ['id_evenement', 'tarif', 'tarification', 'config_inscription'],
      include: [{ model: this.models.TypeEvenement, as: 'TypeEvenement', attributes: ['config_inscription'], required: false }]
    });
    if (!evenement) return [];

    const participations = await this.models.EvenementUser.findAll({
      where: { id_evenement: evenementId, ...filtreStatutParticipants(statut) },
      include: [{ model: this.models.User, as: 'User', attributes: ['nom', 'prenom', 'email', 'telephone'] }],
      order: [['date_inscription', 'ASC']],
      limit
    });

    // Questions réellement posées (formulaire de l'événement, sinon du type ; dont « Vous êtes » quand le prix
    // dépend du profil), puis celles retirées depuis : leurs réponses déjà reçues restent dans le tableau
    const tarification = tarificationDe(evenement);
    const config = configPourLecture(configAvecProfil(configDeLEvenement(evenement), tarification), evenement);
    const champs = listerChamps(config);
    // Un intitulé par colonne : deux questions de même intitulé (une retirée, une nouvelle) ne se mélangent pas
    const fixes = ['Nom', 'Prénom', 'E-mail', 'Téléphone (compte)', 'Statut', 'Date d\'inscription', 'Nombre de personnes', 'Commentaire', 'Montant dû', 'Devise'];
    const entetes = [];
    for (const champ of champs) {
      const base = libelle(champ.label) || champ.cle;
      let entete = base;
      for (let n = 2; entetes.includes(entete) || fixes.includes(entete); n += 1) entete = `${base} (${n})`;
      entetes.push(entete);
    }
    const avecBase = !config || !config.remplace_formulaire_base;
    const STATUTS = { invitation: 'Invité, pas encore confirmé', inscrit: 'En attente', confirme: 'Confirmé', present: 'Présent', absent: 'Absent', annule: 'Refusé' };

    return participations.map((p) => {
      const reponses = p.reponses_inscription || {};
      const ligne = {
        'Nom': libelle(p.User?.nom),
        'Prénom': libelle(p.User?.prenom),
        'E-mail': p.User?.email || '',
        'Téléphone (compte)': p.User?.telephone || '',
        'Statut': p.statut_participation === 'invitation' && p.valide_par
          ? 'Acceptée d’avance, pas encore répondu'
          : (STATUTS[p.statut_participation] || p.statut_participation),
        'Date d\'inscription': p.date_inscription ? new Date(p.date_inscription).toISOString().slice(0, 10) : ''
      };
      for (const [i, champ] of champs.entries()) ligne[entetes[i]] = valeurExport(reponses[champ.cle]);
      if (avecBase) {
        ligne['Nombre de personnes'] = reponses.nombre_personnes || 1;
        ligne['Commentaire'] = reponses.commentaire || '';
      }
      if (tarification.mode !== 'gratuit') {
        ligne['Montant dû'] = p.montant_du != null ? Number(p.montant_du) : '';
        // DA ou € (prix pour l'étranger) : deux devises ne s'additionnent pas dans le tableur
        ligne['Devise'] = p.montant_du != null ? (p.devise === 'EUR' ? '€' : 'DA') : '';
      }
      ligne['Notes de l\'organisateur'] = p.notes || '';
      return ligne;
    });
  }

  // ========================================================================
  // NOTIFICATIONS
  // ========================================================================

  async getNotifications(userId, { limit = 20, offset = 0, marque }) {
    if (!this.models.Notification) {
      return { notifications: [], total: 0, non_lues: 0 };
    }

    const where = { id_user: userId };
    if (marque !== undefined) {
      where.lu = marque === 'true';
    }

    const { rows, count } = await this.models.Notification.findAndCountAll({
      where,
      limit: parseInt(limit),
      offset: parseInt(offset),
      order: [['date_creation', 'DESC']]
    });

    const non_lues = await this.models.Notification.count({ where: { id_user: userId, lu: false } });

    return { notifications: rows, total: count, non_lues };
  }
}

module.exports = ProfessionnelService;
