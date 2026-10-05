# Identity Hub — guide du bêta-testeur

> **En deux phrases :** vous recevez un fichier `.zip`, vous en sortez un `.exe`, vous le
> lancez, il s'ouvre dans une fenêtre. Rien à installer, rien à configurer, aucun compte à créer.

| | |
|---|---|
| **Ce qu'on vous demande** | utiliser l'outil normalement, et signaler ce qui manque ou ce qui casse |
| **Comment le signaler** | une *issue* GitHub, via un formulaire guidé — [voir plus bas](#3-faire-une-demande) |
| **Durée d'installation** | moins d'une minute |
| **Vos données** | restent sur votre poste, rien n'est envoyé nulle part |

---

## 1. Installer

1. **Décompressez** le `.zip` reçu. Vous obtenez `IdentityHub-Portable-0.1.0.exe` (environ 340 Mo).
2. **Posez-le où vous voulez** — bureau, `Documents`, une clé USB. Évitez simplement de le
   laisser *dans* le dossier de téléchargement, où il se perdra.
3. **Double-cliquez.**

Au premier lancement, l'application crée un dossier `data/` **à côté de l'exe** : c'est votre
base locale. Pour tout désinstaller, supprimez l'exe et ce dossier. Il n'y a rien dans la base
de registre, rien dans `Program Files`.

### ⚠️ Windows va vous avertir — c'est attendu

L'application **n'est pas signée** par un certificat d'éditeur (c'est payant, et on n'en est
pas là). Windows affiche donc un écran bleu :

> **Windows a protégé votre ordinateur**
> Microsoft Defender SmartScreen a empêché le démarrage d'une application non reconnue.

**Ce n'est pas un virus détecté**, c'est une absence de réputation : Windows ne connaît pas
l'éditeur. Pour passer outre :

> Cliquez sur **Informations complémentaires**, puis sur **Exécuter quand même**.

Si votre antivirus d'entreprise bloque le fichier **en le nommant** (« menace détectée :
*quelque-chose* ») — c'est différent, et ça nous intéresse : **ouvrez une anomalie** en citant
le nom exact affiché.

> 💡 Si votre poste interdit purement et simplement les exécutables non signés, dites-le
> plutôt que de contourner la règle de votre service informatique. C'est une information
> utile pour la suite du projet.

---

## 2. Prendre en main

L'application s'ouvre sur un **accueil** qui liste les sections. Deux repères :

- **Le guide intégré** — en bas de la barre latérale, « Aide ». Il explique chaque écran.
  Commencez par là, il est plus détaillé que cette page.
- **La visite guidée** — proposée au premier lancement. Elle dure une minute.

Un parcours qui donne rapidement une idée de l'outil :

```
Clients  →  créer un client  →  lui ajouter un environnement
         →  « Créer et tester » vérifie la connexion avant d'enregistrer
         →  depuis le tableau, l'icône ▦ lance la supervision de cet environnement
```

Vous pouvez tout casser : la base est locale, elle n'est partagée avec personne. Si vous
voulez repartir de zéro, fermez l'application et supprimez le dossier `data/`.

---

## 3. Faire une demande

Tout passe par les **issues** du dépôt GitHub. Une issue = une demande. N'en groupez pas
plusieurs dans la même, elles seraient traitées en bloc ou oubliées à moitié.

### Les deux formulaires

| Vous voulez… | Choisissez | Exemple |
|---|---|---|
| quelque chose qui n'existe pas encore | 💡 **Demande d'amélioration** | « j'aimerais exporter une matrice en PDF » |
| signaler ce qui ne marche pas | 🐞 **Anomalie** | « le bouton Enregistrer ne fait rien sur cet écran » |

### Comment ouvrir une issue

1. Allez sur l'onglet **Issues** du dépôt.
2. Cliquez **New issue**.
3. Choisissez le formulaire. Les champs obligatoires sont peu nombreux.
4. **Submit new issue**.

### Ce qui fait une bonne demande

La chose la plus utile n'est pas la solution que vous imaginez — c'est **le problème que vous
avez eu**. Décrivez ce que vous essayiez de faire et ce qui vous a arrêté ; la solution se
discute ensuite, et elle est souvent plus simple que prévu.

**À côté :**

> « Il faudrait un bouton d'export PDF avec choix du format de page et de l'orientation. »

**Utile :**

> « Je dois envoyer la matrice de flux d'un client à son RSSI. Aujourd'hui je fais des
> captures d'écran une par une et je les colle dans Word, ça me prend vingt minutes par
> client et le rendu est moche. Ça m'arrive deux ou trois fois par semaine. »

La deuxième version dit le besoin, le contournement actuel, le coût et la fréquence. C'est ce
qui permet de trancher entre « un bouton d'impression » et « toute une page de mise en page ».

Pour une **anomalie**, le champ décisif est **les étapes pour reproduire**. Un défaut qu'on ne
sait pas reproduire ne se corrige presque jamais. Si vous ne savez plus exactement comment
vous y êtes arrivé, dites-le — c'est déjà une information.

### 🔒 Ne mettez jamais de secret dans une issue

Pas de mot de passe, pas de clé d'API, pas de jeton. Sur une capture d'écran, **masquez** les
noms de tenants et de clients réels. Une issue est lisible par toutes les personnes invitées
sur le dépôt.

---

## 4. Questions fréquentes

**Est-ce que mes données partent quelque part ?**
Non. Tout vit dans le dossier `data/` à côté de l'exe. L'application n'appelle que les systèmes
que vous configurez vous-même.

**Puis-je l'utiliser sur de vrais tenants clients ?**
Techniquement oui, les credentials sont chiffrés localement. Pour un bêta-test, préférez
quand même un tenant de démonstration ou de recette.

**L'application ne démarre pas / se ferme aussitôt.**
Ouvrez une anomalie en précisant votre version de Windows et, si vous le pouvez, si un
antivirus a affiché quelque chose.

**J'ai une idée mais je ne sais pas si elle est pertinente.**
Ouvrez-la. Une demande en double ou hors sujet se ferme en dix secondes ; une idée gardée pour
soi ne coûte rien à personne sauf au produit.

---

*Merci de prendre le temps de tester. Les demandes des premiers utilisateurs sont ce qui
oriente le plus la suite.*
