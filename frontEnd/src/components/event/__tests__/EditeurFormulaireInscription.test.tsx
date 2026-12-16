/**
 * Formulaire d'inscription propre à chaque événement (2026-12-16, demande de la responsable : « chaque
 * événement a son propre formulaire ») : l'organisateur part du formulaire proposé ou d'un formulaire
 * vide, ajoute ses questions ; les questions du prix ne se modifient pas ; une question sans texte est
 * signalée avant l'envoi ; le formulaire n'est envoyé que s'il a changé.
 */
import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import EditeurFormulaireInscription from '../EditeurFormulaireInscription';
import {
  deplacer, erreursFormulaire, formulaireDeBase, preparerEnvoi, versEdition, type FormulaireEdition,
} from '@/utils/editeurFormulaire';
import type { ConfigInscription } from '@/utils/formulaireInscription';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: unknown, o?: Record<string, unknown>) => {
      const s = typeof d === 'string' ? d : k;
      const v = (typeof d === 'object' && d) ? d as Record<string, unknown> : o;
      return v ? s.replace(/\{\{(\w+)\}\}/g, (_, n) => String(v[n])) : s;
    },
    i18n: { language: 'fr' },
  }),
}));
vi.mock('@/hooks/useTranslateData', () => ({
  useTranslateData: () => ({ td: (v: unknown) => (typeof v === 'string' ? v : (v as Record<string, string>)?.fr ?? '') }),
}));

const L = (fr: string) => ({ fr, ar: `ع ${fr}`, en: `en ${fr}` });
const CHANTIER: ConfigInscription = {
  version: 1,
  remplace_formulaire_base: true,
  sections: [{
    titre: L('Profil'),
    champs: [
      { cle: 'profil', type: 'choix', requis: true, label: L('Vous êtes'), options: [{ valeur: 'Étudiant', label: L('Étudiant') }] },
      { cle: 'residence', type: 'choix', label: L('Résidence'), options: [{ valeur: 'algerie', label: L('Algérie') }] },
      { cle: 'hebergement', type: 'choix', label: L('Hébergement ?'), options: [{ valeur: 'Oui', label: L('Oui') }, { valeur: 'Non', label: L('Non') }] },
    ],
  }],
};

describe('règles de l’éditeur', () => {
  it('copie modifiable : questions posées par le site retirées, textes dans toutes les langues', () => {
    const edition = versEdition(CHANTIER)!;
    expect(edition.sections[0].champs.map(c => c.cle)).toEqual(['profil', 'hebergement']);
    expect(edition.remplace_formulaire_base).toBe(true);
    expect(edition.sections[0].champs[1].label).toEqual(L('Hébergement ?'));
    expect(versEdition(null)).toBeNull();
    expect(versEdition({ sections: [{ champs: [] }] })).toBeNull();
  });

  it('envoi : valeur d’un choix = son texte, choix vides et traductions vides retirés ; question du prix telle quelle', () => {
    const edition: FormulaireEdition = {
      sections: [{
        titre: { fr: 'Infos', ar: '', en: '' },
        champs: [
          versEdition(CHANTIER)!.sections[0].champs[0],
          { cle: 'q_repas', type: 'choix', requis: true, label: { fr: 'Repas', ar: '', en: 'Meal' },
            options: [{ valeur: '', label: { fr: 'Végétarien', ar: '', en: '' } }, { valeur: '', label: { fr: ' ', ar: '', en: '' } }] },
        ],
      }],
    };
    const config = preparerEnvoi(edition);
    expect(config.sections[0].titre).toEqual({ fr: 'Infos' });
    expect(config.sections[0].champs[0].cle).toBe('profil');
    expect(config.sections[0].champs[1]).toEqual({
      cle: 'q_repas', type: 'choix', requis: true, label: { fr: 'Repas', en: 'Meal' },
      options: [{ valeur: 'Végétarien', label: { fr: 'Végétarien' } }],
    });
  });

  it('erreurs avant l’envoi : question sans texte, choix sans option, minimum plus grand ; question du prix ignorée', () => {
    const edition: FormulaireEdition = {
      sections: [{
        champs: [
          { cle: 'profil', type: 'choix', label: { fr: '' } },
          { cle: 'a', type: 'texte', label: { fr: ' ' } },
          { cle: 'b', type: 'choix', label: { fr: 'B' }, options: [{ valeur: '', label: { fr: '' } }] },
          { cle: 'c', type: 'nombre', label: { fr: 'C' }, min: 5, max: 2 },
        ],
      }],
    };
    expect(erreursFormulaire(edition)).toEqual([
      { code: 'sansIntitule', question: 2 }, { code: 'sansChoix', question: 3 }, { code: 'minMax', question: 4 },
    ]);
    expect(erreursFormulaire(formulaireDeBase())).toEqual([]);
    expect(erreursFormulaire(null)).toEqual([]);
  });

  it('déplacer : nouvel ordre sans toucher la liste d’origine', () => {
    const liste = ['a', 'b', 'c'];
    expect(deplacer(liste, 0, 2)).toEqual(['b', 'c', 'a']);
    expect(liste).toEqual(['a', 'b', 'c']);
    expect(deplacer(liste, 0, -1)).toBe(liste);
  });
});

const Editeur = ({ depart = null, chargerModele = vi.fn(), propose = CHANTIER }: { depart?: FormulaireEdition | null; chargerModele?: () => Promise<ConfigInscription | null>; propose?: ConfigInscription | null }) => {
  const [valeur, setValeur] = useState<FormulaireEdition | null>(depart);
  return (
    <>
      <EditeurFormulaireInscription valeur={valeur} onChange={setValeur} formulairePropose={propose} chargerModele={chargerModele} />
      <output data-testid="etat">{JSON.stringify(valeur)}</output>
    </>
  );
};
const etat = () => JSON.parse(screen.getByTestId('etat').textContent || 'null') as FormulaireEdition | null;

describe('éditeur', () => {
  it('sans formulaire propre : le formulaire de base est montré avec la question « compléter ? » ; on part de lui, dans toutes les langues', async () => {
    const chargerModele = vi.fn().mockResolvedValue(CHANTIER);
    render(<Editeur chargerModele={chargerModele} />);
    expect(screen.getByText('Hébergement ?')).toBeInTheDocument();
    expect(screen.getByText(/Voulez-vous ajouter des questions ou compléter ce formulaire/)).toBeInTheDocument();
    // Jamais de formulaire vide proposé
    expect(screen.queryByRole('button', { name: /vide/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Oui, compléter le formulaire' }));
    await waitFor(() => expect(etat()).not.toBeNull());
    expect(chargerModele).toHaveBeenCalled();
    expect(etat()!.sections[0].champs.map(c => c.cle)).toEqual(['profil', 'hebergement']);
  });

  it('type sans formulaire : « compléter » part du formulaire de base (jamais vide)', () => {
    render(<Editeur propose={null} />);
    expect(screen.getByText('Nombre de personnes et commentaire.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Oui, compléter le formulaire' }));
    expect(etat()).toEqual(formulaireDeBase());
  });

  it('question du prix : verrouillée, sans bouton pour la retirer ; les autres se retirent', () => {
    render(<Editeur depart={versEdition(CHANTIER)} />);
    expect(screen.getByText(/Question liée au tarif/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retirer la question 1' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retirer la question 2' }));
    expect(etat()!.sections[0].champs.map(c => c.cle)).toEqual(['profil']);
  });

  it('ajouter une question : clé neuve, texte à écrire signalé ; choisir « Un seul choix » ajoute des choix', () => {
    render(<Editeur depart={formulaireDeBase()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter une question' }));
    const champs = etat()!.sections[0].champs;
    expect(champs).toHaveLength(2);
    expect(champs[1].cle).toMatch(/^q_[a-z0-9]+$/);
    expect(screen.getByText('Écrivez la question.')).toBeInTheDocument();

    const saisies = screen.getAllByRole('textbox', { name: 'Texte de la question' });
    fireEvent.change(saisies[1], { target: { value: 'Allergies ?' } });
    expect(screen.queryByText('Écrivez la question.')).toBeNull();

    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'choix' } });
    expect(etat()!.sections[0].champs[1].options).toHaveLength(2);
    expect(screen.getByText('Ajoutez au moins un choix.')).toBeInTheDocument();
  });

  it('traductions : champs arabe et anglais affichés sur demande', () => {
    render(<Editeur depart={formulaireDeBase()} />);
    expect(screen.queryByRole('textbox', { name: 'Texte de la question (Arabe)' })).toBeNull();
    fireEvent.click(screen.getByRole('switch'));
    const arabe = screen.getByRole('textbox', { name: 'Texte de la question (Arabe)' });
    expect(arabe).toHaveAttribute('dir', 'rtl');
    expect(arabe).toHaveValue('الهاتف / واتساب');
  });

  it('revenir au formulaire proposé : après confirmation seulement', () => {
    render(<Editeur depart={formulaireDeBase()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Revenir au formulaire de base' }));
    expect(etat()).not.toBeNull();
    expect(screen.getByText(/Les réponses déjà reçues restent/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Revenir au formulaire de base' })[0]);
    expect(etat()).toBeNull();
  });
});

describe('page de création', () => {
  const page = fs.readFileSync(path.join(__dirname, '../../../pages/AjouterEvenement.tsx'), 'utf8');
  it('formulaire envoyé à la création s’il existe, en modification seulement s’il a changé ; erreurs bloquantes', () => {
    expect(page).toMatch(/if \(formulaireModifie\.current \|\| \(!isEditMode && formulairePropre\)\) \{\s*fd\.append\('config_inscription', formulairePropre \? JSON\.stringify\(preparerEnvoi\(formulairePropre\)\) : 'null'\);/);
    expect(page).toMatch(/if \(formulairePropre && erreursFormulaire\(formulairePropre\)\.length\) \{/);
    expect(page).toContain('setFormulairePropre(versEdition(evt.config_inscription));');
    // Tarif : profils et présence lus dans le formulaire posé (le sien, sinon celui du type)
    expect(page).toMatch(/optionsProfilDuFormulaire\(configPose\)/);
    expect(page).toMatch(/aPresencePartielle\(configPose\)/);
  });
});
