// Structure de départ de la boutique (spécialiste Xiaomi : smartphones, tablettes, TV, objets connectés).
// Les produits s'ajoutent depuis l'admin (Ajouter un produit / Importer des produits).
module.exports = {
  categories: [
    { name: 'Smartphones', slug: 'smartphones', icon: 'smartphone' },
    { name: 'iPhone & Apple', slug: 'apple', icon: 'phone_iphone' },
    { name: 'Tablettes', slug: 'tablettes', icon: 'tablet_android' },
    { name: 'Objets connectés', slug: 'objets-connectes', icon: 'watch' },
    { name: 'TV & Box TV', slug: 'tv', icon: 'tv' },
    { name: 'Caméras connectées', slug: 'cameras-connectees', icon: 'videocam' },
    { name: 'Accessoires', slug: 'accessoires', icon: 'cable' },
    { name: 'Maison intelligente', slug: 'maison-intelligente', icon: 'home_iot_device' },
    { name: 'Style de vie', slug: 'style-de-vie', icon: 'electric_scooter' },
  ],
  // Anciennes données de démonstration (supprimées automatiquement par la migration du catalogue)
  legacyDemoSkus: ["FC27_PS5","OLA_SWITCH","M15_STICK","REPETEUR_N300","PS5_SLIM_STD","SMART_CAMERA_C3","NITRAM_AVR_1050","CMF_BUDS_PRO2","GTA6_XBOX","REMARKABLE_PRO","LG_DUALCOOL_2CV","OSMO_POCKET3","DJI_MIC2","OSMO_MOBILE8","BRODU_BT5","YESIDO_220W","BOSE_SL_MICRO","TV_4K_55","WATCH_AMOLED","FAN_RECH","FRIGO_2P","LAPTOP_14"],
  legacyDemoCategories: ["gadgets-tech","consoles","jeux-video","tv","smartwatches","ventilateurs","electromenager","informatique","audio","securite","climatisation","tablettes"],
  banner: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCaFLpp5S_jM2ltZGEX_RWwQYK_2owAijfcMGMGJCXPQpgRaxQtnRjYqUAWTyXYVopIiV1Bq-ywV7uPs1n9FivmvEp-YKUSOxcfjDaBpfm94musUa7LI45B8sI29uGOKrGKtP8WBrSO-ChBie1hsUk8If2h3Hes6-m2MLRm_eOhhnBCPKiUJ0B7TrWRMRBVQ49hr0HhGrM0gu-nk7jdIDqqM_rxWz-03rmkZcSxz1xU',
};
