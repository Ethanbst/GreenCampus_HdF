// Interface d'administration de l'équipe GreenCampus : statistiques détaillées, défis, exports CSV.

const CLE_JETON = 'greencampus-admin-jeton';
const NOMS_CATEGORIES = { TRANSPORT: 'Transport', ALIMENTATION: 'Alimentation', LOGEMENT: 'Logement', DIVERS: 'Divers', NUMERIQUE: 'Numérique' };
const EXPORTS = [
  { jeu: 'quotidien', titre: 'Activité par jour', aide: 'Inscriptions, bilans, engagements, défis validés et CO2 évité, jour par jour (graphiques de la vidéo).' },
  { jeu: 'bilans', titre: 'Bilans', aide: 'Un bilan par ligne : filière, année, type, total et détail par poste.' },
  { jeu: 'engagements', titre: 'Défis', aide: 'Un engagement par ligne : défi, semaine, statut, CO2 évité.' },
  { jeu: 'suivis', titre: 'Questionnaires de suivi', aide: 'Réponses J+7 et J+14, une colonne par question.' },
  { jeu: 'participants', titre: 'Participants', aide: 'Filière, année, date d’inscription et nombre de bilans, défis et suivis.' },
  { jeu: 'quiz', titre: 'Quiz IA', aide: 'Une réponse par ligne : partie (anonyme), question, choix, bonne ou mauvaise réponse.' },
];

let jeton = lire();

function lire() {
  try {
    return sessionStorage.getItem(CLE_JETON);
  } catch {
    return null;
  }
}
function memoriser(valeur) {
  jeton = valeur;
  try {
    if (valeur) sessionStorage.setItem(CLE_JETON, valeur);
    else sessionStorage.removeItem(CLE_JETON);
  } catch {}
}

function el(tag, attributs = {}, ...enfants) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attributs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const enfant of enfants.flat(Infinity)) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    e.append(enfant instanceof Node ? enfant : String(enfant));
  }
  return e;
}
const remplir = (zone, ...enfants) => zone.replaceChildren(...enfants.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
const kg = (v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })} kg`;
const contenu = document.getElementById('contenu');

async function api(methode, url, corps) {
  const reponse = await fetch(`/api/admin${url}`, {
    method: methode,
    headers: {
      ...(corps !== undefined && { 'content-type': 'application/json' }),
      ...(jeton && { authorization: `Bearer ${jeton}` }),
    },
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  if (reponse.status === 401 && jeton) {
    memoriser(null);
    afficherConnexion('Session expirée, reconnecte-toi.');
    throw new Error('Session expirée');
  }
  if (!reponse.ok) {
    const json = await reponse.json().catch(() => null);
    throw new Error(json?.message ?? `Erreur ${reponse.status}`);
  }
  return reponse;
}

function afficherSession() {
  remplir(
    document.getElementById('session'),
    jeton ? el('button', { onclick: () => { memoriser(null); afficherConnexion(); } }, 'Se déconnecter') : null,
  );
}

function afficherConnexion(message) {
  afficherSession();
  const erreur = el('div');
  const form = el(
    'form',
    {
      class: 'carte',
      onsubmit: async (ev) => {
        ev.preventDefault();
        try {
          const r = await api('POST', '/session', { motDePasse: new FormData(ev.target).get('motDePasse') });
          memoriser((await r.json()).token);
          await afficherTableau();
        } catch (e) {
          remplir(erreur, el('div', { class: 'alerte erreur' }, e.message));
        }
      },
    },
    el('h2', {}, 'Connexion de l’équipe'),
    message ? el('div', { class: 'alerte attention' }, message) : null,
    erreur,
    el('label', {}, 'Mot de passe'),
    el('input', { type: 'password', name: 'motDePasse', autocomplete: 'current-password', required: true }),
    el('div', { class: 'actions' }, el('button', {}, 'Se connecter')),
  );
  remplir(contenu, form);
}

function barre(libelle, valeur, max, texte) {
  return el(
    'div',
    { class: 'barre' },
    el('span', {}, libelle),
    el('div', { class: 'jauge' }, el('div', { style: `width:${max ? (100 * valeur) / max : 0}%` })),
    el('span', { class: 'valeur' }, texte ?? valeur),
  );
}

async function telecharger(jeu, bouton) {
  bouton.disabled = true;
  try {
    const reponse = await api('GET', `/export/${jeu}`);
    const nom = /filename="([^"]+)"/.exec(reponse.headers.get('content-disposition') ?? '')?.[1] ?? `${jeu}.csv`;
    const lien = el('a', { href: URL.createObjectURL(await reponse.blob()), download: nom });
    lien.click();
    URL.revokeObjectURL(lien.href);
  } catch (e) {
    alert(e.message);
  } finally {
    bouton.disabled = false;
  }
}

async function afficherTableau() {
  afficherSession();
  const s = await (await api('GET', '/stats')).json();
  const maxBilans = Math.max(1, ...s.quotidien.map((j) => j.bilans));

  remplir(
    contenu,
    el('h2', {}, 'Vue d’ensemble'),
    el(
      'div',
      { class: 'chiffres' },
      [
        [s.participants, 'participants'],
        [s.bilans, 'bilans'],
        [s.engagements, 'engagements'],
        [s.defisValides, 'défis validés'],
        [kg(s.co2EviteKg), 'CO2 évité'],
      ].map(([v, t]) => el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, v), el('small', {}, t))),
    ),

    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Exports CSV'),
      el('p', { class: 'aide' }, 'Fichiers lisibles directement dans Excel ou LibreOffice. Les participants n’y figurent que par un identifiant aléatoire : ne pas les publier tels quels.'),
      EXPORTS.map((x) => {
        const bouton = el('button', { class: 'secondaire' }, `Télécharger « ${x.titre} »`);
        bouton.addEventListener('click', () => telecharger(x.jeu, bouton));
        return el('div', { class: 'defi' }, el('div', {}, x.titre, el('small', {}, x.aide)), bouton);
      }),
    ),

    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Bilans par jour'),
      s.quotidien.length
        ? s.quotidien.map((j) => barre(new Date(j.date).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' }), j.bilans, maxBilans))
        : el('p', { class: 'aide' }, 'Aucune activité pour le moment.'),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ['Date', 'Inscriptions', 'Bilans', 'Engagements', 'Défis validés', 'CO2 évité'].map((t, i) => el('th', { class: i ? 'nombre' : null }, t)))),
        el('tbody', {}, s.quotidien.map((j) =>
          el('tr', {}, el('td', {}, new Date(j.date).toLocaleDateString('fr-FR')), [j.inscriptions, j.bilans, j.engagements, j.defisValides, kg(j.co2EviteKg)].map((v) => el('td', { class: 'nombre' }, v))),
        )),
      ),
    ),

    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Défis'),
      el('p', { class: 'aide' }, 'Décocher un défi le retire du catalogue proposé aux étudiants (les engagements existants sont conservés).'),
      el(
        'table',
        {},
        el('thead', {}, el('tr', {}, ['Actif', 'Défi', 'Catégorie', 'Choisi', 'Validé', 'Non tenu', 'CO2 évité'].map((t, i) => el('th', { class: i > 2 ? 'nombre' : null }, t)))),
        el('tbody', {}, s.defis.map((d) =>
          el(
            'tr',
            {},
            el('td', {}, el('input', {
              type: 'checkbox',
              checked: d.actif,
              'aria-label': `Activer ${d.titre}`,
              onchange: async (ev) => {
                try {
                  await api('PATCH', `/defis/${d.id}`, { actif: ev.target.checked });
                } catch (e) {
                  ev.target.checked = !ev.target.checked;
                  alert(e.message);
                }
              },
            })),
            el('td', {}, d.titre),
            el('td', {}, NOMS_CATEGORIES[d.categorie] ?? d.categorie),
            [d.engagements, d.valides, d.nonTenus, kg(d.co2EviteKg)].map((v) => el('td', { class: 'nombre' }, v)),
          ),
        )),
      ),
    ),

    el(
      'div',
      { class: 'carte' },
      el('h3', {}, `Quiz IA (${s.quiz.parties} partie${s.quiz.parties > 1 ? 's' : ''})`),
      s.quiz.questions.map((q) => {
        const max = Math.max(1, ...q.repartition.map((r) => r.nombre));
        return el('div', { class: 'question' }, el('label', {}, `${q.question} — ${q.tauxReussite} % de bonnes réponses`),
          q.repartition.map((r) => barre(`${r.texte}${r.correct ? ' (bonne réponse)' : ''}`, r.nombre, max)));
      }),
    ),

    s.suivis.map((etape) =>
      el(
        'div',
        { class: 'carte' },
        el('h3', {}, `Questionnaire ${etape.etape} (${etape.nbReponses} réponse${etape.nbReponses > 1 ? 's' : ''})`),
        etape.questions.map((q) => {
          const max = Math.max(1, ...q.repartition.map((r) => r.nombre));
          return el('div', { class: 'question' }, el('label', {}, q.question), q.repartition.map((r) => barre(r.libelle, r.nombre, max)));
        }),
      ),
    ),
  );
}

if (jeton) {
  afficherTableau().catch(() => afficherConnexion());
} else {
  afficherConnexion();
}
