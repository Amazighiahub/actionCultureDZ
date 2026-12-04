/**
 * Fiche imprimable au format du ministère (/admin/patrimoine-vivant/:id/fiche?niveau=1|2), 2026-12-04 :
 * mêmes codes et même ordre que la fiche type de recensement (N1) ou d'inventaire (N2) du Système descriptif.
 * Contient les champs privés : réservée à l'administration, à imprimer ou à transmettre à la direction de la culture.
 */
import React from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingSkeleton } from '@/components/shared';
import { nomChamp, patrimoineVivantService } from '@/services/patrimoineVivant.service';

/** Rubriques du ministère : premier code de chaque rubrique */
const RUBRIQUES: Record<string, string> = {
  NCICA: '1. NUMÉROS D’INVENTAIRE', DESI: '2. DÉSIGNATION ET CLASSIFICATION', WIL: '3. LOCALISATION ET DIFFUSION TERRITORIALE',
  BDDN: '4. MESURES JURIDIQUES', DESC: '5. IDENTIFICATION', GROUP: '6. PERSONNES ET ORGANISATIONS ASSOCIÉES',
  ETAT: '7. VIABILITÉ ET SAUVEGARDE', JIMP: '8. SIGNIFICATION ET IMPORTANCE CULTURELLE', BIBLIO: '9. DOCUMENTATION ET COLLECTE DES DONNÉES',
  PHOT: '10. PHOTOGRAPHIES ET DOCUMENTS AUDIOVISUELS', OBS: '11. GESTION DE LA FICHE D’INVENTAIRE',
};

const FicheMinistere: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const niveau = params.get('niveau') === '1' ? 1 : 2;
  const idNum = parseInt(id || '', 10);
  const { t } = useTranslation();
  const { data, isLoading, isError } = useQuery({
    queryKey: ['patrimoine-vivant', 'ministere', idNum, niveau],
    queryFn: async () => {
      const r = await patrimoineVivantService.ministere(idNum, niveau);
      if (!r.success || !r.data) throw new Error(r.error || 'fiche');
      return r.data;
    },
  });

  return (
    <main className="mx-auto max-w-4xl bg-white p-6 text-black print:p-0" dir="ltr" lang="fr">
      <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
        <Link to={`/admin/patrimoine-vivant/modifier/${idNum}`} className="me-auto text-sm underline">{t('patrimoineVivant.admin.retourFiche', '← Revenir à la saisie')}</Link>
        <Button variant={niveau === 1 ? 'default' : 'outline'} onClick={() => setParams({ niveau: '1' })}>N1</Button>
        <Button variant={niveau === 2 ? 'default' : 'outline'} onClick={() => setParams({ niveau: '2' })}>N2</Button>
        <Button onClick={() => window.print()}><Printer className="me-1 h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.fiche.imprimer', 'Imprimer')}</Button>
      </div>
      {isLoading ? <LoadingSkeleton /> : isError || !data ? <p>{t('common.errorOccurred', 'Une erreur est survenue')}</p> : (
        <>
          <h1 className="mb-1 text-center text-xl font-bold">
            {niveau === 1 ? 'Fiche de recensement du PCI – N1' : 'Fiche d’inventaire du PCI – N2'}
          </h1>
          <p className="mb-4 text-center text-xs">Système descriptif du Patrimoine Culturel Immatériel — Ministère de la Culture (version du 30 mai 2019)</p>
          {(niveau === 1 ? data.completude.n1 : data.completude.n2).length > 0 && (
            <p className="mb-4 border border-amber-500 p-2 text-sm print:hidden">
              {t('patrimoineVivant.form.manque', 'Champs du ministère encore vides :')} {(niveau === 1 ? data.completude.n1 : data.completude.n2).join(', ')}
            </p>
          )}
          <table className="w-full border-collapse text-sm">
            <tbody>
              {data.champs.map((c) => (
                <React.Fragment key={c.code}>
                  {RUBRIQUES[c.code] && <tr><th colSpan={3} className="border border-black bg-gray-200 p-2 text-start">{RUBRIQUES[c.code]}</th></tr>}
                  <tr className="break-inside-avoid">
                    <td className="w-20 border border-black p-2 align-top font-mono text-xs font-bold">{c.code}</td>
                    <td className="w-56 border border-black p-2 align-top italic">{nomChamp(c.code, 'fr')}</td>
                    <td className="whitespace-pre-line border border-black p-2 align-top">{c.valeur}</td>
                  </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
};

export default FicheMinistere;
