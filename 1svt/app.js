/* Révisions — flash cards avec boîtes de Leitner.
   Les cartes viennent de cartes.json (généré par FlashCards).
   La progression de l'élève reste dans ce téléphone (localStorage) : rien n'est envoyé nulle part. */
"use strict";

// Boîte → nombre de jours avant de revoir la carte
const INTERVALLES = { 1: 1, 2: 3, 3: 7, 4: 14, 5: 30 };
const BOITE_MAX = 5;
const BOITE_SUE = 4;            // à partir de cette boîte, la carte compte comme « bien sue »
const CARTES_PAR_SEANCE = 20;   // séances courtes (sans compter les cartes ratées qui reviennent)
const PAQUET_EN_PLUS = 10;      // nouvelles cartes ajoutées par « Apprendre … cartes de plus »

let DONNEES = null;   // contenu de cartes.json
let CARTES = [];      // [{id, t, c, n, q, r}]
let CLE = "";         // préfixe des clés localStorage (une appli par niveau)
let prog = {};        // {id: {b: boîte, d: jour où la revoir}}
let sel = {};         // {themes: {nom: {on, de, a, exclus: [chapitres]}}, nouvellesParJour}
let jour = {};        // {j: n° du jour, nouv: nouvelles cartes vues aujourd'hui, avance: [ids révisés en avance]}
let jourAffiche = 0;  // jour montré par l'accueil : l'appli reste souvent ouverte jusqu'au lendemain
let seance = null;    // {file: [ids], faites, total, echecs: Set, ok, moyen, ko}

const $ = (id) => document.getElementById(id);

// ─────────── Dates (jours locaux) ───────────
function aujourdhui() {
  const d = new Date();
  return Math.floor((d.getTime() - d.getTimezoneOffset() * 60000) / 86400000);
}
function dateLisible(j) {
  const d = new Date(j * 86400000);
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

// ─────────── Stockage ───────────
function lire(nom, defaut) {
  try { const v = localStorage.getItem(CLE + nom); return v ? JSON.parse(v) : defaut; }
  catch (e) { return defaut; }
}
function ecrire(nom, valeur) {
  try { localStorage.setItem(CLE + nom, JSON.stringify(valeur)); } catch (e) { /* stockage plein ou bloqué */ }
}
function sauver() { ecrire("prog", prog); ecrire("sel", sel); ecrire("jour", jour); }

// ─────────── Thèmes et sélection ───────────
function themesDansLordre() {
  const ordre = [];
  const vus = new Map();
  for (const c of CARTES) {
    if (!vus.has(c.t)) { vus.set(c.t, { nom: c.t, cartes: [], chapitres: [] }); ordre.push(vus.get(c.t)); }
    const th = vus.get(c.t);
    th.cartes.push(c);
    if (c.c && !th.chapitres.includes(c.c)) th.chapitres.push(c.c);
  }
  return ordre;
}
function reglage(theme) {
  if (!sel.themes[theme]) sel.themes[theme] = { on: false, de: null, a: null, exclus: [] };
  return sel.themes[theme];
}
function estChoisie(c) {
  const r = sel.themes[c.t];
  if (!r || !r.on) return false;
  if (c.c && r.exclus.includes(c.c)) return false;
  if (r.de != null || r.a != null) {
    if (c.n == null) return false;
    const inverses = r.de != null && r.a != null && r.de > r.a;   // « de 20 à 5 » veut dire « de 5 à 20 »
    const de = inverses ? r.a : r.de, a = inverses ? r.de : r.a;
    if (de != null && c.n < de) return false;
    if (a != null && c.n > a) return false;
  }
  return true;
}
const unThemeCoche = () => Object.values(sel.themes).some((r) => r.on);
const cartesChoisies = () => CARTES.filter(estChoisie);
// Titre complet donné par l'export (« Thème 2 : Corps humain et santé ») ; le nom court sert sur les cartes
const nomTheme = (t) => (DONNEES.titres || {})[t] || t || "Sans thème";
const nomCourt = (t) => nomTheme(t).split(" : ")[0];
const pluriel = (n, mot) => n + " " + (n > 1 ? mot.replace(/(\S+)/g, "$1s") : mot);   // « 1 carte choisie », « 20 cartes choisies »

// ─────────── Accueil ───────────
function majJour() {
  const j = aujourdhui();
  if (jour.j !== j) jour = { j, nouv: 0 };
}
function compter() {
  majJour();
  const j = aujourdhui();
  const choisies = cartesChoisies();
  const arevoir = choisies.filter((c) => prog[c.id] && prog[c.id].d <= j).length;
  const nouvellesDispo = choisies.filter((c) => !prog[c.id]).length;
  const restantAujourdhui = Math.max(0, sel.nouvellesParJour + (jour.bonus || 0) - jour.nouv);
  return {
    choisies, arevoir,
    nouvelles: Math.min(nouvellesDispo, restantAujourdhui),
    nouvellesDispo,
    sues: choisies.filter((c) => prog[c.id] && prog[c.id].b >= BOITE_SUE).length,
  };
}
function afficherAccueil() {
  montrer("ecran-accueil");
  const n = compter();
  jourAffiche = aujourdhui();
  $("nb-arevoir").textContent = n.arevoir;
  $("nb-nouvelles").textContent = n.nouvelles;
  $("nb-sues").textContent = n.sues;

  $("btn-installer").hidden = estInstallee();
  const btn = $("btn-commencer");
  const msg = $("msg-accueil");
  const encore = $("btn-encore");
  // Un seul gros bouton vert à la fois : celui qui sert maintenant
  const aFaire = n.arevoir + n.nouvelles > 0;
  btn.hidden = !aFaire;
  encore.hidden = true;
  $("bilan").hidden = !n.choisies.length;
  principal($("btn-choisir"), !n.choisies.length);
  if (!n.choisies.length) {
    msg.textContent = unThemeCoche() ? "Aucune carte ne correspond. Choisis d'autres numéros ou un autre chapitre 👇"
      : "Commence par choisir tes cartes 👇";
  } else if (!aFaire) {
    const prochaines = n.choisies.filter((c) => prog[c.id]).map((c) => prog[c.id].d);
    msg.textContent = "Bravo, c'est fini pour aujourd'hui !" +
      (prochaines.length ? " Prochaines cartes à revoir : " + dateLisible(Math.min(...prochaines)) + "." : "");
    // Celui qui veut en faire plus n'est jamais bloqué
    if (n.nouvellesDispo > 0) {
      const plus = Math.min(PAQUET_EN_PLUS, n.nouvellesDispo);
      encore.textContent = "➕ Apprendre " + pluriel(plus, "carte") + " de plus";
      encore.onclick = () => { jour.bonus = (jour.bonus || 0) + plus; sauver(); commencer(); };
      encore.hidden = false;
    } else if (prochaines.length) {
      encore.textContent = "🔁 Réviser en avance";
      encore.onclick = () => commencer(true);
      encore.hidden = false;
    }
  } else {
    msg.textContent = "";
  }

  const themesOn = new Set(n.choisies.map((c) => c.t)).size;
  $("resume-selection").textContent = n.choisies.length
    ? pluriel(n.choisies.length, "carte choisie") + " dans " + pluriel(themesOn, "thème")
    : "";
}
function principal(btn, oui) {
  btn.classList.toggle("btn-principal", oui);
  btn.classList.toggle("btn-secondaire", !oui);
}

// ─────────── Choix des cartes ───────────
function afficherChoix() {
  montrer("ecran-choix");
  const liste = $("liste-themes");
  liste.textContent = "";

  // Nombre de nouvelles cartes par jour
  const blocNb = document.createElement("div");
  blocNb.className = "theme";
  blocNb.innerHTML = '<div class="intervalle"><span>Nouvelles cartes par jour :</span> <select id="nb-par-jour"></select></div>';
  liste.appendChild(blocNb);
  const choixNb = blocNb.querySelector("select");
  for (const v of [5, 10, 15, 20, 30]) {
    const o = document.createElement("option");
    o.value = v; o.textContent = v;
    if (v === sel.nouvellesParJour) o.selected = true;
    choixNb.appendChild(o);
  }
  choixNb.className = "btn-retour";
  choixNb.onchange = () => { sel.nouvellesParJour = Number(choixNb.value); };

  for (const th of themesDansLordre()) {
    const r = reglage(th.nom);
    const nums = th.cartes.map((c) => c.n).filter((x) => x != null);
    const bloc = document.createElement("div");
    bloc.className = "theme";

    const tete = document.createElement("div");
    tete.className = "theme-tete";
    const lab = document.createElement("label");
    const coche = document.createElement("input");
    coche.type = "checkbox";
    coche.checked = r.on;
    lab.append(coche, document.createTextNode(nomTheme(th.nom)));
    const nb = document.createElement("span");
    nb.className = "theme-nb";
    nb.textContent = pluriel(th.cartes.length, "carte");
    tete.append(lab, nb);
    bloc.appendChild(tete);

    const details = document.createElement("div");
    details.className = "theme-details";
    details.hidden = !r.on;

    if (nums.length) {
      const min = Math.min(...nums), max = Math.max(...nums);
      const inter = document.createElement("div");
      inter.className = "intervalle";
      const de = champNumero(r.de, min, max), a = champNumero(r.a, min, max);
      inter.append("N° de", de, "à", a);
      const aide = document.createElement("span");
      aide.className = "discret";
      aide.textContent = "Laisse vide pour toutes les cartes (" + min + " à " + max + ").";
      inter.appendChild(aide);
      de.oninput = () => { r.de = lireNumero(de); majTotal(); };
      a.oninput = () => { r.a = lireNumero(a); majTotal(); };
      details.appendChild(inter);
    }

    if (th.chapitres.length > 1) {
      for (const chap of th.chapitres) {
        const ligne = document.createElement("div");
        ligne.className = "chapitre";
        const l = document.createElement("label");
        const cc = document.createElement("input");
        cc.type = "checkbox";
        cc.checked = !r.exclus.includes(chap);
        cc.onchange = () => {
          r.exclus = r.exclus.filter((x) => x !== chap);
          if (!cc.checked) r.exclus.push(chap);
          majTotal();
        };
        l.append(cc, document.createTextNode(chap[0].toUpperCase() + chap.slice(1)));
        ligne.appendChild(l);
        details.appendChild(ligne);
      }
    }
    if (details.childNodes.length) bloc.appendChild(details);

    coche.onchange = () => { r.on = coche.checked; details.hidden = !r.on; majTotal(); };
    liste.appendChild(bloc);
  }
  majTotal();
}
function champNumero(valeur, min, max) {
  const i = document.createElement("input");
  i.type = "number"; i.inputMode = "numeric"; i.min = min; i.max = max;
  i.placeholder = "–";
  if (valeur != null) i.value = valeur;
  return i;
}
function lireNumero(champ) {
  const v = parseInt(champ.value, 10);
  return Number.isFinite(v) ? v : null;
}
function majTotal() {
  const n = cartesChoisies().length;
  const vide = !n && unThemeCoche();
  $("total-choix").textContent = vide ? "Aucune carte ne correspond : change les numéros ou coche un chapitre." : pluriel(n, "carte choisie");
  $("total-choix").classList.toggle("alerte", vide);
}

// ─────────── Séance ───────────
function melanger(t) {
  for (let i = t.length - 1; i > 0; i--) {
    const k = Math.floor(Math.random() * (i + 1));
    [t[i], t[k]] = [t[k], t[i]];
  }
  return t;
}
function commencer(enAvance) {
  const n = compter();
  const j = aujourdhui();
  // Cartes à revoir : les plus en retard et les moins sues d'abord, puis mélangées par petits paquets.
  // « Réviser en avance » : les cartes déjà vues dont la date de révision est la plus proche,
  // en gardant pour la fin celles déjà révisées en avance aujourd'hui.
  const passage = (c) => (enAvance === true && jour.avance ? jour.avance.indexOf(c.id) : -1);
  const arevoir = n.choisies.filter((c) => prog[c.id] && (enAvance === true || prog[c.id].d <= j))
    .sort((x, y) => (passage(x) - passage(y)) || (prog[x.id].d - prog[y.id].d) || (prog[x.id].b - prog[y.id].b))
    .slice(0, CARTES_PAR_SEANCE);
  melanger(arevoir);
  // Nouvelles cartes : dans l'ordre des thèmes et des numéros
  const place = Math.max(0, CARTES_PAR_SEANCE - arevoir.length);
  const nouvelles = n.choisies.filter((c) => !prog[c.id]).slice(0, Math.min(n.nouvelles, place));
  // On glisse une nouvelle carte toutes les 2 cartes à revoir
  const file = [];
  let iN = 0;
  arevoir.forEach((c, i) => { file.push(c.id); if (i % 2 === 1 && iN < nouvelles.length) file.push(nouvelles[iN++].id); });
  while (iN < nouvelles.length) file.push(nouvelles[iN++].id);
  if (!file.length) return;

  seance = { file, faites: 0, total: file.length, echecs: new Set(), ok: 0, moyen: 0, ko: 0 };
  montrer("ecran-revision");
  afficherCarte();
}
function carteParId(id) { return CARTES.find((c) => c.id === id); }

function afficherCarte() {
  const c = carteParId(seance.file[0]);
  const carte = $("carte");
  carte.classList.remove("retournee");
  $("zone-boutons").classList.add("cache");
  carte.classList.remove("anim");
  $("carte-theme").textContent = nomCourt(c.t) + (c.n != null ? " · n° " + c.n : "");
  $("carte-question").textContent = c.q;
  $("carte-reponse").textContent = c.r;
  if ($("carte-rappel")) $("carte-rappel").textContent = c.q;
  $("carte-question").classList.toggle("long", c.q.length > 140);
  $("carte-reponse").classList.toggle("long", c.r.length > 180);
  for (const f of carte.querySelectorAll(".face")) f.scrollTop = 0;
  const reste = seance.file.length;
  $("progression").textContent = "Encore " + reste + " carte" + (reste > 1 ? "s" : "");
  $("jauge-remplie").style.width = Math.round(100 * seance.faites / (seance.faites + reste)) + "%";
}
function retourner() {
  if (!seance) return;
  const carte = $("carte");
  if (carte.classList.contains("retournee") || carte.classList.contains("anim")) return;
  carte.classList.add("anim");
  setTimeout(() => {           // à mi-course, la carte est « de profil » : on change de face
    carte.classList.add("retournee");
    $("zone-boutons").classList.remove("cache");
  }, 180);
  setTimeout(() => carte.classList.remove("anim"), 380);
}
function noter(note) {
  if (!seance || !$("carte").classList.contains("retournee")) return;
  const id = seance.file.shift();
  const j = aujourdhui();
  const p = prog[id];
  if (!p && !seance.echecs.has(id)) jour.nouv += 1;   // nouvelle carte vue pour la 1re fois
  const boite = p ? p.b : 1;

  if (note === 0) {                       // Pas du tout : boîte 1, et elle revient dans cette séance
    seance.ko += 1;
    seance.echecs.add(id);
    prog[id] = { b: 1, d: j };
    seance.file.splice(Math.min(3, seance.file.length), 0, id);
  } else if (note === 2 && p && p.d > j) {   // réussie avant la date prévue : elle garde sa boîte et sa date
    seance.faites += 1;                      // (sinon, trois tours de suite suffiraient pour « bien sue »)
    seance.ok += 1;
    jour.avance = (jour.avance || []).filter((x) => x !== id).concat(id);
  } else {
    seance.faites += 1;
    let b;
    if (seance.echecs.has(id)) b = 1;                       // ratée tout à l'heure : on la revoit demain
    else if (note === 2) b = p ? Math.min(BOITE_MAX, boite + 1) : 2;   // Facilement : boîte suivante
    else b = Math.max(1, boite - 1);                        // Pas trop : boîte précédente
    if (note === 2) seance.ok += 1; else seance.moyen += 1;
    prog[id] = { b, d: j + INTERVALLES[b] };
  }
  sauver();
  if (seance.file.length) afficherCarte();
  else finir();
}
function finir() {
  const s = seance;
  seance = null;
  // Compteur anonyme « séance terminée », par niveau (rien sur l'élève)
  if (window.goatcounter && window.goatcounter.count) {
    window.goatcounter.count({ path: "seance-terminee-" + DONNEES.cle, title: "Séance terminée " + DONNEES.niveau, event: true });
  }
  montrer("ecran-fin");
  $("fin-detail").textContent = pluriel(s.faites, "carte révisée") + ". " +
    (s.ko ? "Les cartes ratées reviendront demain." : "Aucune carte ratée, bravo !");
}

// ─────────── Sauvegarde dans un fichier (changement de téléphone) ───────────
function afficherSauvegarde() { montrer("ecran-sauvegarde"); $("msg-sauvegarde").textContent = ""; }
async function enregistrerProgression() {
  const msg = $("msg-sauvegarde");
  if (!Object.keys(prog).length) { msg.textContent = "Rien à enregistrer : fais d'abord une séance."; return; }
  const date = new Date(aujourdhui() * 86400000).toISOString().slice(0, 10);
  const nom = "mes-cartes-" + DONNEES.cle + "-" + date + ".json";
  const f = new File([JSON.stringify({ appli: "revisions", version: 1, cle: DONNEES.cle, niveau: DONNEES.niveau, date, prog, sel })],
    nom, { type: "application/json" });
  // iPhone : depuis l'icône, un téléchargement ordinaire n'aboutit pas toujours ; on passe par le menu Partager
  if (estIphone && navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); msg.textContent = "C'est fait. Garde bien ce fichier."; return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(f); a.download = nom;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  msg.textContent = "Fichier enregistré : " + nom + ". Garde-le bien.";
}
const objet = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
const nombreOuRien = (x) => (Number.isFinite(x) ? x : null);
async function reprendreProgression(champ) {
  const f = champ.files[0], msg = $("msg-sauvegarde");
  if (!f) return;
  try {
    const lu = JSON.parse(await f.text());
    if (lu.appli !== "revisions") throw new Error();
    if (lu.cle !== DONNEES.cle) { msg.textContent = "Cette sauvegarde est pour un autre niveau : " + lu.niveau + "."; return; }
    // Carte connue des deux côtés : on garde la révision la plus récente
    const vue = (p) => p.d - INTERVALLES[p.b];
    let nb = 0;
    for (const [id, p] of Object.entries(objet(lu.prog))) {
      if (!p || !INTERVALLES[p.b] || !Number.isFinite(p.d)) continue;
      nb += 1;
      if (!prog[id] || vue(p) > vue(prog[id])) prog[id] = { b: p.b, d: p.d };
    }
    if (!unThemeCoche()) {      // rien de choisi ici : on reprend aussi le choix des cartes
      for (const [nom, r] of Object.entries(objet(objet(lu.sel).themes))) {
        sel.themes[nom] = { on: !!objet(r).on, de: nombreOuRien(objet(r).de), a: nombreOuRien(objet(r).a), exclus: Array.isArray(objet(r).exclus) ? r.exclus : [] };
      }
      if ([5, 10, 15, 20, 30].includes(objet(lu.sel).nouvellesParJour)) sel.nouvellesParJour = lu.sel.nouvellesParJour;
    }
    sauver();
    msg.textContent = "C'est fait : " + pluriel(nb, "carte retrouvée") + ".";
  } catch (e) { msg.textContent = "Ce fichier n'est pas une sauvegarde de cette appli."; }
  finally { champ.value = ""; }
}

// ─────────── Textes ───────────
function afficherTexte(titre, html) {
  montrer("ecran-texte");
  $("texte-titre").textContent = titre;
  $("texte-contenu").innerHTML = html;
}
// ─────────── Sondage (affiché seulement quand le professeur le décide) ───────────
// Le fichier ../sondage.json est commun à tous les niveaux et se modifie directement sur GitHub :
// « lien » vide = rien n'est affiché. L'appli le relit à chaque ouverture.
async function verifierSondage() {
  let s;
  try {
    const rep = await fetch("../sondage.json", { cache: "no-cache" });
    if (!rep.ok) return;
    s = await rep.json();
  } catch (e) { return; }
  const lien = String(s.lien || "").trim();
  const niveaux = Array.isArray(s.niveaux) ? s.niveaux.map(String) : [];
  const pourMoi = !niveaux.length || niveaux.includes(DONNEES.cle) || niveaux.includes(DONNEES.niveau);
  if (!/^https:\/\//.test(lien) || !pourMoi || lire("sondageFait", "") === lien) return;
  $("sondage-texte").textContent = s.texte || "Ton professeur te pose quelques questions.";
  $("sondage-lien").href = lien;
  $("sondage-fait").onclick = () => { ecrire("sondageFait", lien); $("bandeau-sondage").hidden = true; };
  $("bandeau-sondage").hidden = false;
}

// ─────────── Installation sur l'écran d'accueil ───────────
let invitationAndroid = null;   // fournie par Chrome sur Android : permet un vrai bouton « Installer »
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); invitationAndroid = e; });
window.addEventListener("appinstalled", () => { invitationAndroid = null; $("btn-installer").hidden = true; });

const estInstallee = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const ua = navigator.userAgent;
const estIphone = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const estAndroid = /Android/.test(ua);
const ICONE_PARTAGE = '<svg class="icone-partage" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
  'stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg>';
const liste = (etapes) => '<ol class="etapes">' +
  etapes.map((t, i) => `<li><span class="num">${i + 1}</span><span>${t}</span></li>`).join("") + "</ol>";

function etapeInstallation() {
  let texte;
  if (estIphone) {
    const autreNavigateur = /CriOS|FxiOS|EdgiOS/.test(ua);
    texte = (autreNavigateur ? '<p class="attention">Ouvre d\'abord cette page avec <b>Safari</b>.</p>' : "") +
      liste([
        "Touche le bouton <b>Partager</b> " + ICONE_PARTAGE + " (en bas de l'écran). Tu ne le vois pas ? Touche d'abord <b>•••</b>.",
        "Descends et touche <b>Sur l'écran d'accueil</b>.",
        "Touche <b>Ajouter</b> (en haut à droite).",
      ]) +
      '<p class="attention">Ensuite, ouvre toujours l\'appli avec <b>son icône</b>. Sinon, tu perds ta progression.</p>';
  } else if (estAndroid) {
    texte = invitationAndroid
      ? "<p>Touche le bouton vert <b>📲 Installer</b> ci-dessous.</p>"
      : liste([
          "Touche le menu <b>⋮</b> (en haut à droite).",
          "Touche <b>Installer l'application</b> ou <b>Ajouter à l'écran d'accueil</b>.",
          "Touche <b>Installer</b> (ou <b>Ajouter</b>).",
        ]);
    texte += "<p>L'icône apparaît avec tes autres applis.</p>";
  } else {
    texte = "<p>Ouvre cette adresse <b>sur ton téléphone</b> :</p><p><b>" + location.href.split("?")[0].split("#")[0] + "</b></p>";
  }
  return { emoji: "📲", titre: "Mets l'appli sur ton téléphone", texte, installation: true };
}

const ETAPES_UTILISATION = [
  { image: '<b class="faux-bouton">📚 Choisir mes cartes</b>', titre: "Choisis tes cartes",
    texte: liste(["Touche ce bouton sur l'accueil.", "Coche le thème demandé par ton professeur.", "Touche <b>✔ Valider</b>."]) },
  { image: '<div class="mini-cartes"><span>Question</span>👉<span class="dos">Réponse</span></div>', titre: "Fais une carte",
    texte: liste(["Lis la question.", "Cherche la réponse <b>dans ta tête</b> ou à voix haute.", "Touche la carte. La réponse apparaît."]) },
  { emoji: "🤔", titre: "Tu avais trouvé ?",
    texte: "<p>Sois honnête. Personne ne voit tes réponses.</p><div class=\"exemple-note\">" +
      "<div><span class=\"pastille rouge\">✗ Pas du tout</span>la carte revient tout de suite.</div>" +
      "<div><span class=\"pastille orange\">~ Pas trop</span>elle revient bientôt.</div>" +
      "<div><span class=\"pastille vert\">✓ Facilement</span>elle revient dans longtemps.</div></div>" },
  { emoji: "📅", titre: "Un peu chaque jour",
    texte: "<p>Reviens <b>demain</b>. 5 minutes suffisent.</p><p>L'appli te redonne les cartes au bon moment.</p>" },
];
// Seulement dans « Comment ça marche ? », pour garder un premier lancement court
const ETAPES_EN_PLUS = [
  { emoji: "🔢", titre: "Les nombres de l'accueil",
    texte: '<div class="exemple-note"><div><span class="pastille neutre">à revoir</span>cartes à refaire aujourd\'hui.</div>' +
      '<div><span class="pastille neutre">nouvelles</span>cartes jamais vues.</div>' +
      '<div><span class="pastille neutre">bien sues</span>cartes réussies plusieurs fois.</div></div>' },
  { emoji: "➕", titre: "Tu veux en faire plus ?",
    texte: "<p>À la fin de la séance, retourne à l'accueil.</p><p>Touche <b>➕ Apprendre des cartes de plus</b>.</p>" },
  { emoji: "💾", titre: "Tu changes de téléphone ?",
    texte: "<p>Touche <b>Ma sauvegarde</b>, en bas de l'accueil.</p>" },
];

let guide = null;   // {etapes, i}
function ouvrirGuide(premierLancement) {
  const etapes = (estInstallee() ? [] : [etapeInstallation()]).concat(ETAPES_UTILISATION, premierLancement === true ? [] : ETAPES_EN_PLUS);
  guide = { etapes, i: 0 };
  montrer("ecran-guide");
  afficherEtape();
}
function ouvrirInstallation() {
  guide = { etapes: [etapeInstallation()], i: 0 };
  montrer("ecran-guide");
  afficherEtape();
}
function afficherEtape() {
  const e = guide.etapes[guide.i];
  const derniere = guide.i === guide.etapes.length - 1;
  $("guide-emoji").classList.toggle("image", !!e.image);
  if (e.image) $("guide-emoji").innerHTML = e.image; else $("guide-emoji").textContent = e.emoji;
  $("guide-titre").textContent = e.titre;
  $("guide-texte").innerHTML = e.texte;
  $("guide-etape").textContent = guide.etapes.length > 1 ? "Étape " + (guide.i + 1) + " sur " + guide.etapes.length : "";
  $("guide-points").innerHTML = guide.etapes.length > 1
    ? guide.etapes.map((_, k) => `<span class="${k === guide.i ? "actif" : ""}"></span>`).join("") : "";
  const btn = $("guide-suivant");
  if (e.installation && invitationAndroid) {
    btn.textContent = "📲 Installer";
  } else {
    btn.textContent = derniere ? "C'est parti !" : "Suivant ›";
  }
  $("guide-passer").textContent = derniere ? "‹ Retour" : "Passer";
}
async function guideSuivant() {
  const e = guide.etapes[guide.i];
  if (e.installation && invitationAndroid) {
    invitationAndroid.prompt();
    await invitationAndroid.userChoice.catch(() => {});
    invitationAndroid = null;
  }
  if (guide.i < guide.etapes.length - 1) { guide.i += 1; afficherEtape(); window.scrollTo(0, 0); }
  else fermerGuide();
}
function fermerGuide() {
  guide = null;
  ecrire("guideVu", true);
  history.back();
}
const CONFIDENTIALITE = `
<p>Cette appli ne collecte <b>aucune donnée personnelle</b> : pas de compte, pas de nom, pas de publicité, pas de cookies.</p>
<p>Un <b>compteur de visites anonyme</b> (GoatCounter) compte seulement combien de fois l'appli est ouverte et combien de séances sont terminées, par niveau. Il n'enregistre ni ton nom, ni ton adresse IP, ni ce que tu réponds.</p>
<p>Ta progression est enregistrée <b>uniquement dans ce téléphone</b>. Personne d'autre ne la voit, pas même ton professeur.</p>
<p>Si tu effaces les données du navigateur, désinstalles l'appli ou changes de téléphone, ta progression est perdue. Pour la garder, touche <b>Ma sauvegarde</b> sur l'accueil.</p>
<p>Si ton professeur propose un sondage, il s'ouvre sur un autre site. C'est toi qui choisis d'y répondre.</p>
<p>L'appli est hébergée par GitHub (GitHub Pages). Comme tout hébergeur de site, GitHub reçoit l'adresse IP des appareils qui téléchargent l'appli.</p>`;

// ─────────── Navigation ───────────
function montrer(id) {
  for (const e of document.querySelectorAll(".ecran")) e.hidden = e.id !== id;
  window.scrollTo(0, 0);
  if (id !== "ecran-accueil" && history.state !== "sous-ecran") history.pushState("sous-ecran", "");
}
function retourAccueil() {
  if (!$("ecran-choix").hidden) sauver();
  seance = null;
  afficherAccueil();
}
window.addEventListener("popstate", retourAccueil);

function brancher() {
  $("btn-commencer").onclick = commencer;
  $("btn-choisir").onclick = afficherChoix;
  $("btn-valider-choix").onclick = () => { sauver(); history.back(); };
  $("btn-quitter").onclick = () => history.back();
  for (const b of document.querySelectorAll("[data-retour]")) b.onclick = () => history.back();
  $("btn-aide").onclick = ouvrirGuide;
  $("btn-installer").onclick = ouvrirInstallation;
  $("guide-suivant").onclick = guideSuivant;
  $("guide-passer").onclick = fermerGuide;
  $("btn-confidentialite").onclick = () => afficherTexte("Confidentialité", CONFIDENTIALITE);
  if ($("btn-sauvegarde")) {
    $("btn-sauvegarde").onclick = afficherSauvegarde;
    $("btn-enregistrer").onclick = enregistrerProgression;
    $("btn-reprendre").onclick = () => $("fichier-sauvegarde").click();
    $("fichier-sauvegarde").onchange = (e) => reprendreProgression(e.target);
  }
  $("carte").onclick = retourner;
  for (const b of document.querySelectorAll(".btn-note")) b.onclick = () => noter(Number(b.dataset.note));
  document.addEventListener("keydown", (e) => {
    if (!seance) return;
    if ((e.key === " " || e.key === "Enter") && e.target.closest && e.target.closest("button")) return;   // le bouton choisi au clavier
    if (e.key === " " || e.key === "Enter") { e.preventDefault(); retourner(); }
    else if (e.key === "1") noter(0);
    else if (e.key === "2") noter(1);
    else if (e.key === "3") noter(2);
  });
}

// ─────────── Démarrage ───────────
async function demarrer() {
  brancher();
  try {
    const rep = await fetch("cartes.json", { cache: "no-cache" });
    DONNEES = await rep.json();
  } catch (e) {
    $("msg-accueil").textContent = "Impossible de charger les cartes. Vérifie ta connexion internet.";
    for (const id of ["btn-commencer", "btn-choisir", "bilan"]) $(id).hidden = true;
    return;
  }
  CARTES = DONNEES.cartes || [];
  CLE = "rev_" + (DONNEES.cle || DONNEES.niveau || "") + "_";
  document.title = DONNEES.titre || "Révisions";
  $("titre-appli").textContent = DONNEES.titre || "Révisions";
  $("sous-titre").textContent = CARTES.length + " cartes · mises à jour le " + (DONNEES.maj || "?");

  prog = lire("prog", {});
  sel = lire("sel", {});
  if (!sel.themes) sel.themes = {};
  if (!sel.nouvellesParJour) sel.nouvellesParJour = 10;
  jour = lire("jour", {});
  afficherAccueil();
  if (!lire("guideVu", false)) ouvrirGuide(true);   // premier lancement : le guide pas à pas
  verifierSondage();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    if (!$("ecran-accueil").hidden && jourAffiche !== aujourdhui()) afficherAccueil();   // rouverte un autre jour
    verifierSondage();
  });

  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
demarrer();
