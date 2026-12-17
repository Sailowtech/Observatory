// Configuration du Sailowtech Observatory.
//
// Laissez SUPABASE_URL vide : le site tourne en mode démo, avec des données
// d'exemple, sans rien enregistrer.
// Pour brancher la vraie base : Supabase > Project Settings > API, copiez
// "Project URL" et la clé "anon public". Cette clé peut être publique :
// la sécurité vient des règles de supabase/schema.sql (Row Level Security).

window.Obs = window.Obs || {};
Obs.CONFIG = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',

  // Dépôt du code du site (liens de l'onglet « Reproduire » des fiches) ; vide tant qu'il n'existe pas
  CODE_URL: '',
  // Code des instruments : si le nom de l'instrument contient la clé, la fiche donne le lien
  INSTRUMENT_CODE: { CTD: 'https://github.com/Sailowtech/SailowCTD' },

  // Vue de départ de la carte : [longitude, latitude] et zoom
  MAP_CENTER: [6.55, 46.44],
  MAP_ZOOM: 9.4,

  // Zones connues : une position hors de ces zones déclenche un avertissement
  // (souvent une faute de frappe). Ajoutez des zones si vous mesurez ailleurs.
  ZONES: [
    {
      name: 'Léman',
      polygon: [[6.148,46.207],[6.152,46.225],[6.165,46.255],[6.170,46.285],[6.195,46.315],[6.225,46.350],[6.240,46.378],[6.268,46.398],[6.300,46.415],[6.338,46.455],[6.380,46.462],[6.430,46.468],[6.470,46.478],[6.500,46.502],[6.540,46.510],[6.580,46.515],[6.630,46.505],[6.680,46.498],[6.720,46.488],[6.780,46.475],[6.840,46.460],[6.880,46.443],[6.910,46.425],[6.928,46.400],[6.905,46.385],[6.860,46.388],[6.805,46.388],[6.750,46.398],[6.680,46.405],[6.610,46.402],[6.560,46.398],[6.510,46.390],[6.470,46.378],[6.420,46.372],[6.380,46.360],[6.345,46.355],[6.330,46.368],[6.310,46.372],[6.290,46.358],[6.250,46.330],[6.230,46.300],[6.205,46.270],[6.175,46.240],[6.158,46.212]],
      margin_km: 1   // tolérance autour du contour (approximatif) : stations sur la rive
    }
  ]
};
