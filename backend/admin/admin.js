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
  { jeu: 'stand', titre: 'Personnes venues (jour J)', aide: 'Un jour d’événement par ligne : nombre de personnes venues.' },
  { jeu: 'vetements', titre: 'Vêtements récoltés et donnés', aide: 'Une ligne par jour/type/matière : quantités, poids moyen et facteur d’émission utilisés.' },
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
    jeton
      ? [
          moi ? el('span', { class: 'aide' }, `${moi.prenom} (${moi.role === 'SUPER_ADMIN' ? 'super-admin' : 'admin'})`) : null,
          el('button', { onclick: () => { memoriser(null); moi = null; afficherConnexion(); } }, 'Se déconnecter'),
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
          const r = await api('POST', '/session', { motDePasse: donnees.get('motDePasse'), nom: donnees.get('nom') });
          memoriser((await r.json()).token);
          await afficherApp('ensemble');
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
  );
}

// ---------- Jour J : personnes venues ----------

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
    el('h2', {}, 'Jour J : personnes venues'),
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
          onclick: () => {
            const saisie = prompt('Nouveau total de personnes venues :', String(c.personnesVenues));
            if (saisie === null) return;
            const valeur = Number(saisie);
            if (!Number.isInteger(valeur) || valeur < 0) return alert('Nombre entier positif attendu.');
            agir(() => api('PATCH', `/compteurs/${standDate}`, { valeur }));
          },
        }, 'Modifier le total'),
      ),
    ),
  );
}

// ---------- Vêtements (récolte et don, par type et matière) ----------

let vetementsDate = new Date().toISOString().slice(0, 10);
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
      ? el(
          'table',
          {},
          el('thead', {}, el('tr', {}, ['Matière', 'kg récupérés', 'kg donnés', 'CO2 évité'].map((t, i) => el('th', { class: i ? 'nombre' : null }, t)))),
          el('tbody', {}, b.parMatiere.map((m) => el('tr', {},
            el('td', {}, m.matiere), el('td', { class: 'nombre' }, kg(m.kgRecupere)), el('td', { class: 'nombre' }, kg(m.kgDonne)), el('td', { class: 'nombre' }, kg(m.co2EviteKg)),
          ))),
        )
      : el('p', { class: 'aide' }, 'Aucune quantité enregistrée pour le moment.'),
  );
}

function formulaireSaisieQuantite(zone, typesActifs, matieresActives, agir) {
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
        if (!quantite || quantite <= 0) return alert('Quantité positive attendue.');
        agir(() => api('POST', `/vetements/quantites/${vetementsDate}/incrementer`, { typeId, matiereId, sens, delta: quantite }));
      },
    },
    el('h3', {}, 'Ajouter une quantité'),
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

function tableQuantitesJour(quantites, agir) {
  if (!quantites.length) return el('p', { class: 'aide' }, 'Rien de saisi pour cette journée.');
  return el(
    'table',
    {},
    el('thead', {}, el('tr', {}, ['Type', 'Matière', 'Récupérés', 'Donnés', ''].map((t, i) => el('th', { class: i === 2 || i === 3 ? 'nombre' : null }, t)))),
    el('tbody', {}, quantites.map((q) => el('tr', {},
      el('td', {}, q.type),
      el('td', {}, q.matiere),
      el('td', { class: 'nombre' }, q.recuperes),
      el('td', { class: 'nombre' }, q.donnes),
      el('td', {}, el('button', {
        class: 'secondaire',
        onclick: () => {
          const sens = confirm('Corriger la quantité récupérée ? (Annuler pour corriger la quantité donnée)') ? 'recuperes' : 'donnes';
          const actuel = sens === 'recuperes' ? q.recuperes : q.donnes;
          const saisie = prompt(`Nouvelle quantité ${sens === 'recuperes' ? 'récupérée' : 'donnée'} pour « ${q.type} / ${q.matiere} » :`, String(actuel));
          if (saisie === null) return;
          const valeur = Number(saisie);
          if (!Number.isInteger(valeur) || valeur < 0) return alert('Nombre entier positif attendu.');
          agir(() => api('PATCH', `/vetements/quantites/${vetementsDate}`, { typeId: q.typeId, matiereId: q.matiereId, sens, valeur }));
        },
      }, 'Corriger')),
    ))),
  );
}

function formulaireType(edition, agir) {
  return el(
    'form',
    {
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
    el('input', { type: 'number', name: 'poids', min: 1, max: 20000, value: edition?.poidsMoyenGrammes ?? '' }),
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
    el('input', { type: 'number', name: 'facteur', min: 0, step: 0.1, max: 1000, value: edition?.facteurEmissionKgCo2ParKg ?? '' }),
    el('label', {}, 'Source du chiffre (ex. « ADEME Base Empreinte, 2024 »)'),
    el('input', { name: 'source', maxlength: 300, value: edition?.source ?? '' }),
    el('div', { class: 'actions' },
      el('button', {}, edition ? 'Enregistrer' : 'Créer'),
      edition ? el('button', { type: 'button', class: 'secondaire', onclick: () => { matiereEnEdition = null; agir(async () => {}); } }, 'Annuler') : null,
    ),
  );
}

function tableCategories(lignes, colonneValeur, edition, onEditer, onSupprimer, onActif) {
  return el(
    'table',
    {},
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
            alert(e.message);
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
  const [bilanData, types, matieres, quantites] = await Promise.all([
    api('GET', '/vetements/bilan').then((r) => r.json()),
    api('GET', '/vetements/types').then((r) => r.json()),
    api('GET', '/vetements/matieres').then((r) => r.json()),
    api('GET', `/vetements/quantites/${vetementsDate}`).then((r) => r.json()),
  ]);

  const agir = async (promesse) => {
    try {
      await promesse();
      await afficherVetements(zone);
    } catch (e) {
      alert(e.message);
    }
  };

  const supprimer = (jeu, libelle) => (l) => {
    if (!confirm(`Supprimer « ${l.nom} » ?`)) return;
    agir(() => api('DELETE', `/vetements/${jeu}/${l.id}`));
  };

  remplir(
    zone,
    el('h2', {}, 'Vêtements : récolte et don'),
    bandeauBilanVetements(bilanData),

    el('h3', {}, 'Saisie du jour'),
    el('div', { class: 'carte' },
      el('label', {}, 'Journée'),
      el('input', { type: 'date', value: vetementsDate, max: new Date().toISOString().slice(0, 10), onchange: (ev) => { vetementsDate = ev.target.value; afficherVetements(zone); } }),
    ),
    formulaireSaisieQuantite(zone, types.filter((t) => t.actif), matieres.filter((m) => m.actif), agir),
    el('div', { class: 'carte' }, tableQuantitesJour(quantites, agir)),

    el('h3', {}, 'Types de vêtements'),
    formulaireType(typeEnEdition ? types.find((t) => t.id === typeEnEdition) : null, agir),
    el('div', { class: 'carte' }, tableCategories(
      types,
      { titre: 'Poids moyen', texte: (t) => (t.poidsMoyenGrammes == null ? '—' : `${t.poidsMoyenGrammes} g`) },
      typeEnEdition,
      (t) => { typeEnEdition = t.id; afficherVetements(zone); },
      supprimer('types', 'type'),
      (t, actif) => api('PATCH', `/vetements/types/${t.id}`, { actif }),
    )),

    el('h3', {}, 'Matières'),
    formulaireMatiere(matiereEnEdition ? matieres.find((m) => m.id === matiereEnEdition) : null, agir),
    el('div', { class: 'carte' }, tableCategories(
      matieres,
      { titre: 'Facteur (kg CO2e/kg)', texte: (m) => (m.facteurEmissionKgCo2ParKg == null ? '—' : m.facteurEmissionKgCo2ParKg) },
      matiereEnEdition,
      (m) => { matiereEnEdition = m.id; afficherVetements(zone); },
      supprimer('matieres', 'matière'),
      (m, actif) => api('PATCH', `/vetements/matieres/${m.id}`, { actif }),
    )),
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
  ADMIN_ACCES_SUPER_REFUSE: 'Accès à la gestion des comptes refusé (pas super-admin)',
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
    ' — note-le maintenant, il ne sera plus affiché.',
    el('div', { class: 'actions' }, el('button', { type: 'button', class: 'secondaire', onclick: () => { motDePasseGenere = null; afficherComptesAdmin(zone); } }, 'C’est noté')),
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
          alert(e.message);
        }
      },
    },
    el('h3', {}, 'Nouveau compte'),
    el('label', {}, 'Prénom'),
    el('input', { name: 'prenom', required: true, minlength: 2, maxlength: 40 }),
    el('label', {}, 'Rôle'),
    el('select', { name: 'role' }, el('option', { value: 'ADMIN', selected: true }, 'Admin'), el('option', { value: 'SUPER_ADMIN' }, 'Super-admin')),
    el('div', { class: 'actions' }, el('button', {}, 'Créer')),
  );

  remplir(
    zone,
    el('h2', {}, 'Comptes admin'),
    el('p', { class: 'aide' }, `${comptes.length} compte(s). Un compte bloqué perd l’accès immédiatement, même avec une session déjà ouverte.`),
    bandeauMotDePasse(zone),
    form,
    el(
      'div',
      { class: 'carte' },
      el(
        'table',
        {},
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
              el('td', {}, c.role === 'SUPER_ADMIN' ? 'Super-admin' : 'Admin'),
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
                      alert(e.message);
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
                      try {
                        const res = await (await api('POST', `/comptes-admin/${c.id}/reinitialiser-mot-de-passe`)).json();
                        motDePasseGenere = { prenom: c.prenom, motDePasse: res.motDePasse };
                        await afficherComptesAdmin(zone);
                      } catch (e) {
                        alert(e.message);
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
                          if (!confirm(`Supprimer définitivement le compte de « ${c.prenom} » ?`)) return;
                          try {
                            await api('DELETE', `/comptes-admin/${c.id}`);
                            await afficherComptesAdmin(zone);
                          } catch (e) {
                            alert(e.message);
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
let vueCourante = 'ensemble';
// Identité du compte connecté ({ prenom, role }), chargée une fois après connexion : conditionne
// l'affichage de l'onglet « Comptes admin », réservé aux super-admins.
let moi = null;
const onglets = () => (moi?.role === 'SUPER_ADMIN' ? [...VUES_BASE, ['comptes-admin', 'Comptes admin']] : VUES_BASE);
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
      ? 'Mettre le site en maintenance ? Les étudiants verront une page « Site en maintenance » et ne pourront plus rien faire tant que tu ne l’auras pas remis en ligne. L’administration reste accessible.'
      : 'Remettre le site en ligne pour tout le monde ?';
    if (!confirm(question)) return;
    try {
      await api('PUT', '/maintenance', { actif });
    } catch (e) {
      alert(e.message);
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
  vueCourante = vue;
  if (!moi) {
    try {
      moi = await (await api('GET', '/moi')).json();
    } catch {
      moi = null;
    }
  }
  afficherSession();
  const zone = el('div');
  const zoneMaintenance = el('div');
  remplir(
    contenu,
    zoneMaintenance,
    el('nav', { id: 'onglets' }, onglets().map(([id, titre]) => el('button', { class: id === vue ? 'actif' : null, onclick: () => afficherApp(id) }, titre))),
    zone,
  );
  void afficherMaintenance(zoneMaintenance);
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

async function afficherJournal(zone) {
  const actions = await (await api('GET', '/journal')).json();
  remplir(
    zone,
    el('h2', {}, 'Journal des actions de l’équipe'),
    el('p', { class: 'aide' }, 'Les 200 dernières actions de l’équipe (modération, comptes admin, évènements, vêtements, corrections des compteurs), avec le prénom du compte. Les +1/-1 tapés au stand ne sont pas listés.'),
    actions.length
      ? el('table', {},
          el('thead', {}, el('tr', {}, ['Date', 'Par', 'Action', 'Cible', 'Détails'].map((t) => el('th', {}, t)))),
          el('tbody', {}, actions.map((a) => el('tr', {},
            el('td', {}, date(a.createdAt)), el('td', {}, a.auteur), el('td', {}, LIBELLES_ACTIONS[a.action] ?? a.action), el('td', {}, a.cible),
            el('td', {}, a.details ? detailsLisibles(a.details) : ''),
          ))))
      : el('p', { class: 'aide' }, 'Aucune action pour le moment.'),
  );
}

if (jeton) {
  afficherApp().catch(() => afficherConnexion());
} else {
  afficherConnexion();
}
