import { Prisma, type PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
import { ErreurApi } from '../../lib/errors.js';
import { ErreurSituation, QUESTIONS_PLATS, VALEUR_MAX, type ModeleNgc, type Situation, type ValeurReponse } from '../../lib/ngc.js';
import { genererCode } from '../../lib/recovery-code.js';
import { validerInformations, type QuestionnaireActif, type ValeurInformation } from '../questionnaire/service.js';
import { SEUILS } from './moderation.js';

// Fiche participant de l'administration : détail d'un bilan, correction d'une réponse par l'équipe,
// nouveau code de récupération (code perdu, demande reçue par e-mail).

const dequoter = (v: number | string) => (typeof v === 'string' ? v.replace(/^'(.*)'$/, '$1') : v);

async function trouverBilan(prisma: PrismaClient, participantId: string, bilanId: string) {
  const bilan = await prisma.bilan.findFirst({
    where: { id: bilanId, participantId },
    include: { participant: { select: { pseudo: true } }, reponses: { include: { question: true } } },
  });
  if (!bilan) throw new ErreurApi(404, 'BILAN_INCONNU', 'Ce bilan n’existe pas (ou plus).');
  return bilan;
}

// Libellé de la question tel qu'affiché aux étudiants (texte réglé dans l'admin), sinon celui du modèle.
function decrire(ngc: ModeleNgc, questionnaire: QuestionnaireActif, cle: string, valeur: number | string) {
  const reglee = questionnaire.ademe.find((q) => q.dottedName === cle);
  const modele = ngc.question(cle);
  const brute = dequoter(valeur);
  const possibilites = modele?.possibilites ?? [];
  const bornes = questionnaire.bornes.get(cle) ?? { min: modele?.min ?? null, max: modele?.max ?? null };
  return {
    cle,
    question: reglee?.question ?? modele?.question ?? cle,
    categorie: cle.split(' . ')[0],
    type: modele?.type ?? (typeof valeur === 'number' ? 'nombre' : 'choix'),
    unite: modele?.unite ?? null,
    valeur: brute,
    valeurAffichee: possibilites.find((p) => p.valeur === brute)?.titre ?? String(brute),
    possibilites,
    min: bornes.min,
    max: bornes.max,
  };
}

// Repères pour l'équipe, réponse par réponse (ce ne sont que des indices) :
// - valeur à 90 % ou plus de la borne autorisée (999 m², 99 999 km, 600 h d'avion...) ;
// - bilan hors de la plage plausible : effet de chaque réponse numérique sur le total (total actuel
//   moins total sans cette réponse, qui reprend alors la moyenne ADEME), signalé au-delà de 3 t dans
//   un sens ou dans l'autre. Coûteux (un calcul par réponse) : seulement pour ces bilans-là.
export const REPERES = { procheMaximum: 0.9, effetKg: 3_000 };

const tonnes = (kg: number) => `${(Math.abs(kg) / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t`;

function reperes(ngc: ModeleNgc, situation: Situation, reponses: ReturnType<typeof decrire>[], invraisemblable: boolean) {
  const total = invraisemblable ? ngc.calculerBilan(situation).totalKg : 0;
  return reponses.map((r) => {
    const alertes: string[] = [];
    let effetKg: number | null = null;
    if (r.type === 'nombre' && typeof r.valeur === 'number' && r.max !== null && r.max > 0 && r.max < VALEUR_MAX) {
      if (r.valeur >= r.max) alertes.push('Valeur maximale autorisée');
      else if (r.valeur >= REPERES.procheMaximum * r.max) alertes.push('Proche du maximum autorisé');
    }
    if (invraisemblable && r.type === 'nombre') {
      const { [r.cle]: _retiree, ...sans } = situation;
      effetKg = Math.round(total - ngc.calculerBilan(sans).totalKg);
      if (effetKg >= REPERES.effetKg) alertes.push(`Ajoute ${tonnes(effetKg)} à l’empreinte`);
      else if (effetKg <= -REPERES.effetKg) alertes.push(`Retire ${tonnes(effetKg)} à l’empreinte`);
    }
    return { ...r, alertes, effetKg };
  });
}

export async function detailBilan(prisma: PrismaClient, ngc: ModeleNgc, questionnaire: QuestionnaireActif, participantId: string, bilanId: string) {
  const b = await trouverBilan(prisma, participantId, bilanId);
  const situation = b.situation as Situation;
  const invraisemblable = b.totalKg < SEUILS.bilanMinKg || b.totalKg > SEUILS.bilanMaxKg;
  const decrites = Object.entries(situation).map(([cle, valeur]) => decrire(ngc, questionnaire, cle, valeur));
  return {
    id: b.id,
    type: b.type,
    createdAt: b.createdAt.toISOString(),
    totalKg: b.totalKg,
    invraisemblable,
    parCategorie: b.parCategorie as Record<string, number>,
    reponses: reperes(ngc, situation, decrites, invraisemblable),
    informations: b.reponses.map((r) => ({
      id: r.questionId,
      question: r.question.texte,
      type: r.question.format === 'CHOIX' ? ('choix' as const) : ('nombre' as const),
      unite: r.question.unite,
      valeur: r.valeurChoix ?? r.valeurNombre!,
      possibilites: r.question.choix.map((c) => ({ valeur: c, titre: c })),
      min: r.question.min,
      max: r.question.max,
      active: r.question.actif,
    })),
  };
}

export type CorrectionBilan = {
  // null = supprimer la réponse (le calcul reprend alors la valeur par défaut du modèle ADEME).
  situation?: Record<string, ValeurReponse | null>;
  informations?: Record<string, ValeurInformation | null>;
  motif?: string;
};

// Seules les réponses déjà données peuvent être corrigées ou supprimées : l'équipe ne répond pas à la
// place de l'étudiant. Le total est toujours recalculé par le moteur, avec les bornes du questionnaire.
export async function corrigerBilan(
  prisma: PrismaClient,
  ngc: ModeleNgc,
  questionnaire: QuestionnaireActif,
  auteur: string,
  participantId: string,
  bilanId: string,
  correction: CorrectionBilan,
) {
  const b = await trouverBilan(prisma, participantId, bilanId);
  const avant = b.situation as Situation;
  const changementsSituation = Object.entries(correction.situation ?? {});
  const changementsInfos = Object.entries(correction.informations ?? {});
  if (!changementsSituation.length && !changementsInfos.length) throw new ErreurApi(400, 'AUCUN_CHANGEMENT', 'Aucun changement demandé.');

  const erreurs: { champ: string; message: string }[] = [];
  const infosExistantes = new Map(b.reponses.map((r) => [r.questionId, r]));
  for (const [cle] of changementsSituation) if (!(cle in avant)) erreurs.push({ champ: cle, message: 'Pas de réponse à cette question dans ce bilan.' });
  for (const [id] of changementsInfos) if (!infosExistantes.has(id)) erreurs.push({ champ: id, message: 'Pas de réponse à cette question dans ce bilan.' });
  if (erreurs.length) throw new ErreurApi(400, 'SITUATION_INVALIDE', 'Certaines réponses ne sont pas valides.', erreurs);

  // On ne revalide que les réponses modifiées (une ancienne réponse peut dater d'avant les bornes
  // actuelles), plus tous les plats si l'un d'eux change : validerSituation vérifie alors le
  // plafond de repas par semaine sur l'ensemble.
  const apres: Situation = { ...avant };
  for (const [cle, v] of changementsSituation) if (v === null) delete apres[cle];
  const modifiees: Record<string, ValeurReponse> = {};
  for (const [cle, v] of changementsSituation) if (v !== null) modifiees[cle] = v;
  const platTouche = changementsSituation.some(([cle]) => QUESTIONS_PLATS.includes(cle));
  if (platTouche) for (const q of QUESTIONS_PLATS) if (q in apres && !(q in modifiees)) modifiees[q] = apres[q];
  try {
    Object.assign(apres, ngc.validerSituation(modifiees, questionnaire.bornes));
  } catch (e) {
    if (e instanceof ErreurSituation) throw new ErreurApi(400, 'SITUATION_INVALIDE', 'Certaines réponses ne sont pas valides.', e.erreurs);
    throw e;
  }

  const infosModifiees = Object.fromEntries(changementsInfos.filter(([, v]) => v !== null)) as Record<string, ValeurInformation>;
  const infos = validerInformations(questionnaire, infosModifiees);
  if (infos.erreurs.length) throw new ErreurApi(400, 'SITUATION_INVALIDE', 'Certaines réponses ne sont pas valides.', infos.erreurs);

  const resultat = ngc.calculerBilan(apres);
  const supprimeesInfos = changementsInfos.filter(([, v]) => v === null).map(([id]) => id);
  await prisma.$transaction([
    prisma.bilan.update({ where: { id: b.id }, data: { situation: apres, totalKg: resultat.totalKg, parCategorie: resultat.parCategorie } }),
    prisma.reponseQuestion.deleteMany({ where: { bilanId: b.id, questionId: { in: supprimeesInfos } } }),
    ...infos.reponses.map((r) =>
      prisma.reponseQuestion.update({
        where: { bilanId_questionId: { bilanId: b.id, questionId: r.questionId } },
        data: { valeurNombre: r.valeurNombre, valeurChoix: r.valeurChoix },
      }),
    ),
    prisma.actionAdmin.create({
      data: {
        auteur,
        action: 'CORRIGER_BILAN',
        cible: b.participant.pseudo,
        details: {
          bilanDu: b.createdAt.toISOString(),
          changements: [
            ...changementsSituation.map(([cle, v]) => ({
              question: ngc.question(cle)?.question ?? cle,
              avant: dequoter(avant[cle]),
              apres: v === null ? null : dequoter(apres[cle]),
            })),
            ...changementsInfos.map(([id, v]) => {
              const r = infosExistantes.get(id)!;
              return { question: r.question.texte, avant: r.valeurChoix ?? r.valeurNombre, apres: v };
            }),
          ],
          totalAvantKg: b.totalKg,
          totalApresKg: resultat.totalKg,
          ...(correction.motif ? { motif: correction.motif } : {}),
        } as Prisma.InputJsonValue,
      },
    }),
  ]);
  return detailBilan(prisma, ngc, questionnaire, participantId, bilanId);
}

// Code perdu : nouveau code affiché une seule fois à l'équipe, qui le transmet à l'étudiant. L'ancien
// code ne marche plus et toutes les sessions ouvertes du compte sont fermées.
export async function regenererCode(prisma: PrismaClient, auteur: string, participantId: string) {
  const p = await prisma.participant.findUnique({ where: { id: participantId }, select: { id: true, pseudo: true } });
  if (!p) throw new ErreurApi(404, 'PARTICIPANT_INCONNU', 'Ce participant n’existe pas (ou plus).');
  for (let tentative = 0; tentative < 5; tentative++) {
    const { code, selecteur, verificateur } = genererCode();
    const hash = await argon2.hash(verificateur);
    try {
      await prisma.$transaction([
        prisma.participant.update({ where: { id: p.id }, data: { codeSelecteur: selecteur, codeVerifHash: hash } }),
        prisma.session.deleteMany({ where: { participantId: p.id } }),
        prisma.actionAdmin.create({ data: { auteur, action: 'REGENERER_CODE', cible: p.pseudo } }),
      ]);
      return { codeRecuperation: code };
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')) throw e;
    }
  }
  throw new ErreurApi(503, 'CODE_INDISPONIBLE', 'Impossible de générer un code, réessaie.');
}
