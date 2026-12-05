/**
 * Administration du patrimoine vivant (/admin/patrimoine-vivant), 2026-12-04 : toutes les fiches, leur statut,
 * leur restriction, et les champs du ministère encore vides (N1, N2).
 */
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Plus } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SEOHead from '@/components/SEOHead';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { LoadingSkeleton } from '@/components/shared';
import { getLocalizedText } from '@/utils/getLocalizedText';
import { useReferentielPV } from '@/hooks/usePatrimoineVivant';
import { lib, patrimoineVivantService } from '@/services/patrimoineVivant.service';
import ImportFichesPV from '@/components/patrimoineVivant/ImportFichesPV';

const PatrimoineVivantAdmin: React.FC = () => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { ref } = useReferentielPV();
  const [statut, setStatut] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({
    queryKey: ['patrimoine-vivant', 'admin', statut, page],
    queryFn: async () => {
      const r = await patrimoineVivantService.listeAdmin({ statut: statut || undefined, page, limit: 48 });
      if (!r.success || !r.data) throw new Error(r.error || 'liste');
      return r.data;
    },
  });
  const pages = data?.pagination.pages || 1;

  return (
    <div className="min-h-screen bg-background">
      <SEOHead title={t('patrimoineVivant.admin.titre', 'Patrimoine vivant')} noindex />
      <Header />
      <main className="container space-y-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-serif text-3xl font-bold">{t('patrimoineVivant.admin.titre', 'Patrimoine vivant : fiches')}</h1>
            <p className="text-sm text-muted-foreground">{t('patrimoineVivant.admin.intro', 'Fiches conformes au Système descriptif du ministère. Une fiche n’est publique que publiée et sans restriction.')}</p>
          </div>
          <div className="flex gap-2">
            <Button asChild variant="outline"><Link to="/patrimoine-vivant">{t('patrimoineVivant.admin.voirSite', 'Voir sur le site')}</Link></Button>
            <Button asChild><Link to="/admin/patrimoine-vivant/ajouter"><Plus className="me-1 h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.admin.nouvelle', 'Nouvelle fiche')}</Link></Button>
          </div>
        </div>
        <ImportFichesPV />
        <select className="h-11 rounded-md border bg-background px-3 text-sm" value={statut} onChange={(e) => { setStatut(e.target.value); setPage(1); }} aria-label={t('patrimoineVivant.form.statut', 'Statut :')}>
          <option value="">{t('patrimoineVivant.admin.tousStatuts', 'Tous les statuts')}</option>
          {(ref?.statuts || []).map((s) => <option key={s} value={s}>{t(`patrimoineVivant.statuts.${s}`, s)}</option>)}
        </select>
        {isLoading ? <LoadingSkeleton /> : !data?.elements.length ? (
          <p className="rounded-lg border p-6 text-center text-muted-foreground">{t('patrimoineVivant.admin.vide', 'Aucune fiche pour l’instant.')}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-start">
                <tr>
                  <th className="p-3 text-start">{t('patrimoineVivant.admin.colNom', 'Désignation')}</th>
                  <th className="p-3 text-start">{t('patrimoineVivant.admin.colStatut', 'Statut')}</th>
                  <th className="p-3 text-start">{t('patrimoineVivant.admin.colEtat', 'État')}</th>
                  <th className="p-3 text-start">{t('patrimoineVivant.admin.colManque', 'Champs vides (N1 / N2)')}</th>
                  <th className="p-3"><span className="sr-only">{t('common.actions', 'Actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {data.elements.map((e) => { const nom = getLocalizedText(e.nom as never, lang); return (
                  <tr key={e.id_element} className="border-t">
                    <td className="p-3 font-medium">{nom}</td>
                    <td className="p-3">
                      <Badge variant={e.statut === 'publie' ? 'default' : 'secondary'}>{t(`patrimoineVivant.statuts.${e.statut}`, e.statut || '')}</Badge>
                      {e.restriction !== 'aucune' && <span className="ms-2 text-xs text-amber-700 dark:text-amber-300">{lib(ref?.restrictions, e.restriction, lang)}</span>}
                    </td>
                    <td className="p-3">{lib(ref?.etats, e.etat, lang)}</td>
                    <td className="p-3 font-mono text-xs">{e.completude ? `${e.completude.n1.length} / ${e.completude.n2.length}` : ''}</td>
                    <td className="space-x-3 p-3 text-end rtl:space-x-reverse">
                      <Link className="underline" to={`/admin/patrimoine-vivant/modifier/${e.id_element}`}>{t('common.edit', 'Modifier')}<span className="sr-only"> : {nom}</span></Link>
                      <Link className="underline" to={`/admin/patrimoine-vivant/${e.id_element}/fiche`}>{t('patrimoineVivant.fiche.ministere', 'Fiche du ministère')}<span className="sr-only"> : {nom}</span></Link>
                    </td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="flex items-center justify-center gap-3" aria-label={t('common.pagination', 'Pagination')}>
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>{t('common.previous', 'Précédent')}</Button>
            <span className="text-sm">{page} / {pages}</span>
            <Button variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>{t('common.next', 'Suivant')}</Button>
          </nav>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default PatrimoineVivantAdmin;
