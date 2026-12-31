# Galerie

PWA mobile en lecture seule pour parcourir les images d'un compte pCloud : grille dense groupée
par date, 7 paliers de zoom au pincement, frise repliable pour aller à une année ou un mois, filtre
par dossier, favoris, doublons, image plein écran.

Site statique, sans backend : le navigateur parle uniquement à pCloud (imposé par la CSP).
Le jeton d'accès reste dans le stockage local du téléphone. Aucun secret dans ce dépôt.

**URL** : https://htrmind7.github.io/galerie/ — démo sans compte : https://htrmind7.github.io/galerie/?demo

## Mise en service

1. Créer une application sur le site développeurs pCloud (https://docs.pcloud.com, « My applications »).
2. Redirect URIs : `https://htrmind7.github.io/galerie/` et `http://localhost:5173/`.
   Autoriser le flux implicite (`response_type=token`), accès à tous les dossiers.
3. Copier le `client_id` (jamais le `client_secret`) dans `CLIENT_ID`, fichier `src/config.ts`.
4. Pousser sur `main` : le déploiement est automatique.

## Développement

```bash
npm install
npm run dev      # http://localhost:5173/  (?demo ou ?demo=5000)
npm run build    # vérification des types + build dans dist/
```

## Choix

- **Périmètre** : toutes les images du compte (celles dont pCloud sait faire une vignette).
- **Date de regroupement** : `created`, modifiable dans `pictureDate()` (`src/config.ts`).
  L'index est calculé à l'enregistrement : après un changement, effacer les données du site.
- **Pas d'original** : pCloud refuse `getfilelink` aux applications web (erreur 7010). La
  visionneuse affiche la plus grande vignette et il n'y a pas de téléchargement.
- **Filtre par dossier** : un dossier inclut ses sous-dossiers.
- **Favoris** : dans le stockage local du téléphone, donc perdus si les données du site sont effacées.
- **Doublons** : fichiers au contenu identique, d'après le `hash` fourni par pCloud. Une copie recadrée ou
  recompressée n'est pas détectée. La suppression se fait dans pCloud.
- **Index** : méthode `diff` de pCloud, stockée dans IndexedDB. La première ouverture rejoue tout
  l'historique du compte, les suivantes ne chargent que les changements.
- **Gestes** : Touch Events sur la grille, pour garder le défilement inertiel natif à un doigt.

## À vérifier sur un vrai compte

L'application n'a été testée que contre une API pCloud simulée.

- Appels directs du navigateur à l'API (CORS), y compris `diff` avec un jeton OAuth.
- Affichage des vignettes.
- Durée de la première indexation à l'échelle réelle.

En cas de blocage : pas de proxy, les images ne doivent pas transiter par un tiers.
