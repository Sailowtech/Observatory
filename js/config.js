// Configuration du Sailowtech Observatory.
//
// Les données sont dans un dépôt GitHub à part (Observatory-data). Ses Actions publient
// les données validées sur GitHub Pages ; le site lit ces fichiers.
// DATA_URL vide : le site tourne en mode démo, avec des données d'exemple.

window.Obs = window.Obs || {};
Obs.CONFIG = {
  // Données publiées par le dépôt de données (GitHub Pages), par exemple
  // 'https://sailowtech.github.io/Observatory-data/'
  DATA_URL: 'https://sailowtech.github.io/Observatory-data/',
  // Dépôt des données : formulaire de contribution, signalements, demandes d'ajout
  DATA_REPO: 'Sailowtech/Observatory-data',

  // Dépôt du code du site (liens de l'onglet « Reproduire » des fiches)
  CODE_URL: 'https://github.com/Sailowtech/Observatory',
  // Code des instruments : si le nom de l'instrument contient la clé, la fiche donne le lien.
  // Clé précise : la Make CTD (ancienne sonde) et la CTD du kit Bougainville n'ont rien à voir avec ce code.
  INSTRUMENT_CODE: { SailowCTD: 'https://github.com/Sailowtech/SailowCTD' },

  // Vue de départ de la carte : [longitude, latitude] et zoom
  MAP_CENTER: [6.55, 46.44],
  MAP_ZOOM: 9.4
};
