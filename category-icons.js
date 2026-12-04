const options = {
  wallet: ['👛', 'Dinero'],
  briefcase: ['💼', 'Trabajo'],
  store: ['🏪', 'Negocio'],
  coins: ['🪙', 'Monedas'],
  gift: ['🎁', 'Regalos'],
  house: ['🏠', 'Hogar'],
  'shopping-cart': ['🛒', 'Supermercado'],
  shopping: ['🛍️', 'Compras'],
  utensils: ['🍽️', 'Comida'],
  fuel: ['⛽', 'Gasolina'],
  car: ['🚗', 'Auto'],
  zap: ['⚡', 'Luz y servicios'],
  water: ['💧', 'Agua'],
  smartphone: ['📱', 'Teléfono'],
  'credit-card': ['💳', 'Tarjetas'],
  'heart-pulse': ['🩺', 'Salud'],
  film: ['🎬', 'Entretenimiento'],
  shirt: ['👕', 'Ropa'],
  'hand-heart': ['🤝', 'Donativos'],
  'graduation-cap': ['🎓', 'Educación'],
  shield: ['🛡️', 'Protección'],
  'shield-check': ['🛡️', 'Seguros'],
  repeat: ['🔁', 'Suscripciones'],
  plane: ['✈️', 'Viajes'],
  landmark: ['🏦', 'Banco'],
  target: ['🎯', 'Metas'],
  'piggy-bank': ['🐷', 'Ahorros'],
  'trending-up': ['📈', 'Inversiones'],
  'circle-plus': ['➕', 'Otros ingresos'],
  ellipsis: ['🏷️', 'Otros']
};

const byName = [
  [/supermercado|compra de alimentos/, 'shopping-cart'],
  [/restaurante|comida|cafe/, 'utensils'],
  [/salario|sueldo|nomina|trabajo/, 'briefcase'],
  [/negocio/, 'store'],
  [/vivienda|hogar|alquiler|hipoteca/, 'house'],
  [/gasolina|combustible/, 'fuel'],
  [/auto|transporte|vehiculo/, 'car'],
  [/luz|electricidad/, 'zap'],
  [/agua/, 'water'],
  [/celular|telefono|internet/, 'smartphone'],
  [/tarjeta/, 'credit-card'],
  [/salud|medicament/, 'heart-pulse'],
  [/entretenimiento|cine/, 'film'],
  [/ropa/, 'shirt'],
  [/diezmo|ofrenda|donativo/, 'hand-heart'],
  [/educacion|escuela/, 'graduation-cap'],
  [/seguro/, 'shield-check'],
  [/suscripci/, 'repeat'],
  [/vacaciones|viaje/, 'plane'],
  [/inversion/, 'trending-up'],
  [/ahorro|emergencia|retiro/, 'piggy-bank'],
  [/compra/, 'shopping']
];

const normalized = value => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export function categoryIcon(name, kind, categories = []) {
  const key = normalized(name);
  const matches = categories.filter(row => (row.kind || row.transaction_type) === kind && normalized(row.name) === key);
  const choice = matches.find(row => row.user_id) || matches[0];
  if (choice && Object.hasOwn(options, choice.icon)) return options[choice.icon][0];
  const matched = byName.find(([test]) => test.test(key));
  const fallback = matched?.[1] || (kind === 'income' ? 'wallet' : kind === 'saving' ? 'piggy-bank' : 'ellipsis');
  return options[fallback][0];
}

export function categoryIconOptions(current = 'auto') {
  const choices = [['auto', '✨ Automático'], ...Object.entries(options).map(([key, [icon, label]]) => [key, icon + ' ' + label])];
  if (current && current !== 'auto' && !Object.hasOwn(options, current)) {
    choices.push([current, 'Conservar el ícono actual']);
  }
  return choices;
}

