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
  { jeu: 'stand', titre: 'Compteurs du jour J', aide: 'Un jour d’événement par ligne : personnes venues, vêtements récupérés et donnés.' },
  { jeu: 'securite', titre: 'Journal de sécurité', aide: 'Événements de sécurité des 30 derniers jours (contient des adresses IP : ne pas diffuser).' },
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
    // Via le CSSOM : autorisé par la CSP, contrairement à un attribut style en ligne.
    else if (k === 'style') e.style.cssText = v;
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
          const donnees = new FormData(ev.target);
          const r = await api('POST', '/session', { motDePasse: donnees.get('motDePasse'), nom: donnees.get('nom') });
          memoriser((await r.json()).token);
          await afficherApp('ensemble');
        } catch (e) {
          remplir(erreur, el('div', { class: 'alerte erreur' }, e.message));
        }
      },
    },
    el('h2', {}, 'Connexion de l’équipe'),
    message ? el('div', { class: 'alerte attention' }, message) : null,
    erreur,
    el('label', {}, 'Ton prénom (apparaît dans le journal des actions)'),
    el('input', { name: 'nom', autocomplete: 'given-name', required: true, minlength: 2, maxlength: 40 }),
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

async function afficherTableau(zone) {
  const [s, securite] = await Promise.all([
    api('GET', '/stats').then((r) => r.json()),
    api('GET', '/securite?parPage=1').then((r) => r.json()),
  ]);
  const maxBilans = Math.max(1, ...s.quotidien.map((j) => j.bilans));

  remplir(
    zone,
    el('h2', {}, 'Vue d’ensemble'),
    bandeauAlertes(securite.alertes),
    s.participantsExclus
      ? el('p', { class: 'aide' }, `${s.participantsExclus} compte(s) exclu(s) des statistiques ne sont pas comptés ci-dessous.`)
      : null,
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

// ---------- Jour J : compteurs du stand ----------

const COMPTEURS = [
  ['personnesVenues', 'Personnes venues'],
  ['vetementsRecuperes', 'Vêtements récupérés'],
  ['vetementsDonnes', 'Vêtements donnés'],
];
let standDate = new Date().toISOString().slice(0, 10);

async function afficherStand(zone) {
  const c = await (await api('GET', `/compteurs/${standDate}`)).json();

  const agir = async (promesse) => {
    try {
      await promesse();
      await afficherStand(zone);
    } catch (e) {
      alert(e.message);
    }
  };

  remplir(
    zone,
    el('h2', {}, 'Jour J — compteurs du stand'),
    el(
      'div',
      { class: 'carte' },
      el('label', {}, 'Journée'),
      el('input', {
        type: 'date',
        value: standDate,
        max: new Date().toISOString().slice(0, 10),
        onchange: (ev) => { standDate = ev.target.value; afficherStand(zone); },
      }),
    ),
    el(
      'div',
      { class: 'chiffres' },
      COMPTEURS.map(([champ, titre]) =>
        el(
          'div',
          { class: 'carte' },
          el('h3', {}, titre),
          el('div', { class: 'gros-chiffre' }, c[champ]),
          el(
            'div',
            { class: 'actions' },
            el('button', {
              class: 'secondaire',
              disabled: c[champ] <= 0,
              onclick: () => agir(() => api('POST', `/compteurs/${standDate}/incrementer`, { champ, delta: -1 })),
            }, '−1'),
            el('button', { onclick: () => agir(() => api('POST', `/compteurs/${standDate}/incrementer`, { champ, delta: 1 })) }, '+1'),
            el('button', {
              class: 'secondaire',
              onclick: () => {
                const saisie = prompt(`Nouveau total pour « ${titre} » :`, String(c[champ]));
                if (saisie === null) return;
                const valeur = Number(saisie);
                if (!Number.isInteger(valeur) || valeur < 0) return alert('Nombre entier positif attendu.');
                agir(() => api('PATCH', `/compteurs/${standDate}`, { champ, valeur }));
              },
            }, 'Modifier le total'),
          ),
        ),
      ),
    ),
  );
}

// ---------- Évènements (page d'accueil publique) ----------

let evenementEnEdition = null;

function versDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function afficherEvenements(zone) {
  const liste = await (await api('GET', '/evenements')).json();
  const edition = evenementEnEdition ? liste.find((e) => e.id === evenementEnEdition) : null;

  const form = el(
    'form',
    {
      class: 'carte',
      onsubmit: async (ev) => {
        ev.preventDefault();
        const donnees = new FormData(ev.target);
        const debut = donnees.get('dateDebut');
        const fin = donnees.get('dateFin');
        const corps = {
          titre: donnees.get('titre').trim(),
          description: donnees.get('description').trim() || undefined,
          lieu: donnees.get('lieu').trim() || undefined,
          dateDebut: debut ? new Date(debut).toISOString() : undefined,
          dateFin: fin ? new Date(fin).toISOString() : null,
        };
        try {
          if (edition) await api('PATCH', `/evenements/${edition.id}`, corps);
          else await api('POST', '/evenements', corps);
          evenementEnEdition = null;
          await afficherEvenements(zone);
        } catch (e) {
          alert(e.message);
        }
      },
    },
    el('h3', {}, edition ? `Modifier « ${edition.titre} »` : 'Nouvel évènement'),
    el('label', {}, 'Titre'),
    el('input', { name: 'titre', required: true, maxlength: 200, value: edition?.titre ?? '' }),
    el('label', {}, 'Description (facultative)'),
    el('textarea', { name: 'description', maxlength: 2000 }, edition?.description ?? ''),
    el('label', {}, 'Lieu (facultatif)'),
    el('input', { name: 'lieu', maxlength: 200, value: edition?.lieu ?? '' }),
    el('label', {}, 'Début'),
    el('input', { type: 'datetime-local', name: 'dateDebut', required: true, value: versDatetimeLocal(edition?.dateDebut) }),
    el('label', {}, 'Fin (facultative)'),
    el('input', { type: 'datetime-local', name: 'dateFin', value: versDatetimeLocal(edition?.dateFin) }),
    el(
      'div',
      { class: 'actions' },
      el('button', {}, edition ? 'Enregistrer' : 'Créer'),
      edition
        ? el('button', { type: 'button', class: 'secondaire', onclick: () => { evenementEnEdition = null; afficherEvenements(zone); } }, 'Annuler')
        : null,
    ),
  );

  remplir(
    zone,
    el('h2', {}, 'Évènements'),
    el('p', { class: 'aide' }, 'Un évènement n’apparaît sur la page d’accueil publique qu’une fois publié ; un brouillon reste invisible du public.'),
    form,
    el(
      'div',
      { class: 'carte' },
      liste.length
        ? el(
            'table',
            {},
            el('thead', {}, el('tr', {}, ['Titre', 'Début', 'Fin', 'Lieu', 'Statut', ''].map((t) => el('th', {}, t)))),
            el(
              'tbody',
              {},
              liste.map((e) =>
                el(
                  'tr',
                  {},
                  el('td', {}, e.titre),
                  el('td', {}, date(e.dateDebut)),
                  el('td', {}, date(e.dateFin)),
                  el('td', {}, e.lieu ?? '—'),
                  el('td', {}, el('span', { class: e.statut === 'PUBLIE' ? 'statut' : 'statut EN_COURS' }, e.statut === 'PUBLIE' ? 'publié' : 'brouillon')),
                  el(
                    'td',
                    { class: 'actions' },
                    el(
                      'button',
                      {
                        class: 'secondaire',
                        onclick: async () => {
                          try {
                            await api('PATCH', `/evenements/${e.id}`, { statut: e.statut === 'PUBLIE' ? 'BROUILLON' : 'PUBLIE' });
                            await afficherEvenements(zone);
                          } catch (err) {
                            alert(err.message);
                          }
                        },
                      },
                      e.statut === 'PUBLIE' ? 'Dépublier' : 'Publier',
                    ),
                    el('button', { class: 'secondaire', onclick: () => { evenementEnEdition = e.id; afficherEvenements(zone); } }, 'Modifier'),
                    el(
                      'button',
                      {
                        class: 'danger',
                        onclick: async () => {
                          if (!confirm(`Supprimer définitivement « ${e.titre} » ?`)) return;
                          try {
                            await api('DELETE', `/evenements/${e.id}`);
                            await afficherEvenements(zone);
                          } catch (err) {
                            alert(err.message);
                          }
                        },
                      },
                      'Supprimer',
                    ),
                  ),
                ),
              ),
            ),
          )
        : el('p', { class: 'aide' }, 'Aucun évènement pour le moment.'),
    ),
  );
}

// ---------- Sécurité (OWASP A09) ----------

const LIBELLES_EVENEMENTS = {
  ADMIN_CONNEXION: 'Connexion admin',
  ADMIN_ECHEC_CONNEXION: 'Échec de connexion admin',
  ADMIN_VERROUILLE: 'Connexion admin verrouillée',
  ADMIN_ACCES_REFUSE: 'Accès admin refusé',
  CODE_INVALIDE: 'Code de récupération invalide',
  TROP_DE_REQUETES: 'Limite de débit atteinte',
  COMPTE_BLOQUE_TENTATIVE: 'Tentative d’un compte bloqué',
};
const filtreSecurite = { type: '', page: 1 };

function bandeauAlertes(alertes) {
  return alertes.length
    ? el('div', { class: 'alerte erreur' }, el('strong', {}, 'Alertes de sécurité (dernière heure)'), el('ul', {}, alertes.map((a) => el('li', {}, a.message))))
    : null;
}

async function afficherSecurite(zone) {
  const params = new URLSearchParams({ page: String(filtreSecurite.page), parPage: '50' });
  if (filtreSecurite.type) params.set('type', filtreSecurite.type);
  const s = await (await api('GET', `/securite?${params}`)).json();
  const pages = Math.max(1, Math.ceil(s.total / s.parPage));
  const exporter = el('button', { class: 'secondaire' }, 'Exporter le journal (CSV)');
  exporter.addEventListener('click', () => telecharger('securite', exporter));

  remplir(
    zone,
    el('h2', {}, 'Sécurité'),
    el('p', { class: 'aide' }, 'Événements de sécurité enregistrés par l’API. Ils contiennent des adresses IP et sont supprimés automatiquement après 30 jours.'),
    bandeauAlertes(s.alertes) ?? el('div', { class: 'alerte info' }, 'Aucune alerte active sur la dernière heure.'),
    el('div', { class: 'carte' },
      el('h3', {}, 'Dernières 24 heures'),
      el('table', {},
        el('thead', {}, el('tr', {}, el('th', {}, 'Événement'), el('th', {}, 'Niveau'), el('th', { class: 'nombre' }, 'Nombre'))),
        el('tbody', {}, s.dernieres24h.map((t) => el('tr', {},
          el('td', {}, LIBELLES_EVENEMENTS[t.type] ?? t.type),
          el('td', {}, el('span', { class: `statut niveau-${t.niveau}` }, t.niveau)),
          el('td', { class: 'nombre' }, t.nombre),
        ))),
      ),
    ),
    el('div', { class: 'carte' },
      el('div', { class: 'actions' },
        el('select', { onchange: (ev) => { filtreSecurite.type = ev.target.value; filtreSecurite.page = 1; afficherSecurite(zone); } },
          el('option', { value: '' }, 'Tous les événements'),
          Object.entries(LIBELLES_EVENEMENTS).map(([v, t]) => el('option', { value: v, selected: filtreSecurite.type === v }, t))),
        exporter,
      ),
      el('p', { class: 'aide' }, `${s.total} événement(s)`),
      el('table', {},
        el('thead', {}, el('tr', {}, ['Date', 'Événement', 'Niveau', 'IP', 'Détails'].map((t) => el('th', {}, t)))),
        el('tbody', {}, s.evenements.map((e) => el('tr', {},
          el('td', {}, date(e.createdAt)),
          el('td', {}, LIBELLES_EVENEMENTS[e.type] ?? e.type),
          el('td', {}, el('span', { class: `statut niveau-${e.niveau}` }, e.niveau)),
          el('td', {}, e.ip ?? '—'),
          el('td', {}, e.details ? Object.entries(e.details).map(([k, v]) => `${k} : ${v}`).join(' · ') : ''),
        ))),
      ),
      el('div', { class: 'actions' },
        el('button', { class: 'secondaire', disabled: filtreSecurite.page <= 1, onclick: () => { filtreSecurite.page--; afficherSecurite(zone); } }, 'Page précédente'),
        el('span', { class: 'aide' }, `Page ${filtreSecurite.page} / ${pages}`),
        el('button', { class: 'secondaire', disabled: filtreSecurite.page >= pages, onclick: () => { filtreSecurite.page++; afficherSecurite(zone); } }, 'Page suivante'),
      ),
    ),
  );
}

// ---------- Navigation ----------

const VUES = [
  ['ensemble', 'Vue d’ensemble'],
  ['evenements', 'Évènements'],
  ['stand', 'Jour J'],
  ['participants', 'Participants'],
  ['journal', 'Journal'],
  ['securite', 'Sécurité'],
];
let vueCourante = 'ensemble';
const date = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

async function afficherApp(vue = vueCourante) {
  vueCourante = vue;
  afficherSession();
  const zone = el('div');
  remplir(
    contenu,
    el('nav', { id: 'onglets' }, VUES.map(([id, titre]) => el('button', { class: id === vue ? 'actif' : null, onclick: () => afficherApp(id) }, titre))),
    zone,
  );
  try {
    await { ensemble: afficherTableau, evenements: afficherEvenements, stand: afficherStand, participants: afficherParticipants, journal: afficherJournal, securite: afficherSecurite }[vue](zone);
  } catch (e) {
    if (jeton) remplir(zone, el('div', { class: 'alerte erreur' }, e.message));
  }
}

// ---------- Participants et modération ----------

const filtres = { recherche: '', filtre: 'tous', tri: 'recents', page: 1 };

function badges(p) {
  return [
    p.bloque ? el('span', { class: 'statut NON_TENU' }, 'bloqué') : null,
    p.exclu ? el('span', { class: 'statut EN_COURS' }, 'exclu des stats') : null,
    p.alertes.length ? el('span', { class: 'statut alerte', title: p.alertes.map((a) => a.message).join('\n') }, `${p.alertes.length} alerte(s)`) : null,
  ];
}

async function afficherParticipants(zone) {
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
    el(
      'table',
      {},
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

async function afficherFiche(id, zone) {
  const p = await (await api('GET', `/participants/${id}`)).json();
  const agir = async (action) => {
    try {
      await action();
      await afficherFiche(id, zone);
    } catch (e) {
      alert(e.message);
    }
  };
  const basculer = (champ, valeur, confirmation) => () =>
    (!confirmation || confirm(confirmation)) && agir(() => api('PATCH', `/participants/${id}`, { [champ]: valeur }));

  remplir(
    zone,
    el('div', { class: 'actions' }, el('button', { class: 'secondaire', onclick: () => afficherParticipants(zone) }, 'Retour à la liste')),
    el(
      'div',
      { class: 'carte' },
      el('h2', {}, p.pseudo, ' ', badges(p)),
      el('p', { class: 'aide' }, `${p.filiere}, ${p.annee}. Inscrit le ${date(p.createdAt)}, dernière visite le ${date(p.lastSeenAt)}. ${p.nbSuivis} questionnaire(s) de suivi rempli(s).`),
      p.alertes.length
        ? el('div', { class: 'alerte attention' }, el('strong', {}, 'Alertes'), el('ul', {}, p.alertes.map((a) => el('li', {}, a.message))))
        : el('div', { class: 'alerte info' }, 'Aucune alerte pour ce participant.'),
      el(
        'div',
        { class: 'actions' },
        p.exclu
          ? el('button', { class: 'secondaire', onclick: basculer('exclu', false) }, 'Réintégrer dans les statistiques')
          : el('button', { class: 'secondaire', onclick: basculer('exclu', true, 'Exclure ce compte du tableau de bord et du classement ? Ses données sont conservées.') }, 'Exclure des statistiques'),
        p.bloque
          ? el('button', { class: 'secondaire', onclick: basculer('bloque', false) }, 'Débloquer')
          : el('button', { class: 'danger', onclick: basculer('bloque', true, 'Bloquer ce compte ? Il ne pourra plus se connecter ni rien faire.') }, 'Bloquer'),
        el('button', {
          class: 'danger',
          onclick: async () => {
            if (!confirm(`Supprimer définitivement ${p.pseudo} et toutes ses données ?`)) return;
            const motif = prompt('Motif (facultatif, enregistré dans le journal) :');
            try {
              await api('DELETE', `/participants/${id}`, { motif: motif || undefined });
              await afficherParticipants(zone);
            } catch (e) {
              alert(e.message);
            }
          },
        }, 'Supprimer le compte'),
      ),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, `Bilans (${p.bilans.length})`),
      el('table', {},
        el('thead', {}, el('tr', {}, ['Date', 'Type', 'Réponses', 'Empreinte', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, p.bilans.map((b) => el('tr', {},
          el('td', {}, date(b.createdAt)), el('td', {}, b.type), el('td', {}, b.nbReponses),
          el('td', {}, `${(b.totalKg / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t/an`),
          el('td', {}, b.invraisemblable ? el('span', { class: 'statut alerte' }, 'invraisemblable') : null),
        ))),
      ),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, `Défis (${p.engagements.length})`),
      el('table', {},
        el('thead', {}, el('tr', {}, ['Défi', 'Semaine', 'Choisi le', 'Répondu le', 'Statut', 'CO2', ''].map((t) => el('th', {}, t)))),
        el('tbody', {}, p.engagements.map((e) => el('tr', {},
          el('td', {}, e.defi), el('td', {}, new Date(e.semaine).toLocaleDateString('fr-FR')), el('td', {}, date(e.createdAt)),
          el('td', {}, date(e.reponduAt), e.validationRapide ? el('span', { class: 'statut alerte' }, 'rapide') : null),
          el('td', {}, el('span', { class: `statut ${e.statut}` }, e.statut.replace('_', ' ').toLowerCase())),
          el('td', {}, kg(e.co2EviteKgSemaine)),
          el('td', {}, el('button', {
            class: 'danger',
            onclick: () => {
              if (!confirm(`Annuler le défi « ${e.defi} » ? Il sera retiré des résultats.`)) return;
              const motif = prompt('Motif (facultatif) :') ?? undefined;
              agir(() => api('DELETE', `/engagements/${e.id}`, { motif: motif || undefined }));
            },
          }, 'Annuler')),
        ))),
      ),
    ),
  );
}

// ---------- Journal ----------

const LIBELLES_ACTIONS = {
  EXCLURE_DES_STATISTIQUES: 'Exclusion des statistiques',
  REINTEGRER_DANS_LES_STATISTIQUES: 'Réintégration dans les statistiques',
  BLOQUER: 'Blocage',
  DEBLOQUER: 'Déblocage',
  SUPPRIMER_PARTICIPANT: 'Suppression du compte',
  ANNULER_DEFI: 'Annulation d’un défi',
};

async function afficherJournal(zone) {
  const actions = await (await api('GET', '/journal')).json();
  remplir(
    zone,
    el('h2', {}, 'Journal des actions de l’équipe'),
    el('p', { class: 'aide' }, 'Les 200 dernières actions de modération, avec le prénom saisi à la connexion.'),
    actions.length
      ? el('table', {},
          el('thead', {}, el('tr', {}, ['Date', 'Par', 'Action', 'Participant', 'Détails'].map((t) => el('th', {}, t)))),
          el('tbody', {}, actions.map((a) => el('tr', {},
            el('td', {}, date(a.createdAt)), el('td', {}, a.auteur), el('td', {}, LIBELLES_ACTIONS[a.action] ?? a.action), el('td', {}, a.cible),
            el('td', {}, a.details ? Object.entries(a.details).map(([k, v]) => `${k} : ${v}`).join(' · ') : ''),
          ))))
      : el('p', { class: 'aide' }, 'Aucune action pour le moment.'),
  );
}

if (jeton) {
  afficherApp().catch(() => afficherConnexion());
} else {
  afficherConnexion();
}
