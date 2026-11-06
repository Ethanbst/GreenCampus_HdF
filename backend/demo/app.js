// Interface de test de l'API GreenCampus (pas le vrai front) : JavaScript natif, aucune dépendance.

const CLE_JETON = 'greencampus-demo-jeton';
const NOMS_CATEGORIES = {
  transport: 'Transport',
  alimentation: 'Alimentation',
  logement: 'Logement',
  divers: 'Divers',
  servicesSocietaux: 'Services sociétaux',
};

const etat = { jeton: lireJeton(), moi: null, filieres: [] };

// ---------- utilitaires ----------

function lireJeton() {
  try {
    return localStorage.getItem(CLE_JETON);
  } catch {
    return null;
  }
}

function enregistrerJeton(jeton) {
  etat.jeton = jeton;
  try {
    if (jeton) localStorage.setItem(CLE_JETON, jeton);
    else localStorage.removeItem(CLE_JETON);
  } catch {}
}

// Crée un élément : el('button', { class: 'x', onclick: f }, 'texte', autreElement). Le texte n'est jamais interprété en HTML.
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
  for (const enfant of enfants.flat()) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    e.append(enfant instanceof Node ? enfant : String(enfant));
  }
  return e;
}

const kg = (v) => `${v.toLocaleString('fr-FR', { maximumFractionDigits: v < 100 ? 1 : 0 })} kg`;
// Remplace le contenu d'une zone en ignorant les valeurs vides et en dépliant les listes.
const remplir = (zone, ...enfants) => zone.replaceChildren(...enfants.flat(Infinity).filter((x) => x !== null && x !== undefined && x !== false));
const tonnes = (v) => `${(v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} t`;
const section = (id) => document.getElementById(id);
const alerte = (type, texte) => el('div', { class: `alerte ${type}` }, texte);

function journal(methode, url, statut, corps) {
  const pre = document.getElementById('journal-contenu');
  const ligne = `${new Date().toLocaleTimeString('fr-FR')}  ${methode} ${url} → ${statut}\n${JSON.stringify(corps, null, 2) ?? ''}\n\n`;
  pre.textContent = (ligne + pre.textContent).slice(0, 20000);
  document.getElementById('dernier-appel').textContent = `· dernier : ${methode} ${url} → ${statut}`;
}

class ErreurApi extends Error {
  constructor(statut, corps) {
    super(corps?.message ?? `Erreur ${statut}`);
    this.statut = statut;
    this.corps = corps;
  }
}

async function api(methode, url, corps) {
  const reponse = await fetch(`/api${url}`, {
    method: methode,
    headers: {
      ...(corps !== undefined && { 'content-type': 'application/json' }),
      ...(etat.jeton && { authorization: `Bearer ${etat.jeton}` }),
    },
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  const json = reponse.status === 204 ? null : await reponse.json().catch(() => null);
  journal(methode, url, reponse.status, json);
  if (reponse.status === 401 && etat.jeton) {
    enregistrerJeton(null);
    etat.moi = null;
    afficherSession();
  }
  if (!reponse.ok) throw new ErreurApi(reponse.status, json);
  return json;
}

function messageErreur(e) {
  const details = e.corps?.details?.map((d) => `• ${d.champ} : ${d.message}`).join('\n');
  return details ? `${e.message}\n${details}` : e.message;
}

// Exécute une action et affiche l'erreur éventuelle dans `zone`.
async function essayer(zone, action) {
  zone.querySelectorAll(':scope > .alerte.erreur').forEach((a) => a.remove());
  try {
    await action();
  } catch (e) {
    const a = alerte('erreur', messageErreur(e));
    a.style.whiteSpace = 'pre-line';
    zone.prepend(a);
  }
}

function barres(parCategorie, max) {
  const plafond = max ?? Math.max(...Object.values(parCategorie), 1);
  return Object.entries(NOMS_CATEGORIES).map(([cle, nom]) =>
    el(
      'div',
      { class: 'barre' },
      el('span', {}, nom),
      el('div', { class: 'jauge' }, el('div', { style: `width:${(100 * (parCategorie[cle] ?? 0)) / plafond}%` })),
      el('span', { class: 'valeur' }, kg(parCategorie[cle] ?? 0)),
    ),
  );
}

// ---------- session et onglets ----------

function afficherSession() {
  const zone = document.getElementById('session');
  remplir(zone, 
    etat.moi
      ? el('span', {}, `Connecté : ${etat.moi.pseudo} `, el('button', { onclick: deconnexion }, 'Se déconnecter'))
      : el('span', {}, 'Non connecté'),
  );
}

function deconnexion() {
  enregistrerJeton(null);
  etat.moi = null;
  afficherSession();
  ouvrir('compte');
}

const RENDUS = { compte: rendreCompte, ia: rendreIA, bilan: rendreBilan, defis: rendreDefis, suivi: rendreSuivi, tableau: rendreTableau };
let ongletCourant = 'compte';

function ouvrir(onglet) {
  ongletCourant = onglet;
  for (const b of document.querySelectorAll('#onglets button')) b.classList.toggle('actif', b.dataset.onglet === onglet);
  for (const id of Object.keys(RENDUS)) section(id).hidden = id !== onglet;
  history.replaceState(null, '', `#${onglet}`);
  RENDUS[onglet]();
}

function exigerConnexion(zone) {
  if (etat.moi) return false;
  remplir(zone, 
    alerte('attention', 'Crée un compte ou connecte-toi dans l’onglet « Compte » pour accéder à cette partie.'),
  );
  return true;
}

// ---------- Compte ----------

const ANNEES = ['L1', 'L2', 'L3', 'BUT1', 'BUT2', 'BUT3', 'M1', 'M2', 'INGE1', 'INGE2', 'INGE3', 'INGE4', 'INGE5', 'DOCTORAT', 'AUTRE'];

function selectFiliere(valeur) {
  return el('select', { name: 'filiereId' }, etat.filieres.map((f) => el('option', { value: f.id, selected: f.id === valeur }, f.libelle)));
}
function selectAnnee(valeur) {
  return el('select', { name: 'annee' }, ANNEES.map((a) => el('option', { value: a, selected: a === valeur }, a)));
}

async function rendreCompte(codeAffiche) {
  const zone = section('compte');
  if (!etat.filieres.length) etat.filieres = await api('GET', '/filieres');

  if (etat.moi) {
    const form = el(
      'form',
      {
        onsubmit: (ev) => {
          ev.preventDefault();
          const d = new FormData(ev.target);
          essayer(zone, async () => {
            etat.moi = await api('PATCH', '/me', { filiereId: Number(d.get('filiereId')), annee: d.get('annee') });
            rendreCompte();
          });
        },
      },
      el('label', {}, 'Filière'),
      selectFiliere(etat.moi.filiere.id),
      el('label', {}, 'Année'),
      selectAnnee(etat.moi.annee),
      el('div', { class: 'actions' }, el('button', {}, 'Enregistrer')),
    );
    remplir(zone, 
      codeAffiche
        ? el(
            'div',
            { class: 'carte' },
            el('h2', {}, 'Ton code de récupération'),
            el('div', { class: 'code' }, codeAffiche),
            el('p', { class: 'aide' }, 'Il ne sera plus jamais affiché : note-le pour te reconnecter depuis un autre appareil.'),
          )
        : null,
      el(
        'div',
        { class: 'carte' },
        el('h2', {}, `Profil de ${etat.moi.pseudo}`),
        el('p', { class: 'aide' }, `${etat.moi.filiere.libelle}, ${etat.moi.annee}. Compte créé le ${new Date(etat.moi.createdAt).toLocaleString('fr-FR')}.`),
        form,
      ),
      el(
        'div',
        { class: 'carte' },
        el('h2', {}, 'Supprimer mon compte'),
        el('p', { class: 'aide' }, 'Supprime définitivement le compte, les bilans, les défis et les réponses (RGPD).'),
        el(
          'button',
          {
            class: 'danger',
            onclick: () =>
              confirm('Supprimer définitivement ce compte ?') &&
              essayer(zone, async () => {
                await api('DELETE', '/me');
                deconnexion();
              }),
          },
          'Supprimer mon compte',
        ),
      ),
    );
    return;
  }

  const inscription = el(
    'form',
    {
      onsubmit: (ev) => {
        ev.preventDefault();
        const d = new FormData(ev.target);
        essayer(zone, async () => {
          const r = await api('POST', '/participants', {
            filiereId: Number(d.get('filiereId')),
            annee: d.get('annee'),
            consentement: d.get('consentement') === 'on',
          });
          enregistrerJeton(r.token);
          etat.moi = r.participant;
          afficherSession();
          rendreCompte(r.codeRecuperation);
        });
      },
    },
    el('label', {}, 'Filière'),
    selectFiliere(),
    el('label', {}, 'Année'),
    selectAnnee(),
    el('label', {}, el('input', { type: 'checkbox', name: 'consentement' }), 'J’accepte que mes réponses anonymes soient utilisées pour le projet'),
    el('div', { class: 'actions' }, el('button', {}, 'Créer mon compte anonyme')),
  );

  const connexion = el(
    'form',
    {
      onsubmit: (ev) => {
        ev.preventDefault();
        const code = new FormData(ev.target).get('code');
        essayer(zone, async () => {
          const r = await api('POST', '/sessions', { codeRecuperation: code });
          enregistrerJeton(r.token);
          etat.moi = r.participant;
          afficherSession();
          rendreCompte();
        });
      },
    },
    el('label', {}, 'Code de récupération'),
    el('input', { name: 'code', placeholder: 'XXXX-XXXX-XXXX-XXXX', autocomplete: 'off' }),
    el('div', { class: 'actions' }, el('button', {}, 'Me reconnecter')),
  );

  remplir(zone, 
    bandeauIA(),
    el(
      'div',
      { class: 'grille' },
      el('div', { class: 'carte' }, el('h2', {}, 'Nouveau participant'), el('p', { class: 'aide' }, 'Aucune donnée personnelle : un pseudo et un code sont générés.'), inscription),
      el('div', { class: 'carte' }, el('h2', {}, 'Déjà inscrit'), connexion),
    ),
  );
}

// ---------- Bilan ----------

let questionsStand = null;

function champQuestion(q, valeur) {
  const nom = q.dottedName;
  let champ;
  if (q.type === 'choix') {
    champ = el(
      'select',
      { name: nom },
      el('option', { value: '' }, '— moyenne française —'),
      q.possibilites.map((p) => el('option', { value: p.valeur, selected: valeur === p.valeur }, p.titre)),
    );
  } else if (q.type === 'oui-non') {
    champ = el(
      'select',
      { name: nom },
      el('option', { value: '' }, '— moyenne française —'),
      el('option', { value: 'oui', selected: valeur === 'oui' }, 'Oui'),
      el('option', { value: 'non', selected: valeur === 'non' }, 'Non'),
    );
  } else {
    champ = el('input', { name: nom, type: 'number', min: 0, step: 'any', value: valeur ?? '', placeholder: 'moyenne française' });
  }
  return el(
    'div',
    { class: 'question' },
    el('label', {}, q.question, q.unite ? el('small', {}, ` (${q.unite})`) : null),
    champ,
    el('small', {}, nom),
  );
}

async function rendreBilan() {
  const zone = section('bilan');
  if (exigerConnexion(zone)) return;
  questionsStand ??= await api('GET', '/bilans/questions-stand');

  let dernier = null;
  try {
    dernier = await api('GET', '/bilans/dernier');
  } catch (e) {
    if (e.statut !== 404) throw e;
  }
  const valeurs = Object.fromEntries(
    Object.entries(dernier?.situation ?? {}).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/^'(.*)'$/, '$1') : v]),
  );

  const resultat = el('div');
  if (dernier) resultat.replaceChildren(carteResultat(dernier, 'Ton dernier bilan'));

  const parCategorie = Object.groupBy(questionsStand, (q) => q.categorie);
  const form = el(
    'form',
    {
      onsubmit: (ev) => {
        ev.preventDefault();
        const situation = {};
        for (const [cle, val] of new FormData(ev.target)) {
          if (val === '' || cle === 'type') continue;
          const q = questionsStand.find((x) => x.dottedName === cle);
          situation[cle] = q.type === 'nombre' ? Number(val) : val;
        }
        essayer(zone, async () => {
          const b = await api('POST', '/bilans', { type: new FormData(ev.target).get('type'), situation });
          resultat.replaceChildren(carteResultat(b, 'Résultat'));
          resultat.scrollIntoView({ behavior: 'smooth' });
        });
      },
    },
    Object.entries(parCategorie).map(([categorie, qs]) =>
      el('div', { class: 'carte' }, el('h3', {}, categorie[0].toUpperCase() + categorie.slice(1)), qs.map((q) => champQuestion(q, valeurs[q.dottedName]))),
    ),
    el(
      'div',
      { class: 'carte' },
      el('label', {}, 'Type de bilan'),
      el('select', { name: 'type' }, el('option', { value: 'STAND' }, 'STAND (version courte)'), el('option', { value: 'COMPLET' }, 'COMPLET')),
      el('div', { class: 'actions' }, el('button', {}, 'Calculer et enregistrer mon bilan')),
    ),
  );

  remplir(zone, 
    el('h2', {}, 'Bilan carbone (version stand)'),
    el('p', { class: 'aide' }, `${questionsStand.length} questions. Un champ laissé vide prend la valeur moyenne française. ${dernier ? 'Tes dernières réponses sont pré-remplies.' : ''}`),
    resultat,
    form,
  );
}

function carteResultat(b, titre) {
  return el(
    'div',
    { class: 'carte' },
    el('h2', {}, titre),
    el('div', { class: 'gros-chiffre' }, `${tonnes(b.totalKg)} CO2e / an`),
    el('p', { class: 'aide' }, `Bilan ${b.type}, ${b.nbReponses} réponse(s), le ${new Date(b.createdAt).toLocaleString('fr-FR')}. Poste le plus émetteur : ${NOMS_CATEGORIES[b.categorieDominante]}. Repère : moyenne française ≈ 8,3 t, objectif 2050 : 2 t.`),
    barres(b.parCategorie),
    el('div', { class: 'actions' }, el('button', { class: 'secondaire', onclick: () => ouvrir('defis') }, 'Voir mes défis')),
    bandeauIA(),
  );
}

// ---------- Défis ----------

async function rendreDefis() {
  const zone = section('defis');
  if (exigerConnexion(zone)) return;
  const [catalogue, engagements, impact] = await Promise.all([
    api('GET', '/defis'),
    api('GET', '/engagements?periode=tout'),
    api('GET', '/me/impact'),
  ]);
  const enCoursCetteSemaine = new Set(
    engagements.filter((e) => e.semaine === engagements[0]?.semaine).map((e) => e.defi.id),
  );

  const action = (fn) => () => essayer(zone, async () => {
    await fn();
    await rendreDefis();
  });

  remplir(zone, 
    el(
      'div',
      { class: 'chiffres' },
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, kg(impact.co2EviteKg)), el('small', {}, 'CO2 évité (défis validés)')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, impact.defisValides), el('small', {}, 'défis validés')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, impact.defisEnCours), el('small', {}, 'en cours')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, impact.defisNonTenus), el('small', {}, 'non tenus')),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h2', {}, 'Mes défis'),
      engagements.length
        ? engagements.map((e) =>
            el(
              'div',
              { class: 'defi' },
              el('div', {}, e.defi.titre, el('small', {}, `Semaine du ${new Date(e.semaine).toLocaleDateString('fr-FR')} · ${e.co2EviteKgSemaine} kg CO2e`)),
              el(
                'div',
                { class: 'actions' },
                el('span', { class: `statut ${e.statut}` }, e.statut.replace('_', ' ').toLowerCase()),
                e.statut === 'EN_COURS' && [
                  el('button', { onclick: action(() => api('PATCH', `/engagements/${e.id}`, { statut: 'VALIDE' })) }, 'Tenu'),
                  el('button', { class: 'secondaire', onclick: action(() => api('PATCH', `/engagements/${e.id}`, { statut: 'NON_TENU' })) }, 'Non tenu'),
                  el('button', { class: 'danger', onclick: action(() => api('DELETE', `/engagements/${e.id}`)) }, 'Retirer'),
                ],
              ),
            ),
          )
        : el('p', { class: 'aide' }, 'Aucun défi pour le moment : choisis-en jusqu’à 3 ci-dessous.'),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h2', {}, 'Catalogue personnalisé'),
      el('p', { class: 'aide' }, catalogue.categorieDominante
        ? `Calculé avec ton dernier bilan (poste principal : ${NOMS_CATEGORIES[catalogue.categorieDominante]}).`
        : 'Pas encore de bilan : gains calculés pour un profil moyen.'),
      catalogue.defis.map((d) =>
        el(
          'div',
          { class: 'defi' },
          el('div', {}, d.recommande ? el('span', { class: 'etoile' }, 'Recommandé · ') : null, d.titre, el('small', {}, d.description), el('small', {}, d.source)),
          el(
            'div',
            { class: 'actions' },
            el('span', { class: 'gain' }, `−${d.co2EviteKgSemaine} kg/sem.`),
            el('button', { disabled: enCoursCetteSemaine.has(d.id), onclick: action(() => api('POST', '/engagements', { defiId: d.id })) }, 'Je relève'),
          ),
        ),
      ),
    ),
  );
}

// ---------- Suivi (J+7 / J+14) ----------

function champSuivi(q) {
  if (q.type === 'choix') {
    return el('div', { class: 'question' }, el('label', {}, q.question), q.options.map((o) =>
      el('label', {}, el('input', { type: 'radio', name: q.id, value: o.valeur }), o.libelle),
    ));
  }
  return el(
    'div',
    { class: 'question' },
    el('label', {}, q.question),
    el('select', { name: q.id }, el('option', { value: '' }, '—'), Array.from({ length: q.max - q.min + 1 }, (_, i) => {
      const v = q.min + i;
      return el('option', { value: v }, v === q.min ? `${v} – ${q.libelleMin}` : v === q.max ? `${v} – ${q.libelleMax}` : v);
    })),
  );
}

async function rendreSuivi() {
  const zone = section('suivi');
  if (exigerConnexion(zone)) return;
  const [aFaire, { clePublique }] = await Promise.all([api('GET', '/suivis/a-faire'), api('GET', '/push/cle-publique')]);

  const questionnaires = aFaire.etapes.map((etape) => {
    if (!etape.disponible) {
      return el('div', { class: 'carte' }, el('h3', {}, `Questionnaire ${etape.etape}`), el('p', { class: 'aide' }, `Disponible le ${new Date(etape.disponibleLe).toLocaleString('fr-FR')}.`));
    }
    return el(
      'form',
      {
        class: 'carte',
        onsubmit: (ev) => {
          ev.preventDefault();
          const reponses = {};
          for (const q of etape.questions) {
            const v = new FormData(ev.target).get(q.id);
            if (v !== null && v !== '') reponses[q.id] = q.type === 'echelle' ? Number(v) : v;
          }
          essayer(zone, async () => {
            await api('POST', '/suivis', { etape: etape.etape, reponses });
            await rendreSuivi();
          });
        },
      },
      el('h3', {}, `Questionnaire ${etape.etape}`),
      etape.questions.map(champSuivi),
      el('div', { class: 'actions' }, el('button', {}, 'Envoyer mes réponses')),
    );
  });

  remplir(zone, 
    el('h2', {}, 'Suivi après le stand'),
    el('p', { class: 'aide' }, aFaire.jourZero
      ? `Jour zéro (premier bilan) : ${new Date(aFaire.jourZero).toLocaleString('fr-FR')}.`
      : 'Fais d’abord un bilan : les questionnaires arrivent 7 et 14 jours après.'),
    aFaire.jourZero && !aFaire.etapes.length ? alerte('info', 'Tous les questionnaires sont remplis, merci !') : null,
    questionnaires,
    carteNotifications(zone, clePublique),
    carteOutilsDev(zone),
  );
}

function carteNotifications(zone, clePublique) {
  const etatNotif = el('p', { class: 'aide' });
  const pris = 'serviceWorker' in navigator && 'PushManager' in window;
  etatNotif.textContent = !clePublique
    ? 'Notifications désactivées côté serveur (clés VAPID absentes du .env).'
    : !pris
      ? 'Ce navigateur ne gère pas les notifications push.'
      : 'Active les notifications pour recevoir les relances J+7 et J+14.';

  return el(
    'div',
    { class: 'carte' },
    el('h3', {}, 'Notifications de relance'),
    etatNotif,
    el(
      'div',
      { class: 'actions' },
      el(
        'button',
        {
          disabled: !clePublique || !pris,
          onclick: () =>
            essayer(zone, async () => {
              if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications refusées par le navigateur.');
              const sw = await navigator.serviceWorker.register('/demo/sw.js');
              await navigator.serviceWorker.ready;
              const abonnement = await sw.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: clePublique });
              await api('POST', '/push/abonnement', abonnement.toJSON());
              etatNotif.textContent = 'Notifications activées sur cet appareil.';
            }),
        },
        'Activer les notifications',
      ),
    ),
  );
}

function carteOutilsDev(zone) {
  const outil = (texte, fn) =>
    el('button', { class: 'secondaire', onclick: () => essayer(zone, async () => {
      const resultat = await fn();
      await rendreSuivi();
      zone.prepend(alerte('info', `${texte} : ${JSON.stringify(resultat)}`));
    }) }, texte);
  return el(
    'div',
    { class: 'carte' },
    el('h3', {}, 'Outils de test (développement uniquement)'),
    el('p', { class: 'aide' }, 'Simule le passage du temps pour tester J+7 / J+14 sans attendre, puis déclenche l’envoi des notifications.'),
    el(
      'div',
      { class: 'actions' },
      outil('Vieillir mes bilans de 7 jours', () => api('POST', '/dev/vieillir-bilans', { jours: 7 })),
      outil('Envoyer les relances maintenant', () => api('POST', '/dev/relances', {})),
    ),
  );
}

// ---------- Tableau de bord ----------

let minuteurTableau;

async function rendreTableau() {
  const zone = section('tableau');
  const t = await api('GET', '/tableau-de-bord');
  remplir(zone, 
    el('h2', {}, 'Tableau de bord collectif'),
    el('p', { class: 'aide' }, `Données anonymes, rafraîchies toutes les 10 s. Une filière n’apparaît qu’à partir de ${t.seuilAnonymat} participants (${t.filieresMasquees} masquée(s)).`),
    el(
      'div',
      { class: 'chiffres' },
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, t.participants), el('small', {}, 'participants')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, t.participantsAvecBilan), el('small', {}, 'bilans réalisés')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, t.empreinteMoyenneKg === null ? '—' : tonnes(t.empreinteMoyenneKg)), el('small', {}, 'empreinte moyenne / an')),
      el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, kg(t.co2EviteKg)), el('small', {}, `CO2 évité · ${t.defisValides} défis validés`)),
    ),
    t.parCategorieMoyenne ? el('div', { class: 'carte' }, el('h3', {}, 'Empreinte moyenne par poste'), barres(t.parCategorieMoyenne)) : null,
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Classement des filières (CO2 évité par participant)'),
      t.classementFilieres.length
        ? el(
            'table',
            {},
            el('thead', {}, el('tr', {}, el('th', {}, '#'), el('th', {}, 'Filière'), el('th', { class: 'nombre' }, 'Participants'), el('th', { class: 'nombre' }, 'Empreinte moy.'), el('th', { class: 'nombre' }, 'CO2 évité / pers.'))),
            el('tbody', {}, t.classementFilieres.map((f) =>
              el('tr', {}, el('td', {}, f.rang), el('td', {}, f.filiere.libelle), el('td', { class: 'nombre' }, f.participants), el('td', { class: 'nombre' }, f.empreinteMoyenneKg === null ? '—' : tonnes(f.empreinteMoyenneKg)), el('td', { class: 'nombre' }, kg(f.co2EviteKgParParticipant))),
            )),
          )
        : el('p', { class: 'aide' }, 'Pas encore assez de participants par filière.'),
    ),
    el(
      'div',
      { class: 'grille' },
      el('div', { class: 'carte' }, el('h3', {}, 'Défis les plus choisis'), t.defisPopulaires.length ? el('ol', {}, t.defisPopulaires.map((d) => el('li', {}, `${d.titre} (${d.engagements})`))) : el('p', { class: 'aide' }, 'Aucun pour le moment.')),
      el('div', { class: 'carte' }, el('h3', {}, 'Quiz IA'), el('p', {}, `${t.quiz.parties} partie(s) jouée(s)`), el('p', { class: 'aide' }, t.quiz.tauxReussite === null ? 'Pas encore de réponses.' : `${t.quiz.tauxReussite} % de bonnes réponses`)),
      el('div', { class: 'carte' }, el('h3', {}, 'Suivi'), el('p', {}, `Réponses J+7 : ${t.suivis.reponsesJ7} · J+14 : ${t.suivis.reponsesJ14}`), el('p', { class: 'aide' }, `Changements déclarés à J+14 : ${JSON.stringify(t.suivis.changementDeclareJ14)}`)),
    ),
  );
  clearTimeout(minuteurTableau);
  minuteurTableau = setTimeout(() => ongletCourant === 'tableau' && !document.hidden && rendreTableau(), 10_000);
}

// ---------- IA responsable (guide et quiz, accessibles sans compte) ----------

function bandeauIA() {
  return el(
    'div',
    { class: 'bandeau-ia' },
    el('span', {}, 'Tu utilises ChatGPT, Gemini ou Le Chat ? Découvre ce que consomme vraiment une requête, et teste-toi au quiz.'),
    el('button', { onclick: () => ouvrir('ia') }, 'Voir le guide IA responsable'),
  );
}

const lienSource = (s) => el('span', { class: 'source' }, 'Source : ', el('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.titre));

async function rendreIA() {
  const zone = section('ia');
  const [guide, quiz] = await Promise.all([api('GET', '/guide-ia'), api('GET', '/quiz')]);

  const resultatQuiz = el('div');
  const formQuiz = el(
    'form',
    {
      class: 'carte',
      onsubmit: (ev) => {
        ev.preventDefault();
        const reponses = {};
        for (const q of quiz) {
          const v = new FormData(ev.target).get(q.id);
          if (v) reponses[q.id] = v;
        }
        essayer(zone, async () => {
          const r = await api('POST', '/quiz/reponses', { reponses });
          remplir(
            resultatQuiz,
            el(
              'div',
              { class: 'carte' },
              el('h3', {}, `Ton score : ${r.score} / ${r.total}`),
              r.corrections.map((c) => {
                const q = quiz.find((x) => x.id === c.questionId);
                const bonne = q.choix.find((x) => x.id === c.bonneReponse).texte;
                return el(
                  'div',
                  { class: `reponse-quiz ${c.correct ? 'correct' : 'incorrect'}` },
                  el('strong', {}, `${c.correct ? 'Juste' : 'Faux'} : ${c.question}`),
                  el('p', {}, `Bonne réponse : ${bonne}. ${c.explication}`),
                  el('small', {}, `${c.tauxReussite} % des joueurs ont trouvé.`),
                  lienSource(c.source),
                );
              }),
            ),
          );
          resultatQuiz.scrollIntoView({ behavior: 'smooth' });
        });
      },
    },
    el('h2', {}, 'Quiz : connais-tu l’impact de l’IA ?'),
    el('p', { class: 'aide' }, `${quiz.length} questions, réponses anonymes.`),
    quiz.map((q, i) =>
      el('div', { class: 'question' }, el('label', {}, `${i + 1}. ${q.question}`), q.choix.map((c) =>
        el('label', {}, el('input', { type: 'radio', name: q.id, value: c.id }), c.texte),
      )),
    ),
    el('div', { class: 'actions' }, el('button', {}, 'Voir mes résultats')),
  );

  remplir(
    zone,
    el(
      'div',
      { class: 'hero-ia' },
      el('h1', {}, guide.titre),
      el('p', {}, guide.introduction),
      el('small', { class: 'aide' }, `Mis à jour le ${new Date(guide.miseAJour).toLocaleDateString('fr-FR')}`),
    ),
    el('h2', {}, 'Les chiffres clés'),
    el('div', { class: 'chiffres' }, guide.chiffresCles.map((c) =>
      el('div', { class: 'carte chiffre-cle' }, el('div', { class: 'gros-chiffre' }, c.valeur), el('div', {}, c.libelle), lienSource(c.source)),
    )),
    el('div', { class: 'alerte info' }, el('strong', {}, 'Ordre de grandeur : '), guide.ordreDeGrandeur.texte, lienSource(guide.ordreDeGrandeur.source)),
    el('div', { class: 'carte' }, el('h2', {}, '8 gestes qui font la différence'), guide.conseils.map((c) =>
      el('div', { class: 'conseil' }, el('strong', {}, c.titre), c.explication, lienSource(c.source)),
    )),
    el('div', { class: 'carte' }, el('h2', {}, 'Vrai ou faux ? Les idées reçues'), guide.ideesRecues.map((x) =>
      el('details', { class: 'idee' }, el('summary', {}, x.idee), el('p', {}, x.realite), lienSource(x.source)),
    )),
    formQuiz,
    resultatQuiz,
    el('div', { class: 'carte' }, el('h2', {}, 'Outils pour aller plus loin'), guide.outils.map((o) =>
      el('div', { class: 'defi' }, el('div', {}, el('a', { href: o.url, target: '_blank', rel: 'noopener' }, o.nom), el('small', {}, o.description))),
    )),
    el('div', { class: 'carte' }, el('h3', {}, 'Sources'), el('ul', {}, guide.sources.map((s) =>
      el('li', {}, el('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.titre), ` (${s.date})`),
    ))),
  );
}

// ---------- démarrage ----------

for (const b of document.querySelectorAll('#onglets button')) b.addEventListener('click', () => ouvrir(b.dataset.onglet));

if (etat.jeton) {
  try {
    etat.moi = await api('GET', '/me');
  } catch {}
}
afficherSession();
const initial = location.hash.slice(1);
ouvrir(RENDUS[initial] ? initial : 'compte');
