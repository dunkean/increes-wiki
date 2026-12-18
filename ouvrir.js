// Le mot de passe et les clés restent en mémoire, dans cet onglet.
(() => {
  "use strict";
  async function charger(url, cache = "default") {
    const r = await fetch(url, { cache, credentials: "omit" });
    if (!r.ok) throw Error("Fichier indisponible");
    return new Uint8Array(await r.arrayBuffer());
  }
  function ouvrir(bloc, cle) {
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: bloc.subarray(0, 12) }, cle, bloc.subarray(12));
  }
  async function lire(mot) {
    const fichier = await charger("wiki.bin", "no-store");
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(mot), "PBKDF2", false, ["deriveKey"]);
    const cle = await crypto.subtle.deriveKey({
      name: "PBKDF2", salt: fichier.subarray(0, 16), iterations: 1200000, hash: "SHA-256"
    }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const contenu = await ouvrir(fichier.subarray(16), cle);
    const flux = new Blob([contenu]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(flux).json();
  }

  function ressources({ medias, cartes }) {
    const scripts = new Map(Object.entries(cartes).map(([nom, code]) =>
      [nom, URL.createObjectURL(new Blob([code], { type: "text/javascript" }))]));
    const index = new Map(Object.values(medias).map(m => [m.id, m]));
    const cache = new Map();
    const pixel = "data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=#";
    window.cheminChiffre = chemin => scripts.get(chemin) ||
      (medias[chemin] ? pixel + medias[chemin].id : "#");

    async function dechiffrer(id) {
      const { cle, type } = index.get(id);
      const octets = Uint8Array.from(atob(cle), c => c.charCodeAt(0));
      const k = await crypto.subtle.importKey("raw", octets, "AES-GCM", false, ["decrypt"]);
      const fichier = await charger("m/" + id + ".bin");
      return URL.createObjectURL(new Blob([await ouvrir(fichier, k)], { type }));
    }
    function url(id) {
      if (!cache.has(id)) cache.set(id, dechiffrer(id).catch(e => { cache.delete(id); throw e; }));
      return cache.get(id);
    }
    // Les calques désactivés ne reçoivent leur attribut src qu’à l’activation.
    async function afficher(img) {
      const src = img.getAttribute("src");
      if (!src?.startsWith(pixel)) return;
      try {
        const lien = await url(src.slice(pixel.length));
        if (img.getAttribute("src") === src) img.src = lien;
        const a = img.closest("a");
        if (a?.getAttribute("href") === src) a.href = lien;
      } catch {
        img.title = "Image indisponible. Recharge la page pour réessayer.";
      }
    }
    const vue = new IntersectionObserver(entrees => {
      for (const e of entrees) if (e.isIntersecting) {
        vue.unobserve(e.target);
        afficher(e.target);
      }
    }, { rootMargin: "400px" });
    function suivre(img) {
      if (!img.getAttribute("src")?.startsWith(pixel)) return;
      if (img.loading === "lazy") vue.observe(img);
      else afficher(img);
    }
    new MutationObserver(changements => {
      for (const c of changements) {
        if (c.type === "attributes") suivre(c.target);
        for (const el of c.addedNodes) if (el.nodeType === 1) {
          if (el.tagName === "IMG") suivre(el);
          el.querySelectorAll("img[src]").forEach(suivre);
        }
        for (const el of c.removedNodes) if (el.nodeType === 1) {
          if (el.tagName === "IMG") vue.unobserve(el);
          el.querySelectorAll("img").forEach(img => vue.unobserve(img));
        }
      }
    }).observe(document.body, { childList: true, subtree: true, attributeFilter: ["src"] });
    document.addEventListener("click", async e => {
      const a = e.target.closest("a");
      const lien = a?.getAttribute("href");
      if (!lien?.startsWith(pixel)) return;
      e.preventDefault();
      const id = lien.slice(pixel.length);
      try {
        a.href = await url(id);
        if (!index.get(id).type.startsWith("image/")) a.download = "increes." + (index.get(id).type === "application/json" ? "json" : "xlsx");
        a.click();
      } catch { alert("Impossible de charger le fichier."); }
    }, true);
  }
  function monter(wiki) {
    ressources(wiki);
    document.querySelector("#accueil").remove();
    document.body.innerHTML = wiki.corps;
    for (const css of wiki.styles) {
      const style = document.createElement("style");
      style.textContent = css;
      document.head.append(style);
    }
    for (const code of wiki.scripts) {
      const script = document.createElement("script");
      script.textContent = code;
      document.head.append(script);
      script.remove();
    }
    document.dispatchEvent(new Event("DOMContentLoaded"));
  }
  const formulaire = document.querySelector("form");
  formulaire.addEventListener("submit", async e => {
    e.preventDefault();
    const champ = document.querySelector("#mot");
    const etat = formulaire.querySelector("p");
    const bouton = formulaire.querySelector("button");
    if (bouton.disabled) return;
    bouton.disabled = true;
    etat.textContent = "Ouverture en cours…";
    try {
      const wiki = await lire(champ.value);
      champ.value = "";
      monter(wiki);
    } catch (erreur) {
      etat.textContent = erreur.name === "OperationError" ? "Mot de passe incorrect ou fichier endommagé."
        : "Ouverture impossible. Vérifie la connexion et utilise une version récente du navigateur.";
      bouton.disabled = false;
      champ.select();
    }
  });
})();
