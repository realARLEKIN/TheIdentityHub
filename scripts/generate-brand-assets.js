/**
 * Génère les visuels de marque dérivés du logo source.
 *
 * Sortie (dans `build/`) :
 *   - icon.png        : icône de l'application (electron-builder en dérive le .ico Windows)
 *   - splash.bmp      : image affichée pendant la décompression de l'exe portable (BMP imposé)
 *   - logo-inline.txt : le logo réduit, en data URI, à coller dans electron/loading.html
 *
 * Aucune dépendance : le PNG source est décodé avec `zlib` (builtin) et les formats de
 * sortie sont écrits à la main — le projet évite déjà les libs de rendu ailleurs.
 *
 * Composition : le logo est détouré MAIS contient des tracés blancs, il disparaîtrait donc
 * sur fond clair. Il est posé sur une TUILE SOMBRE à coins arrondis, façon icône applicative.
 * La tuile garde des coins transparents (PNG) ou est aplatie sur blanc (BMP, sans alpha),
 * ce qui conserve un fond clair continu du splash jusqu'à l'application.
 */
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const RACINE = path.join(__dirname, "..");
const SOURCE = path.join(RACINE, "data/uploads/TheIdentityHub_logo_transparent.png");
const SORTIE = path.join(RACINE, "build");

/** Bleu nuit plutôt que noir pur : moins dur à côté du blanc de l'application. */
const FOND_TUILE = [11, 17, 32];
const BLANC = [255, 255, 255];
/** Marge du logo dans sa tuile, en proportion du côté. */
const MARGE = 0.14;

// --- Décodage PNG (RVB/RVBA 8 bits, non entrelacé) --------------------------

function decodePng(fichier) {
  const buf = fs.readFileSync(fichier);
  let largeur = 0;
  let hauteur = 0;
  let canaux = 0;
  const morceaux = [];

  let off = 8; // signature
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("ascii", off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);

    if (type === "IHDR") {
      largeur = data.readUInt32BE(0);
      hauteur = data.readUInt32BE(4);
      const profondeur = data[8];
      const couleur = data[9];
      if (profondeur !== 8) throw new Error(`profondeur ${profondeur} non gérée (8 attendue)`);
      if (data[12] !== 0) throw new Error("PNG entrelacé non géré");
      if (couleur === 2) canaux = 3;
      else if (couleur === 6) canaux = 4;
      else throw new Error(`type couleur ${couleur} non géré (RVB ou RVBA attendu)`);
    } else if (type === "IDAT") {
      morceaux.push(data);
    } else if (type === "IEND") {
      break;
    }
    off += 12 + len;
  }

  const brut = zlib.inflateSync(Buffer.concat(morceaux));
  const pas = largeur * canaux;
  const pixels = Buffer.alloc(hauteur * pas);

  // Défiltrage ligne à ligne (filtres 0 à 4 de la spécification PNG).
  for (let y = 0; y < hauteur; y++) {
    const filtre = brut[y * (pas + 1)];
    const ligne = brut.subarray(y * (pas + 1) + 1, y * (pas + 1) + 1 + pas);
    const sortie = pixels.subarray(y * pas, (y + 1) * pas);
    const precedente = y > 0 ? pixels.subarray((y - 1) * pas, y * pas) : null;

    for (let i = 0; i < pas; i++) {
      const a = i >= canaux ? sortie[i - canaux] : 0; // gauche
      const b = precedente ? precedente[i] : 0; // haut
      const c = precedente && i >= canaux ? precedente[i - canaux] : 0; // haut-gauche
      let val = ligne[i];
      if (filtre === 1) val += a;
      else if (filtre === 2) val += b;
      else if (filtre === 3) val += (a + b) >> 1;
      else if (filtre === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        val += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      sortie[i] = val & 0xff;
    }
  }

  return { largeur, hauteur, canaux, pixels };
}

// --- Rééchantillonnage (moyenne de boîte, adapté à une réduction) ------------

/**
 * Réduit à `taille` × `taille` en RVBA.
 * La moyenne des couleurs est PONDÉRÉE PAR L'ALPHA : sans cela, les pixels
 * transparents (souvent noirs) assombriraient les bords du tracé.
 */
function redimensionner(img, taille) {
  const sortie = Buffer.alloc(taille * taille * 4);
  const ratioX = img.largeur / taille;
  const ratioY = img.hauteur / taille;

  for (let y = 0; y < taille; y++) {
    for (let x = 0; x < taille; x++) {
      const x0 = Math.floor(x * ratioX);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * ratioX));
      const y0 = Math.floor(y * ratioY);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * ratioY));

      let r = 0;
      let v = 0;
      let b = 0;
      let sommeA = 0;
      let n = 0;
      for (let sy = y0; sy < y1 && sy < img.hauteur; sy++) {
        for (let sx = x0; sx < x1 && sx < img.largeur; sx++) {
          const i = (sy * img.largeur + sx) * img.canaux;
          const a = img.canaux === 4 ? img.pixels[i + 3] / 255 : 1;
          r += img.pixels[i] * a;
          v += img.pixels[i + 1] * a;
          b += img.pixels[i + 2] * a;
          sommeA += a;
          n++;
        }
      }
      const o = (y * taille + x) * 4;
      const poids = sommeA || 1;
      sortie[o] = Math.round(r / poids);
      sortie[o + 1] = Math.round(v / poids);
      sortie[o + 2] = Math.round(b / poids);
      sortie[o + 3] = Math.round((sommeA / n) * 255);
    }
  }
  return { largeur: taille, hauteur: taille, canaux: 4, pixels: sortie };
}

// --- Composition -------------------------------------------------------------

/** Couverture d'un pixel par un rectangle arrondi (anticrénelage par sur-échantillonnage). */
function couvertureArrondie(x, y, largeur, hauteur, rayon) {
  const ECH = 4;
  let dedans = 0;
  for (let sy = 0; sy < ECH; sy++) {
    for (let sx = 0; sx < ECH; sx++) {
      const px = x + (sx + 0.5) / ECH;
      const py = y + (sy + 0.5) / ECH;
      const dx = Math.max(rayon - px, px - (largeur - rayon), 0);
      const dy = Math.max(rayon - py, py - (hauteur - rayon), 0);
      if (dx * dx + dy * dy <= rayon * rayon) dedans++;
    }
  }
  return dedans / (ECH * ECH);
}

/** Tuile sombre arrondie (coins transparents) portant le logo centré. */
function construireTuile(logo, taille) {
  const rayon = Math.round(taille * 0.22);
  const cote = Math.round(taille * (1 - 2 * MARGE));
  const petit = redimensionner(logo, cote);
  const decalage = Math.round((taille - cote) / 2);

  const pixels = Buffer.alloc(taille * taille * 4);
  for (let y = 0; y < taille; y++) {
    for (let x = 0; x < taille; x++) {
      const o = (y * taille + x) * 4;
      const aTuile = couvertureArrondie(x, y, taille, taille, rayon);
      pixels[o] = FOND_TUILE[0];
      pixels[o + 1] = FOND_TUILE[1];
      pixels[o + 2] = FOND_TUILE[2];
      pixels[o + 3] = Math.round(aTuile * 255);
    }
  }

  // Logo par-dessus, en « source-over » classique.
  for (let y = 0; y < cote; y++) {
    for (let x = 0; x < cote; x++) {
      const src = (y * cote + x) * 4;
      const aLogo = petit.pixels[src + 3] / 255;
      if (aLogo === 0) continue;
      const dst = ((y + decalage) * taille + (x + decalage)) * 4;
      const aFond = pixels[dst + 3] / 255;
      const aSortie = aLogo + aFond * (1 - aLogo);
      for (let c = 0; c < 3; c++) {
        pixels[dst + c] = Math.round(
          (petit.pixels[src + c] * aLogo + pixels[dst + c] * aFond * (1 - aLogo)) / (aSortie || 1)
        );
      }
      pixels[dst + 3] = Math.round(aSortie * 255);
    }
  }

  return { largeur: taille, hauteur: taille, canaux: 4, pixels };
}

/** Aplatit une image RVBA sur un fond uni et la centre dans un canevas. */
function aplatirSur(img, largeurCanevas, hauteurCanevas, fond) {
  const canevas = Buffer.alloc(largeurCanevas * hauteurCanevas * 3);
  for (let i = 0; i < largeurCanevas * hauteurCanevas; i++) {
    canevas[i * 3] = fond[0];
    canevas[i * 3 + 1] = fond[1];
    canevas[i * 3 + 2] = fond[2];
  }

  const dx = Math.round((largeurCanevas - img.largeur) / 2);
  const dy = Math.round((hauteurCanevas - img.hauteur) / 2);
  for (let y = 0; y < img.hauteur; y++) {
    for (let x = 0; x < img.largeur; x++) {
      const src = (y * img.largeur + x) * 4;
      const a = img.pixels[src + 3] / 255;
      if (a === 0) continue;
      const dst = ((y + dy) * largeurCanevas + (x + dx)) * 3;
      for (let c = 0; c < 3; c++) {
        canevas[dst + c] = Math.round(img.pixels[src + c] * a + canevas[dst + c] * (1 - a));
      }
    }
  }
  return { largeur: largeurCanevas, hauteur: hauteurCanevas, canaux: 3, pixels: canevas };
}

// --- Encodage BMP (24 bits, non compressé) ----------------------------------

function encoderBmp(img) {
  // Lignes alignées sur 4 octets, stockées de bas en haut, en BGR.
  const pas = Math.ceil((img.largeur * 3) / 4) * 4;
  const tailleImage = pas * img.hauteur;
  const entete = Buffer.alloc(54);

  entete.write("BM", 0, "ascii");
  entete.writeUInt32LE(54 + tailleImage, 2);
  entete.writeUInt32LE(54, 10);
  entete.writeUInt32LE(40, 14);
  entete.writeInt32LE(img.largeur, 18);
  entete.writeInt32LE(img.hauteur, 22);
  entete.writeUInt16LE(1, 26);
  entete.writeUInt16LE(24, 28);
  entete.writeUInt32LE(tailleImage, 34);

  const donnees = Buffer.alloc(tailleImage);
  for (let y = 0; y < img.hauteur; y++) {
    const ligneBmp = img.hauteur - 1 - y;
    for (let x = 0; x < img.largeur; x++) {
      const src = (y * img.largeur + x) * 3;
      const dst = ligneBmp * pas + x * 3;
      donnees[dst] = img.pixels[src + 2];
      donnees[dst + 1] = img.pixels[src + 1];
      donnees[dst + 2] = img.pixels[src];
    }
  }
  return Buffer.concat([entete, donnees]);
}

// --- Encodage PNG (RVBA 8 bits) ---------------------------------------------

let TABLE_CRC = null;
function crc32(buf) {
  if (!TABLE_CRC) {
    TABLE_CRC = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      TABLE_CRC[n] = c;
    }
  }
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = TABLE_CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return c ^ -1;
}

function morceauPng(type, donnees) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(donnees.length);
  const corps = Buffer.concat([Buffer.from(type, "ascii"), donnees]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(corps) >>> 0);
  return Buffer.concat([len, corps, crc]);
}

function encoderPng(img) {
  const pas = img.largeur * 4;
  const brut = Buffer.alloc((pas + 1) * img.hauteur);
  for (let y = 0; y < img.hauteur; y++) {
    brut[y * (pas + 1)] = 0; // filtre « none » : images petites, le gain ne vaut pas la complexité
    img.pixels.copy(brut, y * (pas + 1) + 1, y * pas, (y + 1) * pas);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.largeur, 0);
  ihdr.writeUInt32BE(img.hauteur, 4);
  ihdr[8] = 8; // profondeur
  ihdr[9] = 6; // RVBA

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    morceauPng("IHDR", ihdr),
    morceauPng("IDAT", zlib.deflateSync(brut, { level: 9 })),
    morceauPng("IEND", Buffer.alloc(0)),
  ]);
}

// --- Génération --------------------------------------------------------------

fs.mkdirSync(SORTIE, { recursive: true });
const source = decodePng(SOURCE);
console.log(`source : ${source.largeur}x${source.hauteur}, ${source.canaux} canaux`);

// 1. Icône : tuile de 512, coins transparents (barre des tâches claire comme sombre).
fs.writeFileSync(path.join(SORTIE, "icon.png"), encoderPng(construireTuile(source, 512)));

// 2. Splash de décompression : tuile de 160 aplatie sur un canevas blanc de 460x300.
fs.writeFileSync(path.join(SORTIE, "splash.bmp"), encoderBmp(aplatirSur(construireTuile(source, 160), 460, 300, BLANC)));

// 3. Logo injecté DANS l'écran d'attente, en data URI : à ce stade le serveur embarqué
//    n'écoute pas encore, aucune requête réseau n'est possible.
const dataUri = `data:image/png;base64,${encoderPng(construireTuile(source, 144)).toString("base64")}`;
const cheminAttente = path.join(RACINE, "electron/loading.html");
const attente = fs.readFileSync(cheminAttente, "utf8");
const remplace = attente.replace(
  /(<!-- LOGO:début[^>]*-->)[\s\S]*?(<!-- LOGO:fin -->)/,
  `$1\n      <img class="logo" alt="" src="${dataUri}" />\n      $2`
);
if (remplace === attente) throw new Error("marqueurs LOGO:début / LOGO:fin introuvables dans loading.html");
fs.writeFileSync(cheminAttente, remplace);

for (const f of ["icon.png", "splash.bmp"]) {
  console.log(`  ${f.padEnd(16)} ${Math.round(fs.statSync(path.join(SORTIE, f)).size / 1024)} Ko`);
}
console.log(`  loading.html     logo injecté (${Math.round(dataUri.length / 1024)} Ko en data URI)`);
