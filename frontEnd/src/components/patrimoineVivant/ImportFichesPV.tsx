/**
 * Import d'un fichier de fiches « Patrimoine vivant » (2026-12-05, demande de la responsable : pouvoir importer
 * directement des fiches préparées). Chaque fiche est créée en brouillon par la route habituelle (le serveur
 * vérifie tous les champs) ; une fiche dont la désignation existe déjà est sautée, pour qu'un second import du
 * même fichier ne crée pas de doublon.
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { FileUp, Loader2 } from 'lucide-react';
import { IMPORT_MAX_FICHES, lireFichierImport, nomImport, patrimoineVivantService } from '@/services/patrimoineVivant.service';
import { getLocalizedText } from '@/utils/getLocalizedText';

type Ligne = { nom: string; etat: 'cree' | 'existe' | 'erreur'; id?: number; message?: string };

const normaliser = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, "'").trim().toLowerCase();

const ImportFichesPV: React.FC = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [lignes, setLignes] = useState<Ligne[]>([]);

  const importer = async (fichier: File) => {
    setErreur('');
    setLignes([]);
    if (fichier.size > 2 * 1024 * 1024) { setErreur(t('patrimoineVivant.import.tropGros', 'Fichier trop gros (2 Mo au plus).')); return; }
    const { fiches, erreur: e } = lireFichierImport(await fichier.text());
    if (e) {
      setErreur({
        json: t('patrimoineVivant.import.erreurJson', 'Ce fichier n’est pas un fichier de fiches (format JSON attendu).'),
        vide: t('patrimoineVivant.import.erreurVide', 'Aucune fiche dans ce fichier.'),
        trop: t('patrimoineVivant.import.erreurTrop', '{{n}} fiches au plus par fichier.', { n: IMPORT_MAX_FICHES }),
        nom: t('patrimoineVivant.import.erreurNom', 'Chaque fiche doit avoir une désignation (nom).'),
      }[e]);
      return;
    }
    setEnvoi(true);
    try {
      // Désignations déjà présentes : toutes les fiches, en une lecture légère (audit V13 : avant, 20 pages
      // de fiches complètes au plus). Lecture impossible : on n'importe rien plutôt que de créer des doublons
      const existants = new Set<string>();
      const r = await patrimoineVivantService.nomsAdmin();
      if (!r.success || !r.data) {
        setErreur(r.error || t('common.error', 'Erreur'));
        return;
      }
      for (const el of r.data) existants.add(normaliser(getLocalizedText(el.nom as never, 'fr')));
      const resultats: Ligne[] = [];
      for (const fiche of fiches) {
        const nom = nomImport(fiche);
        if (existants.has(normaliser(nom))) { resultats.push({ nom, etat: 'existe' }); continue; }
        const r = await patrimoineVivantService.creer(fiche);
        if (r.success && r.data) { resultats.push({ nom, etat: 'cree', id: r.data.id_element }); existants.add(normaliser(nom)); }
        else resultats.push({ nom, etat: 'erreur', message: r.error || '' });
        setLignes([...resultats]);
      }
      setLignes(resultats);
      queryClient.invalidateQueries({ queryKey: ['patrimoine-vivant'] });
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className={`inline-flex min-h-[44px] items-center gap-2 rounded-md border px-3 text-sm ${envoi ? 'opacity-60' : 'cursor-pointer'}`}>
          {envoi ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileUp className="h-4 w-4" aria-hidden="true" />}
          {t('patrimoineVivant.import.bouton', 'Importer un fichier de fiches')}
          <input
            type="file" accept="application/json,.json" className="sr-only" disabled={envoi}
            onChange={(e) => { const fi = e.target.files?.[0]; e.target.value = ''; if (fi) void importer(fi); }}
          />
        </label>
        <p className="text-sm text-muted-foreground">{t('patrimoineVivant.import.aide', 'Les fiches arrivent en brouillon : relisez-les, complétez-les, puis publiez-les une par une.')}</p>
      </div>
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
      {lignes.length > 0 && (
        <ul className="space-y-1 text-sm" aria-live="polite">
          {lignes.map((l, i) => (
            <li key={i}>
              {l.etat === 'cree' && <>✅ {l.nom} — <Link className="underline" to={`/admin/patrimoine-vivant/modifier/${l.id}`}>{t('patrimoineVivant.import.cree', 'créée en brouillon')}</Link></>}
              {l.etat === 'existe' && <>↩️ {l.nom} — {t('patrimoineVivant.import.existe', 'existe déjà, non importée')}</>}
              {l.etat === 'erreur' && <span className="text-destructive">❌ {l.nom} — {l.message || t('patrimoineVivant.import.echec', 'non importée')}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default ImportFichesPV;
