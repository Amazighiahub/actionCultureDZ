/**
 * Formulaire d'inscription propre à chaque événement (demande de la responsable, 2026-12-16 : « chaque
 * événement a son propre formulaire »). L'organisateur le crée ; le serveur le réécrit entièrement ;
 * partout où le formulaire est lu (page, inscription, export, import, fiche), celui de l'événement passe
 * avant celui du type ; une question retirée garde ses réponses dans le tableau.
 */
jest.mock('../../utils/redisClient', () => ({
  getRedisClient: jest.fn().mockResolvedValue(null), getClient: jest.fn().mockReturnValue(null), isReady: jest.fn().mockReturnValue(false)
}));
const fs = require('fs');
const path = require('path');
const {
  configDeLEvenement, configPourLecture, lireFormulaireEvenement, LIMITES
} = require('../../services/evenement/formulaireEvenement');
const { listerChamps } = require('../../services/evenement/formulaireInscription');

const L = (fr) => ({ fr, ar: `ع ${fr}`, en: `en ${fr}` });
const TYPE = {
  version: 1,
  remplace_formulaire_base: true,
  sections: [{
    titre: L('Profil'),
    champs: [
      { cle: 'profil', type: 'choix', requis: true, label: L('Vous êtes'), options: [{ valeur: 'Étudiant', label: L('Étudiant') }, { valeur: 'Artisan ou professionnel', label: L('Artisan') }] },
      { cle: 'presence', type: 'choix', requis: true, label: L('Présence'), options: [{ valeur: 'Toute la durée', label: L('Toute') }, { valeur: 'Partielle', label: L('Partielle') }] },
      { cle: 'jours', type: 'nombre', requis: true, min: 1, max: 12, label: L('Jours'), condition: { cle: 'presence', valeur: 'Partielle' } },
    ],
  }],
};
const question = (cle, fr, extra = {}) => ({ cle, type: 'texte', label: { fr }, ...extra });
const formulaire = (...champs) => ({ sections: [{ titre: { fr: 'Questions' }, champs }] });

describe('formulaire posé : celui de l’événement avant celui du type', () => {
  it('formulaire propre (objet ou JSON) avant celui du type ; sans formulaire propre, celui du type', () => {
    const propre = formulaire(question('ville', 'Ville'));
    expect(configDeLEvenement({ config_inscription: propre, TypeEvenement: { config_inscription: TYPE } })).toEqual(propre);
    expect(configDeLEvenement({ config_inscription: JSON.stringify(propre) }, TYPE)).toEqual(propre);
    expect(configDeLEvenement({ config_inscription: null, TypeEvenement: { config_inscription: TYPE } })).toBe(TYPE);
    expect(configDeLEvenement({ config_inscription: null }, null)).toBeNull();
  });

  it('l’archive ne fait pas partie du formulaire posé ; archive seule : formulaire du type', () => {
    const avecArchive = { ...formulaire(question('ville', 'Ville')), archive: [question('ancienne', 'Ancienne')] };
    expect(configDeLEvenement({ config_inscription: avecArchive }, null).archive).toBeUndefined();
    expect(configDeLEvenement({ config_inscription: { version: 1, sections: [], archive: [question('a', 'A')] } }, TYPE)).toBe(TYPE);
  });
});

describe('lecture du formulaire envoyé par l’organisateur', () => {
  it('rien envoyé : rien ne change ; null : retour au formulaire du type', () => {
    expect(lireFormulaireEvenement(undefined)).toBeUndefined();
    for (const vide of [null, '', 'null']) expect(lireFormulaireEvenement(vide)).toEqual({ config: null });
  });

  it('chaque question est réécrite : type inconnu, intitulé vide, choix sans option : ignorés ; textes nettoyés', () => {
    const { config } = lireFormulaireEvenement(JSON.stringify(formulaire(
      { cle: 'ok', type: 'texte', label: { fr: '  Votre ville\u0007  ', ar: 'مدينتكم', xx: 'pirate' }, requis: true, inconnu: 'x', placeholder: 'Ex. Batna' },
      { cle: 'script', type: 'script', label: { fr: 'X' } },
      { cle: 'vide', type: 'texte', label: { fr: '   ' } },
      { cle: 'choix', type: 'choix', label: { fr: 'Choix' }, options: [] },
      { cle: 'age', type: 'nombre', label: 'Âge', min: 10, max: 5 },
    )));
    const champs = listerChamps(config);
    expect(champs.map(c => c.cle)).toEqual(['ok', 'age']);
    expect(champs[0]).toEqual({ cle: 'ok', type: 'texte', requis: true, label: { fr: 'Votre ville', ar: 'مدينتكم' }, placeholder: { fr: 'Ex. Batna' } });
    // max plus petit que min : ignoré ; chaîne seule : français
    expect(champs[1]).toEqual({ cle: 'age', type: 'nombre', label: { fr: 'Âge' }, min: 10 });
    expect(config.remplace_formulaire_base).toBe(false);
  });

  it('clé absente, invalide ou en double : une clé neuve ; options en double retirées', () => {
    const { config } = lireFormulaireEvenement(formulaire(
      question('', 'Sans clé'),
      question('Pas Bonne!', 'Clé invalide'),
      question('ville', 'Ville'),
      question('ville', 'Ville encore'),
      { type: 'choix', label: { fr: 'Repas' }, options: [{ valeur: 'Oui', label: { fr: 'Oui' } }, { valeur: 'Oui', label: { fr: 'Oui 2' } }, { label: { fr: 'Non' } }] },
    ));
    const cles = listerChamps(config).map(c => c.cle);
    expect(new Set(cles).size).toBe(cles.length);
    expect(cles).toContain('ville');
    expect(cles.every(c => /^[a-z][a-z0-9_]*$/.test(c))).toBe(true);
    expect(listerChamps(config)[4].options.map(o => o.valeur)).toEqual(['Oui', 'Non']);
  });

  it('questions du prix : recopiées du type telles quelles, jamais modifiées par l’organisateur', () => {
    const { config } = lireFormulaireEvenement(formulaire(
      { cle: 'profil', type: 'choix', label: { fr: 'Changé' }, options: [{ valeur: 'Gratuit pour moi', label: { fr: 'x' } }] },
      { cle: 'presence', type: 'texte', label: { fr: 'Présence modifiée' } },
    ), { configType: TYPE });
    const [profil, presence] = listerChamps(config);
    expect(profil).toEqual(TYPE.sections[0].champs[0]);
    expect(presence).toEqual(TYPE.sections[0].champs[1]);
  });

  it('questions du prix absentes du type, et questions posées par le site : ignorées', () => {
    const r = lireFormulaireEvenement(formulaire(
      { cle: 'profil', type: 'choix', label: { fr: 'Vous êtes' }, options: [{ valeur: 'A', label: { fr: 'A' } }] },
      { cle: 'residence', type: 'choix', label: { fr: 'Résidence' }, options: [{ valeur: 'algerie', label: { fr: 'Algérie' } }] },
      { cle: 'nombre_personnes', type: 'nombre', label: { fr: 'Nombre' } },
      { cle: 'commentaire', type: 'texte', label: { fr: 'Commentaire' } },
    ), { configType: null });
    expect(r).toEqual({ erreur: expect.stringMatching(/au moins une question/) });
  });

  it('condition gardée seulement si elle porte sur un choix d’une question déjà posée', () => {
    const { config } = lireFormulaireEvenement(formulaire(
      TYPE.sections[0].champs[1],
      { ...TYPE.sections[0].champs[2] },
      question('avant', 'Condition sur une question plus bas', { condition: { cle: 'apres', valeur: 'Oui' } }),
      question('mauvais', 'Choix inexistant', { condition: { cle: 'presence', valeur: 'Jamais' } }),
    ), { configType: TYPE });
    const champs = listerChamps(config);
    expect(champs.find(c => c.cle === 'jours').condition).toEqual({ cle: 'presence', valeur: 'Partielle' });
    expect(champs.find(c => c.cle === 'avant').condition).toBeUndefined();
    expect(champs.find(c => c.cle === 'mauvais').condition).toBeUndefined();
  });

  it('limites : parties, questions, longueur ; formulaire illisible ou vide refusé', () => {
    const trop = Array.from({ length: LIMITES.champs + 1 }, (_, i) => question(`q${i}`, `Q${i}`));
    expect(lireFormulaireEvenement(formulaire(...trop)).erreur).toMatch(/40 questions/);
    expect(lireFormulaireEvenement({ sections: Array.from({ length: 11 }, () => ({ champs: [question('a', 'A')] })) }).erreur).toMatch(/10 parties/);
    expect(lireFormulaireEvenement('x'.repeat(LIMITES.json + 1)).erreur).toMatch(/trop long/);
    expect(lireFormulaireEvenement('{pas du json').erreur).toMatch(/illisible/);
    expect(lireFormulaireEvenement({ sections: [] }).erreur).toMatch(/au moins une question/);
    expect(lireFormulaireEvenement(formulaire(question('a', 'x'.repeat(500)))).config.sections[0].champs[0].label.fr).toHaveLength(LIMITES.libelle);
  });

  it('question retirée : gardée dans l’archive ; remise : sortie de l’archive ; retour au type : archive gardée', () => {
    const avant = formulaire(question('ville', 'Ville'), question('repas', 'Repas'));
    const { config } = lireFormulaireEvenement(formulaire(question('ville', 'Ville')), { ancienneConfig: avant, anciennementPose: avant });
    expect(config.archive).toEqual([{ cle: 'repas', type: 'texte', label: { fr: 'Repas' } }]);

    const remise = lireFormulaireEvenement(formulaire(question('ville', 'Ville'), question('repas', 'Repas')),
      { ancienneConfig: config, anciennementPose: configDeLEvenement({ config_inscription: config }) }).config;
    expect(remise.archive).toBeUndefined();

    // Retour au formulaire du type : les questions propres restent lisibles
    const retour = lireFormulaireEvenement(null, { configType: TYPE, ancienneConfig: avant, anciennementPose: avant }).config;
    expect(retour.sections).toEqual([]);
    expect(retour.archive.map(c => c.cle)).toEqual(['ville', 'repas']);
    expect(configDeLEvenement({ config_inscription: retour }, TYPE)).toBe(TYPE);

    // Passer du formulaire du type à un formulaire propre : les questions du type retirées sont gardées
    const depuisType = lireFormulaireEvenement(formulaire(question('ville', 'Ville')), { configType: TYPE, anciennementPose: TYPE }).config;
    expect(depuisType.archive.map(c => c.cle)).toEqual(['profil', 'presence', 'jours']);
  });

  it('lecture des réponses : questions retirées ajoutées dans une dernière partie', () => {
    const pose = formulaire(question('ville', 'Ville'));
    const evenement = { config_inscription: { ...pose, archive: [question('repas', 'Repas'), question('ville', 'Ville')] } };
    const lu = configPourLecture(pose, evenement);
    expect(lu.sections).toHaveLength(2);
    expect(lu.sections[1].champs.map(c => c.cle)).toEqual(['repas']);
    expect(configPourLecture(pose, { config_inscription: pose })).toBe(pose);
  });
});

describe('le formulaire de l’événement est utilisé partout', () => {
  const EvenementService = require('../../services/evenement/evenementService');
  const propre = formulaire(question('ville', 'Ville', { requis: true }));

  const inscrire = async (evenement, data) => {
    const svc = Object.create(EvenementService.prototype);
    svc.models = { TypeEvenement: { findByPk: jest.fn().mockResolvedValue({ config_inscription: TYPE }) } };
    svc.repository = {
      findById: jest.fn().mockResolvedValue({ id_evenement: 9, statut: 'publie', id_type_evenement: 13, tarif: 0, tarification: { mode: 'gratuit' }, ...evenement }),
      countParticipants: jest.fn(), registerParticipant: jest.fn().mockResolvedValue({})
    };
    svc.withTransaction = async (cb) => cb({ LOCK: { UPDATE: 'UPDATE' } });
    svc.logger = { info: jest.fn() };
    await svc.registerParticipant(9, 38, data);
    return { opts: svc.repository.registerParticipant.mock.calls[0][2], svc };
  };

  it('inscription : les questions de l’événement sont vérifiées, pas celles du type', async () => {
    const { opts, svc } = await inscrire({ config_inscription: propre }, { reponses: { ville: 'Batna', profil: 'Étudiant' }, commentaire: 'Bonjour' });
    expect(opts.reponses_inscription).toEqual({ ville: 'Batna', commentaire: 'Bonjour' });
    expect(svc.models.TypeEvenement.findByPk).not.toHaveBeenCalled();
    await expect(inscrire({ config_inscription: propre }, { reponses: {} })).rejects.toThrow(/Ville/);
  });

  it('sans formulaire propre : formulaire du type, comme avant', async () => {
    await expect(inscrire({ config_inscription: null }, { reponses: { ville: 'Batna' } })).rejects.toThrow(/Vous êtes/);
  });

  it('création et modification : formulaire lu, questions du prix prises du type (nouveau type s’il change)', async () => {
    const svc = Object.create(EvenementService.prototype);
    expect(svc._formulaire({}, {})).toEqual({});
    expect(svc._formulaire({ config_inscription: 'null' }, {})).toEqual({ config_inscription: null });
    expect(() => svc._formulaire({ config_inscription: '{' }, {})).toThrow(/illisible/);
    const src = fs.readFileSync(path.join(__dirname, '../../services/evenement/evenementService.js'), 'utf8');
    expect(src).toMatch(/this\._formulaire\(data, \{ configType: typeChoisi\?\.config_inscription \?\? null \}\)/);
    expect(src).toMatch(/const idTypeApres = updateData\.id_type_evenement \|\| existing\.id_type_evenement;/);
  });

  it('page de l’événement : formulaire propre posé (avec « Vous êtes ») ; formulaire propre sans archive pour la modification', async () => {
    const svc = Object.create(EvenementService.prototype);
    const raw = {
      id_evenement: 9, tarif: 0, tarification: { mode: 'profil', profils: [{ valeur: 'Étudiant', label: { fr: 'Étudiant' }, prix: 0 }] },
      config_inscription: { ...propre, archive: [question('repas', 'Repas')] },
      TypeEvenement: { id_type_evenement: 13, config_inscription: TYPE },
    };
    svc.repository = { findWithFullDetails: jest.fn().mockResolvedValue({ get: () => raw, toJSON: () => raw, ...raw }) };
    const dto = await svc.findWithFullDetails(9);
    const r = dto._raw;
    expect(listerChamps(r.TypeEvenement.config_inscription).map(c => c.cle)).toEqual(['profil', 'ville']);
    expect(r.config_inscription.archive).toBeUndefined();
    expect(listerChamps(r.config_inscription).map(c => c.cle)).toEqual(['ville']);
  });

  it('export, import, fiche, profils : plus aucune lecture directe du formulaire du type', () => {
    const lire = (f) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
    for (const f of ['services/professionnelService.js', 'services/evenement/importInscriptions.js', 'services/evenement/evenementService.js']) {
      expect(lire(f)).not.toMatch(/configAvecProfil\(\w+\.TypeEvenement\?\.config_inscription/);
      expect(lire(f)).not.toMatch(/_configInscription\(evenement\.id_type_evenement/);
    }
    expect(lire('services/professionnelService.js')).toMatch(/configPourLecture\(configAvecProfil\(configDeLEvenement\(evenement\), tarification\), evenement\)/);
    expect(lire('services/evenement/importInscriptions.js')).toMatch(/configAvecProfil\(configDeLEvenement\(evenement\), tarificationDe\(evenement\)\)/);
    // Listes : le formulaire n'est pas chargé
    expect(lire('repositories/evenementRepository.js').match(/exclude: SANS_FORMULAIRE/g)).toHaveLength(4);
  });

  it('export : une question retirée garde sa colonne ; deux intitulés identiques ne se mélangent pas', async () => {
    const ProfessionnelService = require('../../services/professionnelService');
    const evenement = {
      id_evenement: 2, tarif: 0, tarification: null, TypeEvenement: null,
      config_inscription: { ...formulaire(question('ville', 'Ville'), question('tel2', 'Nom')), archive: [question('ville_ancienne', 'Ville')] },
    };
    const models = {
      Evenement: { findOne: jest.fn(async () => evenement) },
      EvenementUser: { findAll: jest.fn(async () => [{ statut_participation: 'confirme', reponses_inscription: { ville: 'Batna', ville_ancienne: 'Sétif', tel2: 'x' }, User: { nom: 'B', prenom: 'Amel', email: 'a@example.com' } }]) },
      User: {}, TypeEvenement: {},
    };
    const [ligne] = await new ProfessionnelService(models).getExportData(75, 'participants', { evenementId: 2 });
    expect(ligne['Ville']).toBe('Batna');
    expect(ligne['Ville (2)']).toBe('Sétif');
    expect(ligne['Nom']).toBe('B');
    expect(ligne['Nom (2)']).toBe('x');
    expect(models.Evenement.findOne.mock.calls[0][0].attributes).toContain('config_inscription');
  });
});

describe('migration', () => {
  it('ajoute la colonne vide seulement si elle manque ; descente', async () => {
    const migration = require('../../migrations/20261248-formulaire-par-evenement');
    const qi = (existe) => ({
      sequelize: { query: jest.fn().mockResolvedValue([existe ? [{ 1: 1 }] : []]) },
      addColumn: jest.fn(), removeColumn: jest.fn()
    });
    const neuve = qi(false);
    await migration.up(neuve, { JSON: 'JSON' });
    expect(neuve.addColumn).toHaveBeenCalledWith('evenement', 'config_inscription', { type: 'JSON', allowNull: true, defaultValue: null });
    const deja = qi(true);
    await migration.up(deja, { JSON: 'JSON' });
    expect(deja.addColumn).not.toHaveBeenCalled();
    await migration.down(deja);
    expect(deja.removeColumn).toHaveBeenCalledWith('evenement', 'config_inscription');
  });
});
