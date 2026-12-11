/**
 * Export des participants filtré par statut (2026-12-07, demande de la responsable : « télécharger seulement
 * les confirmés ») : le fichier suit le filtre de l'écran ; sans filtre, tous ; statut inconnu ignoré.
 */
const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const ProfessionnelService = require('../../services/professionnelService');

const fabriquer = () => {
  const findAll = jest.fn(async () => [{ statut_participation: 'confirme', reponses_inscription: {}, User: { nom: 'B', prenom: 'Amel', email: 'a@example.com' } }]);
  const models = {
    Evenement: { findOne: jest.fn(async () => ({ id_evenement: 2, tarif: 0, tarification: null, TypeEvenement: null })) },
    EvenementUser: { findAll },
    User: {}, TypeEvenement: {},
  };
  return { service: new ProfessionnelService(models), findAll };
};

test('« Confirmé » choisi : seulement les confirmés sont lus', async () => {
  const { service, findAll } = fabriquer();
  const lignes = await service.getExportData(75, 'participants', { evenementId: 2, statut: 'confirme' });
  // « Confirmé » prend aussi les invitations acceptées d'avance (2026-12-11)
  expect(findAll.mock.calls[0][0].where).toEqual({
    id_evenement: 2,
    [Op.or]: [{ statut_participation: 'confirme' }, { statut_participation: 'invitation', valide_par: { [Op.ne]: null } }],
  });
  expect(lignes[0]['Statut']).toBe('Confirmé');
});

test('autre statut : seulement ce statut ; invitation acceptée d’avance nommée clairement dans le fichier', async () => {
  const { service, findAll } = fabriquer();
  await service.getExportData(75, 'participants', { evenementId: 2, statut: 'inscrit' });
  expect(findAll.mock.calls[0][0].where).toEqual({ id_evenement: 2, statut_participation: 'inscrit' });
  findAll.mockResolvedValueOnce([{ statut_participation: 'invitation', valide_par: 75, reponses_inscription: {}, User: { nom: 'B', prenom: 'Amel', email: 'a@example.com' } }]);
  const lignes = await service.getExportData(75, 'participants', { evenementId: 2, statut: 'confirme' });
  expect(lignes[0]['Statut']).toBe('Acceptée d’avance, pas encore répondu');
});

test('sans filtre ou statut inconnu : tous les participants', async () => {
  for (const statut of [undefined, 'all', 'nimporte']) {
    const { service, findAll } = fabriquer();
    await service.getExportData(75, 'participants', { evenementId: 2, statut });
    expect(findAll.mock.calls[0][0].where).toEqual({ id_evenement: 2 });
  }
});

test('route : statut contrôlé ; écran : le filtre est envoyé au téléchargement', () => {
  const route = fs.readFileSync(path.join(__dirname, '../../routes/professionnelRoutes.js'), 'utf8');
  expect(route).toMatch(/query\('statut'\)\.optional\(\)\.isIn\(\['invitation', 'inscrit', 'confirme', 'present', 'absent', 'annule'\]\)/);
  const ecran = fs.readFileSync(path.join(__dirname, '../../../frontEnd/src/components/event/ParticipantsManager.tsx'), 'utf8');
  expect(ecran).toContain("professionnelService.exportParticipants(evenementId, 'excel', filterStatut)");
  // Compteurs calculés sur la page (le serveur n'envoie pas « stats » : avant, ils ne s'affichaient jamais)
  expect(ecran).toMatch(/const stats = useMemo\(/);
  expect(ecran).not.toMatch(/response as any\)\.stats/);
  // Les adresses copiées = les personnes affichées (statut, rôle, recherche)
  expect(ecran).toMatch(/<EcrireAvecMessagerie\s+participants=\{filteredParticipants\}/);
});
