// Present-tense (presente de indicativo) conjugation.
// Starter-deck verbs carry a checked table in the deck; this engine is the
// fallback for verbs you add yourself, and handles the common patterns:
// fully irregular verbs, stem changes, irregular "yo" forms, -uir, -iar/-uar.

export const PERSONS = ['yo', 'tú', 'él / ella / usted', 'nosotros', 'vosotros', 'ellos / ellas / ustedes'];
const REFL = ['me', 'te', 'se', 'nos', 'os', 'se'];

const IRREGULAR = {
  ser: 'soy eres es somos sois son',
  estar: 'estoy estás está estamos estáis están',
  ir: 'voy vas va vamos vais van',
  dar: 'doy das da damos dais dan',
  haber: 'he has ha hemos habéis han',
  saber: 'sé sabes sabe sabemos sabéis saben',
  caber: 'quepo cabes cabe cabemos cabéis caben',
  ver: 'veo ves ve vemos veis ven',
  'oír': 'oigo oyes oye oímos oís oyen',
  decir: 'digo dices dice decimos decís dicen',
  tener: 'tengo tienes tiene tenemos tenéis tienen',
  venir: 'vengo vienes viene venimos venís vienen',
  hacer: 'hago haces hace hacemos hacéis hacen',
  poner: 'pongo pones pone ponemos ponéis ponen',
  salir: 'salgo sales sale salimos salís salen',
  traer: 'traigo traes trae traemos traéis traen',
  caer: 'caigo caes cae caemos caéis caen',
  valer: 'valgo vales vale valemos valéis valen',
  querer: 'quiero quieres quiere queremos queréis quieren',
  poder: 'puedo puedes puede podemos podéis pueden',
  oler: 'huelo hueles huele olemos oléis huelen',
  'reír': 'río ríes ríe reímos reís ríen',
  'sonreír': 'sonrío sonríes sonríe sonreímos sonreís sonríen',
  'freír': 'frío fríes fríe freímos freís fríen',
  jugar: 'juego juegas juega jugamos jugáis juegan',
  huir: 'huyo huyes huye huimos huis huyen',
  prohibir: 'prohíbo prohíbes prohíbe prohibimos prohibís prohíben',
  reunir: 'reúno reúnes reúne reunimos reunís reúnen',
};
// Verbs built on an irregular one share its pattern (mantener, suponer...).
const PREFIXABLE = ['tener', 'venir', 'poner', 'hacer', 'traer', 'decir', 'salir', 'valer'];

const E_IE = new Set(('pensar cerrar empezar comenzar entender perder despertar calentar sentar sentir preferir divertir ' +
  'sugerir convertir mentir nevar recomendar defender encender tender atender sembrar apretar negar regar fregar gobernar ' +
  'confesar merendar temblar tropezar hervir advertir referir herir consentir extender ascender descender querer ' +
  'arrepentir invertir requerir atravesar despertar enterrar manifestar plegar aventar').split(' '));
const O_UE = new Set(('dormir volver encontrar contar mostrar recordar costar almorzar probar soñar volar llover doler morir ' +
  'mover resolver devolver envolver colgar sonar acostar acordar demostrar aprobar rogar soltar torcer cocer renovar ' +
  'forzar esforzar tronar promover remover absolver disolver comprobar consolar degollar poder').split(' '));
const E_I = new Set(('pedir repetir servir seguir vestir medir despedir elegir competir corregir conseguir impedir perseguir ' +
  'gemir rendir reñir teñir ceñir expedir derretir investir').split(' '));
const IAR_ACCENT = new Set('enviar confiar esquiar guiar vaciar variar criar fiar resfriar desconfiar ampliar desafiar espiar fotografiar liar'.split(' '));
const UAR_ACCENT = new Set('continuar actuar graduar evaluar situar acentuar insinuar habituar exceptuar'.split(' '));
const GUSTAR_LIKE = new Set('gustar encantar importar interesar faltar molestar doler fascinar preocupar sobrar quedar'.split(' '));

const ENDINGS = {
  ar: ['o', 'as', 'a', 'amos', 'áis', 'an'],
  er: ['o', 'es', 'e', 'emos', 'éis', 'en'],
  ir: ['o', 'es', 'e', 'imos', 'ís', 'en'],
};

function regular(inf) {
  const type = inf.slice(-2).replace('í', 'i');
  const stem = inf.slice(0, -2);
  return ENDINGS[type] ? ENDINGS[type].map((e) => stem + e) : null;
}

function changeLast(stem, from, to) {
  const i = stem.lastIndexOf(from);
  return i < 0 ? stem : stem.slice(0, i) + to + stem.slice(i + from.length);
}

function conjugateBase(inf) {
  if (IRREGULAR[inf]) return { forms: IRREGULAR[inf].split(' '), known: true };
  for (const base of PREFIXABLE) {
    if (inf.length > base.length && inf.endsWith(base)) {
      const pre = inf.slice(0, -base.length);
      return { forms: IRREGULAR[base].split(' ').map((f) => pre + f), known: true };
    }
  }
  const type = inf.slice(-2);
  if (!ENDINGS[type]) return null;
  let stem = inf.slice(0, -2);
  const end = ENDINGS[type];
  let known = false;

  // Stem for the "boot" forms (yo, tú, él, ellos).
  let boot = stem;
  if (E_IE.has(inf)) { boot = changeLast(stem, 'e', 'ie'); known = true; }
  else if (O_UE.has(inf)) { boot = changeLast(stem, 'o', 'ue'); known = true; }
  else if (E_I.has(inf)) { boot = changeLast(stem, 'e', 'i'); known = true; }
  else if (IAR_ACCENT.has(inf)) { boot = changeLast(stem, 'i', 'í'); known = true; }
  else if (UAR_ACCENT.has(inf)) { boot = changeLast(stem, 'u', 'ú'); known = true; }

  // -uir (not -guir/-quir): construyo, construyes...
  if (type === 'ir' && /[^gq]uir$/.test(inf)) {
    const y = stem + 'y';
    return { forms: [y + 'o', y + 'es', y + 'e', stem + 'imos', stem + 'ís', y + 'en'], known: true };
  }

  const forms = [boot + end[0], boot + end[1], boot + end[2], stem + end[3], stem + end[4], boot + end[5]];

  // Irregular "yo" forms.
  if (/[aeiou]c(er|ir)$/.test(inf) && !/(hacer|decir|cocer|mecer)$/.test(inf)) {
    forms[0] = boot.slice(0, -1) + 'zco'; known = true;           // conozco, traduzco
  } else if (/[^aeiou]cer$/.test(inf)) {
    forms[0] = boot.slice(0, -1) + 'zo'; known = true;            // venzo, tuerzo
  } else if (/g(er|ir)$/.test(inf)) {
    forms[0] = boot.slice(0, -1) + 'jo'; known = true;            // escojo, elijo
  } else if (/guir$/.test(inf)) {
    forms[0] = boot.slice(0, -1) + 'o'; known = true;             // sigo, distingo
  }
  return { forms, known };
}

// Returns { forms: [6], irregular: [6 booleans], gustarLike, reflexive } or null.
export function conjugate(es) {
  if (!es) return null;
  const words = es.trim().toLowerCase().split(/\s+/);
  let verb = words[0];
  const rest = words.slice(1).join(' ');
  let reflexive = false;
  if (/(ar|er|ir|ír)se$/.test(verb)) { reflexive = true; verb = verb.slice(0, -2); }
  if (!/(ar|er|ir|ír)$/.test(verb)) return null;
  const base = conjugateBase(verb);
  if (!base) return null;
  const reg = regular(verb.replace('ír', 'ir')) || [];
  const forms = base.forms.map((f, i) => (reflexive ? REFL[i] + ' ' : '') + f + (rest ? ' ' + rest : ''));
  return {
    forms,
    irregular: base.forms.map((f, i) => f !== reg[i]),
    reflexive,
    gustarLike: GUSTAR_LIKE.has(verb),
  };
}

// Marks which forms in a given table differ from the regular pattern.
export function irregularMask(es, forms) {
  const words = (es || '').trim().toLowerCase().split(/\s+/);
  let verb = words[0] || '';
  if (/(ar|er|ir|ír)se$/.test(verb)) verb = verb.slice(0, -2);
  const reg = regular(verb.replace('ír', 'ir'));
  if (!reg) return forms.map(() => false);
  return forms.map((f, i) => {
    const bare = f.replace(/^(me|te|se|nos|os) /, '').split(' ')[0];
    return bare !== reg[i];
  });
}

export const GUSTAR_NOTE = 'Usually used like gustar: the thing is the subject. Me gusta + one thing, me gustan + several (me gusta el café, me gustan los tacos).';
