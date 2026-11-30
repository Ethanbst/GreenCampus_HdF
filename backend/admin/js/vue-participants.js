import { api, confirmer, date, dialogue, el, kg, nombre, notifier, remplir, tableau } from './outils.js';

// ---------- Participants et modération ----------

const filtres = { recherche: '', filtre: 'tous', tri: 'recents', page: 1 };

function badges(p) {
  return [
    p.bloque ? el('span', { class: 'statut NON_TENU' }, 'bloqué') : null,
    p.exclu ? el('span', { class: 'statut EN_COURS' }, 'exclu des stats') : null,
    p.alertes.length ? el('span', { class: 'statut alerte', title: p.alertes.map((a) => a.message).join('\n') }, `${p.alertes.length} alerte(s)`) : null,
  ];
}

export async function afficherParticipants(zone) {
  const params = new URLSearchParams({ filtre: filtres.filtre, tri: filtres.tri, page: String(filtres.page), parPage: '50' });
  if (filtres.recherche) params.set('recherche', filtres.recherche);
  const r = await (await api('GET', `/participants?${params}`)).json();
  const pages = Math.max(1, Math.ceil(r.total / r.parPage));

  const choix = (nom, options) =>
    el('select', { onchange: (ev) => { filtres[nom] = ev.target.value; filtres.page = 1; afficherParticipants(zone); } },
      options.map(([v, t]) => el('option', { value: v, selected: filtres[nom] === v }, t)));

  remplir(
    zone,
    el('h2', {}, 'Participants'),
    el('p', { class: 'aide' }, 'Les alertes signalent un comportement inhabituel (défi validé juste après avoir été choisi, bilans en rafale, réponses invraisemblables, gain de CO2 anormal). Ce ne sont que des indices : à vérifier dans la fiche avant d’agir.'),
    el(
      'form',
      {
        class: 'carte filtres',
        onsubmit: (ev) => { ev.preventDefault(); filtres.recherche = new FormData(ev.target).get('recherche').trim(); filtres.page = 1; afficherParticipants(zone); },
      },
      el('input', { name: 'recherche', placeholder: 'Rechercher un pseudo', value: filtres.recherche }),
      choix('filtre', [['tous', 'Tous'], ['suspects', 'Avec alertes'], ['exclus', 'Exclus des stats'], ['bloques', 'Bloqués']]),
      choix('tri', [['recents', 'Plus récents'], ['alertes', 'Plus d’alertes'], ['co2', 'Plus de CO2 évité'], ['bilans', 'Plus de bilans']]),
      el('button', {}, 'Rechercher'),
    ),
    el('p', { class: 'aide' }, `${r.total} participant(s)`),
    tableau(
      el('thead', {}, el('tr', {}, ['Pseudo', 'Filière', 'Inscrit le', 'Bilans', 'Dernier bilan', 'Défis validés', 'CO2 évité', 'État', ''].map((t, i) => el('th', { class: [3, 4, 5, 6].includes(i) ? 'nombre' : null }, t)))),
      el('tbody', {}, r.participants.map((p) =>
        el(
          'tr',
          {},
          el('td', {}, p.pseudo),
          el('td', {}, `${p.filiere} (${p.annee})`),
          el('td', {}, date(p.createdAt)),
          el('td', { class: 'nombre' }, p.nbBilans),
          el('td', { class: 'nombre' }, p.dernierBilanKg === null ? '—' : `${(p.dernierBilanKg / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t`),
          el('td', { class: 'nombre' }, `${p.defisValides} / ${p.nbEngagements}`),
          el('td', { class: 'nombre' }, kg(p.co2EviteKg)),
          el('td', {}, badges(p)),
          el('td', {}, el('button', { class: 'secondaire', onclick: () => afficherFiche(p.id, zone) }, 'Fiche')),
        ),
      )),
    ),
    el(
      'div',
      { class: 'actions' },
      el('button', { class: 'secondaire', disabled: filtres.page <= 1, onclick: () => { filtres.page--; afficherParticipants(zone); } }, 'Page précédente'),
      el('span', { class: 'aide' }, `Page ${filtres.page} / ${pages}`),
      el('button', { class: 'secondaire', disabled: filtres.page >= pages, onclick: () => { filtres.page++; afficherParticipants(zone); } }, 'Page suivante'),
    ),
  );
}

// ---------- Fiche d'un participant ----------

// Code de récupération généré pour ce participant, affiché une seule fois puis effacé.
let codeGenere = null;
// Bilan dont le détail des réponses est ouvert dans la fiche.
let bilanOuvert = null;

const tonnes = (v) => `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t/an`;
const NOMS_CATEGORIES_NGC = { transport: 'Transport', alimentation: 'Alimentation', logement: 'Logement', divers: 'Divers', 'services sociétaux': 'Services' };
const avecUnite = (q, valeur) => `${nombre(valeur)}${q.unite ? ` ${q.unite}` : ''}`;

function bandeauCode(p, rafraichir) {
  if (!codeGenere || codeGenere.id !== p.id) return null;
  const { code } = codeGenere;
  return el(
    'div',
    { class: 'alerte info' },
    el('strong', {}, `Nouveau code de ${p.pseudo} : `),
    el('code', { class: 'code' }, code),
    '. Transmets-le à l’étudiant en réponse à son e-mail : il ne sera plus affiché.',
    el(
      'div',
      { class: 'actions' },
      el('button', {
        type: 'button',
        onclick: async () => {
          // L'API presse-papiers n'existe qu'en HTTPS (ou sur localhost) : sinon on le dit.
          try {
            await navigator.clipboard.writeText(code);
            notifier('Code copié.', 'info');
          } catch {
            notifier('Copie impossible ici : sélectionne le code et copie-le à la main.');
          }
        },
      }, 'Copier'),
      el('button', { type: 'button', class: 'secondaire', onclick: () => { codeGenere = null; rafraichir(); } }, 'C’est noté'),
    ),
  );
}

async function nouveauCode(p, rafraichir) {
  const ok = await confirmer(
    `Nouveau code pour ${p.pseudo} ?`,
    `Avant de continuer, vérifie que la demande reçue par e-mail correspond à ce compte : filière « ${p.filiere} », année ${p.annee}, inscription le ${date(p.createdAt)}. `
      + 'L’ancien code ne marchera plus et l’étudiant sera déconnecté de tous ses appareils.',
    'Générer un nouveau code',
  );
  if (!ok) return;
  try {
    const { codeRecuperation } = await (await api('POST', `/participants/${p.id}/code`)).json();
    codeGenere = { id: p.id, code: codeRecuperation };
    rafraichir();
  } catch (e) {
    notifier(e.message);
  }
}

// Champ du dialogue de correction : nombre borné, ou liste des choix possibles.
function champCorrection(q) {
  if (q.type !== 'nombre') {
    return { nom: 'valeur', libelle: 'Nouvelle réponse', options: q.possibilites.map((o) => [o.valeur, o.titre]), valeur: q.valeur, requis: true };
  }
  const bornes = q.max !== null ? `, entre ${nombre(q.min ?? 0)} et ${nombre(q.max)}` : '';
  return {
    nom: 'valeur',
    libelle: `Nouvelle réponse${q.unite ? ` (${q.unite})` : ''}${bornes}`,
    type: 'number',
    step: 'any',
    min: q.min ?? 0,
    max: q.max ?? undefined,
    valeur: q.valeur,
    requis: true,
  };
}

// information : question « information » (hors calcul, désignée par son id) ; sinon question ADEME (clé).
const corps = (q, information, valeur, motif) => ({
  [information ? 'informations' : 'situation']: { [information ? q.id : q.cle]: valeur },
  motif: motif.trim() || undefined,
});

async function corriger(p, bilan, q, information, rafraichir) {
  const actuelle = q.type === 'nombre' ? avecUnite(q, q.valeur) : (q.valeurAffichee ?? q.valeur);
  const r = await dialogue({
    titre: 'Corriger la réponse',
    texte: `« ${q.question} » : réponse actuelle ${actuelle}. L’empreinte est recalculée et la correction notée dans le journal.`,
    champs: [champCorrection(q), { nom: 'motif', libelle: 'Motif (facultatif, enregistré dans le journal)', maxlength: 200 }],
    valider: 'Corriger',
  });
  if (!r) return;
  const valeur = q.type === 'nombre' ? Number(r.valeur) : r.valeur;
  await envoyerCorrection(p, bilan, corps(q, information, valeur, r.motif), rafraichir);
}

async function supprimerReponse(p, bilan, q, information, rafraichir) {
  const r = await dialogue({
    titre: 'Supprimer la réponse ?',
    texte: information
      ? `« ${q.question} » : la réponse ne comptera plus dans les statistiques.`
      : `« ${q.question} » : sans réponse, le calcul reprend la valeur moyenne du modèle ADEME.`,
    champs: [{ nom: 'motif', libelle: 'Motif (facultatif, enregistré dans le journal)', maxlength: 200 }],
    valider: 'Supprimer la réponse',
    danger: true,
  });
  if (!r) return;
  await envoyerCorrection(p, bilan, corps(q, information, null, r.motif), rafraichir);
}

async function envoyerCorrection(p, bilan, donnees, rafraichir) {
  try {
    const d = await (await api('PATCH', `/participants/${p.id}/bilans/${bilan.id}`, donnees)).json();
    notifier(`Réponse corrigée. Empreinte : ${tonnes(bilan.totalKg)} → ${tonnes(d.totalKg)}.`, 'info');
    rafraichir();
  } catch (e) {
    notifier(e.message);
  }
}

async function detailBilan(p, rafraichir) {
  const b = p.bilans.find((x) => x.id === bilanOuvert);
  if (!b) return null;
  const d = await (await api('GET', `/participants/${p.id}/bilans/${b.id}`)).json();
  const boutons = (q, information) => el('td', {},
    el('div', { class: 'actions-ligne' },
      el('button', { class: 'secondaire', onclick: () => corriger(p, d, q, information, rafraichir) }, 'Corriger'),
      el('button', { class: 'danger', onclick: () => supprimerReponse(p, d, q, information, rafraichir) }, 'Supprimer'),
    ));
  // Réponses à vérifier en premier (tri stable : l'ordre du questionnaire est gardé à l'intérieur).
  const reponses = [...d.reponses].sort((a, c) => (c.alertes.length > 0) - (a.alertes.length > 0));
  const aVerifier = reponses.filter((q) => q.alertes.length).length;
  return el(
    'div',
    { class: 'carte', id: 'detail-bilan' },
    el('h3', {}, `Réponses du bilan du ${date(d.createdAt)} (${tonnes(d.totalKg)})`),
    el('p', { class: 'aide' }, 'Seules les réponses données par l’étudiant sont listées : les autres questions prennent la valeur moyenne du modèle ADEME. Une correction recalcule l’empreinte (les défis déjà choisis gardent leur gain) et est notée dans le journal.'),
    aVerifier
      ? el('div', { class: 'alerte attention' },
        el('strong', {}, `${aVerifier} réponse(s) à vérifier`),
        ' (surlignées, en tête de liste) : valeur au maximum autorisé ou proche',
        d.invraisemblable ? ', ou réponse qui change l’empreinte de plus de 3 t à elle seule.' : '.',
        ' Ce ne sont que des indices.')
      : d.invraisemblable
        ? el('div', { class: 'alerte attention' }, 'Bilan hors de la plage plausible, mais aucune réponse ne ressort à elle seule : c’est sans doute un cumul de réponses élevées.')
        : null,
    d.reponses.length
      ? tableau(
        el('thead', {}, el('tr', {}, ['Catégorie', 'Question', 'Réponse', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, reponses.map((q) => el('tr', { class: q.alertes.length ? 'a-verifier' : null },
          el('td', {}, NOMS_CATEGORIES_NGC[q.categorie] ?? q.categorie),
          el('td', {}, q.question),
          el('td', {},
            q.type === 'nombre' ? avecUnite(q, q.valeur) : q.valeurAffichee,
            q.alertes.length ? el('div', { class: 'reperes' }, q.alertes.map((a) => el('span', { class: 'statut alerte' }, a))) : null),
          boutons(q, false),
        ))),
      )
      : el('p', { class: 'aide' }, 'Aucune réponse au questionnaire ADEME.'),
    d.informations.length
      ? [
        el('h3', {}, 'Questions information (hors calcul)'),
        tableau(
          el('thead', {}, el('tr', {}, ['Question', 'Réponse', ''].map((t) => el('th', {}, t)))),
          el('tbody', {}, d.informations.map((q) => el('tr', {},
            el('td', {}, q.question, ' ', q.active ? null : el('span', { class: 'statut EN_COURS' }, 'désactivée')),
            el('td', {}, q.type === 'nombre' ? avecUnite(q, q.valeur) : q.valeur),
            // Une question désactivée n'est plus proposée : sa réponse se supprime mais ne se corrige plus.
            q.active
              ? boutons(q, true)
              : el('td', {}, el('button', { class: 'danger', onclick: () => supprimerReponse(p, d, q, true, rafraichir) }, 'Supprimer')),
          ))),
        ),
      ]
      : null,
  );
}

async function afficherFiche(id, zone) {
  const p = await (await api('GET', `/participants/${id}`)).json();
  const rafraichir = () => afficherFiche(id, zone);
  if (bilanOuvert && !p.bilans.some((b) => b.id === bilanOuvert)) bilanOuvert = null;
  const agir = async (action) => {
    try {
      await action();
      await rafraichir();
    } catch (e) {
      notifier(e.message);
    }
  };
  // confirmation : [titre, texte, bouton] ; absente pour les actions qui annulent une sanction.
  const basculer = (champ, valeur, confirmation) => async () => {
    if (confirmation && !(await confirmer(...confirmation))) return;
    agir(() => api('PATCH', `/participants/${id}`, { [champ]: valeur }));
  };
  const retourListe = () => {
    codeGenere = null;
    bilanOuvert = null;
    afficherParticipants(zone);
  };

  remplir(
    zone,
    el('div', { class: 'actions' }, el('button', { class: 'secondaire', onclick: retourListe }, 'Retour à la liste')),
    el(
      'div',
      { class: 'carte' },
      el('h2', {}, p.pseudo, ' ', badges(p)),
      el('p', { class: 'aide' }, `${p.filiere}, ${p.annee}. Inscrit le ${date(p.createdAt)}, dernière activité le ${date(p.lastSeenAt)}. ${p.nbSuivis} questionnaire(s) de suivi rempli(s).`),
      bandeauCode(p, rafraichir),
      p.alertes.length
        ? el('div', { class: 'alerte attention' }, el('strong', {}, 'Alertes'), el('ul', {}, p.alertes.map((a) => el('li', {}, a.message))))
        : el('div', { class: 'alerte info' }, 'Aucune alerte pour ce participant.'),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: 'secondaire', onclick: () => nouveauCode(p, rafraichir) }, 'Nouveau code de récupération'),
        p.exclu
          ? el('button', { class: 'secondaire', onclick: basculer('exclu', false) }, 'Réintégrer dans les statistiques')
          : el('button', { class: 'secondaire', onclick: basculer('exclu', true, ['Exclure des statistiques ?', 'Ce compte ne compte plus dans le tableau de bord ni le classement. Ses données sont conservées et la décision est réversible.', 'Exclure']) }, 'Exclure des statistiques'),
        p.bloque
          ? el('button', { class: 'secondaire', onclick: basculer('bloque', false) }, 'Débloquer')
          : el('button', { class: 'danger', onclick: basculer('bloque', true, ['Bloquer ce compte ?', 'Il ne pourra plus se connecter ni rien faire. Réversible avec « Débloquer ».', 'Bloquer']) }, 'Bloquer'),
        el('button', {
          class: 'danger',
          onclick: async () => {
            // Une seule fenêtre : Annuler arrête tout (avant, annuler la saisie du motif supprimait quand même).
            const r = await dialogue({
              titre: `Supprimer ${p.pseudo} ?`,
              texte: 'Le compte et toutes ses données (bilans, défis, suivis) sont effacés définitivement.',
              champs: [{ nom: 'motif', libelle: 'Motif (facultatif, enregistré dans le journal)', maxlength: 200 }],
              valider: 'Supprimer définitivement',
              danger: true,
            });
            if (!r) return;
            try {
              await api('DELETE', `/participants/${id}`, { motif: r.motif.trim() || undefined });
              retourListe();
            } catch (e) {
              notifier(e.message);
            }
          },
        }, 'Supprimer le compte'),
      ),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, `Bilans (${p.bilans.length})`),
      tableau(
        el('thead', {}, el('tr', {}, ['Date', 'Type', 'Réponses', 'Empreinte', '', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, p.bilans.map((b) => el('tr', {},
          el('td', {}, date(b.createdAt)), el('td', {}, b.type), el('td', {}, b.nbReponses),
          el('td', {}, tonnes(b.totalKg)),
          el('td', {}, b.invraisemblable ? el('span', { class: 'statut alerte' }, 'invraisemblable') : null),
          el('td', {}, el('button', {
            class: 'secondaire',
            'aria-expanded': String(bilanOuvert === b.id),
            'aria-controls': 'detail-bilan',
            onclick: () => { bilanOuvert = bilanOuvert === b.id ? null : b.id; rafraichir(); },
          }, bilanOuvert === b.id ? 'Masquer les réponses' : 'Voir les réponses')),
        ))),
      ),
    ),
    await detailBilan(p, rafraichir),
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, `Défis (${p.engagements.length})`),
      tableau(
        el('thead', {}, el('tr', {}, ['Défi', 'Semaine', 'Choisi le', 'Répondu le', 'Statut', 'CO2', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, p.engagements.map((e) => el('tr', {},
          el('td', {}, e.defi), el('td', {}, new Date(e.semaine).toLocaleDateString('fr-FR')), el('td', {}, date(e.createdAt)),
          el('td', {}, date(e.reponduAt), e.validationRapide ? el('span', { class: 'statut alerte' }, 'rapide') : null),
          el('td', {}, el('span', { class: `statut ${e.statut}` }, e.statut.replace('_', ' ').toLowerCase())),
          el('td', {}, kg(e.co2EviteKgSemaine)),
          el('td', {}, el('button', {
            class: 'danger',
            onclick: async () => {
              const r = await dialogue({
                titre: `Annuler le défi « ${e.defi} » ?`,
                texte: 'Il sera retiré des résultats (CO2 évité, classement).',
                champs: [{ nom: 'motif', libelle: 'Motif (facultatif, enregistré dans le journal)', maxlength: 200 }],
                valider: 'Annuler le défi',
                annuler: 'Garder le défi',
                danger: true,
              });
              if (!r) return;
              agir(() => api('DELETE', `/engagements/${e.id}`, { motif: r.motif.trim() || undefined }));
            },
          }, 'Annuler')),
        ))),
      ),
    ),
  );
}

