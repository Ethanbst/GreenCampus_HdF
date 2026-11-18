// Interface d'administration de l'équipe GreenCampus : statistiques détaillées, défis, exports CSV.

const NOMS_CATEGORIES = { TRANSPORT: 'Transport', ALIMENTATION: 'Alimentation', LOGEMENT: 'Logement', DIVERS: 'Divers', NUMERIQUE: 'Numérique' };
const EXPORTS = [
  { jeu: 'quotidien', titre: 'Activité par jour', aide: 'Inscriptions, bilans, engagements, défis validés et CO2 évité, jour par jour (graphiques de la vidéo).' },
  { jeu: 'bilans', titre: 'Bilans', aide: 'Un bilan par ligne : filière, année, type, total et détail par poste.' },
  { jeu: 'engagements', titre: 'Défis', aide: 'Un engagement par ligne : défi, semaine, statut, CO2 évité.' },
  { jeu: 'suivis', titre: 'Questionnaires de suivi', aide: 'Réponses J+7 et J+14, une colonne par question.' },
  { jeu: 'participants', titre: 'Participants', aide: 'Filière, année, date d’inscription et nombre de bilans, défis et suivis.' },
  { jeu: 'quiz', titre: 'Quiz IA', aide: 'Une réponse par ligne : partie (anonyme), question, choix, bonne ou mauvaise réponse.' },
  { jeu: 'stand', titre: 'Personnes venues (jour J)', aide: 'Un jour d’événement par ligne : nombre de personnes venues.' },
  { jeu: 'vetements', titre: 'Vêtements récoltés et donnés', aide: 'Une ligne par jour/type/matière : quantités, poids moyen et facteur d’émission utilisés.' },
  { jeu: 'securite', titre: 'Journal de sécurité', aide: 'Événements de sécurité des 30 derniers jours (contient des adresses IP : ne pas diffuser).' },
];

// La session vit dans un cookie HttpOnly (gc_admin) posé par l'API : le JavaScript de la page ne
// voit jamais le jeton. On retient seulement si une session est ouverte.
let connecte = false;

const LIBELLES_ROLES = { SUPER_ADMIN: 'Super-admin', ADMIN: 'Admin', BENEVOLE: 'Bénévole' };
const libelleRole = (role) => LIBELLES_ROLES[role] ?? role;

async function seDeconnecter() {
  connecte = false;
  moi = null;
  // Seule l'API peut effacer un cookie HttpOnly. En cas d'échec réseau, le cookie (sans durée)
  // disparaîtra à la fermeture du navigateur, et le jeton expire de toute façon après 12 h.
  await fetch('/api/admin/session', { method: 'DELETE' }).catch(() => {});
  afficherConnexion();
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
const nombre = (v) => v.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const contenu = document.getElementById('contenu');

// Date du jour à l'heure locale (et non UTC : entre minuit et 1 h, toISOString() donnait la veille).
function aujourdhui() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Tableau dans un conteneur qui défile horizontalement : sur téléphone, les tableaux larges ne
// font plus déborder toute la page.
const tableau = (...enfants) => el('div', { class: 'defilement' }, el('table', {}, ...enfants));

// ---------- Messages et fenêtres de dialogue (à la place de alert/confirm/prompt) ----------

const zoneNotifications = el('div', { class: 'notifications', role: 'status', 'aria-live': 'polite' });
document.body.append(zoneNotifications);

function notifier(message, genre = 'erreur') {
  const n = el('div', { class: `alerte ${genre}` }, el('span', {}, message), el('button', { type: 'button', class: 'fermer', 'aria-label': 'Fermer', onclick: () => n.remove() }, '×'));
  zoneNotifications.append(n);
  setTimeout(() => n.remove(), genre === 'erreur' ? 8000 : 4000);
}

// Fenêtre modale : renvoie les valeurs des champs (objet), ou null si la personne annule
// (bouton Annuler, touche Échap). Aucun champ : renvoie {} pour « confirmé ».
function dialogue({ titre, texte, champs = [], valider = 'Valider', annuler = 'Annuler', danger = false }) {
  return new Promise((resoudre) => {
    let resultat = null;
    const form = el(
      'form',
      {
        method: 'dialog',
        onsubmit: (ev) => {
          ev.preventDefault();
          resultat = Object.fromEntries(new FormData(ev.target));
          boite.close();
        },
      },
      el('h3', {}, titre),
      texte ? el('p', { class: 'aide' }, texte) : null,
      champs.map((c) => [
        el('label', { for: `dlg-${c.nom}` }, c.libelle),
        el('input', { id: `dlg-${c.nom}`, name: c.nom, type: c.type ?? 'text', value: c.valeur ?? '', min: c.min, max: c.max, step: c.step, required: c.requis, maxlength: c.maxlength }),
      ]),
      el(
        'div',
        { class: 'actions' },
        el('button', { class: danger ? 'danger' : null }, valider),
        el('button', { type: 'button', class: 'secondaire', onclick: () => boite.close() }, annuler),
      ),
    );
    const boite = el('dialog', { class: 'dialogue', onclose: () => { boite.remove(); resoudre(resultat); } }, form);
    document.body.append(boite);
    boite.showModal();
    (boite.querySelector('input') ?? boite.querySelector('button.secondaire')).focus();
  });
}

const confirmer = async (titre, texte, valider, danger = true) => (await dialogue({ titre, texte, valider, danger })) !== null;

async function api(methode, url, corps) {
  const reponse = await fetch(`/api/admin${url}`, {
    method: methode,
    headers: {
      ...(corps !== undefined && { 'content-type': 'application/json' }),
    },
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  if (reponse.status === 401 && connecte) {
    connecte = false;
    moi = null;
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
    connecte
      ? [
          moi ? el('span', { class: 'aide' }, `${moi.prenom} (${libelleRole(moi.role).toLowerCase()})`) : null,
          el('button', { onclick: () => void seDeconnecter() }, 'Se déconnecter'),
        ]
      : null,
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
          await api('POST', '/session', { motDePasse: donnees.get('motDePasse'), nom: donnees.get('nom') });
          connecte = true;
          await afficherApp();
        } catch (e) {
          remplir(erreur, el('div', { class: 'alerte erreur' }, e.message));
        }
      },
    },
    el('h2', {}, 'Connexion'),
    message ? el('div', { class: 'alerte attention' }, message) : null,
    erreur,
    el('label', {}, 'Ton prénom'),
    el('input', { name: 'nom', autocomplete: 'username', required: true, minlength: 2, maxlength: 40 }),
    el('label', {}, 'Ton mot de passe personnel'),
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
    notifier(e.message);
  } finally {
    bouton.disabled = false;
  }
}

// ---------- Graphiques (SVG dessiné à la main : aucune bibliothèque, compatible avec la CSP) ----------

const SVG_NS = 'http://www.w3.org/2000/svg';
function svg(tag, attributs = {}, ...enfants) {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attributs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v);
  }
  for (const enfant of enfants.flat(Infinity)) {
    if (enfant === null || enfant === undefined || enfant === false) continue;
    e.append(enfant instanceof Node ? enfant : String(enfant));
  }
  return e;
}

const JOUR_MS = 86_400_000;
const dateCourte = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const dateLongue = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

// L'API ne renvoie que les jours avec de l'activité : on comble les trous avec des zéros pour que
// l'axe du temps soit régulier (un jour = même largeur), lu de gauche à droite.
function joursContinus(quotidien) {
  const tries = [...quotidien].sort((a, b) => a.date.localeCompare(b.date));
  if (!tries.length) return [];
  const parDate = new Map(tries.map((j) => [j.date.slice(0, 10), j]));
  const jours = [];
  for (let t = Date.parse(`${tries[0].date.slice(0, 10)}T00:00:00Z`); t <= Date.parse(`${tries.at(-1).date.slice(0, 10)}T00:00:00Z`); t += JOUR_MS) {
    const date = new Date(t).toISOString().slice(0, 10);
    jours.push(parDate.get(date) ?? { date, inscriptions: 0, bilans: 0, engagements: 0, defisValides: 0, co2EviteKg: 0 });
  }
  return jours;
}

const cumuler = (valeurs) => {
  let total = 0;
  return valeurs.map((v) => (total += v));
};

// Maximum « rond » de l'axe et ses graduations (0, 5, 10… ou 0, 20, 40…).
function echelle(max) {
  if (max <= 0) return { haut: 4, pas: 1 };
  const brut = max / 4;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map((m) => m * puissance).find((p) => p >= brut);
  return { haut: pas * Math.ceil(max / pas), pas };
}

// Graphique en lignes : une ou plusieurs séries sur un même axe (même unité), légende et
// étiquettes en bout de courbe au-delà d'une série, ligne verticale + infobulle au survol
// (souris, doigt ou flèches du clavier). Redessiné à la largeur réelle de son cadre.
function graphiqueLignes({ titre, jours, series, format = nombre }) {
  const cadre = el('div', { class: 'graphique' });
  const infobulle = el('div', { class: 'infobulle', role: 'status' });
  const plusieurs = series.length > 1;

  const dessiner = () => {
    const largeur = Math.max(280, cadre.clientWidth);
    const etroit = largeur < 520;
    const hauteur = etroit ? 220 : 260;
    const marge = { haut: 12, droite: plusieurs && !etroit ? 110 : 16, bas: 28, gauche: 44 };
    const l = largeur - marge.gauche - marge.droite;
    const h = hauteur - marge.haut - marge.bas;
    const n = jours.length;
    const { haut, pas } = echelle(Math.max(...series.flatMap((s) => s.valeurs)));
    const x = (i) => marge.gauche + (n === 1 ? l / 2 : (i * l) / (n - 1));
    const y = (v) => marge.haut + h - (v / haut) * h;

    const graduations = [];
    for (let v = 0; v <= haut + 1e-9; v += pas) {
      graduations.push(
        svg('line', { class: 'grille', x1: marge.gauche, x2: marge.gauche + l, y1: y(v), y2: y(v) }),
        svg('text', { class: 'axe', x: marge.gauche - 8, y: y(v), 'text-anchor': 'end', 'dominant-baseline': 'middle' }, format(v)),
      );
    }
    // Au plus 6 dates sous l'axe, réparties régulièrement (la première et la dernière toujours).
    const nbDates = Math.min(n, etroit ? 3 : 6);
    const indicesDates = n === 1 ? [0] : [...new Set(Array.from({ length: nbDates }, (_, k) => Math.round((k * (n - 1)) / Math.max(1, nbDates - 1))))];
    const dates = indicesDates.map((i) =>
      svg('text', { class: 'axe', x: x(i), y: hauteur - 8, 'text-anchor': n === 1 ? 'middle' : i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, dateCourte(jours[i].date)),
    );

    const avecPoints = n <= 20;
    const courbes = series.map((s) =>
      svg('g', { class: `serie ${s.classe}` },
        n > 1 ? svg('path', { d: s.valeurs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ') }) : null,
        avecPoints || n === 1 ? s.valeurs.map((v, i) => svg('circle', { cx: x(i), cy: y(v), r: 4 })) : null,
      ),
    );

    // Étiquettes en bout de courbe, écartées d'au moins 15 px pour ne pas se chevaucher.
    let etiquettes = null;
    if (plusieurs && !etroit) {
      const positions = series.map((s) => ({ s, y: y(s.valeurs.at(-1)) })).sort((a, b) => a.y - b.y);
      for (let k = 1; k < positions.length; k++) positions[k].y = Math.max(positions[k].y, positions[k - 1].y + 15);
      const debordement = positions.at(-1).y - (marge.haut + h);
      if (debordement > 0) positions.forEach((p) => { p.y -= debordement; });
      etiquettes = positions.map((p) =>
        svg('text', { class: 'etiquette', x: x(n - 1) + 10, y: p.y, 'dominant-baseline': 'middle' }, `${p.s.libelle} ${format(p.s.valeurs.at(-1))}`),
      );
    }

    const repere = svg('line', { class: 'repere', y1: marge.haut, y2: marge.haut + h, visibility: 'hidden' });
    const marques = svg('g', { visibility: 'hidden' }, series.map((s) => svg('circle', { class: `marque ${s.classe}`, r: 5 })));

    let courant = null;
    const montrer = (i) => {
      courant = Math.max(0, Math.min(n - 1, i));
      repere.setAttribute('x1', x(courant));
      repere.setAttribute('x2', x(courant));
      repere.setAttribute('visibility', 'visible');
      marques.setAttribute('visibility', 'visible');
      [...marques.children].forEach((c, k) => { c.setAttribute('cx', x(courant)); c.setAttribute('cy', y(series[k].valeurs[courant])); });
      remplir(infobulle,
        el('div', { class: 'date' }, dateLongue(jours[courant].date)),
        series.map((s) => el('div', { class: 'ligne-infobulle' },
          plusieurs ? el('span', { class: `cle ${s.classe}` }) : null,
          el('strong', {}, format(s.valeurs[courant])),
          el('span', {}, s.libelle))));
      infobulle.classList.add('visible');
      const gauche = x(courant) + 12;
      const largeurBulle = infobulle.offsetWidth;
      infobulle.style.left = `${gauche + largeurBulle > largeur ? x(courant) - 12 - largeurBulle : gauche}px`;
      infobulle.style.top = `${marge.haut}px`;
    };
    const cacher = () => {
      courant = null;
      repere.setAttribute('visibility', 'hidden');
      marques.setAttribute('visibility', 'hidden');
      infobulle.classList.remove('visible');
    };
    const indiceSous = (ev) => {
      const r = zoneSurvol.getBoundingClientRect();
      const px = ((ev.clientX - r.left) / r.width) * largeur;
      return n === 1 ? 0 : Math.round(((px - marge.gauche) / l) * (n - 1));
    };
    const zoneSurvol = svg('rect', {
      class: 'survol', x: 0, y: 0, width: largeur, height: hauteur, tabindex: 0,
      'aria-label': `${titre} : survole ou utilise les flèches pour lire les valeurs jour par jour`,
      onpointermove: (ev) => montrer(indiceSous(ev)),
      onpointerdown: (ev) => montrer(indiceSous(ev)),
      onpointerleave: cacher,
      onblur: cacher,
      onfocus: () => montrer(n - 1),
      onkeydown: (ev) => {
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
          ev.preventDefault();
          montrer((courant ?? n - 1) + (ev.key === 'ArrowLeft' ? -1 : 1));
        } else if (ev.key === 'Escape') cacher();
      },
    });

    remplir(cadre,
      svg('svg', { width: largeur, height: hauteur, viewBox: `0 0 ${largeur} ${hauteur}`, role: 'img', 'aria-label': titre },
        graduations, dates, courbes, etiquettes, repere, marques, zoneSurvol),
      infobulle);
  };

  // Redessiné quand la largeur change (rotation du téléphone, fenêtre redimensionnée).
  let derniereLargeur = 0;
  new ResizeObserver(() => {
    if (cadre.clientWidth !== derniereLargeur) {
      derniereLargeur = cadre.clientWidth;
      dessiner();
    }
  }).observe(cadre);

  return el('figure', { class: 'figure-graphique' },
    el('figcaption', {}, el('h4', {}, titre),
      plusieurs ? el('ul', { class: 'legende' }, series.map((s) => el('li', {}, el('span', { class: `cle ${s.classe}` }), s.libelle))) : null),
    cadre);
}

// ---------- Vue d'ensemble ----------

// « Par jour » ou « Cumulé », gardé quand on change d'onglet puis revient.
let modeActivite = 'cumule';

const chiffre = (valeur, libelle) => el('div', { class: 'kpi' }, el('strong', {}, valeur), el('span', {}, libelle));

function carteChiffresCles(s) {
  const e = s.evenement;
  return el(
    'div',
    { class: 'carte chiffres-cles' },
    el('section', {},
      el('h3', {}, 'Participation'),
      el('div', { class: 'kpis' },
        chiffre(s.participants, 'participants'),
        chiffre(s.bilans, 'bilans'),
        chiffre(s.engagements, 'engagements'),
        chiffre(s.defisValides, 'défis validés'),
        chiffre(kg(s.co2EviteKg), 'CO2 évité (défis)')),
      s.participantsExclus ? el('p', { class: 'aide' }, `${s.participantsExclus} compte(s) exclu(s) des statistiques, non comptés.`) : null),
    el('section', {},
      el('h3', {}, 'Stand'),
      el('div', { class: 'kpis' },
        chiffre(e.personnesVenues, 'personnes venues'),
        chiffre(e.vetementsRecuperes, 'vêtements récupérés'),
        chiffre(e.vetementsDonnes, 'vêtements donnés'),
        chiffre(kg(e.poidsVetementsKg), 'de vêtements'),
        chiffre(kg(e.co2EviteVetementsKg), 'CO2 évité (vêtements)')),
      el('p', { class: 'aide' }, e.joursDeStand
        ? `Cumul de ${e.joursDeStand} journée(s) de stand.${e.donneesVetementsIncompletes ? ' CO2 des vêtements sous-estimé : certains n’ont pas de poids ou de facteur d’émission.' : ''}`
        : 'Rien de saisi dans Jour J et Vêtements pour l’instant.')),
  );
}

function carteActivite(s, zone) {
  const jours = joursContinus(s.quotidien);
  if (!jours.length) {
    return el('div', { class: 'carte' }, el('h3', {}, 'Activité'), el('p', { class: 'aide' }, 'Aucune activité pour le moment.'));
  }
  const cumul = modeActivite === 'cumule';
  const valeurs = (cle) => (cumul ? cumuler(jours.map((j) => j[cle])) : jours.map((j) => j[cle]));
  const choix = (mode, libelle) =>
    el('button', { type: 'button', class: modeActivite === mode ? 'actif' : null, 'aria-pressed': modeActivite === mode ? 'true' : 'false',
      onclick: () => { modeActivite = mode; afficherTableau(zone); } }, libelle);

  return el(
    'div',
    { class: 'carte' },
    el('div', { class: 'entete-carte' },
      el('h3', {}, 'Activité'),
      el('div', { class: 'bascule', role: 'group', 'aria-label': 'Affichage' }, choix('jour', 'Par jour'), choix('cumule', 'Cumulé'))),
    el('p', { class: 'aide' }, cumul
      ? `Totaux cumulés depuis le ${dateLongue(jours[0].date)}, jour après jour.`
      : 'Ce qui s’est passé chaque jour. Survole un graphique pour lire les valeurs.'),
    el('div', { class: 'graphiques' },
      graphiqueLignes({
        titre: 'Participants et défis',
        jours,
        series: [
          { libelle: 'Inscriptions', classe: 's1', valeurs: valeurs('inscriptions') },
          { libelle: 'Bilans', classe: 's2', valeurs: valeurs('bilans') },
          { libelle: 'Engagements', classe: 's3', valeurs: valeurs('engagements') },
          { libelle: 'Défis validés', classe: 's4', valeurs: valeurs('defisValides') },
        ],
      }),
      // Des kilos, pas des personnes : graphique séparé (jamais deux échelles sur un même graphique).
      graphiqueLignes({
        titre: 'CO2 évité par les défis (kg)',
        jours,
        series: [{ libelle: 'CO2 évité', classe: 'co2', valeurs: valeurs('co2EviteKg') }],
        format: (v) => `${nombre(v)} kg`,
      })),
    el('details', {},
      el('summary', {}, 'Voir les chiffres jour par jour'),
      tableau(
        el('thead', {}, el('tr', {}, ['Date', 'Inscriptions', 'Bilans', 'Engagements', 'Défis validés', 'CO2 évité'].map((t, i) => el('th', { class: i ? 'nombre' : null }, t)))),
        el('tbody', {}, [...jours].reverse().map((j) =>
          el('tr', {}, el('td', {}, new Date(`${j.date.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR')),
            [j.inscriptions, j.bilans, j.engagements, j.defisValides, kg(j.co2EviteKg)].map((v) => el('td', { class: 'nombre' }, v))))),
      )),
  );
}

async function afficherTableau(zone) {
  const [s, securite] = await Promise.all([
    api('GET', '/stats').then((r) => r.json()),
    api('GET', '/securite?parPage=1').then((r) => r.json()),
  ]);

  remplir(
    zone,
    el('h2', {}, 'Vue d’ensemble'),
    bandeauAlertes(securite.alertes),
    carteChiffresCles(s),
    carteActivite(s, zone),
    carteRappels(s.rappels),

    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Défis'),
      el('p', { class: 'aide' }, 'Décocher un défi le retire du catalogue proposé aux étudiants (les engagements existants sont conservés).'),
      tableau(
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
                  notifier(e.message);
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
        return el('div', { class: 'question' }, el('label', {}, `${q.question} (${q.tauxReussite} % de bonnes réponses)`),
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
  );
}

function carteRappels(r) {
  return el(
    'div',
    { class: 'carte' },
    el('h3', {}, 'Rappels (notifications)'),
    el('div', { class: 'kpis' },
      chiffre(r.participantsAbonnes, 'participants abonnés'),
      chiffre(r.abonnements, 'appareils'),
      r.etapes.map((e) => [
        chiffre(e.relancesEnvoyees, `relances ${e.etape === 'J7' ? 'J+7' : 'J+14'} envoyées`),
        chiffre(e.questionnairesRemplis, `questionnaires ${e.etape === 'J7' ? 'J+7' : 'J+14'} remplis`),
      ])),
    el('p', { class: 'aide' }, 'Une relance part 7 puis 14 jours après le premier bilan, une seule fois par étape. Les questionnaires remplis comptent aussi les personnes revenues sans rappel : un ordre d’idée, pas une mesure exacte.'),
  );
}

// ---------- Jour J : personnes venues ----------

// Journée affichée : celle choisie dans le sélecteur, sinon aujourd'hui (recalculé à chaque
// affichage, pour qu'un onglet resté ouvert depuis la veille passe bien au jour suivant).
let standDateChoisie = null;

async function afficherStand(zone) {
  const standDate = standDateChoisie ?? aujourdhui();
  const c = await (await api('GET', `/compteurs/${standDate}`)).json();

  const agir = async (promesse) => {
    try {
      await promesse();
      await afficherStand(zone);
    } catch (e) {
      notifier(e.message);
    }
  };

  remplir(
    zone,
    el('h2', {}, 'Jour J : personnes venues'),
    el(
      'div',
      { class: 'carte' },
      el('label', {}, 'Journée'),
      el('input', {
        type: 'date',
        value: standDate,
        max: aujourdhui(),
        onchange: (ev) => { standDateChoisie = ev.target.value === aujourdhui() ? null : ev.target.value; afficherStand(zone); },
      }),
    ),
    el(
      'div',
      { class: 'carte' },
      el('h3', {}, 'Personnes venues'),
      el('div', { class: 'gros-chiffre' }, c.personnesVenues),
      el(
        'div',
        { class: 'actions' },
        el('button', {
          class: 'secondaire',
          disabled: c.personnesVenues <= 0,
          onclick: () => agir(() => api('POST', `/compteurs/${standDate}/incrementer`, { delta: -1 })),
        }, '−1'),
        el('button', { onclick: () => agir(() => api('POST', `/compteurs/${standDate}/incrementer`, { delta: 1 })) }, '+1'),
        el('button', {
          class: 'secondaire',
          onclick: async () => {
            const r = await dialogue({
              titre: 'Modifier le total',
              champs: [{ nom: 'valeur', libelle: 'Nombre de personnes venues', type: 'number', min: 0, step: 1, requis: true, valeur: c.personnesVenues }],
              valider: 'Enregistrer',
            });
            if (r) agir(() => api('PATCH', `/compteurs/${standDate}`, { valeur: Number(r.valeur) }));
          },
        }, 'Modifier le total'),
      ),
    ),
  );
}

// ---------- Vêtements (récolte et don, par type et matière) ----------

let vetementsDateChoisie = null; // même principe que standDateChoisie
let typeEnEdition = null;
let matiereEnEdition = null;

function bandeauBilanVetements(b) {
  return el(
    'div',
    { class: 'carte' },
    el('h3', {}, 'Bilan CO2 (cumulé depuis le début de la collecte)'),
    b.donneesIncompletes
      ? el('div', { class: 'alerte attention' }, 'Certains types ou matières utilisés n’ont pas encore de poids moyen ou de facteur d’émission renseigné ci-dessous : ce bilan est donc sous-estimé.')
      : null,
    el(
      'div',
      { class: 'chiffres' },
      [
        [kg(b.poidsRecupereKg), 'récupérés (kg)'],
        [kg(b.poidsDonneKg), 'donnés (kg)'],
        [kg(b.co2EviteRecupereKg), 'CO2 évité (récolte)'],
        [kg(b.co2EviteDonneKg), 'CO2 évité (don)'],
      ].map(([v, t]) => el('div', { class: 'carte' }, el('div', { class: 'gros-chiffre' }, v), el('small', {}, t))),
    ),
    b.parMatiere.length
      ? tableau(
          el('thead', {}, el('tr', {}, ['Matière', 'kg récupérés', 'kg donnés', 'CO2 évité'].map((t, i) => el('th', { class: i ? 'nombre' : null }, t)))),
          el('tbody', {}, b.parMatiere.map((m) => el('tr', {},
            el('td', {}, m.matiere), el('td', { class: 'nombre' }, kg(m.kgRecupere)), el('td', { class: 'nombre' }, kg(m.kgDonne)), el('td', { class: 'nombre' }, kg(m.co2EviteKg)),
          ))),
        )
      : el('p', { class: 'aide' }, 'Aucune quantité enregistrée pour le moment.'),
  );
}

function formulaireSaisieQuantite(jour, typesActifs, matieresActives, agir) {
  if (!typesActifs.length || !matieresActives.length) {
    return el('div', { class: 'carte' }, el('p', { class: 'aide' }, 'Crée au moins un type et une matière actifs ci-dessous avant de pouvoir saisir des quantités.'));
  }
  return el(
    'form',
    {
      class: 'carte',
      onsubmit: (ev) => {
        ev.preventDefault();
        const donnees = new FormData(ev.target);
        const typeId = Number(donnees.get('typeId'));
        const matiereId = Number(donnees.get('matiereId'));
        const sens = donnees.get('sens');
        const quantite = Number(donnees.get('quantite'));
        if (!Number.isInteger(quantite) || quantite <= 0) return notifier('Quantité entière positive attendue.');
        agir(() => api('POST', `/vetements/quantites/${jour}/incrementer`, { typeId, matiereId, sens, delta: quantite }));
      },
    },
    el('h3', {}, 'Ajouter une quantité'),
    el('p', { class: 'aide' }, 'Pour une nouvelle combinaison type et matière. Elle apparaît ensuite dans le tableau du jour, avec des boutons −1 et +1 pour aller vite.'),
    el(
      'div',
      { class: 'grille' },
      el('div', {}, el('label', {}, 'Type'), el('select', { name: 'typeId' }, typesActifs.map((t) => el('option', { value: t.id }, t.nom)))),
      el('div', {}, el('label', {}, 'Matière'), el('select', { name: 'matiereId' }, matieresActives.map((m) => el('option', { value: m.id }, m.nom)))),
      el('div', {}, el('label', {}, 'Sens'), el('select', { name: 'sens' }, el('option', { value: 'recuperes' }, 'Récupéré (récolte)'), el('option', { value: 'donnes' }, 'Donné (don)'))),
      el('div', {}, el('label', {}, 'Quantité'), el('input', { type: 'number', name: 'quantite', min: 1, step: 1, required: true })),
    ),
    el('div', { class: 'actions' }, el('button', {}, 'Ajouter')),
  );
}

function tableQuantitesJour(jour, quantites, agir) {
  if (!quantites.length) return el('p', { class: 'aide' }, 'Rien de saisi pour cette journée.');
  const cle = (q) => ({ typeId: q.typeId, matiereId: q.matiereId });
  // Compteur −1 / valeur / +1 : la saisie la plus courante au stand se fait en un seul clic.
  const compteur = (q, sens, libelle) =>
    el(
      'div',
      { class: 'compteur' },
      el('button', {
        type: 'button',
        class: 'secondaire',
        disabled: q[sens] <= 0,
        'aria-label': `Retirer 1 ${libelle} (${q.type}, ${q.matiere})`,
        onclick: () => agir(() => api('POST', `/vetements/quantites/${jour}/incrementer`, { ...cle(q), sens, delta: -1 })),
      }, '−1'),
      el('span', {}, q[sens]),
      el('button', {
        type: 'button',
        'aria-label': `Ajouter 1 ${libelle} (${q.type}, ${q.matiere})`,
        onclick: () => agir(() => api('POST', `/vetements/quantites/${jour}/incrementer`, { ...cle(q), sens, delta: 1 })),
      }, '+1'),
    );
  const corriger = async (q) => {
    const r = await dialogue({
      titre: `Corriger « ${q.type}, ${q.matiere} »`,
      texte: 'Remplace directement les totaux de cette journée.',
      champs: [
        { nom: 'recuperes', libelle: 'Récupérés', type: 'number', min: 0, step: 1, requis: true, valeur: q.recuperes },
        { nom: 'donnes', libelle: 'Donnés', type: 'number', min: 0, step: 1, requis: true, valeur: q.donnes },
      ],
      valider: 'Enregistrer',
    });
    if (!r) return;
    agir(async () => {
      for (const sens of ['recuperes', 'donnes']) {
        const valeur = Number(r[sens]);
        if (valeur !== q[sens]) await api('PATCH', `/vetements/quantites/${jour}`, { ...cle(q), sens, valeur });
      }
    });
  };
  // Trois colonnes seulement, sans largeur minimale : sur téléphone, les deux compteurs restent
  // visibles sans faire défiler le tableau.
  return el('table', { class: 'quantites' },
    el('thead', {}, el('tr', {}, ['Vêtement', 'Récupérés', 'Donnés'].map((t) => el('th', {}, t)))),
    el('tbody', {}, quantites.map((q) => el('tr', {},
      el('td', {},
        el('strong', {}, q.type), el('small', { class: 'source' }, q.matiere),
        el('button', { type: 'button', class: 'lien', onclick: () => corriger(q) }, 'Corriger'),
      ),
      el('td', {}, compteur(q, 'recuperes', 'récupéré')),
      el('td', {}, compteur(q, 'donnes', 'donné')),
    ))),
  );
}

function formulaireType(edition, agir) {
  return el(
    'form',
    {
      id: 'form-type',
      class: 'carte',
      onsubmit: (ev) => {
        ev.preventDefault();
        const donnees = new FormData(ev.target);
        const corps = { nom: donnees.get('nom').trim(), poidsMoyenGrammes: donnees.get('poids') ? Number(donnees.get('poids')) : null };
        agir(async () => {
          if (edition) await api('PATCH', `/vetements/types/${edition.id}`, corps);
          else await api('POST', '/vetements/types', corps);
          typeEnEdition = null;
        });
      },
    },
    el('h3', {}, edition ? `Modifier « ${edition.nom} »` : 'Nouveau type de vêtement'),
    el('label', {}, 'Nom'),
    el('input', { name: 'nom', required: true, maxlength: 100, value: edition?.nom ?? '' }),
    el('label', {}, 'Poids moyen (grammes, facultatif pour l’instant)'),
    el('input', { type: 'number', name: 'poids', min: 1, max: 20000, step: 1, value: edition?.poidsMoyenGrammes ?? '' }),
    el('div', { class: 'actions' },
      el('button', {}, edition ? 'Enregistrer' : 'Créer'),
      edition ? el('button', { type: 'button', class: 'secondaire', onclick: () => { typeEnEdition = null; agir(async () => {}); } }, 'Annuler') : null,
    ),
  );
}

function formulaireMatiere(edition, agir) {
  return el(
    'form',
    {
      id: 'form-matiere',
      class: 'carte',
      onsubmit: (ev) => {
        ev.preventDefault();
        const donnees = new FormData(ev.target);
        const corps = {
          nom: donnees.get('nom').trim(),
          facteurEmissionKgCo2ParKg: donnees.get('facteur') ? Number(donnees.get('facteur')) : null,
          source: donnees.get('source').trim() || null,
        };
        agir(async () => {
          if (edition) await api('PATCH', `/vetements/matieres/${edition.id}`, corps);
          else await api('POST', '/vetements/matieres', corps);
          matiereEnEdition = null;
        });
      },
    },
    el('h3', {}, edition ? `Modifier « ${edition.nom} »` : 'Nouvelle matière'),
    el('label', {}, 'Nom'),
    el('input', { name: 'nom', required: true, maxlength: 100, value: edition?.nom ?? '' }),
    el('label', {}, 'Facteur d’émission (kg CO2e par kg de matière, facultatif pour l’instant)'),
    // step any : les facteurs Ecobalyse ont deux décimales (17,79), refusées avec un pas de 0,1.
    el('input', { type: 'number', name: 'facteur', min: 0, step: 'any', max: 1000, value: edition?.facteurEmissionKgCo2ParKg ?? '' }),
    el('label', {}, 'Source du chiffre (ex. « Ecobalyse (gouv.), simulation t-shirt 170 g, nov. 2026 »)'),
    el('input', { name: 'source', maxlength: 300, value: edition?.source ?? '' }),
    el('div', { class: 'actions' },
      el('button', {}, edition ? 'Enregistrer' : 'Créer'),
      edition ? el('button', { type: 'button', class: 'secondaire', onclick: () => { matiereEnEdition = null; agir(async () => {}); } }, 'Annuler') : null,
    ),
  );
}

function tableCategories(lignes, colonneValeur, edition, onEditer, onSupprimer, onActif) {
  return tableau(
    el('thead', {}, el('tr', {}, ['Nom', colonneValeur.titre, 'Actif', ''].map((t) => el('th', {}, t)))),
    el('tbody', {}, lignes.map((l) => el('tr', {},
      el('td', {}, l.nom),
      el('td', {}, colonneValeur.texte(l)),
      el('td', {}, el('input', {
        type: 'checkbox',
        checked: l.actif,
        'aria-label': `Activer ${l.nom}`,
        onchange: async (ev) => {
          try {
            await onActif(l, ev.target.checked);
          } catch (e) {
            ev.target.checked = !ev.target.checked;
            notifier(e.message);
          }
        },
      })),
      el('td', { class: 'actions' },
        el('button', { class: 'secondaire', onclick: () => onEditer(l) }, 'Modifier'),
        el('button', { class: 'danger', onclick: () => onSupprimer(l) }, 'Supprimer'),
      ),
    ))),
  );
}

async function afficherVetements(zone) {
  const jour = vetementsDateChoisie ?? aujourdhui();
  const [bilanData, types, matieres, quantites] = await Promise.all([
    api('GET', '/vetements/bilan').then((r) => r.json()),
    api('GET', '/vetements/types').then((r) => r.json()),
    api('GET', '/vetements/matieres').then((r) => r.json()),
    api('GET', `/vetements/quantites/${jour}`).then((r) => r.json()),
  ]);

  const agir = async (promesse) => {
    try {
      await promesse();
      await afficherVetements(zone);
    } catch (e) {
      notifier(e.message);
    }
  };

  const supprimer = (jeu) => async (l) => {
    if (!(await confirmer(`Supprimer « ${l.nom} » ?`, 'Refusé s’il a déjà servi à une saisie : décoche alors « Actif » pour le masquer.', 'Supprimer'))) return;
    agir(() => api('DELETE', `/vetements/${jeu}/${l.id}`));
  };

  remplir(
    zone,
    el('h2', {}, 'Vêtements : récolte et don'),
    bandeauBilanVetements(bilanData),

    el('h3', {}, 'Saisie du jour'),
    el('div', { class: 'carte' },
      el('label', {}, 'Journée'),
      el('input', { type: 'date', value: jour, max: aujourdhui(), onchange: (ev) => { vetementsDateChoisie = ev.target.value === aujourdhui() ? null : ev.target.value; afficherVetements(zone); } }),
    ),
    formulaireSaisieQuantite(jour, types.filter((t) => t.actif), matieres.filter((m) => m.actif), agir),
    el('div', { class: 'carte' }, tableQuantitesJour(jour, quantites, agir)),

    // Catalogue (types, matières, poids, facteurs) : modifiable par les admins seulement.
    estBenevole() ? null : catalogueVetements(types, matieres, zone, agir, supprimer),
  );
  // Le formulaire de modification est en haut de sa section : on l'amène à l'écran (utile sur téléphone).
  if (typeEnEdition) document.getElementById('form-type')?.scrollIntoView({ block: 'center' });
  if (matiereEnEdition) document.getElementById('form-matiere')?.scrollIntoView({ block: 'center' });
}

function catalogueVetements(types, matieres, zone, agir, supprimer) {
  return [
    el('h3', {}, 'Types de vêtements'),
    formulaireType(typeEnEdition ? types.find((t) => t.id === typeEnEdition) : null, agir),
    el('div', { class: 'carte' }, tableCategories(
      types,
      { titre: 'Poids moyen', texte: (t) => (t.poidsMoyenGrammes == null ? '—' : `${t.poidsMoyenGrammes} g`) },
      typeEnEdition,
      (t) => { typeEnEdition = t.id; afficherVetements(zone); },
      supprimer('types'),
      (t, actif) => api('PATCH', `/vetements/types/${t.id}`, { actif }),
    )),

    el('h3', {}, 'Matières'),
    formulaireMatiere(matiereEnEdition ? matieres.find((m) => m.id === matiereEnEdition) : null, agir),
    el('div', { class: 'carte' }, tableCategories(
      matieres,
      {
        titre: 'Facteur (kg CO2e/kg) et source',
        texte: (m) => [m.facteurEmissionKgCo2ParKg == null ? '—' : nombre(m.facteurEmissionKgCo2ParKg), m.source ? el('small', { class: 'source' }, m.source) : null],
      },
      matiereEnEdition,
      (m) => { matiereEnEdition = m.id; afficherVetements(zone); },
      supprimer('matieres'),
      (m, actif) => api('PATCH', `/vetements/matieres/${m.id}`, { actif }),
    )),
  ];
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
          notifier(e.message);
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
        ? tableau(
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
                            notifier(err.message);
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
                          if (!(await confirmer(`Supprimer « ${e.titre} » ?`, 'Il disparaît aussi de la page d’accueil. C’est définitif.', 'Supprimer'))) return;
                          try {
                            await api('DELETE', `/evenements/${e.id}`);
                            await afficherEvenements(zone);
                          } catch (err) {
                            notifier(err.message);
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
  ADMIN_ACCES_SUPER_REFUSE: 'Accès à la gestion des comptes refusé (pas super-admin)',
  ADMIN_ACCES_BENEVOLE_REFUSE: 'Accès refusé à un compte bénévole',
  ADMIN_COMPTE_BLOQUE_TENTATIVE: 'Tentative d’un compte admin bloqué',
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
      tableau(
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
      tableau(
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

// ---------- Comptes admin (réservé aux super-admins) ----------

// Mot de passe généré par une création/réinitialisation, affiché une seule fois puis effacé.
let motDePasseGenere = null;

function bandeauMotDePasse(zone) {
  if (!motDePasseGenere) return null;
  const { prenom, motDePasse } = motDePasseGenere;
  return el(
    'div',
    { class: 'alerte info' },
    el('strong', {}, `Mot de passe de « ${prenom} » : `),
    el('code', {}, motDePasse),
    '. Note-le maintenant : il ne sera plus affiché.',
    el(
      'div',
      { class: 'actions' },
      el('button', {
        type: 'button',
        onclick: async () => {
          // L'API presse-papiers n'existe qu'en HTTPS (ou sur localhost) : sinon on le dit.
          try {
            await navigator.clipboard.writeText(motDePasse);
            notifier('Mot de passe copié.', 'info');
          } catch {
            notifier('Copie impossible ici : sélectionne le mot de passe et copie-le à la main.');
          }
        },
      }, 'Copier'),
      el('button', { type: 'button', class: 'secondaire', onclick: () => { motDePasseGenere = null; afficherComptesAdmin(zone); } }, 'C’est noté'),
    ),
  );
}

async function afficherComptesAdmin(zone) {
  const comptes = await (await api('GET', '/comptes-admin')).json();

  const form = el(
    'form',
    {
      class: 'carte',
      onsubmit: async (ev) => {
        ev.preventDefault();
        const donnees = new FormData(ev.target);
        try {
          const compte = await (await api('POST', '/comptes-admin', { prenom: donnees.get('prenom').trim(), role: donnees.get('role') })).json();
          motDePasseGenere = { prenom: compte.prenom, motDePasse: compte.motDePasse };
          await afficherComptesAdmin(zone);
        } catch (e) {
          notifier(e.message);
        }
      },
    },
    el('h3', {}, 'Nouveau compte'),
    el('label', {}, 'Prénom'),
    el('input', { name: 'prenom', required: true, minlength: 2, maxlength: 40 }),
    el('label', {}, 'Rôle'),
    el('select', { name: 'role' },
      el('option', { value: 'ADMIN', selected: true }, 'Admin'),
      el('option', { value: 'SUPER_ADMIN' }, 'Super-admin'),
      el('option', { value: 'BENEVOLE' }, 'Bénévole (Jour J et vêtements seulement)')),
    el('p', { class: 'aide' }, 'Un bénévole saisit les personnes venues et les vêtements au stand, rien d’autre : pas de statistiques, de participants, de journal ni de catalogue. Les comptes bénévoles ont leur propre limite, séparée de celle des admins.'),
    el('div', { class: 'actions' }, el('button', {}, 'Créer')),
  );

  remplir(
    zone,
    el('h2', {}, 'Comptes admin'),
    el('p', { class: 'aide' }, `${comptes.filter((c) => c.role !== 'BENEVOLE').length} compte(s) admin et ${comptes.filter((c) => c.role === 'BENEVOLE').length} bénévole(s). Un compte bloqué perd l’accès immédiatement, même avec une session déjà ouverte.`),
    bandeauMotDePasse(zone),
    form,
    el(
      'div',
      { class: 'carte' },
      tableau(
        el('thead', {}, el('tr', {}, ['Prénom', 'Rôle', 'Bloqué', 'Créé le', 'Dernière connexion', ''].map((t) => el('th', {}, t)))),
        el(
          'tbody',
          {},
          comptes.map((c) => {
            const soiMeme = c.prenom === moi?.prenom;
            return el(
              'tr',
              {},
              el('td', {}, c.prenom),
              el('td', {}, libelleRole(c.role)),
              el(
                'td',
                {},
                el('input', {
                  type: 'checkbox',
                  checked: c.bloque,
                  disabled: soiMeme,
                  title: soiMeme ? 'Impossible de se bloquer soi-même' : undefined,
                  'aria-label': `Bloquer ${c.prenom}`,
                  onchange: async (ev) => {
                    try {
                      await api('PATCH', `/comptes-admin/${c.id}`, { bloque: ev.target.checked });
                      await afficherComptesAdmin(zone);
                    } catch (e) {
                      ev.target.checked = !ev.target.checked;
                      notifier(e.message);
                    }
                  },
                }),
              ),
              el('td', {}, date(c.createdAt)),
              el('td', {}, date(c.derniereConnexionAt)),
              el(
                'td',
                { class: 'actions' },
                el(
                  'button',
                  {
                    class: 'secondaire',
                    onclick: async () => {
                      const texte = soiMeme
                        ? 'Ton mot de passe actuel ne marchera plus : note bien le nouveau, affiché une seule fois.'
                        : `L’ancien mot de passe de ${c.prenom} ne marchera plus. Il faudra lui transmettre le nouveau, affiché une seule fois.`;
                      if (!(await confirmer(`Réinitialiser le mot de passe de « ${c.prenom} » ?`, texte, 'Réinitialiser'))) return;
                      try {
                        const res = await (await api('POST', `/comptes-admin/${c.id}/reinitialiser-mot-de-passe`)).json();
                        motDePasseGenere = { prenom: c.prenom, motDePasse: res.motDePasse };
                        await afficherComptesAdmin(zone);
                      } catch (e) {
                        notifier(e.message);
                      }
                    },
                  },
                  'Réinitialiser le mot de passe',
                ),
                soiMeme
                  ? null
                  : el(
                      'button',
                      {
                        class: 'danger',
                        onclick: async () => {
                          if (!(await confirmer(`Supprimer le compte de « ${c.prenom} » ?`, 'Cette personne ne pourra plus se connecter. C’est définitif ; son nom reste dans le journal.', 'Supprimer'))) return;
                          try {
                            await api('DELETE', `/comptes-admin/${c.id}`);
                            await afficherComptesAdmin(zone);
                          } catch (e) {
                            notifier(e.message);
                          }
                        },
                      },
                      'Supprimer',
                    ),
              ),
            );
          }),
        ),
      ),
    ),
  );
}

// ---------- Navigation ----------

const VUES_BASE = [
  ['ensemble', 'Vue d’ensemble'],
  ['evenements', 'Évènements'],
  ['stand', 'Jour J'],
  ['vetements', 'Vêtements'],
  ['participants', 'Participants'],
  ['journal', 'Journal'],
  ['securite', 'Sécurité'],
];
// Onglet gardé dans l'adresse (#vetements…) : recharger la page ne ramène plus à la Vue d'ensemble.
let vueCourante = location.hash.slice(1) || 'ensemble';
// Identité du compte connecté ({ prenom, role }), chargée une fois après connexion : conditionne
// l'affichage de l'onglet « Comptes admin », réservé aux super-admins.
let moi = null;
// Un bénévole ne voit que la saisie du stand (le serveur refuse de toute façon le reste).
const VUES_BENEVOLE = [
  ['stand', 'Jour J'],
  ['vetements', 'Vêtements'],
];
const estBenevole = () => moi?.role === 'BENEVOLE';
const onglets = () => {
  if (estBenevole()) return VUES_BENEVOLE;
  return moi?.role === 'SUPER_ADMIN' ? [...VUES_BASE, ['comptes-admin', 'Comptes admin']] : VUES_BASE;
};
const date = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

// ---------- Mode maintenance (visible depuis tous les onglets) ----------

async function afficherMaintenance(zone) {
  let etat;
  try {
    etat = await (await api('GET', '/maintenance')).json();
  } catch {
    return remplir(zone, null);
  }
  const basculer = async (actif) => {
    const question = actif
      ? 'Les étudiants verront une page « Site en maintenance » et ne pourront plus rien faire tant que tu ne l’auras pas remis en ligne. L’administration reste accessible.'
      : 'Le site redevient utilisable pour tout le monde.';
    if (!(await confirmer(actif ? 'Passer en maintenance ?' : 'Remettre le site en ligne ?', question, actif ? 'Passer en maintenance' : 'Remettre en ligne', actif))) return;
    try {
      await api('PUT', '/maintenance', { actif });
    } catch (e) {
      notifier(e.message);
    }
    await afficherMaintenance(zone);
  };
  remplir(
    zone,
    etat.actif
      ? el(
          'div',
          { class: 'alerte erreur maintenance' },
          el('span', {}, el('strong', {}, 'Site en maintenance'), ` depuis le ${new Date(etat.depuis).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}${etat.par ? ` (activé par ${etat.par})` : ''}. Les étudiants ne peuvent rien faire.`),
          el('button', { onclick: () => basculer(false) }, 'Remettre le site en ligne'),
        )
      : el(
          'div',
          { class: 'maintenance en-ligne' },
          el('span', {}, 'Site en ligne.'),
          el('button', { class: 'secondaire', onclick: () => basculer(true) }, 'Passer en maintenance'),
        ),
  );
}

async function afficherApp(vue = vueCourante) {
  if (!moi) {
    try {
      moi = await (await api('GET', '/moi')).json();
    } catch {
      moi = null;
    }
  }
  // Onglet inconnu, ou fermé à ce rôle : retour au premier onglet autorisé.
  if (!onglets().some(([id]) => id === vue)) vue = onglets()[0][0];
  vueCourante = vue;
  history.replaceState(null, '', `#${vue}`);
  afficherSession();
  const zone = el('div');
  const zoneMaintenance = el('div');
  remplir(
    contenu,
    zoneMaintenance,
    el('nav', { id: 'onglets' }, onglets().map(([id, titre]) => el('button', { class: id === vue ? 'actif' : null, onclick: () => afficherApp(id) }, titre))),
    zone,
  );
  // Le mode maintenance ne concerne pas les bénévoles (route fermée à leur rôle).
  if (!estBenevole()) void afficherMaintenance(zoneMaintenance);
  try {
    await {
      ensemble: afficherTableau,
      evenements: afficherEvenements,
      stand: afficherStand,
      vetements: afficherVetements,
      participants: afficherParticipants,
      journal: afficherJournal,
      securite: afficherSecurite,
      'comptes-admin': afficherComptesAdmin,
    }[vue](zone);
  } catch (e) {
    if (connecte) remplir(zone, el('div', { class: 'alerte erreur' }, e.message));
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

async function afficherFiche(id, zone) {
  const p = await (await api('GET', `/participants/${id}`)).json();
  const agir = async (action) => {
    try {
      await action();
      await afficherFiche(id, zone);
    } catch (e) {
      notifier(e.message);
    }
  };
  // confirmation : [titre, texte, bouton] ; absente pour les actions qui annulent une sanction.
  const basculer = (champ, valeur, confirmation) => async () => {
    if (confirmation && !(await confirmer(...confirmation))) return;
    agir(() => api('PATCH', `/participants/${id}`, { [champ]: valeur }));
  };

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
              await afficherParticipants(zone);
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

// ---------- Journal ----------

const LIBELLES_ACTIONS = {
  EXCLURE_DES_STATISTIQUES: 'Exclusion des statistiques',
  REINTEGRER_DANS_LES_STATISTIQUES: 'Réintégration dans les statistiques',
  BLOQUER: 'Blocage',
  DEBLOQUER: 'Déblocage',
  SUPPRIMER_PARTICIPANT: 'Suppression du compte',
  ANNULER_DEFI: 'Annulation d’un défi',
  CREATION_COMPTE_ADMIN: 'Création d’un compte admin',
  BLOCAGE_COMPTE_ADMIN: 'Blocage d’un compte admin',
  DEBLOCAGE_COMPTE_ADMIN: 'Déblocage d’un compte admin',
  REINITIALISATION_MOT_DE_PASSE_ADMIN: 'Réinitialisation du mot de passe d’un compte admin',
  SUPPRESSION_COMPTE_ADMIN: 'Suppression d’un compte admin',
  CREATION_EVENEMENT: 'Création d’un évènement',
  MODIFICATION_EVENEMENT: 'Modification d’un évènement',
  SUPPRESSION_EVENEMENT: 'Suppression d’un évènement',
  SAISIE_COMPTEUR_JOUR: 'Saisie du nombre de personnes venues',
  CREATION_TYPE_VETEMENT: 'Création d’un type de vêtement',
  MODIFICATION_TYPE_VETEMENT: 'Modification d’un type de vêtement',
  SUPPRESSION_TYPE_VETEMENT: 'Suppression d’un type de vêtement',
  CREATION_MATIERE: 'Création d’une matière',
  MODIFICATION_MATIERE: 'Modification d’une matière',
  SUPPRESSION_MATIERE: 'Suppression d’une matière',
  CORRECTION_QUANTITE_VETEMENT: 'Correction d’une quantité de vêtements',
  MAINTENANCE_ACTIVEE: 'Site mis en maintenance',
  MAINTENANCE_DESACTIVEE: 'Site remis en ligne',
};

// PostgreSQL (jsonb) réordonne les clés : on remet « avant » devant « apres » pour la lecture.
function detailsLisibles(details) {
  const ordre = (k) => (k === 'avant' ? 0 : k === 'apres' ? 1 : -1);
  return Object.entries(details)
    .sort(([a], [b]) => ordre(a) - ordre(b))
    .map(([k, v]) => `${k} : ${v ?? '—'}`)
    .join(' · ');
}

const filtresJournal = { auteur: '', action: '', du: '', au: '' };

async function afficherJournal(zone) {
  const params = new URLSearchParams(Object.entries(filtresJournal).filter(([, v]) => v));
  const [actions, disponibles] = await Promise.all([
    api('GET', `/journal${params.size ? `?${params}` : ''}`).then((r) => r.json()),
    api('GET', '/journal/filtres').then((r) => r.json()),
  ]);
  const changer = (nom) => (ev) => { filtresJournal[nom] = ev.target.value; afficherJournal(zone); };
  const exporter = el('button', { class: 'secondaire', type: 'button' }, 'Exporter tout le journal (CSV)');
  exporter.addEventListener('click', () => telecharger('journal', exporter));
  const filtreActif = Object.values(filtresJournal).some(Boolean);

  remplir(
    zone,
    el('h2', {}, 'Journal des actions de l’équipe'),
    el('p', { class: 'aide' }, 'Les 200 dernières actions correspondant aux filtres (modération, comptes admin, évènements, vêtements, corrections des compteurs), avec le prénom du compte. Les +1/-1 tapés au stand ne sont pas listés. L’export contient tout le journal ; le pseudo des participants y est remplacé par « participant ».'),
    el(
      'div',
      { class: 'carte filtres' },
      el('select', { 'aria-label': 'Filtrer par membre', onchange: changer('auteur') },
        el('option', { value: '' }, 'Tous les membres'),
        disponibles.auteurs.map((a) => el('option', { value: a, selected: filtresJournal.auteur === a }, a))),
      el('select', { 'aria-label': 'Filtrer par action', onchange: changer('action') },
        el('option', { value: '' }, 'Toutes les actions'),
        disponibles.actions.map((a) => el('option', { value: a, selected: filtresJournal.action === a }, LIBELLES_ACTIONS[a] ?? a))),
      el('label', {}, 'Du ', el('input', { type: 'date', value: filtresJournal.du, max: filtresJournal.au || undefined, onchange: changer('du') })),
      el('label', {}, 'Au ', el('input', { type: 'date', value: filtresJournal.au, min: filtresJournal.du || undefined, onchange: changer('au') })),
      filtreActif
        ? el('button', { class: 'secondaire', type: 'button', onclick: () => { Object.keys(filtresJournal).forEach((k) => { filtresJournal[k] = ''; }); afficherJournal(zone); } }, 'Effacer les filtres')
        : null,
      exporter,
    ),
    el('p', { class: 'aide' }, `${actions.length}${actions.length === 200 ? ' (maximum affiché)' : ''} action(s)`),
    actions.length
      ? tableau(
          el('thead', {}, el('tr', {}, ['Date', 'Par', 'Action', 'Cible', 'Détails'].map((t) => el('th', {}, t)))),
          el('tbody', {}, actions.map((a) => el('tr', {},
            el('td', {}, date(a.createdAt)), el('td', {}, a.auteur), el('td', {}, LIBELLES_ACTIONS[a.action] ?? a.action), el('td', {}, a.cible),
            el('td', {}, a.details ? detailsLisibles(a.details) : ''),
          ))))
      : el('p', { class: 'aide' }, filtreActif ? 'Aucune action ne correspond à ces filtres.' : 'Aucune action pour le moment.'),
  );
}

// Au chargement, on demande à l'API si le cookie de session est encore valide.
api('GET', '/moi')
  .then(async (r) => {
    moi = await r.json();
    connecte = true;
    await afficherApp();
  })
  .catch(() => afficherConnexion());
