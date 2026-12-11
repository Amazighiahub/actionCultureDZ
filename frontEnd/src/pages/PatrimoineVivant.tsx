/**
 * Patrimoine vivant (/patrimoine-vivant), 2026-12-04 : pratiques, savoir-faire, fêtes, musiques, contes…
 * Fiches conformes au Système descriptif du Ministère de la Culture, classées selon son thésaurus.
 * Filtres : grand rapport du thésaurus, état, domaine UNESCO, langue (chaque variante du tamazight à part), wilaya.
 */
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Search, Sparkles } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import SEOHead from '@/components/SEOHead';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { LoadingSkeleton } from '@/components/shared';
import { CartesPV } from '@/components/patrimoineVivant/CartesPV';
import { useReferentielPV } from '@/hooks/usePatrimoineVivant';
import { useWilayas, formatWilayaName } from '@/hooks/useGeographie';
import { lib, patrimoineVivantService, type FiltresListe } from '@/services/patrimoineVivant.service';

const CHOIX = 'h-11 rounded-md border bg-background px-3 text-sm';

const PatrimoineVivant: React.FC = () => {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const { ref } = useReferentielPV();
  const { wilayas } = useWilayas();
  // Filtres et page dans l'adresse (audit V13) : gardés au retour arrière et dans un lien partagé
  const [params, setParams] = useSearchParams();
  const lire = (cle: string) => params.get(cle) || undefined;
  const filtres: FiltresListe = {
    q: lire('q'), rapport: lire('rapport'), etat: lire('etat'), domaine: lire('domaine'), langue: lire('langue'),
    wilaya: Number(params.get('wilaya')) || undefined, page: Math.max(Number(params.get('page')) || 1, 1),
  };
  const [saisie, setSaisie] = useState(filtres.q || '');
  // Retour arrière ou lien : la case de recherche suit l'adresse (avant : gardait l'ancien mot, audit V14 G3)
  useEffect(() => { setSaisie(filtres.q || ''); }, [filtres.q]);
  const avecFiltres = ['q', 'rapport', 'etat', 'domaine', 'langue', 'wilaya'].some((c) => params.has(c));
  const effacerFiltres = () => { setSaisie(''); setParams(new URLSearchParams()); };
  const changer = (cle: keyof FiltresListe, valeur: string) => setParams((p) => {
    const n = new URLSearchParams(p);
    if (valeur) n.set(cle, valeur); else n.delete(cle);
    n.delete('page');
    return n;
  });
  const allerPage = (page: number) => {
    setParams((p) => { const n = new URLSearchParams(p); if (page > 1) n.set('page', String(page)); else n.delete('page'); return n; });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['patrimoine-vivant', 'liste', filtres],
    queryFn: async () => {
      const r = await patrimoineVivantService.liste({ ...filtres, limit: 24 });
      if (!r.success || !r.data) throw new Error(r.error || 'liste');
      return r.data;
    },
  });
  const elements = data?.elements || [];
  const pages = data?.pagination.pages || 1;

  return (
    <div className="min-h-screen bg-background">
      <SEOHead
        title={t('patrimoineVivant.page.titre', 'Patrimoine vivant d’Algérie')}
        description={t('patrimoineVivant.page.description', 'Musiques, danses, fêtes, rituels, savoir-faire, contes et langues : le patrimoine culturel immatériel d’Algérie, région par région.')}
        type="website"
        // Aucune fiche publiée : page cachée à Google tant qu'elle est vide (audit V14 G2)
        noindex={!!data && data.pagination.total === 0 && !avecFiltres}
        keywords={['patrimoine immatériel', 'Algérie', 'ahellil', 'imzad', 'fantasia', 'Yennayer', 'savoir-faire']}
      />
      <Header />
      <main className="container py-8">
        <section className="mb-8 rounded-2xl bg-primary/10 p-6 md:p-10">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-primary">
            <Sparkles className="h-4 w-4" aria-hidden="true" />{t('patrimoineVivant.page.surtitre', 'Patrimoine culturel immatériel')}
          </p>
          <h1 className="mb-4 font-serif text-4xl font-bold">{t('patrimoineVivant.page.titre', 'Patrimoine vivant d’Algérie')}</h1>
          <p className="max-w-3xl text-lg text-muted-foreground">
            {t('patrimoineVivant.page.intro', 'Ce qui se transmet de génération en génération : musiques, danses, fêtes, rituels, savoir-faire, contes et langues. Chaque fiche dit où la pratique vit, qui la porte, et si elle est menacée.')}
          </p>
        </section>

        <form
          className="mb-6 flex flex-wrap gap-3"
          role="search"
          onSubmit={(e) => { e.preventDefault(); changer('q', saisie.trim()); }}
        >
          <div className="flex min-w-[240px] flex-1 gap-2">
            <Input value={saisie} onChange={(e) => setSaisie(e.target.value)} className="h-11"
              placeholder={t('patrimoineVivant.filtres.recherche', 'Chercher une pratique (ahellil, burnous…)')}
              aria-label={t('patrimoineVivant.filtres.recherche', 'Chercher une pratique (ahellil, burnous…)')} />
            <Button type="submit" className="h-11" aria-label={t('common.search', 'Rechercher')}><Search className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
          <select className={CHOIX} value={filtres.rapport || ''} onChange={(e) => changer('rapport', e.target.value)} aria-label={t('patrimoineVivant.filtres.type', 'Type de pratique')}>
            <option value="">{t('patrimoineVivant.filtres.tousTypes', 'Tous les types')}</option>
            {ref?.rapports.map((r) => <option key={r.code} value={r.code}>{lib([r], r.code, lang)}</option>)}
          </select>
          <select className={CHOIX} value={filtres.etat || ''} onChange={(e) => changer('etat', e.target.value)} aria-label={t('patrimoineVivant.filtres.etat', 'État')}>
            <option value="">{t('patrimoineVivant.filtres.tousEtats', 'Tous les états')}</option>
            {ref?.etats.map((x) => <option key={x.code} value={x.code}>{lib(ref.etats, x.code, lang)}</option>)}
          </select>
          <select className={CHOIX} value={filtres.domaine || ''} onChange={(e) => changer('domaine', e.target.value)} aria-label={t('patrimoineVivant.filtres.domaine', 'Domaine')}>
            <option value="">{t('patrimoineVivant.filtres.tousDomaines', 'Tous les domaines')}</option>
            {ref?.domaines.map((x) => <option key={x.code} value={x.code}>{lib(ref.domaines, x.code, lang)}</option>)}
          </select>
          <select className={CHOIX} value={filtres.langue || ''} onChange={(e) => changer('langue', e.target.value)} aria-label={t('patrimoineVivant.filtres.langue', 'Langue')}>
            <option value="">{t('patrimoineVivant.filtres.toutesLangues', 'Toutes les langues')}</option>
            {ref?.langues.map((x) => <option key={x.code} value={x.code}>{lib(ref.langues, x.code, lang)}</option>)}
          </select>
          <select className={CHOIX} value={filtres.wilaya ? String(filtres.wilaya) : ''} onChange={(e) => changer('wilaya', e.target.value)} aria-label={t('patrimoineVivant.filtres.wilaya', 'Wilaya')}>
            <option value="">{t('patrimoineVivant.filtres.toutesWilayas', 'Toutes les wilayas')}</option>
            {wilayas.map((w) => <option key={w.id_wilaya} value={w.id_wilaya}>{formatWilayaName(w, lang)}</option>)}
          </select>
        </form>

        {/* Nombre de fiches annoncé aux lecteurs d'écran quand les filtres changent */}
        <p className="sr-only" role="status">
          {data ? t('patrimoineVivant.page.nbResultats', '{{count}} fiches', { count: data.pagination.total }) : ''}
        </p>
        {isLoading ? <LoadingSkeleton /> : isError ? (
          <div className="rounded-lg border p-6 text-center">
            <p className="mb-3">{t('common.errorOccurred', 'Une erreur est survenue')}</p>
            <Button variant="outline" onClick={() => refetch()}>{t('common.retry', 'Réessayer')}</Button>
          </div>
        ) : elements.length === 0 ? (
          <div className="rounded-lg border p-6 text-center text-muted-foreground">
            <p>{t('patrimoineVivant.page.vide', 'Aucune fiche pour ces critères pour l’instant.')}</p>
            {avecFiltres && <Button variant="outline" className="mt-3" onClick={effacerFiltres}>{t('common.resetFilters', 'Réinitialiser les filtres')}</Button>}
          </div>
        ) : (
          <>
            <h2 className="sr-only">{t('patrimoineVivant.page.resultats', 'Résultats')}</h2>
            <CartesPV elements={elements} />
            {pages > 1 && (
              <nav className="mt-8 flex items-center justify-center gap-3" aria-label={t('common.pagination', 'Pagination')}>
                <Button variant="outline" disabled={(filtres.page || 1) <= 1} onClick={() => allerPage((filtres.page || 1) - 1)}>{t('common.previous', 'Précédent')}</Button>
                <span className="text-sm">{filtres.page || 1} / {pages}</span>
                <Button variant="outline" disabled={(filtres.page || 1) >= pages} onClick={() => allerPage((filtres.page || 1) + 1)}>{t('common.next', 'Suivant')}</Button>
              </nav>
            )}
          </>
        )}
      </main>
      <Footer />
    </div>
  );
};

export default PatrimoineVivant;
