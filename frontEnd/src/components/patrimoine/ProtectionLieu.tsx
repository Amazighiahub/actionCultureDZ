/**
 * Statut de protection d'un lieu (2026-12-04, demande de la responsable) : protection nationale (loi 98-04),
 * patrimoine mondial de l'UNESCO, parc culturel. Listes : backend/constants/patrimoineTypes.js.
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe2, ShieldCheck, Mountain } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export const PROTECTIONS_NATIONALES = ['aucune', 'proposition', 'inventaire_supplementaire', 'classe', 'secteur_sauvegarde'] as const;
export const STATUTS_UNESCO_LIEU = ['non', 'liste_indicative', 'patrimoine_mondial', 'patrimoine_mondial_peril'] as const;
export const PARCS_CULTURELS = ['tassili', 'ahaggar', 'atlas_saharien', 'touat_gourara_tidikelt', 'tindouf'] as const;

export interface ProtectionDuLieu {
  protection?: string | null;
  protection_date?: string | null;
  protection_reference?: string | null;
  unesco?: string | null;
  unesco_annee?: number | null;
  parc_culturel?: string | null;
}

/** Libellés traduits des trois listes (formulaire et fiche) */
export function useLibellesProtection() {
  const { t } = useTranslation();
  return {
    protection: (c: string) => ({
      aucune: t('patrimoine.protection.aucune', 'Aucune protection'),
      proposition: t('patrimoine.protection.proposition', 'Proposé au classement'),
      inventaire_supplementaire: t('patrimoine.protection.inventaire_supplementaire', 'Inscrit à l’inventaire supplémentaire'),
      classe: t('patrimoine.protection.classe', 'Classé patrimoine national'),
      secteur_sauvegarde: t('patrimoine.protection.secteur_sauvegarde', 'Secteur sauvegardé'),
    } as Record<string, string>)[c] || c,
    unesco: (c: string) => ({
      non: t('patrimoine.protection.unescoNon', 'Non inscrit à l’UNESCO'),
      liste_indicative: t('patrimoine.protection.unescoIndicative', 'Liste indicative de l’UNESCO'),
      patrimoine_mondial: t('patrimoine.protection.unescoMondial', 'Patrimoine mondial de l’UNESCO'),
      patrimoine_mondial_peril: t('patrimoine.protection.unescoPeril', 'Patrimoine mondial en péril'),
    } as Record<string, string>)[c] || c,
    parc: (c: string) => ({
      tassili: t('patrimoine.protection.parcs.tassili', 'Parc culturel du Tassili'),
      ahaggar: t('patrimoine.protection.parcs.ahaggar', 'Parc culturel de l’Ahaggar'),
      atlas_saharien: t('patrimoine.protection.parcs.atlas_saharien', 'Parc culturel de l’Atlas saharien'),
      touat_gourara_tidikelt: t('patrimoine.protection.parcs.touat_gourara_tidikelt', 'Parc culturel du Touat-Gourara-Tidikelt'),
      tindouf: t('patrimoine.protection.parcs.tindouf', 'Parc culturel de Tindouf'),
    } as Record<string, string>)[c] || c,
  };
}

/** Pastilles de la fiche d'un lieu ; rien si le lieu n'a aucun statut */
export const BadgesProtection: React.FC<{ lieu: ProtectionDuLieu }> = ({ lieu }) => {
  const lib = useLibellesProtection();
  const annee = lieu.protection_date ? lieu.protection_date.slice(0, 4) : '';
  const badges: { cle: string; icone: React.ReactNode; texte: string; detail?: string }[] = [];
  if (lieu.unesco && lieu.unesco !== 'non') {
    badges.push({ cle: 'unesco', icone: <Globe2 className="h-3 w-3 me-1" aria-hidden="true" />, texte: `${lib.unesco(lieu.unesco)}${lieu.unesco_annee ? ` (${lieu.unesco_annee})` : ''}` });
  }
  if (lieu.protection && lieu.protection !== 'aucune') {
    badges.push({
      cle: 'protection', icone: <ShieldCheck className="h-3 w-3 me-1" aria-hidden="true" />,
      texte: `${lib.protection(lieu.protection)}${annee ? ` (${annee})` : ''}`, detail: lieu.protection_reference || undefined,
    });
  }
  if (lieu.parc_culturel) {
    badges.push({ cle: 'parc', icone: <Mountain className="h-3 w-3 me-1" aria-hidden="true" />, texte: lib.parc(lieu.parc_culturel) });
  }
  if (!badges.length) return null;
  return (
    <>
      {badges.map((b) => (
        <Badge key={b.cle} className="max-w-full flex-wrap bg-emerald-700/90 text-white hover:bg-emerald-700/90">
          {b.icone}{b.texte}
          {/* Référence du texte de protection visible (avant : seulement au survol, jamais au toucher ; audit V13) */}
          {b.detail && <span className="ms-1 font-normal opacity-90">— {b.detail}</span>}
        </Badge>
      ))}
    </>
  );
};
