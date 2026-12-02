/* Liste initiale des marques et modèles de la page Réparation (copiée en base au premier démarrage,
   ensuite gérée dans Admin › Réparations › Modèles & photos).
   Tecno, itel et Infinix sont volontairement absents : ces marques ont leur propre SAV officiel à Abidjan.
   « cam » = style du bloc photo de la maquette 3D ; « color » = teinte de la maquette. */
window.REPAIR_BRANDS = [
  { name: 'Apple', cam: 'apple', color: '#1d1d1f', models: [
    'iPhone 17 Pro Max', 'iPhone 17 Pro', 'iPhone Air', 'iPhone 17', 'iPhone 16e', 'iPhone 16 Pro Max', 'iPhone 16 Pro', 'iPhone 16 Plus', 'iPhone 16',
    'iPhone 15 Pro Max', 'iPhone 15 Pro', 'iPhone 15 Plus', 'iPhone 15', 'iPhone 14 Pro Max', 'iPhone 14 Pro', 'iPhone 14 Plus', 'iPhone 14',
    'iPhone 13 Pro Max', 'iPhone 13 Pro', 'iPhone 13', 'iPhone 13 mini', 'iPhone 12 Pro Max', 'iPhone 12 Pro', 'iPhone 12', 'iPhone 12 mini',
    'iPhone SE (2022)', 'iPhone SE (2020)', 'iPhone 11 Pro Max', 'iPhone 11 Pro', 'iPhone 11', 'iPhone XS Max', 'iPhone XS', 'iPhone XR', 'iPhone X',
    'iPhone 8 Plus', 'iPhone 8', 'iPhone 7 Plus', 'iPhone 7'] },
  { name: 'Samsung', cam: 'samsung', color: '#2b3a55', models: [
    'Galaxy S25 Ultra', 'Galaxy S25 Edge', 'Galaxy S25+', 'Galaxy S25', 'Galaxy S25 FE', 'Galaxy S24 Ultra', 'Galaxy S24+', 'Galaxy S24', 'Galaxy S24 FE', 'Galaxy S23 Ultra', 'Galaxy S23+',
    'Galaxy S23', 'Galaxy S23 FE', 'Galaxy S22 Ultra', 'Galaxy S22+', 'Galaxy S22', 'Galaxy S21 Ultra', 'Galaxy S21', 'Galaxy S21 FE', 'Galaxy S20 Ultra', 'Galaxy S20',
    'Galaxy Z Fold7', 'Galaxy Z Flip7', 'Galaxy Z Fold6', 'Galaxy Z Flip6', 'Galaxy Z Fold5', 'Galaxy Z Flip5', 'Galaxy Note 20 Ultra', 'Galaxy Note 20', 'Galaxy Note 10+',
    'Galaxy A56', 'Galaxy A55', 'Galaxy A54', 'Galaxy A36', 'Galaxy A35', 'Galaxy A34', 'Galaxy A26', 'Galaxy A25', 'Galaxy A24', 'Galaxy A16', 'Galaxy A15',
    'Galaxy A14', 'Galaxy A06', 'Galaxy A05s', 'Galaxy A05', 'Galaxy A04s', 'Galaxy A73', 'Galaxy A53', 'Galaxy A33', 'Galaxy A23', 'Galaxy A13', 'Galaxy A03'] },
  { name: 'Xiaomi', cam: 'xiaomi', color: '#3a3f47', catalog: true, models: [
    'Xiaomi 15T Pro', 'Xiaomi 15T', 'Xiaomi 15 Ultra', 'Xiaomi 15', 'Xiaomi 14T Pro', 'Xiaomi 14T', 'Xiaomi 14 Ultra', 'Xiaomi 14', 'Xiaomi 13T Pro', 'Xiaomi 13T', 'Xiaomi 13', 'Xiaomi 12'] },
  { name: 'Redmi', cam: 'xiaomi', color: '#5b6b7f', catalog: true, models: [
    'Redmi Note 14 Pro+ 5G', 'Redmi Note 14 Pro', 'Redmi Note 14', 'Redmi Note 13 Pro+', 'Redmi Note 13 Pro', 'Redmi Note 13', 'Redmi Note 12 Pro', 'Redmi Note 12',
    'Redmi Note 11', 'Redmi 14C', 'Redmi 13C', 'Redmi 13', 'Redmi 12', 'Redmi A5', 'Redmi A3'] },
  { name: 'POCO', cam: 'xiaomi', color: '#2a2a2a', catalog: true, models: [
    'POCO F7 Pro', 'POCO F6 Pro', 'POCO F6', 'POCO X7 Pro', 'POCO X7', 'POCO X6 Pro', 'POCO M6 Pro', 'POCO C75', 'POCO C65'] },
  { name: 'Google', cam: 'pixel', color: '#e8e4dc', light: true, models: [
    'Pixel 10 Pro XL', 'Pixel 10 Pro', 'Pixel 10', 'Pixel 9 Pro XL', 'Pixel 9 Pro', 'Pixel 9', 'Pixel 9a', 'Pixel 8 Pro', 'Pixel 8', 'Pixel 8a', 'Pixel 7 Pro', 'Pixel 7', 'Pixel 7a', 'Pixel 6 Pro', 'Pixel 6', 'Pixel 6a'] },
  { name: 'Huawei', cam: 'round', color: '#3b2f4a', models: [
    'P60 Pro', 'P50 Pro', 'P40 Pro', 'P30 Pro', 'P30', 'Mate 50 Pro', 'Mate 40 Pro', 'Nova 12', 'Nova 11', 'Nova 10', 'Nova 9', 'Y9a', 'Y7a'] },
  { name: 'Honor', cam: 'round', color: '#1f3b4d', models: ['Magic6 Pro', 'Honor 200 Pro', 'Honor 200', 'Honor 90', 'Honor X9b', 'Honor X8b', 'Honor X7b', 'Honor X6b'] },
  { name: 'Oppo', cam: 'default', color: '#1e4d45', models: ['Reno12 Pro', 'Reno12', 'Reno11', 'Reno10', 'Find X5 Pro', 'A98', 'A79', 'A78', 'A58', 'A38', 'A18'] },
  { name: 'Vivo', cam: 'round', color: '#24365c', models: ['V40', 'V30', 'V29', 'Y36', 'Y28', 'Y17s'] },
  { name: 'Realme', cam: 'default', color: '#5c4a1e', models: ['Realme 12 Pro+', 'Realme 12', 'Realme 11 Pro', 'Realme C67', 'Realme C55', 'Realme C53', 'Realme Note 50'] },
  { name: 'OnePlus', cam: 'round', color: '#3d1f1f', models: ['OnePlus 13', 'OnePlus 12', 'OnePlus 11', 'OnePlus Nord 4', 'OnePlus Nord CE4'] },
  { name: 'Motorola', cam: 'default', color: '#25324a', models: ['Edge 50 Pro', 'Edge 40', 'Moto G84', 'Moto G54', 'Moto G34', 'Moto G24'] },
  { name: 'Nokia', cam: 'round', color: '#1d2b4f', models: ['Nokia G42', 'Nokia G22', 'Nokia C32', 'Nokia C22'] },
];
