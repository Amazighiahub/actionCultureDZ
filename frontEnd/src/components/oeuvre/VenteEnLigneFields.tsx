/**
 * « Vente » d'une œuvre : prix pour l'étranger (€, fixé par le vendeur), liens d'achat vers d'autres
 * sites (Amazon, site de l'éditeur…) et commande sur Tala DZ ou non. Même bloc pour les livres, les
 * œuvres d'art et l'artisanat. Le serveur revérifie tout (adresses https, 5 liens au plus).
 */
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export interface LienAchat { libelle: string; url: string }

export interface ValeurVente {
  prix_eur?: number;
  liens_achat?: LienAchat[];
  /** Commande sur Tala DZ proposée (vrai par défaut) */
  vente_sur_site?: boolean;
}

interface Props {
  valeur: ValeurVente;
  onChange: (v: ValeurVente) => void;
  /** Œuvre qui se commande sur Tala DZ (livre, œuvre d'art, artisanat) : prix en € et case proposés */
  commandable: boolean;
  erreur?: string;
}

const LIENS_MAX = 5;

/** Valeur lue depuis l'œuvre enregistrée (liens en JSON ou en tableau) */
export function lireVente(oeuvre: Record<string, unknown>): ValeurVente {
  let liens = oeuvre.liens_achat as unknown;
  if (typeof liens === 'string') { try { liens = JSON.parse(liens); } catch { liens = []; } }
  const prix = oeuvre.prix_eur === null || oeuvre.prix_eur === undefined || oeuvre.prix_eur === '' ? undefined : Number(oeuvre.prix_eur);
  return {
    prix_eur: Number.isFinite(prix) ? prix : undefined,
    liens_achat: Array.isArray(liens) ? (liens as LienAchat[]).map((l) => ({ libelle: l.libelle || '', url: l.url || '' })) : [],
    vente_sur_site: oeuvre.vente_sur_site !== false,
  };
}

/** Champs envoyés au serveur (null efface le prix en € ; lignes de liens vides retirées) */
export function venteAEnvoyer(v: ValeurVente) {
  return {
    prix_eur: v.prix_eur ?? null,
    liens_achat: (v.liens_achat || []).filter((l) => l.url.trim()).map((l) => ({ libelle: l.libelle.trim(), url: l.url.trim() })),
    vente_sur_site: v.vente_sur_site !== false,
  };
}

const VenteEnLigneFields: React.FC<Props> = ({ valeur, onChange, commandable, erreur }) => {
  const { t } = useTranslation();
  const liens = valeur.liens_achat || [];
  const majLien = (i: number, champ: Partial<LienAchat>) =>
    onChange({ ...valeur, liens_achat: liens.map((l, j) => (j === i ? { ...l, ...champ } : l)) });

  return (
    <fieldset className="space-y-3 rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">{t('vente.titre', 'Vente')}</legend>

      {commandable && (
        <div className="space-y-1.5 max-w-xs">
          <Label htmlFor="vente-prix-eur">{t('vente.prixEur', 'Prix pour l’étranger (€, facultatif)')}</Label>
          <Input
            id="vente-prix-eur" type="number" min="0" max="100000" step="0.01" inputMode="decimal"
            value={valeur.prix_eur ?? ''}
            onChange={(e) => {
              const v = e.target.value;
              if (v === '') { onChange({ ...valeur, prix_eur: undefined }); return; }
              const n = Number(v);
              if (Number.isFinite(n) && n >= 0 && n <= 100000) onChange({ ...valeur, prix_eur: n });
            }}
          />
          <p className="text-xs text-muted-foreground">{t('vente.prixEurAide', 'Payé en euros pour un envoi à l’étranger, si vous avez indiqué des frais d’envoi en € et un moyen de paiement depuis l’étranger.')}</p>
        </div>
      )}

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('vente.liens', 'Où l’acheter ailleurs (facultatif)')}</p>
        <p className="text-xs text-muted-foreground">{t('vente.liensAide', 'Amazon, site de l’éditeur, librairie en ligne… Un bouton « Acheter sur … » mène les visiteurs vers ce site.')}</p>
        {liens.map((l, i) => (
          <div key={i} className="flex flex-wrap items-center gap-2">
            <Input
              className="w-40" maxLength={60}
              aria-label={t('vente.lienNom', 'Nom du site (lien {{n}})', { n: i + 1 })}
              placeholder={t('vente.lienNomExemple', 'Amazon')}
              value={l.libelle} onChange={(e) => majLien(i, { libelle: e.target.value })}
            />
            <Input
              className="flex-1 min-w-[12rem]" type="url" dir="ltr" maxLength={500}
              aria-label={t('vente.lienAdresse', 'Adresse du lien {{n}}', { n: i + 1 })}
              placeholder="https://…"
              value={l.url} onChange={(e) => majLien(i, { url: e.target.value })}
            />
            <Button type="button" variant="ghost" size="icon" onClick={() => onChange({ ...valeur, liens_achat: liens.filter((_, j) => j !== i) })}
              aria-label={t('vente.retirerLien', 'Retirer le lien {{n}}', { n: i + 1 })}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ))}
        {liens.length < LIENS_MAX && (
          <Button type="button" variant="outline" size="sm" onClick={() => onChange({ ...valeur, liens_achat: [...liens, { libelle: '', url: '' }] })}>
            <Plus className="h-4 w-4 me-1" aria-hidden="true" />{t('vente.ajouterLien', 'Ajouter un lien d’achat')}
          </Button>
        )}
      </div>

      {commandable && (
        <div className="flex items-start gap-2">
          <Checkbox
            id="vente-sur-site" className="mt-0.5"
            checked={valeur.vente_sur_site !== false}
            onCheckedChange={(c) => onChange({ ...valeur, vente_sur_site: c === true })}
          />
          <Label htmlFor="vente-sur-site" className="font-normal">
            {t('vente.surSite', 'Proposer aussi la commande sur Tala DZ (paiement direct à vous)')}
          </Label>
        </div>
      )}
      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}
    </fieldset>
  );
};

export default VenteEnLigneFields;
