/** Référentiel du patrimoine vivant (thésaurus et listes du ministère) : chargé une fois, gardé une heure */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { patrimoineVivantService, indexThesaurus, type Referentiel } from '@/services/patrimoineVivant.service';

export function useReferentielPV() {
  const { data } = useQuery({
    queryKey: ['patrimoine-vivant', 'referentiel'],
    queryFn: async () => {
      const r = await patrimoineVivantService.referentiel();
      if (!r.success || !r.data) throw new Error(r.error || 'referentiel');
      return r.data;
    },
    staleTime: 60 * 60 * 1000,
  });
  const index = useMemo(() => indexThesaurus(data?.rapports), [data]);
  return { ref: data as Referentiel | undefined, index };
}
