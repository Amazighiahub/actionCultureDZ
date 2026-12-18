/**
 * Éditeur du formulaire d'inscription propre à un événement (2026-12-16, demande de la responsable :
 * « chaque événement a son propre formulaire »). Sans formulaire propre, l'événement garde celui de
 * son type (ou le formulaire de base). Les questions du prix (« Vous êtes », « Présence ») sont reprises
 * du type et ne se modifient pas ici.
 */
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, Eye, Lock, Plus, Trash2, Loader2, ListChecks } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import FormulaireInscription from '@/components/event/FormulaireInscription';
import { useTranslateData } from '@/hooks/useTranslateData';
import { listerChamps, type ConfigInscription, type Reponses, type TypeChamp, type ValeurReponse } from '@/utils/formulaireInscription';
import {
  aChoix, deplacer, erreursFormulaire, estVerrouille, formulaireDeBase, LIMITES_FORMULAIRE, nouvelleQuestion,
  preparerEnvoi, premierTexte, TYPES_QUESTION, versEdition,
  type ChampEdition, type FormulaireEdition, type Libelle,
} from '@/utils/editeurFormulaire';

interface Props {
  /** Formulaire propre ; null = formulaire proposé (celui du type, ou de base) */
  valeur: FormulaireEdition | null;
  onChange: (valeur: FormulaireEdition | null) => void;
  /** Formulaire du type, tel qu'il est posé aujourd'hui (pour le montrer) */
  formulairePropose: ConfigInscription | null | undefined;
  /** Formulaire du type dans toutes les langues, pour partir de lui */
  chargerModele: () => Promise<ConfigInscription | null>;
  erreur?: string;
}

const champClass = 'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const EditeurFormulaireInscription: React.FC<Props> = ({ valeur, onChange, formulairePropose, chargerModele, erreur }) => {
  const { t } = useTranslation();
  const { td } = useTranslateData();
  const [traductions, setTraductions] = useState(false);
  const [chargement, setChargement] = useState(false);
  const [confirmerRetour, setConfirmerRetour] = useState(false);
  const [apercu, setApercu] = useState(false);
  const [reponsesApercu, setReponsesApercu] = useState<Reponses>({});

  const questionsProposees = listerChamps(formulairePropose);
  const nbQuestions = valeur ? valeur.sections.reduce((n, s) => n + s.champs.length, 0) : 0;
  const erreurs = useMemo(() => erreursFormulaire(valeur), [valeur]);
  const erreurDe = (numero: number) => erreurs.filter(e => 'question' in e && e.question === numero);

  const NOMS_TYPES: Record<TypeChamp, string> = {
    texte: t('events.formulaire.types.texte', 'Réponse courte'),
    texte_long: t('events.formulaire.types.texte_long', 'Réponse longue'),
    choix: t('events.formulaire.types.choix', 'Un seul choix'),
    choix_multiple: t('events.formulaire.types.choix_multiple', 'Plusieurs choix'),
    nombre: t('events.formulaire.types.nombre', 'Nombre'),
    tel: t('events.formulaire.types.tel', 'Téléphone'),
    email: t('events.formulaire.types.email', 'E-mail'),
    accord: t('events.formulaire.types.accord', 'Case à cocher « J’accepte »'),
  };
  const LANGUES: { code: string; nom: string; dir?: 'rtl' }[] = [
    { code: 'fr', nom: t('events.formulaire.langues.fr', 'Français') },
    ...(traductions ? [
      { code: 'ar', nom: t('events.formulaire.langues.ar', 'Arabe'), dir: 'rtl' as const },
      { code: 'en', nom: t('events.formulaire.langues.en', 'Anglais') },
    ] : []),
  ];

  /** Toujours à partir du formulaire proposé (jamais d'un formulaire vide, demande de la responsable 2026-12-16) */
  const completer = async () => {
    if (!questionsProposees.length) { onChange(formulaireDeBase()); return; }
    setChargement(true);
    try {
      onChange(versEdition(await chargerModele()) ?? versEdition(formulairePropose) ?? formulaireDeBase());
    } catch {
      onChange(versEdition(formulairePropose) ?? formulaireDeBase());
    } finally {
      setChargement(false);
    }
  };

  // ---- Modifications (toujours une nouvelle copie) ----
  const majSections = (sections: FormulaireEdition['sections']) => valeur && onChange({ ...valeur, sections });
  const majSection = (si: number, maj: Partial<FormulaireEdition['sections'][number]>) =>
    valeur && majSections(valeur.sections.map((s, i) => (i === si ? { ...s, ...maj } : s)));
  const majChamp = (si: number, ci: number, maj: Partial<ChampEdition>) =>
    valeur && majSection(si, { champs: valeur.sections[si].champs.map((c, i) => (i === ci ? { ...c, ...maj } : c)) });
  const toutesLesCles = () => (valeur ? valeur.sections.flatMap(s => s.champs.map(c => c.cle)) : []);

  const changerType = (si: number, ci: number, type: TypeChamp) => {
    const champ = valeur!.sections[si].champs[ci];
    const maj: Partial<ChampEdition> = { type };
    if (aChoix(type) && !champ.options?.length) maj.options = nouvelleQuestion(type).options;
    if (type !== 'tel') maj.prerempli = undefined;
    majChamp(si, ci, maj);
  };

  const ajouterQuestion = (si: number) => {
    if (nbQuestions >= LIMITES_FORMULAIRE.champs) return;
    majSection(si, { champs: [...valeur!.sections[si].champs, nouvelleQuestion('texte', toutesLesCles())] });
  };

  const ajouterPartie = () => {
    if (!valeur || valeur.sections.length >= LIMITES_FORMULAIRE.sections || nbQuestions >= LIMITES_FORMULAIRE.champs) return;
    majSections([...valeur.sections, { titre: { fr: '', ar: '', en: '' }, champs: [nouvelleQuestion('texte', toutesLesCles())] }]);
  };

  const retirerQuestion = (si: number, ci: number) => {
    const champs = valeur!.sections[si].champs.filter((_, i) => i !== ci);
    // Partie vide : retirée (le serveur l'ignorerait)
    if (!champs.length) majSections(valeur!.sections.filter((_, i) => i !== si));
    else majSection(si, { champs });
  };

  const deplacerQuestion = (si: number, ci: number, sens: -1 | 1) => {
    const champs = valeur!.sections[si].champs;
    const vers = ci + sens;
    if (vers >= 0 && vers < champs.length) { majSection(si, { champs: deplacer(champs, ci, vers) }); return; }
    // En bout de partie : passe dans la partie voisine
    const autre = si + sens;
    if (autre < 0 || autre >= valeur!.sections.length) return;
    const champ = champs[ci];
    majSections(valeur!.sections
      .map((s, i) => {
        if (i === si) return { ...s, champs: champs.filter((_, j) => j !== ci) };
        if (i === autre) return { ...s, champs: sens === 1 ? [champ, ...s.champs] : [...s.champs, champ] };
        return s;
      })
      .filter(s => s.champs.length));
  };

  const saisieLibelle = (
    id: string, label: Libelle | undefined, onMaj: (l: Libelle) => void,
    { nom, max = LIMITES_FORMULAIRE.libelle, invalide = false }: { nom: string; max?: number; invalide?: boolean },
  ) => (
    <div className={traductions ? 'grid gap-2 sm:grid-cols-3' : ''}>
      {LANGUES.map(l => (
        <Input
          key={l.code}
          id={`${id}-${l.code}`}
          dir={l.dir}
          maxLength={max}
          value={label?.[l.code] ?? ''}
          aria-label={traductions ? `${nom} (${l.nom})` : nom}
          aria-invalid={(invalide && l.code === 'fr') || undefined}
          placeholder={traductions ? l.nom : nom}
          onChange={(e) => onMaj({ ...(label || {}), [l.code]: e.target.value })}
        />
      ))}
    </div>
  );

  const messageErreur = (code: string) => ({
    sansIntitule: t('events.formulaire.erreurs.sansIntitule', 'Écrivez la question.'),
    sansChoix: t('events.formulaire.erreurs.sansChoix', 'Ajoutez au moins un choix.'),
    minMax: t('events.formulaire.erreurs.minMax', 'Le minimum doit être plus petit que le maximum.'),
  } as Record<string, string>)[code];

  const nomQuestion = (champ: ChampEdition) => premierTexte(champ.label) || t('events.formulaire.sansTitre', '(question sans texte)');
  const conditionLisible = (champ: ChampEdition) => {
    if (!champ.condition || !valeur) return null;
    const source = valeur.sections.flatMap(s => s.champs).find(c => c.cle === champ.condition!.cle);
    if (!source) return null;
    const option = source.options?.find(o => o.valeur === champ.condition!.valeur);
    return t('events.formulaire.condition', 'Posée seulement si « {{question}} » = « {{choix}} »', {
      question: nomQuestion(source),
      choix: option ? td(option.label) : champ.condition.valeur,
    });
  };

  // ---------------------------------------------------------------------------
  if (!valeur) {
    return (
      <div className="space-y-3" data-testid="formulaire-propose">
        {/* Le formulaire de base est toujours là : l'organisateur le complète s'il le souhaite */}
        <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-2">
          <p className="font-medium">{t('events.formulaire.baseTitre', 'Formulaire d’inscription de base (déjà prêt) :')}</p>
          <ul className="list-disc ps-5 space-y-0.5">
            <li>{t('events.formulaire.baseIdentite', 'Nom, prénom et e-mail (toujours demandés)')}</li>
            {questionsProposees.length
              ? questionsProposees.map(c => <li key={c.cle}>{td(c.label)}</li>)
              : <li>{t('events.formulaire.proposeBase', 'Nombre de personnes et commentaire.')}</li>}
          </ul>
        </div>
        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-3" role="group" aria-labelledby="formulaire-question-completer">
          <p id="formulaire-question-completer" className="text-sm font-medium">
            {t('events.formulaire.questionCompleter', 'Voulez-vous ajouter des questions ou compléter ce formulaire pour votre événement ?')}
          </p>
          <p className="text-xs text-muted-foreground">
            {t('events.formulaire.sinonTelQuel', 'Sinon, ce formulaire de base sera utilisé tel quel.')}
          </p>
          <Button type="button" onClick={completer} disabled={chargement}>
            {chargement ? <Loader2 className="h-4 w-4 me-2 animate-spin" aria-hidden="true" /> : <ListChecks className="h-4 w-4 me-2" aria-hidden="true" />}
            {t('events.formulaire.ouiCompleter', 'Oui, compléter le formulaire')}
          </Button>
        </div>
      </div>
    );
  }

  let numero = 0;
  return (
    <div className="space-y-4" data-testid="editeur-formulaire">
      <p className="text-sm text-muted-foreground">
        {t('events.formulaire.introEdition', 'Ces questions seront posées à chaque personne qui s’inscrit. Le nom, le prénom et l’e-mail sont déjà demandés.')}
      </p>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <Switch checked={traductions} onCheckedChange={setTraductions} aria-label={t('events.formulaire.traductions', 'Écrire aussi en arabe et en anglais')} />
          {t('events.formulaire.traductions', 'Écrire aussi en arabe et en anglais')}
        </label>
        <label className="flex items-center gap-2 text-sm cursor-pointer">
          <Checkbox
            checked={!valeur.remplace_formulaire_base}
            onCheckedChange={(c) => onChange({ ...valeur, remplace_formulaire_base: c !== true })}
          />
          {t('events.formulaire.avecBase', 'Demander aussi le nombre de personnes et un commentaire')}
        </label>
      </div>

      {valeur.sections.map((section, si) => (
        <fieldset key={si} className="rounded-lg border p-3 sm:p-4 space-y-3">
          <legend className="px-1 text-sm font-semibold">
            {t('events.formulaire.partie', 'Partie {{n}}', { n: si + 1 })}
          </legend>
          {saisieLibelle(`partie-${si}`, section.titre, (titre) => majSection(si, { titre }), {
            nom: t('events.formulaire.titrePartie', 'Titre de la partie (facultatif)'), max: LIMITES_FORMULAIRE.titre,
          })}

          {section.champs.map((champ, ci) => {
            numero += 1;
            const n = numero;
            const id = `question-${champ.cle}`;
            const verrou = estVerrouille(champ);
            const sesErreurs = erreurDe(n);
            const condition = conditionLisible(champ);
            return (
              <div key={champ.cle} className="rounded-md border bg-background p-3 space-y-3" data-testid="question">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">
                    {t('events.formulaire.question', 'Question {{n}}', { n })}
                    {champ.requis && <span className="ms-2 text-xs text-destructive">{t('events.formulaire.obligatoireCourt', 'obligatoire')}</span>}
                  </span>
                  <div className="flex gap-1">
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => deplacerQuestion(si, ci, -1)}
                      disabled={si === 0 && ci === 0} aria-label={t('events.formulaire.monter', 'Monter la question {{n}}', { n })}>
                      <ArrowUp className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => deplacerQuestion(si, ci, 1)}
                      disabled={si === valeur.sections.length - 1 && ci === section.champs.length - 1}
                      aria-label={t('events.formulaire.descendre', 'Descendre la question {{n}}', { n })}>
                      <ArrowDown className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    {!verrou && (
                      <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => retirerQuestion(si, ci)}
                        aria-label={t('events.formulaire.retirer', 'Retirer la question {{n}}', { n })}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                </div>

                {verrou ? (
                  <div className="text-sm space-y-1">
                    <p className="font-medium">{td(champ.label)}</p>
                    <p className="flex items-center gap-1.5 text-muted-foreground">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      {t('events.formulaire.verrouillee', 'Question liée au tarif : ses choix et ses prix se règlent dans « Tarif ».')}
                    </p>
                  </div>
                ) : (
                  <>
                    {saisieLibelle(id, champ.label, (label) => majChamp(si, ci, { label }), {
                      nom: t('events.formulaire.intitule', 'Texte de la question'),
                      invalide: sesErreurs.some(e => e.code === 'sansIntitule'),
                    })}
                    <div className="grid gap-3 sm:grid-cols-2 sm:items-center">
                      <div className="space-y-1">
                        <Label htmlFor={`${id}-type`} className="text-xs text-muted-foreground">{t('events.formulaire.typeReponse', 'Type de réponse')}</Label>
                        <select id={`${id}-type`} className={champClass} value={champ.type}
                          onChange={(e) => changerType(si, ci, e.target.value as TypeChamp)}>
                          {TYPES_QUESTION.map(type => <option key={type} value={type}>{NOMS_TYPES[type]}</option>)}
                        </select>
                      </div>
                      <label className="flex items-center gap-2 text-sm cursor-pointer sm:pt-5">
                        <Checkbox checked={!!champ.requis} onCheckedChange={(c) => majChamp(si, ci, { requis: c === true || undefined })} />
                        {champ.type === 'accord'
                          ? t('events.formulaire.accordObligatoire', 'Obligatoire de cocher pour s’inscrire')
                          : t('events.formulaire.obligatoire', 'Réponse obligatoire')}
                      </label>
                    </div>

                    {aChoix(champ.type) && (
                      <div className="space-y-2">
                        <p className="text-xs text-muted-foreground">{t('events.formulaire.choix', 'Choix proposés')}</p>
                        {(champ.options || []).map((option, oi) => (
                          <div key={oi} className="flex items-start gap-2">
                            <div className="flex-1">
                              {saisieLibelle(`${id}-option-${oi}`, option.label, (label) => majChamp(si, ci, {
                                options: champ.options!.map((o, j) => (j === oi ? { ...o, label } : o)),
                              }), { nom: t('events.formulaire.choixN', 'Choix {{n}}', { n: oi + 1 }), max: 80 })}
                            </div>
                            <Button type="button" variant="ghost" size="icon" className="h-10 w-10 shrink-0"
                              onClick={() => majChamp(si, ci, { options: champ.options!.filter((_, j) => j !== oi) })}
                              aria-label={t('events.formulaire.retirerChoix', 'Retirer le choix {{n}}', { n: oi + 1 })}>
                              <Trash2 className="h-4 w-4" aria-hidden="true" />
                            </Button>
                          </div>
                        ))}
                        {(champ.options || []).length < LIMITES_FORMULAIRE.options && (
                          <Button type="button" variant="outline" size="sm"
                            onClick={() => majChamp(si, ci, { options: [...(champ.options || []), { valeur: '', label: { fr: '', ar: '', en: '' } }] })}>
                            <Plus className="h-4 w-4 me-1" aria-hidden="true" />
                            {t('events.formulaire.ajouterChoix', 'Ajouter un choix')}
                          </Button>
                        )}
                      </div>
                    )}

                    {champ.type === 'nombre' && (
                      <div className="grid grid-cols-2 gap-3 max-w-xs">
                        {(['min', 'max'] as const).map(borne => (
                          <div key={borne} className="space-y-1">
                            <Label htmlFor={`${id}-${borne}`} className="text-xs text-muted-foreground">
                              {borne === 'min' ? t('events.formulaire.min', 'Minimum') : t('events.formulaire.max', 'Maximum')}
                            </Label>
                            <Input id={`${id}-${borne}`} type="number" inputMode="numeric" value={champ[borne] ?? ''}
                              onChange={(e) => majChamp(si, ci, { [borne]: e.target.value === '' ? undefined : parseInt(e.target.value, 10) })} />
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {condition && (
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {condition}
                    {!verrou && (
                      <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => majChamp(si, ci, { condition: undefined })}>
                        {t('events.formulaire.toujoursPoser', 'Toujours la poser')}
                      </Button>
                    )}
                  </p>
                )}

                {sesErreurs.map(e => (
                  <p key={e.code} role="alert" className="text-sm text-destructive">{messageErreur(e.code)}</p>
                ))}
              </div>
            );
          })}

          {nbQuestions < LIMITES_FORMULAIRE.champs && (
            <Button type="button" variant="outline" size="sm" onClick={() => ajouterQuestion(si)}>
              <Plus className="h-4 w-4 me-1" aria-hidden="true" />
              {t('events.formulaire.ajouterQuestion', 'Ajouter une question')}
            </Button>
          )}
        </fieldset>
      ))}

      <div className="flex flex-wrap gap-2">
        {valeur.sections.length < LIMITES_FORMULAIRE.sections && nbQuestions < LIMITES_FORMULAIRE.champs && (
          <Button type="button" variant="outline" onClick={ajouterPartie}>
            <Plus className="h-4 w-4 me-2" aria-hidden="true" />
            {t('events.formulaire.ajouterPartie', 'Ajouter une partie')}
          </Button>
        )}
        <Button type="button" variant="secondary" onClick={() => { setReponsesApercu({}); setApercu(true); }}>
          <Eye className="h-4 w-4 me-2" aria-hidden="true" />
          {t('events.formulaire.apercu', 'Voir comme un visiteur')}
        </Button>
        {!confirmerRetour ? (
          <Button type="button" variant="ghost" className="text-muted-foreground" onClick={() => setConfirmerRetour(true)}>
            {t('events.formulaire.revenir', 'Revenir au formulaire de base')}
          </Button>
        ) : (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-destructive/40 p-2 text-sm" role="alert">
            {t('events.formulaire.revenirConfirmer', 'Vos questions seront retirées. Les réponses déjà reçues restent dans le tableau des participants.')}
            <Button type="button" size="sm" variant="destructive" onClick={() => { setConfirmerRetour(false); onChange(null); }}>
              {t('events.formulaire.revenirOui', 'Revenir au formulaire de base')}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setConfirmerRetour(false)}>
              {t('common.cancel', 'Annuler')}
            </Button>
          </div>
        )}
      </div>

      {erreur && <p role="alert" className="text-sm text-destructive">{erreur}</p>}

      <Dialog open={apercu} onOpenChange={setApercu}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('events.formulaire.apercuTitre', 'Aperçu du formulaire')}</DialogTitle>
            <DialogDescription>{t('events.formulaire.apercuDesc', 'Ce que voit une personne qui s’inscrit. Rien n’est envoyé.')}</DialogDescription>
          </DialogHeader>
          {apercu && (
            <FormulaireInscription
              config={preparerEnvoi(valeur)}
              reponses={reponsesApercu}
              erreurs={{}}
              onChange={(cle: string, v: ValeurReponse) => setReponsesApercu(prev => ({ ...prev, [cle]: v }))}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default EditeurFormulaireInscription;
