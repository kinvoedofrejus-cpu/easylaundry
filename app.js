/* =========================================================
   EasyLaundry — logique applicative
   ========================================================= */

/* =========================================================
   BASE DE DONNEES LOCALE (localStorage)
   ========================================================= */
const CLE_STOCKAGE = "easylaundry_db_v1";

function hashSimple(texte){
  let h = 0;
  for(let i=0;i<texte.length;i++){
    h = (Math.imul(31,h) + texte.charCodeAt(i))|0;
  }
  return "h" + h.toString(16) + "_" + texte.length;
}

function baseParDefaut(){
  const maintenant = new Date().toISOString();
  return {
    parametres: { nom_boutique: "Ma Blanchisserie", ifu: "", contact: "", adresse: "", seuil_retard: 2 },
    licence: { activee:false },
    utilisateurs: [
      {id:1, nom_utilisateur:"admin", mdp_hash:hashSimple("admin123"), role:"admin", nom_complet:"Administrateur", actif:true, date_creation:maintenant},
      {id:2, nom_utilisateur:"agent1", mdp_hash:hashSimple("agent123"), role:"agent", nom_complet:"Agent 1", actif:true, date_creation:maintenant}
    ],
    services: [
      {id:1, nom:"Lavage & repassage - Chemise", type:"piece", prix:500, actif:true},
      {id:2, nom:"Lavage & repassage - Pantalon", type:"piece", prix:700, actif:true},
      {id:3, nom:"Nettoyage à sec - Costume", type:"piece", prix:3000, actif:true},
      {id:4, nom:"Lavage au kilo", type:"kg", prix:1000, actif:true},
      {id:5, nom:"Repassage seul (pièce)", type:"piece", prix:300, actif:true}
    ],
    clients: [],
    commandes: [],
    depenses: [],
    compteurs: {utilisateur:3, service:6, client:1, commande:1, depense:1}
  };
}

let DB = null;

function migrerDB(){
  if(DB.licence && DB.licence.activee && DB.licence.expiration===undefined){
    // Licence activée avant l'introduction du contrôle d'expiration : on la considère illimitée.
    DB.licence.expiration = "ILLIM";
  }
  if(!DB.parametres) DB.parametres = { nom_boutique: "Ma Blanchisserie", ifu: "", contact: "", adresse: "", seuil_retard: 2 };
  if(DB.parametres.ifu===undefined) DB.parametres.ifu = "";
  if(DB.parametres.contact===undefined) DB.parametres.contact = "";
  if(DB.parametres.adresse===undefined) DB.parametres.adresse = "";
  if(DB.parametres.seuil_retard===undefined) DB.parametres.seuil_retard = 2;
  if(!DB.services) DB.services = [];
  if(!DB.clients) DB.clients = [];
  if(!DB.commandes) DB.commandes = [];
  if(!DB.depenses) DB.depenses = [];
  if(!DB.compteurs.depense) DB.compteurs.depense = 1;
  if(!DB.compteurs.service) DB.compteurs.service = (DB.services.length||0)+1;
  if(!DB.compteurs.client) DB.compteurs.client = (DB.clients.length||0)+1;
  if(!DB.compteurs.commande) DB.compteurs.commande = (DB.commandes.length||0)+1;
}

function chargerDB(){
  const brut = localStorage.getItem(CLE_STOCKAGE);
  if(brut){
    try{ DB = JSON.parse(brut); migrerDB(); afficherNomBoutiqueConnexion(); return; }catch(e){ /* corrompu, on recrée */ }
  }
  DB = baseParDefaut();
  sauvegarderDB();
  afficherNomBoutiqueConnexion();
}

function afficherNomBoutiqueConnexion(){
  const el = document.getElementById("nom-boutique-connexion");
  if(el) el.textContent = DB.parametres.nom_boutique || "Ma Blanchisserie";
}

function sauvegarderDB(){
  localStorage.setItem(CLE_STOCKAGE, JSON.stringify(DB));
}

function prochainId(cle){
  const id = DB.compteurs[cle];
  DB.compteurs[cle] = id + 1;
  return id;
}

function formaterMontant(n){
  return Math.round(n).toLocaleString("fr-FR") + " FCFA";
}

function formaterNumeroCommande(id){
  return "CMD-" + String(id).padStart(5,"0");
}

function escapeHtml(s){
  return String(s===undefined||s===null?"":s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}

/* =========================================================
   ETAT DE SESSION
   ========================================================= */
let utilisateurConnecte = null;
let panier = []; // {service_id, nom, type, prix, quantite}
let modePaiementChoisi = "especes";

const LIBELLES_STATUT = { recu:"Reçu", en_cours:"En cours", pret:"Prêt", livre:"Livré" };
const ORDRE_STATUT = ["recu","en_cours","pret","livre"];

/* =========================================================
   CONNEXION
   ========================================================= */
function connexion(){
  const nom = document.getElementById("input-user").value.trim();
  const mdp = document.getElementById("input-pass").value;
  const user = DB.utilisateurs.find(u => u.nom_utilisateur === nom && u.actif && u.mdp_hash === hashSimple(mdp));
  if(user){
    utilisateurConnecte = user;
    document.getElementById("ecran-connexion").style.display = "none";
    document.getElementById("app").style.display = "block";
    document.getElementById("nom-utilisateur-connecte").textContent = user.nom_complet;
    document.getElementById("role-utilisateur-connecte").textContent = user.role;
    document.getElementById("nom-boutique-barre").textContent = DB.parametres.nom_boutique || "";
    construireOnglets();
    rafraichirTout();
  } else {
    document.getElementById("erreur-connexion").textContent = "Nom d'utilisateur ou mot de passe incorrect.";
  }
}

function deconnexion(){
  utilisateurConnecte = null;
  panier = [];
  document.getElementById("input-pass").value = "";
  document.getElementById("erreur-connexion").textContent = "";
  document.getElementById("app").style.display = "none";
  document.getElementById("ecran-connexion").style.display = "flex";
}

document.getElementById("input-pass").addEventListener("keydown", e => { if(e.key==="Enter") connexion(); });

/* =========================================================
   ONGLETS
   ========================================================= */
function construireOnglets(){
  const barre = document.getElementById("barre-onglets");
  const estAdmin = utilisateurConnecte.role === "admin";
  document.getElementById("zone-sauvegarde").style.display = estAdmin ? "inline-flex" : "none";
  const onglets = [
    {id:"commandes", label:"🧺 Nouvelle commande", visible:true},
    {id:"suivi", label:"📋 Suivi", visible:true},
    {id:"alertes", label:"⚠️ En attente", visible:true},
    {id:"produits", label:"🏷️ Services & Tarifs", visible:estAdmin},
    {id:"fournisseurs", label:"👥 Clients", visible:true},
    {id:"rapports", label:"📊 Rapports", visible:estAdmin},
    {id:"utilisateurs", label:"👤 Utilisateurs", visible:estAdmin},
    {id:"parametres", label:"⚙️ Paramètres", visible:estAdmin}
  ];
  barre.innerHTML = "";
  onglets.filter(o=>o.visible).forEach((o,i)=>{
    const btn = document.createElement("button");
    btn.className = "onglet" + (i===0 ? " actif" : "");
    btn.textContent = o.label;
    btn.onclick = () => allerA(o.id);
    btn.dataset.onglet = o.id;
    barre.appendChild(btn);
  });
  allerA("commandes");
}

function allerA(idVue){
  document.querySelectorAll(".vue").forEach(v=>v.classList.remove("active"));
  document.getElementById("vue-"+idVue).classList.add("active");
  document.querySelectorAll(".onglet").forEach(o=>{
    o.classList.toggle("actif", o.dataset.onglet===idVue);
  });
  if(idVue==="produits") rafraichirProduits();
  if(idVue==="fournisseurs") rafraichirFournisseurs();
  if(idVue==="alertes") rafraichirAlertes();
  if(idVue==="rapports") initRapports();
  if(idVue==="utilisateurs") rafraichirUtilisateurs();
  if(idVue==="parametres") chargerParametres();
  if(idVue==="commandes") rafraichirCommandesJour();
  if(idVue==="suivi") rafraichirSuivi();
}

function rafraichirTout(){
  rafraichirPanier();
  rafraichirCommandesJour();
}

/* =========================================================
   NOUVELLE COMMANDE (panier de services)
   ========================================================= */
document.getElementById("recherche-caisse").addEventListener("keydown", e=>{
  if(e.key==="Enter") rechercherEtAjouter();
});
document.getElementById("recherche-caisse").addEventListener("input", e=>{
  afficherSuggestions(e.target.value.trim());
});

function afficherSuggestions(terme){
  const zone = document.getElementById("suggestions-caisse");
  if(!terme){ zone.innerHTML=""; return; }
  const resultats = DB.services.filter(s => s.actif && s.nom.toLowerCase().includes(terme.toLowerCase())).slice(0,6);
  if(resultats.length===0){ zone.innerHTML=""; return; }
  zone.innerHTML = `<div class="suggestions">` + resultats.map(s=>
    `<div class="suggestion-item" onclick="ajouterAuPanier(${s.id})">
      <span>${escapeHtml(s.nom)}</span>
      <span class="tarif-tag">${formaterMontant(s.prix)} ${s.type==='kg'?'/ kg':'/ pièce'}</span>
    </div>`
  ).join("") + `</div>`;
}

function rechercherEtAjouter(){
  const champ = document.getElementById("recherche-caisse");
  const terme = champ.value.trim();
  if(!terme) return;
  const resultats = DB.services.filter(s => s.actif && s.nom.toLowerCase().includes(terme.toLowerCase()));
  if(resultats.length===1){
    ajouterAuPanier(resultats[0].id);
  } else if(resultats.length>1){
    afficherSuggestions(terme);
    return;
  } else {
    alert("Aucun service correspondant trouvé.");
    return;
  }
  champ.value = "";
  document.getElementById("suggestions-caisse").innerHTML = "";
  champ.focus();
}

function ajouterAuPanier(serviceId){
  const service = DB.services.find(s=>s.id===serviceId);
  if(!service) return;
  const existant = panier.find(l=>l.service_id===serviceId);
  if(existant){
    existant.quantite += (service.type==="kg" ? 1 : 1);
  } else {
    panier.push({ service_id: service.id, nom: service.nom, type: service.type, prix: service.prix, quantite: 1 });
  }
  document.getElementById("recherche-caisse").value = "";
  document.getElementById("suggestions-caisse").innerHTML = "";
  rafraichirPanier();
}

function modifierQuantitePanier(index, valeur){
  const q = parseFloat(valeur);
  if(isNaN(q) || q<=0){ panier[index].quantite = panier[index].type==="kg" ? 0.1 : 1; }
  else { panier[index].quantite = q; }
  rafraichirPanier();
}

function retirerDuPanier(index){
  panier.splice(index,1);
  rafraichirPanier();
}

function calculerTotalPanier(){
  return panier.reduce((s,l)=> s + l.prix*l.quantite, 0);
}

function rafraichirPanier(){
  const corps = document.getElementById("corps-panier");
  if(panier.length===0){
    corps.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--texte-clair);">Aucun service ajouté</td></tr>`;
  } else {
    corps.innerHTML = panier.map((l,i)=>`
      <tr>
        <td>${escapeHtml(l.nom)}</td>
        <td>${formaterMontant(l.prix)} ${l.type==='kg'?'/kg':'/pièce'}</td>
        <td>
          <div class="qte-stepper">
            <input type="number" step="${l.type==='kg'?'0.1':'1'}" min="${l.type==='kg'?'0.1':'1'}" value="${l.quantite}" oninput="modifierQuantitePanier(${i}, this.value)">
          </div>
        </td>
        <td>${formaterMontant(l.prix*l.quantite)}</td>
        <td><button class="action-lien danger" onclick="retirerDuPanier(${i})">Retirer</button></td>
      </tr>
    `).join("");
  }
  const total = calculerTotalPanier();
  document.getElementById("total-caisse").textContent = formaterMontant(total);
  calculerMonnaie();
}

function choisirModePaiement(mode){
  modePaiementChoisi = mode;
  document.querySelectorAll("#modes-paiement .mode-btn").forEach(b=>{
    b.classList.toggle("selectionne", b.dataset.mode===mode);
  });
  const champMontant = document.getElementById("montant-recu");
  if(mode==="du"){
    champMontant.value = "";
    champMontant.disabled = true;
  } else {
    champMontant.disabled = false;
  }
  calculerMonnaie();
}

function calculerMonnaie(){
  const total = calculerTotalPanier();
  const recu = parseFloat(document.getElementById("montant-recu").value) || 0;
  const zone = document.getElementById("monnaie-rendue");
  if(modePaiementChoisi==="du"){
    zone.textContent = "Montant à régler au retrait : " + formaterMontant(total);
    return;
  }
  if(recu<=0){ zone.textContent=""; return; }
  const diff = recu - total;
  if(diff>=0){ zone.textContent = "Monnaie à rendre : " + formaterMontant(diff); }
  else { zone.textContent = "Reste à payer : " + formaterMontant(-diff); }
}

function rechercherClientAuto(){
  const tel = document.getElementById("commande-client-telephone").value.trim();
  const zone = document.getElementById("suggestion-client");
  if(tel.length<3){ zone.innerHTML=""; return; }
  const client = DB.clients.find(c => c.telephone && c.telephone.replace(/\s/g,"")===tel.replace(/\s/g,""));
  if(client){
    zone.innerHTML = `<p style="font-size:12.5px;color:var(--sauge,#16a34a);margin:0 0 10px 0;">Client existant : ${escapeHtml(client.nom)} — ${client.commandes_count||''}</p>`;
    if(!document.getElementById("commande-client-nom").value.trim()){
      document.getElementById("commande-client-nom").value = client.nom;
    }
  } else {
    zone.innerHTML = "";
  }
}

function obtenirOuCreerClient(nom, telephone){
  let client = DB.clients.find(c => c.telephone && telephone && c.telephone.replace(/\s/g,"")===telephone.replace(/\s/g,""));
  if(client){
    if(nom) client.nom = nom;
    return client;
  }
  client = { id: prochainId("client"), nom: nom||"Client", telephone: telephone||"", adresse:"", actif:true, date_creation:new Date().toISOString() };
  DB.clients.push(client);
  return client;
}

function validerCommande(){
  const nomClient = document.getElementById("commande-client-nom").value.trim();
  const telClient = document.getElementById("commande-client-telephone").value.trim();
  if(!nomClient || !telClient){
    alert("Merci de renseigner le nom et le téléphone du client.");
    return;
  }
  if(panier.length===0){
    alert("Ajoutez au moins un service à la commande.");
    return;
  }
  const client = obtenirOuCreerClient(nomClient, telClient);
  const total = calculerTotalPanier();
  const recu = modePaiementChoisi==="du" ? 0 : (parseFloat(document.getElementById("montant-recu").value) || 0);
  const maintenant = new Date().toISOString();

  const commande = {
    id: prochainId("commande"),
    client_id: client.id,
    client_nom: client.nom,
    client_telephone: client.telephone,
    date_creation: maintenant,
    statut: "recu",
    historique_statuts: [{statut:"recu", date:maintenant}],
    articles: panier.map(l => ({ service_id:l.service_id, nom:l.nom, type:l.type, quantite:l.quantite, prix_unitaire:l.prix, sous_total: l.prix*l.quantite })),
    total: total,
    paiement: {
      statut: modePaiementChoisi==="du" ? "du" : (recu>=total ? "paye" : "partiel"),
      mode: modePaiementChoisi,
      montant_recu: recu
    },
    utilisateur_id: utilisateurConnecte.id
  };
  DB.commandes.push(commande);
  sauvegarderDB();

  panier = [];
  document.getElementById("commande-client-nom").value = "";
  document.getElementById("commande-client-telephone").value = "";
  document.getElementById("montant-recu").value = "";
  document.getElementById("suggestion-client").innerHTML = "";
  choisirModePaiement("especes");
  rafraichirPanier();
  rafraichirCommandesJour();

  if(confirm("Commande " + formaterNumeroCommande(commande.id) + " créée. Imprimer le ticket maintenant ?")){
    imprimerTicketCommande(commande.id);
  }
}

function annulerCommande(){
  if(panier.length>0 && !confirm("Annuler la commande en cours de saisie ?")) return;
  panier = [];
  document.getElementById("commande-client-nom").value = "";
  document.getElementById("commande-client-telephone").value = "";
  document.getElementById("montant-recu").value = "";
  document.getElementById("suggestion-client").innerHTML = "";
  choisirModePaiement("especes");
  rafraichirPanier();
}

/* =========================================================
   LISTES DE COMMANDES (jour, suivi, alertes)
   ========================================================= */
function estAujourdhui(dateIso){
  const d = new Date(dateIso);
  const auj = new Date();
  return d.toDateString()===auj.toDateString();
}

function libellePaiement(commande){
  if(commande.paiement.statut==="du") return "À régler";
  if(commande.paiement.statut==="partiel") return "Partiel";
  return "Payé";
}

function boutonsChangementStatut(commande){
  const idx = ORDRE_STATUT.indexOf(commande.statut);
  const boutons = [];
  if(idx < ORDRE_STATUT.length-1){
    const suivant = ORDRE_STATUT[idx+1];
    boutons.push(`<button class="action-lien" onclick="changerStatutCommande(${commande.id},'${suivant}')">→ ${LIBELLES_STATUT[suivant]}</button>`);
  }
  boutons.push(`<button class="action-lien" onclick="imprimerTicketCommande(${commande.id})">🖨 Ticket</button>`);
  return boutons.join(" ");
}

function rafraichirCommandesJour(){
  const corps = document.getElementById("corps-historique-ventes");
  const dujour = DB.commandes.filter(c=>estAujourdhui(c.date_creation)).sort((a,b)=> new Date(b.date_creation)-new Date(a.date_creation));
  if(dujour.length===0){
    corps.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--texte-clair);">Aucune commande aujourd'hui</td></tr>`;
    return;
  }
  corps.innerHTML = dujour.map(c=>`
    <tr>
      <td>${formaterNumeroCommande(c.id)}</td>
      <td>${escapeHtml(c.client_nom)}</td>
      <td>${new Date(c.date_creation).toLocaleTimeString("fr-FR",{hour:'2-digit',minute:'2-digit'})}</td>
      <td>${formaterMontant(c.total)}</td>
      <td>${libellePaiement(c)}</td>
      <td><span class="badge-statut badge-${c.statut}">${LIBELLES_STATUT[c.statut]}</span></td>
      <td>${boutonsChangementStatut(c)}</td>
    </tr>
  `).join("");
}

function changerStatutCommande(id, nouveauStatut){
  const commande = DB.commandes.find(c=>c.id===id);
  if(!commande) return;
  commande.statut = nouveauStatut;
  commande.historique_statuts.push({statut:nouveauStatut, date:new Date().toISOString()});
  sauvegarderDB();
  rafraichirCommandesJour();
  rafraichirSuivi();
  rafraichirAlertes();
}

function rafraichirSuivi(){
  const corps = document.getElementById("corps-suivi");
  if(!corps) return;
  const filtreStatut = document.getElementById("suivi-filtre-statut").value;
  const recherche = document.getElementById("suivi-recherche").value.trim().toLowerCase();
  let liste = DB.commandes.slice().sort((a,b)=> new Date(b.date_creation)-new Date(a.date_creation));
  if(filtreStatut) liste = liste.filter(c=>c.statut===filtreStatut);
  if(recherche){
    liste = liste.filter(c =>
      formaterNumeroCommande(c.id).toLowerCase().includes(recherche) ||
      c.client_nom.toLowerCase().includes(recherche)
    );
  }
  if(liste.length===0){
    corps.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--texte-clair);">Aucune commande</td></tr>`;
    return;
  }
  corps.innerHTML = liste.map(c=>`
    <tr>
      <td>${formaterNumeroCommande(c.id)}</td>
      <td>${escapeHtml(c.client_nom)}</td>
      <td>${escapeHtml(c.client_telephone)}</td>
      <td>${new Date(c.date_creation).toLocaleString("fr-FR",{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})}</td>
      <td>${formaterMontant(c.total)}</td>
      <td>${libellePaiement(c)}</td>
      <td><span class="badge-statut badge-${c.statut}">${LIBELLES_STATUT[c.statut]}</span></td>
      <td>${boutonsChangementStatut(c)}</td>
    </tr>
  `).join("");
}

function rafraichirAlertes(){
  const zone = document.getElementById("zone-alertes");
  const seuil = DB.parametres.seuil_retard || 2;
  const texteSeuil = document.getElementById("seuil-retard-texte");
  if(texteSeuil) texteSeuil.textContent = seuil + " jour" + (seuil>1?"s":"");

  const enAttente = DB.commandes.filter(c=>c.statut!=="livre").sort((a,b)=> new Date(a.date_creation)-new Date(b.date_creation));
  if(enAttente.length===0){
    zone.innerHTML = `<p style="color:var(--texte-clair);background:#fff;border:1px solid var(--ligne);border-radius:10px;padding:20px;text-align:center;">Aucune commande en attente. 🎉</p>`;
    return;
  }
  const maintenant = new Date();
  zone.innerHTML = `<table>
    <thead><tr><th>N°</th><th>Client</th><th>Téléphone</th><th>Reçu le</th><th>Ancienneté</th><th>Statut</th><th>Actions</th></tr></thead>
    <tbody>` + enAttente.map(c=>{
      const jours = Math.floor((maintenant - new Date(c.date_creation)) / (1000*60*60*24));
      const enRetard = jours >= seuil;
      return `<tr style="${enRetard?'background:var(--alerte-bg);':''}">
        <td>${formaterNumeroCommande(c.id)}</td>
        <td>${escapeHtml(c.client_nom)}</td>
        <td>${escapeHtml(c.client_telephone)}</td>
        <td>${new Date(c.date_creation).toLocaleDateString("fr-FR")}</td>
        <td>${enRetard?'<b style="color:var(--alerte-txt);">':''}${jours} jour${jours>1?'s':''}${enRetard?' ⚠️</b>':''}</td>
        <td><span class="badge-statut badge-${c.statut}">${LIBELLES_STATUT[c.statut]}</span></td>
        <td>${boutonsChangementStatut(c)}</td>
      </tr>`;
    }).join("") + `</tbody></table>`;
}

/* =========================================================
   TICKET DE COMMANDE (impression)
   ========================================================= */
function imprimerTicketCommande(id){
  const c = DB.commandes.find(x=>x.id===id);
  if(!c) return;
  const zone = document.getElementById("zone-ticket-impression");
  const p = DB.parametres;
  zone.innerHTML = `
    <h2>${escapeHtml(p.nom_boutique||"EasyLaundry")}</h2>
    <p style="text-align:center;">${escapeHtml(p.adresse||"")}${p.adresse&&p.contact?" · ":""}${escapeHtml(p.contact||"")}</p>
    <div class="ligne-sep"></div>
    <p><b>Ticket ${formaterNumeroCommande(c.id)}</b></p>
    <p>Date : ${new Date(c.date_creation).toLocaleString("fr-FR")}</p>
    <p>Client : ${escapeHtml(c.client_nom)}</p>
    <p>Téléphone : ${escapeHtml(c.client_telephone)}</p>
    <div class="ligne-sep"></div>
    <table>
      <thead><tr><th style="text-align:left;">Article</th><th style="text-align:right;">Qté</th><th style="text-align:right;">Total</th></tr></thead>
      <tbody>
        ${c.articles.map(a=>`<tr><td>${escapeHtml(a.nom)}</td><td style="text-align:right;">${a.quantite}${a.type==='kg'?'kg':''}</td><td style="text-align:right;">${formaterMontant(a.sous_total)}</td></tr>`).join("")}
      </tbody>
    </table>
    <div class="ligne-sep"></div>
    <p class="total-ticket">Total : ${formaterMontant(c.total)}</p>
    <p style="text-align:right;">Paiement : ${libellePaiement(c)} (${c.paiement.mode})</p>
    <p style="text-align:right;">Statut : ${LIBELLES_STATUT[c.statut]}</p>
    <div class="ligne-sep"></div>
    <p style="text-align:center;">Merci de conserver ce ticket.<br>Il vous sera demandé au retrait.</p>
  `;
  document.body.classList.add("impression-ticket-active");
  window.print();
  const nettoyer = () => {
    document.body.classList.remove("impression-ticket-active");
    window.removeEventListener("afterprint", nettoyer);
  };
  window.addEventListener("afterprint", nettoyer);
  setTimeout(nettoyer, 3000);
}

/* =========================================================
   SERVICES & TARIFS
   ========================================================= */
function rafraichirProduits(){
  const corps = document.getElementById("corps-produits");
  const terme = (document.getElementById("recherche-produits").value||"").trim().toLowerCase();
  let liste = DB.services.slice().sort((a,b)=>a.nom.localeCompare(b.nom));
  if(terme) liste = liste.filter(s=>s.nom.toLowerCase().includes(terme));
  if(liste.length===0){
    corps.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--texte-clair);">Aucun service</td></tr>`;
    return;
  }
  corps.innerHTML = liste.map(s=>`
    <tr>
      <td>${escapeHtml(s.nom)}</td>
      <td>${s.type==='kg'?'Au kilo':'À la pièce'}</td>
      <td>${formaterMontant(s.prix)}</td>
      <td>${s.actif?'Actif':'<span style="color:var(--alerte-txt);">Désactivé</span>'}</td>
      <td>
        <button class="action-lien" onclick="ouvrirModaleProduit(${s.id})">Modifier</button>
        <button class="action-lien ${s.actif?'danger':''}" onclick="basculerActifService(${s.id})">${s.actif?'Désactiver':'Réactiver'}</button>
      </td>
    </tr>
  `).join("");
}

function ouvrirModaleProduit(id){
  document.getElementById("titre-modale-produit").textContent = id ? "Modifier le service" : "Nouveau service";
  document.getElementById("produit-id").value = id||"";
  if(id){
    const s = DB.services.find(x=>x.id===id);
    document.getElementById("produit-nom").value = s.nom;
    document.getElementById("produit-type-tarif").value = s.type;
    document.getElementById("produit-prix-vente").value = s.prix;
  } else {
    document.getElementById("produit-nom").value = "";
    document.getElementById("produit-type-tarif").value = "piece";
    document.getElementById("produit-prix-vente").value = "";
  }
  mettreAJourLabelPrixService();
  document.getElementById("modale-produit").classList.add("active");
}

document.getElementById("produit-type-tarif").addEventListener("change", mettreAJourLabelPrixService);
function mettreAJourLabelPrixService(){
  const type = document.getElementById("produit-type-tarif").value;
  document.getElementById("label-produit-prix").textContent = type==="kg" ? "Prix par kilo (FCFA) *" : "Prix par pièce (FCFA) *";
}

function enregistrerProduit(){
  const id = document.getElementById("produit-id").value;
  const nom = document.getElementById("produit-nom").value.trim();
  const type = document.getElementById("produit-type-tarif").value;
  const prix = parseFloat(document.getElementById("produit-prix-vente").value);
  if(!nom || isNaN(prix) || prix<=0){
    alert("Merci de renseigner un nom et un prix valides.");
    return;
  }
  if(id){
    const s = DB.services.find(x=>x.id===parseInt(id));
    s.nom = nom; s.type = type; s.prix = prix;
  } else {
    DB.services.push({ id: prochainId("service"), nom, type, prix, actif:true });
  }
  sauvegarderDB();
  fermerModale("modale-produit");
  rafraichirProduits();
}

function basculerActifService(id){
  const s = DB.services.find(x=>x.id===id);
  if(!s) return;
  s.actif = !s.actif;
  sauvegarderDB();
  rafraichirProduits();
}

/* =========================================================
   CLIENTS
   ========================================================= */
function rafraichirFournisseurs(){
  const corps = document.getElementById("corps-fournisseurs");
  const champRecherche = document.getElementById("recherche-clients");
  const terme = champRecherche ? (champRecherche.value||"").trim().toLowerCase() : "";
  let liste = DB.clients.slice().sort((a,b)=>a.nom.localeCompare(b.nom));
  if(terme) liste = liste.filter(c=>c.nom.toLowerCase().includes(terme) || (c.telephone||"").includes(terme));
  if(liste.length===0){
    corps.innerHTML = `<tr><td colspan="5" style="text-align:center;color:var(--texte-clair);">Aucun client</td></tr>`;
    return;
  }
  corps.innerHTML = liste.map(c=>{
    const nbCommandes = DB.commandes.filter(cm=>cm.client_id===c.id).length;
    return `
    <tr>
      <td>${escapeHtml(c.nom)}</td>
      <td>${escapeHtml(c.telephone)}</td>
      <td>${escapeHtml(c.adresse||"—")}</td>
      <td>${nbCommandes}</td>
      <td>
        <button class="action-lien" onclick="ouvrirModaleFournisseur(${c.id})">Modifier</button>
        <button class="action-lien danger" onclick="basculerActifClient(${c.id})">${c.actif===false?'Réactiver':'Désactiver'}</button>
      </td>
    </tr>`;
  }).join("");
}

function ouvrirModaleFournisseur(id){
  document.getElementById("titre-modale-fournisseur").textContent = id ? "Modifier le client" : "Nouveau client";
  document.getElementById("fournisseur-id").value = id||"";
  if(id){
    const c = DB.clients.find(x=>x.id===id);
    document.getElementById("fournisseur-nom").value = c.nom;
    document.getElementById("fournisseur-telephone").value = c.telephone;
    document.getElementById("fournisseur-adresse").value = c.adresse||"";
  } else {
    document.getElementById("fournisseur-nom").value = "";
    document.getElementById("fournisseur-telephone").value = "";
    document.getElementById("fournisseur-adresse").value = "";
  }
  document.getElementById("modale-fournisseur").classList.add("active");
}

function enregistrerFournisseur(){
  const id = document.getElementById("fournisseur-id").value;
  const nom = document.getElementById("fournisseur-nom").value.trim();
  const telephone = document.getElementById("fournisseur-telephone").value.trim();
  const adresse = document.getElementById("fournisseur-adresse").value.trim();
  if(!nom || !telephone){
    alert("Merci de renseigner le nom et le téléphone du client.");
    return;
  }
  if(id){
    const c = DB.clients.find(x=>x.id===parseInt(id));
    c.nom = nom; c.telephone = telephone; c.adresse = adresse;
  } else {
    DB.clients.push({ id: prochainId("client"), nom, telephone, adresse, actif:true, date_creation:new Date().toISOString() });
  }
  sauvegarderDB();
  fermerModale("modale-fournisseur");
  rafraichirFournisseurs();
}

function basculerActifClient(id){
  const c = DB.clients.find(x=>x.id===id);
  if(!c) return;
  c.actif = c.actif===false ? true : false;
  sauvegarderDB();
  rafraichirFournisseurs();
}

/* =========================================================
   RAPPORTS
   ========================================================= */
function initRapports(){
  definirPeriodeRapide(0);
}

function definirPeriodeRapide(jours){
  const fin = new Date();
  const debut = new Date();
  debut.setDate(debut.getDate()-jours);
  document.getElementById("rapport-date-debut").value = debut.toISOString().slice(0,10);
  document.getElementById("rapport-date-fin").value = fin.toISOString().slice(0,10);
  afficherRapportPeriode();
}

function afficherRapportPeriode(){
  const debut = new Date(document.getElementById("rapport-date-debut").value + "T00:00:00");
  const fin = new Date(document.getElementById("rapport-date-fin").value + "T23:59:59");
  const commandesPeriode = DB.commandes.filter(c=>{
    const d = new Date(c.date_creation);
    return d>=debut && d<=fin;
  });
  const ca = commandesPeriode.reduce((s,c)=>s+c.total,0);
  const depensesPeriode = DB.depenses.filter(d=>{
    const dt = new Date(d.date);
    return dt>=debut && dt<=fin;
  });
  const totalDepenses = depensesPeriode.reduce((s,d)=>s+d.montant,0);
  const nbLivrees = commandesPeriode.filter(c=>c.statut==="livre").length;
  const panierMoyen = commandesPeriode.length ? ca/commandesPeriode.length : 0;

  document.getElementById("cartes-stats-rapport").innerHTML = `
    <div class="carte-stat"><div class="valeur">${commandesPeriode.length}</div><div class="libelle">Commandes</div></div>
    <div class="carte-stat"><div class="valeur">${formaterMontant(ca)}</div><div class="libelle">Chiffre d'affaires</div></div>
    <div class="carte-stat"><div class="valeur">${formaterMontant(panierMoyen)}</div><div class="libelle">Panier moyen</div></div>
    <div class="carte-stat"><div class="valeur">${nbLivrees}</div><div class="libelle">Commandes livrées</div></div>
    <div class="carte-stat"><div class="valeur">${formaterMontant(totalDepenses)}</div><div class="libelle">Dépenses</div></div>
  `;
  document.getElementById("sous-titre-impression-rapport").textContent =
    "Période du " + debut.toLocaleDateString("fr-FR") + " au " + fin.toLocaleDateString("fr-FR");

  const parService = {};
  commandesPeriode.forEach(c=>{
    c.articles.forEach(a=>{
      if(!parService[a.nom]) parService[a.nom] = {quantite:0, montant:0, type:a.type};
      parService[a.nom].quantite += a.quantite;
      parService[a.nom].montant += a.sous_total;
    });
  });
  const top = Object.entries(parService).sort((a,b)=>b[1].montant-a[1].montant);
  const corps = document.getElementById("corps-top-produits");
  if(top.length===0){
    corps.innerHTML = `<tr><td colspan="3" style="text-align:center;color:var(--texte-clair);">Aucune donnée sur cette période</td></tr>`;
  } else {
    corps.innerHTML = top.map(([nom,d])=>`
      <tr><td>${escapeHtml(nom)}</td><td>${d.quantite}${d.type==='kg'?' kg':''}</td><td>${formaterMontant(d.montant)}</td></tr>
    `).join("");
  }
}

/* =========================================================
   DEPENSES
   ========================================================= */
function ouvrirModaleDepense(){
  document.getElementById("depense-motif").value = "";
  document.getElementById("depense-montant").value = "";
  document.getElementById("modale-depense").classList.add("active");
}

function enregistrerDepense(){
  const motif = document.getElementById("depense-motif").value.trim();
  const montant = parseFloat(document.getElementById("depense-montant").value);
  if(!motif || isNaN(montant) || montant<=0){
    alert("Merci de renseigner un motif et un montant valides.");
    return;
  }
  DB.depenses.push({ id: prochainId("depense"), motif, montant, date: new Date().toISOString(), utilisateur_id: utilisateurConnecte.id });
  sauvegarderDB();
  fermerModale("modale-depense");
  alert("Dépense enregistrée.");
}

/* =========================================================
   UTILISATEURS
   ========================================================= */
function rafraichirUtilisateurs(){
  const corps = document.getElementById("corps-utilisateurs");
  corps.innerHTML = DB.utilisateurs.map(u=>`
    <tr>
      <td>${escapeHtml(u.nom_utilisateur)}</td>
      <td>${escapeHtml(u.nom_complet)}</td>
      <td>${u.role==='admin'?'Administrateur':'Agent'}</td>
      <td>${u.actif?'Oui':'Non'}</td>
      <td>
        <button class="action-lien" onclick="ouvrirModaleUtilisateur(${u.id})">Modifier</button>
        ${u.id!==utilisateurConnecte.id ? `<button class="action-lien danger" onclick="basculerActifUtilisateur(${u.id})">${u.actif?'Désactiver':'Réactiver'}</button>` : ''}
      </td>
    </tr>
  `).join("");
}

function ouvrirModaleUtilisateur(id){
  document.getElementById("titre-modale-utilisateur").textContent = id ? "Modifier l'utilisateur" : "Nouvel utilisateur";
  document.getElementById("util-id").value = id||"";
  document.getElementById("bouton-enregistrer-utilisateur").textContent = id ? "Enregistrer" : "Créer";
  if(id){
    const u = DB.utilisateurs.find(x=>x.id===id);
    document.getElementById("util-nom-utilisateur").value = u.nom_utilisateur;
    document.getElementById("util-nom-complet").value = u.nom_complet;
    document.getElementById("util-mdp").value = "";
    document.getElementById("util-mdp").placeholder = "Laisser vide pour ne pas changer";
    document.getElementById("util-role").value = u.role;
  } else {
    document.getElementById("util-nom-utilisateur").value = "";
    document.getElementById("util-nom-complet").value = "";
    document.getElementById("util-mdp").value = "";
    document.getElementById("util-mdp").placeholder = "";
    document.getElementById("util-role").value = "agent";
  }
  document.getElementById("modale-utilisateur").classList.add("active");
}

function enregistrerUtilisateur(){
  const id = document.getElementById("util-id").value;
  const nomUtilisateur = document.getElementById("util-nom-utilisateur").value.trim();
  const nomComplet = document.getElementById("util-nom-complet").value.trim();
  const mdp = document.getElementById("util-mdp").value;
  const role = document.getElementById("util-role").value;
  if(!nomUtilisateur || (!id && !mdp)){
    alert("Merci de renseigner un nom d'utilisateur" + (!id ? " et un mot de passe." : "."));
    return;
  }
  if(id){
    const u = DB.utilisateurs.find(x=>x.id===parseInt(id));
    u.nom_utilisateur = nomUtilisateur; u.nom_complet = nomComplet; u.role = role;
    if(mdp) u.mdp_hash = hashSimple(mdp);
  } else {
    DB.utilisateurs.push({ id: prochainId("utilisateur"), nom_utilisateur:nomUtilisateur, mdp_hash:hashSimple(mdp), role, nom_complet:nomComplet, actif:true, date_creation:new Date().toISOString() });
  }
  sauvegarderDB();
  fermerModale("modale-utilisateur");
  rafraichirUtilisateurs();
}

function basculerActifUtilisateur(id){
  const u = DB.utilisateurs.find(x=>x.id===id);
  if(!u) return;
  u.actif = !u.actif;
  sauvegarderDB();
  rafraichirUtilisateurs();
}

/* =========================================================
   PARAMETRES
   ========================================================= */
function chargerParametres(){
  document.getElementById("param-nom-boutique").value = DB.parametres.nom_boutique||"";
  document.getElementById("param-ifu").value = DB.parametres.ifu||"";
  document.getElementById("param-contact").value = DB.parametres.contact||"";
  document.getElementById("param-adresse").value = DB.parametres.adresse||"";
  document.getElementById("param-seuil-retard").value = DB.parametres.seuil_retard||2;
  document.getElementById("code-appareil-parametres").value = obtenirCodeAppareil();
  document.getElementById("statut-licence-parametres").textContent = DB.licence.activee
    ? formaterDateExpirationLicence(DB.licence.expiration)
    : "Licence non activée.";
}

function enregistrerParametres(){
  DB.parametres.nom_boutique = document.getElementById("param-nom-boutique").value.trim() || "Ma Blanchisserie";
  DB.parametres.ifu = document.getElementById("param-ifu").value.trim();
  DB.parametres.contact = document.getElementById("param-contact").value.trim();
  DB.parametres.adresse = document.getElementById("param-adresse").value.trim();
  DB.parametres.seuil_retard = parseInt(document.getElementById("param-seuil-retard").value) || 2;
  sauvegarderDB();
  document.getElementById("nom-boutique-barre").textContent = DB.parametres.nom_boutique;
  document.querySelectorAll(".entete-boutique-info").forEach(el=>{
    el.textContent = [DB.parametres.adresse, DB.parametres.contact].filter(Boolean).join(" · ");
  });
  alert("Paramètres enregistrés.");
}

/* =========================================================
   LICENCE — VÉRIFICATION AUPRÈS DU SERVEUR CENTRAL KINVOS
   =========================================================
   Un code appareil unique est généré sur ce poste et envoyé, avec la
   clé de licence saisie, au serveur central KINVOS pour vérification
   en temps réel (POST /api/verify). Un cache local permet un usage
   hors-ligne temporaire (LICENCE_DELAI_GRACE_JOURS jours).
*/
const KINVOS_SERVEUR_URL = "https://licencemanager.ficheprobot.workers.dev/api/verify";
const LICENCE_DELAI_GRACE_JOURS = 7;

function genererCodeAppareilAleatoire(){
  const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const octets = new Uint8Array(10);
  crypto.getRandomValues(octets);
  let bits = 0, valeur = 0, sortie = "";
  for(let i=0;i<octets.length;i++){
    valeur = (valeur << 8) | octets[i];
    bits += 8;
    while(bits >= 5){
      sortie += alphabet[(valeur >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if(bits > 0) sortie += alphabet[(valeur << (5 - bits)) & 31];
  return sortie.slice(0,16);
}

function obtenirCodeAppareil(){
  let code = localStorage.getItem("easylaundry_device_id_v1");
  if(!code){
    code = genererCodeAppareilAleatoire();
    localStorage.setItem("easylaundry_device_id_v1", code);
  }
  return code;
}

async function verifierAupresDuServeur(cleLicence, codeAppareil){
  try{
    const reponse = await fetch(KINVOS_SERVEUR_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ license_key: cleLicence, device_fingerprint: codeAppareil })
    });
    const resultat = await reponse.json();
    return { ok:true, ...resultat };
  } catch(e){
    return { ok:false };
  }
}

const MESSAGES_ERREUR_LICENCE = {
  CLE_INCONNUE: "Cette clé de licence est introuvable.",
  LICENCE_EXPIREE: "Cette licence a expiré.",
  LICENCE_DESACTIVEE: "Cette licence a été désactivée.",
  LICENCE_DEJA_UTILISEE: "Cette licence est déjà utilisée sur le nombre maximal d'appareils autorisés.",
  PARAMETRES_MANQUANTS: "Code d'activation invalide."
};

function formaterDateExpirationLicence(expiration){
  if(!expiration) return "Licence illimitée.";
  const d = new Date(expiration);
  if(isNaN(d.getTime())) return "Licence illimitée.";
  return "Licence active jusqu'au " + d.toLocaleDateString("fr-FR") + ".";
}

// Vérifie si la licence actuellement enregistrée est toujours valide (non expirée).
function licenceEstValideEtNonExpiree(){
  if(!DB.licence.activee) return false;
  const exp = DB.licence.expiration;
  if(!exp) return true; // illimitée
  return new Date(exp).getTime() >= Date.now();
}

function licenceEnGraceHorsLigne(){
  if(!DB.licence || !DB.licence.activee || !DB.licence.derniere_verification) return false;
  const joursDepuisVerif = (Date.now() - new Date(DB.licence.derniere_verification).getTime()) / 86400000;
  return joursDepuisVerif <= LICENCE_DELAI_GRACE_JOURS && licenceEstValideEtNonExpiree();
}

async function activerLicence(){
  const nomEl = document.getElementById("input-nom-activation");
  const cle = document.getElementById("input-cle-licence").value.trim().toUpperCase();
  const zoneErreur = document.getElementById("erreur-activation");
  zoneErreur.textContent = "";
  const nomSaisi = (nomEl ? nomEl.value : "").trim();
  if(!nomSaisi){ zoneErreur.textContent = "Merci d'indiquer votre nom."; return; }
  if(!cle){ zoneErreur.textContent = "Merci de saisir une clé de licence."; return; }
  const resultat = await verifierAupresDuServeur(cle, obtenirCodeAppareil());
  if(!resultat.ok){ zoneErreur.textContent = "Impossible de joindre le serveur de licences. Vérifiez votre connexion internet."; return; }
  if(!resultat.valid){ zoneErreur.textContent = MESSAGES_ERREUR_LICENCE[resultat.reason] || "Clé de licence invalide."; return; }
  DB.licence.activee = true;
  DB.licence.cle = cle;
  DB.licence.nom = nomSaisi;
  DB.licence.expiration = resultat.expiration || null;
  DB.licence.derniere_verification = new Date().toISOString();
  sauvegarderDB();
  zoneErreur.textContent = "";
  document.getElementById("ecran-activation").style.display = "none";
  document.getElementById("ecran-connexion").style.display = "flex";
}

async function renouvelerLicenceDepuisParametres(){
  const cle = document.getElementById("param-nouveau-code-licence").value.trim().toUpperCase();
  const zoneErreur = document.getElementById("erreur-renouvellement-licence");
  zoneErreur.textContent = "";
  if(!cle){ zoneErreur.textContent = "Merci de saisir une clé de licence."; return; }
  const resultat = await verifierAupresDuServeur(cle, obtenirCodeAppareil());
  if(!resultat.ok){ zoneErreur.textContent = "Impossible de joindre le serveur de licences. Vérifiez votre connexion internet."; return; }
  if(!resultat.valid){ zoneErreur.textContent = MESSAGES_ERREUR_LICENCE[resultat.reason] || "Clé de licence invalide."; return; }
  DB.licence.activee = true;
  DB.licence.cle = cle;
  DB.licence.expiration = resultat.expiration || null;
  DB.licence.derniere_verification = new Date().toISOString();
  sauvegarderDB();
  document.getElementById("param-nouveau-code-licence").value = "";
  zoneErreur.textContent = "";
  chargerParametres();
  alert("Licence mise à jour.");
}

function copierTexte(idChamp){
  const champ = document.getElementById(idChamp);
  champ.select();
  document.execCommand("copy");
}

/* =========================================================
   MODALES (utilitaires)
   ========================================================= */
function fermerModale(id){
  document.getElementById(id).classList.remove("active");
}

/* =========================================================
   IMPRESSION DE VUES (listes, rapports)
   ========================================================= */
function imprimerVue(idVue, titre){
  document.querySelectorAll(".entete-boutique-info").forEach(el=>{
    el.textContent = [DB.parametres.adresse, DB.parametres.contact].filter(Boolean).join(" · ");
  });
  const vue = document.getElementById(idVue);
  vue.classList.add("impression-active");
  window.print();
  setTimeout(()=> vue.classList.remove("impression-active"), 500);
}

/* =========================================================
   SAUVEGARDE / RESTAURATION
   ========================================================= */
function exporterSauvegarde(){
  const blob = new Blob([JSON.stringify(DB, null, 2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "easylaundry-sauvegarde-" + new Date().toISOString().slice(0,10) + ".json";
  a.click();
  URL.revokeObjectURL(url);
}

function importerSauvegarde(evt){
  const fichier = evt.target.files[0];
  if(!fichier) return;
  const lecteur = new FileReader();
  lecteur.onload = e => {
    try{
      const donnees = JSON.parse(e.target.result);
      DB = donnees;
      migrerDB();
      sauvegarderDB();
      alert("Restauration réussie.");
      rafraichirTout();
      allerA("commandes");
    }catch(err){
      alert("Fichier de sauvegarde invalide.");
    }
  };
  lecteur.readAsText(fichier);
  evt.target.value = "";
}

/* =========================================================
   DEMARRAGE
   ========================================================= */
chargerDB();
choisirModePaiement("especes");

async function demarrerVerificationLicence(){
  if(licenceEnGraceHorsLigne()){
    document.getElementById("ecran-connexion").style.display = "flex";
    afficherBanniereLicenceSiPresente();
    revalideLicenceEnArrierePlan();
    return;
  }

  if(DB.licence.activee && DB.licence.cle){
    const resultat = await verifierAupresDuServeur(DB.licence.cle, obtenirCodeAppareil());
    if(resultat.ok && resultat.valid){
      DB.licence.expiration = resultat.expiration || null;
      DB.licence.derniere_verification = new Date().toISOString();
      sauvegarderDB();
      document.getElementById("ecran-connexion").style.display = "flex";
      afficherBanniereLicenceSiPresente();
      return;
    }
    if(resultat.ok && !resultat.valid){
      DB.licence.activee = false;
      sauvegarderDB();
    }
  }

  const dejaActivee = !!(DB.licence && DB.licence.activee === false && DB.licence.cle);
  if(dejaActivee){
    document.getElementById("sous-titre-activation").textContent = "Votre licence a expiré ou n'a pas pu être revérifiée. Contactez KINVOS.";
  }
  document.getElementById("ecran-activation").style.display = "flex";
}

async function revalideLicenceEnArrierePlan(){
  if(!DB.licence || !DB.licence.cle) return;
  const resultat = await verifierAupresDuServeur(DB.licence.cle, obtenirCodeAppareil());
  if(resultat.ok){
    if(resultat.valid){
      DB.licence.expiration = resultat.expiration || null;
      DB.licence.derniere_verification = new Date().toISOString();
    } else {
      DB.licence.activee = false;
    }
    sauvegarderDB();
  }
}

function afficherBanniereLicenceSiPresente(){
  const banniere = document.getElementById("banniere-licence");
  if(!banniere || !DB.licence.expiration) { if(banniere) banniere.style.display = "none"; return; }
  const exp = new Date(DB.licence.expiration);
  const joursRestants = Math.ceil((exp.getTime() - Date.now())/86400000);
  if(joursRestants <= 7 && joursRestants >= 0){
    banniere.textContent = joursRestants <= 1
      ? `⚠ Votre licence EasyLaundry expire aujourd'hui ou demain (${exp.toLocaleDateString("fr-FR")}). Contactez KINVOS pour renouveler.`
      : `⚠ Votre licence EasyLaundry expire dans ${joursRestants} jours (${exp.toLocaleDateString("fr-FR")}). Contactez KINVOS pour renouveler.`;
    banniere.style.display = "block";
  } else {
    banniere.style.display = "none";
  }
}

demarrerVerificationLicence();

/* =========================================================
   SERVICE WORKER (mode hors-ligne)
   ========================================================= */
if("serviceWorker" in navigator){
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(()=>{ /* pas de serveur = pas grave, l'app fonctionne quand même */ });
  });
}

/* =========================================================
   INSTALLATION PWA (bouton d'installation)
   ========================================================= */
let evenementInstallationDiffere = null;
const boutonInstallerPWA = document.getElementById("btn-installer-pwa");

function appEstDejaInstallee() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.navigator.standalone === true;
}

function estIOS() {
  return /iphone|ipad|ipod/i.test(window.navigator.userAgent);
}

if (!appEstDejaInstallee() && estIOS()) {
  // Safari iOS ne déclenche jamais 'beforeinstallprompt' : on affiche
  // le bouton directement et on montre des instructions manuelles au clic.
  boutonInstallerPWA.style.display = "flex";
}

window.addEventListener("beforeinstallprompt", (evenement) => {
  evenement.preventDefault();
  evenementInstallationDiffere = evenement;
  if (!appEstDejaInstallee()) {
    boutonInstallerPWA.style.display = "flex";
  }
});

window.addEventListener("appinstalled", () => {
  boutonInstallerPWA.style.display = "none";
  evenementInstallationDiffere = null;
});

async function installerPWA() {
  if (estIOS() && !evenementInstallationDiffere) {
    alert("Pour installer EasyLaundry sur iPhone/iPad :\n\n1. Appuyez sur le bouton Partager (icône carré avec une flèche) en bas de Safari\n2. Choisissez « Sur l'écran d'accueil »\n3. Appuyez sur « Ajouter »");
    return;
  }
  if (!evenementInstallationDiffere) {
    alert("L'installation n'est pas disponible pour le moment. Sur ordinateur, vous pouvez aussi cliquer sur l'icône d'installation (⊕) dans la barre d'adresse de votre navigateur.");
    return;
  }
  evenementInstallationDiffere.prompt();
  await evenementInstallationDiffere.userChoice;
  evenementInstallationDiffere = null;
  boutonInstallerPWA.style.display = "none";
}
