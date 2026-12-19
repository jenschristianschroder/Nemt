import { additions, staples } from './collection.ts'
import reviews from './recipe-photos.json' with { type: 'json' }
// Both recipe grams and the editable can size use the weight after draining.
// Keep preparation wording separate from the product names used for shopping.
export const drainedPulses: Record<string, string> = {
  chick: 'kikærterne',
  bean: 'de sorte bønner',
}
// Grams, millilitres, or pieces. Pack sizes are editable planning defaults.
export const aisles = ['Frugt og grønt', 'Køl', 'Kolonial', 'Brød', 'Frost', 'Øvrige']
export const foods: Record<string, [string, number, string, number, string?]> = {
  ...staples,
  pasta: ['Rigatoni', 2, 'g', 500, 'hvede,gluten'],
  tom: ['Cherrytomater', 0, 'g', 250],
  gar: ['Hvidløg', 0, 'fed', 10],
  burr: ['Burrata med vegetabilsk osteløbe', 1, 'g', 125, 'mælk,laktose'],
  basil: ['Basilikum', 0, 'g', 20],
  oil: ['Olivenolie', 2, 'ml', 500],
  salt: ['Salt', 2, 'g', 500],
  pep: ['Sort peber', 2, 'g', 40],
  chick: ['Kikærter', 2, 'g', 240],
  rice: ['Basmati, tørvægt', 2, 'g', 1000],
  spin: ['Babyspinat', 0, 'g', 100],
  coco: ['Kokosmælk', 2, 'ml', 400],
  curry: ['Karry', 2, 'g', 40, 'sennep, selleri'],
  lime: ['Lime', 0, 'stk.', 1],
  cil: ['Koriander', 0, 'g', 20],
  bean: ['Sorte bønner', 2, 'g', 240],
  corn: ['Majs, drænet', 2, 'g', 140],
  taco: ['Små majstortillaer', 3, 'stk.', 8, 'majs'],
  avo: ['Avocado', 0, 'stk.', 1],
  cab: ['Rødkål', 0, 'g', 700],
  salsa: ['Tomatsalsa', 2, 'g', 230, 'tomat,løg'],
  spag: ['Spaghetti', 2, 'g', 500, 'hvede,gluten'],
  peas: ['Ekstra fine ærter', 4, 'g', 500],
  pesto: ['Vegetarisk pesto', 1, 'g', 130, 'nødder,cashew,pinjekerner,mælk,laktose,basilikum'],
  lemon: ['Citron', 0, 'stk.', 1],
  pizza: ['Forbagt pizzabund', 3, 'stk.', 2, 'hvede,gluten'],
  pass: ['Passata', 2, 'ml', 500, 'tomat'],
  mozz: ['Mozzarella med vegetabilsk osteløbe', 1, 'g', 125, 'mælk,laktose'],
  lent: ['Røde linser, tørvægt', 2, 'g', 400],
  yog: ['Græsk yoghurt', 1, 'g', 500, 'mælk,laktose'],
  ginger: ['Ingefær', 0, 'g', 100],
  tofu: ['Fast tofu', 1, 'g', 200, 'soja'],
  nood: ['Risnudler', 2, 'g', 250],
  car: ['Gulerødder', 0, 'g', 500],
  soy: ['Sojasauce', 2, 'ml', 150, 'soja,hvede,gluten'],
  ses: ['Sesamfrø', 2, 'g', 100, 'sesam'],
  onion: ['Forårsløg', 0, 'stk.', 5],
  white: ['Hvide bønner, drænet', 2, 'g', 240],
  cuc: ['Agurk', 0, 'stk.', 1],
  feta: ['Salatost med vegetabilsk osteløbe', 1, 'g', 200, 'mælk,laktose'],
  red: ['Rødløg', 0, 'stk.', 1],
  olives: ['Sorte oliven, drænet', 2, 'g', 150],
  egg: ['Æg', 1, 'stk.', 10, 'æg'],
  bread: ['Fuldkornsbrød', 3, 'g', 500, 'hvede,gluten,rug,sesam'],
  pars: ['Persille', 0, 'g', 20],
  berry: ['Friske jordbær', 0, 'g', 400],
  van: ['Vaniljesukker', 2, 'g', 100],
  mint: ['Mynte', 0, 'g', 20],
  fish: ['Varmrøget laks', 1, 'g', 125, 'fisk,laks'],
  meat: ['Stegt kylling, spiseklar', 1, 'g', 150, 'kylling'],
}
// Older manual lines and saved product matches can contain the former default
// name. Preserve custom labels and branded product names.
export function shoppingLabel(key: string, name: string) {
  if (
    Object.hasOwn(drainedPulses, key) &&
    name.toLowerCase() === foods[key][0].toLowerCase() + ', drænet'
  )
    return foods[key][0]
  return name
}
export type Amounts = Record<string, number>
export type Step = [string, string, number?]
export type Recipe = {
  title: string
  description: string
  time: number
  active: number
  ingredients: Amounts
  optional?: string[]
  prep: string[]
  steps: Step[]
  sources?: { title: string; url: string }[]
  quick?: boolean
  vegan?: boolean
}
export const recipes: Recipe[] = [
  {
    title: 'Cremet tomatpasta med burrata',
    description:
      'Saftige cherrytomater, frisk basilikum og blød burrata i en enkel pastaret med masser af smag.',
    time: 25,
    active: 15,
    ingredients: { pasta: 100, tom: 150, burr: 65, basil: 4, gar: 1, oil: 10, salt: 3, pep: 0.3 },
    prep: ['Skyl tomater og basilikum', 'Pil hvidløgene', 'Find en stor gryde og en pande frem'],
    steps: [
      [
        'Gør grøntsagerne klar',
        'Sæt rigeligt vand over i en gryde. Skyl og halvér {tom}. Pil og hak {gar} fint. Skyl {basil}.',
      ],
      [
        'Kog pastaen',
        'Kom {salt} og {pasta} i det kogende vand. Kog efter pakkens anvisning, til pastaen har lidt bid. Lav saucen imens.',
        10,
      ],
      [
        'Lav tomatsaucen',
        'Varm {oil} på panden. Svits hvidløget kort, og tilsæt tomaterne. Steg ved middel varme, til de falder sammen. Mos dem let.',
        8,
      ],
      [
        'Vend pastaen i',
        'Gem en kop kogevand. Hæld resten fra, og vend pastaen i saucen. Rør lidt kogevand i, til saucen er cremet.',
      ],
      [
        'Anret med burrata',
        'Riv {burr} i mindre stykker over pastaen. Fordel basilikumbladene, og krydr med {pep}.',
      ],
    ],
  },
  {
    title: 'Kikærter i karry',
    description: 'Mild kokoskarry med frisk spinat, lime og duftende basmatiris.',
    time: 25,
    active: 12,
    vegan: true,
    ingredients: { rice: 75, chick: 140, coco: 130, curry: 4, spin: 40, lime: 0.33, oil: 5, cil: 3 },
    prep: ['Skyl risene', 'Skyl spinat, lime og koriander', 'Lad kikærterne dryppe af'],
    steps: [
      ['Kog ris', 'Skyl {rice}, og kog efter anvisningen på posen. Lav karryen imens.', 12],
      [
        'Lad karryen simre',
        'Rist {curry} i {oil} i en gryde. Tilsæt {chick} og {coco}. Lad det simre under omrøring.',
        9,
      ],
      [
        'Tilsæt det grønne',
        'Skyl og vend {spin} i. Smag til med saft fra {lime}. Servér med ris og {cil}.',
      ],
    ],
  },
  {
    title: 'Tacos med sorte bønner',
    description: 'Lune majstortillaer med avocado, sprød kål, salsa og lime.',
    time: 20,
    active: 15,
    vegan: true,
    ingredients: { bean: 140, corn: 50, taco: 3, avo: 0.5, cab: 60, lime: 0.5, salsa: 45, cil: 3 },
    optional: ['cil'],
    prep: ['Skyl kål og lime', 'Dræn bønner og majs', 'Find skåle til fyldet'],
    steps: [
      [
        'Snit og skær',
        'Skyl og snit {cab}. Skær {avo} i tern og {lime} i både. Dryp lidt limesaft over avocadoen.',
      ],
      ['Varm fyldet', 'Varm {bean} og {corn} med lidt vand i en gryde.', 5],
      [
        'Fyld dine tacos',
        'Varm {taco} efter anvisningen. Fyld med bønner, majs, avocado og kål. Top med {salsa} og servér med limebåde. Drys evt. med {cil}.',
      ],
    ],
  },
  {
    title: 'Grøn ærtepasta',
    description: 'Spaghetti med søde ærter, basilikumpesto og et frisk strejf af citron.',
    time: 15,
    active: 7,
    quick: true,
    ingredients: { spag: 100, peas: 150, pesto: 35, lemon: 0.25, basil: 3, hard: 10, pep: 0.2 },
    optional: ['hard', 'pep'],
    prep: ['Kog vand i elkedlen', 'Skyl citron og basilikum'],
    steps: [
      ['Kog spaghetti', 'Hæld kogende vand i en gryde, og kog {spag} efter anvisningen.', 8],
      [
        'Kom ærterne i',
        'Kog {peas} med de sidste minutter efter posens anvisning. Gem lidt kogevand, og hæld resten fra.',
        3,
      ],
      [
        'Vend sammen',
        'Vend med {pesto}, lidt kogevand, saft af {lemon} og {basil}. Top evt. med tynde flager af {hard} og {pep}.',
      ],
    ],
  },
  {
    title: 'Pizza margherita',
    description: 'Sprød bund med fyldig tomat, smeltet mozzarella og frisk basilikum.',
    time: 25,
    active: 12,
    ingredients: { pizza: 0.5, mozz: 80, pass: 70, tomato: 60, basil: 4, oil: 5, pep: 0.2 },
    optional: ['pep'],
    prep: ['Tænd ovnen på 225 °C', 'Skyl basilikum', 'Lad osten dryppe af'],
    steps: [
      [
        'Varm ovnen op',
        'Forvarm ovnen til 225 °C varmluft eller følg pakkens anvisning. Find bageplader frem til {pizza}.',
      ],
      [
        'Fordel fyldet',
        'Smør bundene med {pass}. Fordel plukket mozzarella ({mozz}) og tynde skiver af {tomato} på bundene.',
      ],
      [
        'Bag pizzaerne',
        'Bag til bundene er sprøde og osten gylden. Brug flere hold ved behov. Top med {basil}, {oil} og evt. {pep}.',
        10,
      ],
    ],
  },
  {
    title: 'Rød linsedahl',
    description: 'Varmende linser med ingefær, tomat og en skefuld kølig yoghurt.',
    time: 25,
    active: 10,
    ingredients: { lent: 85, pass: 120, coco: 90, ginger: 5, curry: 3, yog: 40, cil: 3, chili: 0.2 },
    optional: ['chili'],
    prep: ['Skyl linserne grundigt', 'Riv ingefæren', 'Skyl koriander'],
    steps: [
      [
        'Bland i gryden',
        'Skyl {lent}. Kom i en gryde med {pass}, {coco}, {curry}, revet ingefær ({ginger}) og vand til det dækker.',
      ],
      [
        'Kog linserne møre',
        'Lad retten simre under jævnlig omrøring. Følg kogetiden på pakken. Spæd med vand ved behov.',
        18,
      ],
      ['Servér', 'Top med {yog} og {cil}. Drys evt. med {chili}.'],
    ],
  },
  {
    title: 'Nudler med sprød tofu',
    description: 'Gylden tofu, risnudler og sprøde grøntsager med soja og sesam.',
    time: 25,
    active: 20,
    vegan: true,
    ingredients: {
      tofu: 140,
      nood: 85,
      car: 80,
      soy: 15,
      ses: 6,
      onion: 1,
      oil: 10,
      cab: 40,
      pepper: 55,
      cil: 3,
    },
    optional: ['cil'],
    prep: ['Dup tofuen tør', 'Skyl grøntsagerne', 'Sæt vand over'],
    steps: [
      [
        'Klargør fyldet',
        'Skær {tofu} i tern, {car} og {pepper} i tynde strimler og {onion} i ringe. Snit {cab} fint.',
      ],
      [
        'Steg tofuen',
        'Steg tofuen i {oil}, til den er gylden på alle sider. Tilbered imens {nood} efter pakkens anvisning.',
        8,
      ],
      [
        'Vend i wokken',
        'Tilsæt grønt, nudler og {soy}. Vend ved høj varme i 2 minutter. Drys med {ses} og evt. {cil}.',
        2,
      ],
    ],
  },
  {
    title: 'Græsk bønnesalat',
    description: 'En mættende salat med hvide bønner, tomater, salt ost og oliven.',
    time: 15,
    active: 15,
    quick: true,
    ingredients: {
      white: 160,
      tom: 100,
      cuc: 0.3,
      feta: 60,
      red: 0.25,
      olives: 25,
      thyme: 0.5,
      lemon: 0.25,
      oil: 10,
    },
    prep: ['Skyl agurk og tomater', 'Dræn bønner og oliven', 'Find en stor skål frem'],
    steps: [
      ['Skær grønt', 'Skyl og skær {cuc} i tern. Halvér {tom} og snit {red} i tynde skiver.'],
      [
        'Vend salaten',
        'Bland med {white} og {olives}. Vend med {oil}, {thyme} og saft fra {lemon}. Skær {feta} i tern og fordel ovenpå.',
      ],
    ],
  },
  {
    title: 'Shakshuka med brød',
    description: 'Æg i en krydret tomatsauce med frisk persille og groft brød.',
    time: 25,
    active: 12,
    ingredients: {
      egg: 2,
      pass: 200,
      gar: 1,
      oil: 5,
      curry: 2,
      pars: 4,
      bread: 90,
      pepper: 75,
      pep: 0.2,
    },
    optional: ['pep'],
    prep: ['Pil hvidløg', 'Skyl persille', 'Find en pande med låg'],
    steps: [
      [
        'Kog saucen',
        'Skær {pepper} i små tern og steg dem i {oil}. Svits hakket hvidløg ({gar}) og {curry} med. Tilsæt {pass}, og lad saucen simre.',
        8,
      ],
      [
        'Tilsæt æg',
        'Lav fordybninger og slå {egg} ud i dem. Læg låg på og lad simre, til æggene er gennemtilberedte.',
        9,
      ],
      ['Anret', 'Top med {pars} og evt. {pep}. Servér med {bread}.'],
    ],
  },
  {
    title: 'Jordbær med vanilje',
    description: 'Friske bær med en let vaniljecreme og mynte.',
    time: 10,
    active: 10,
    ingredients: { berry: 100, yog: 100, van: 5, mint: 2, granola: 20 },
    prep: ['Find portionsglas frem', 'Skyl mynte og bær'],
    steps: [
      ['Rør cremen', 'Rør {yog} med {van}. Dæk til og stil på køl.'],
      [
        'Anret desserten',
        'Skyl og skær {berry} i skiver. Læg bær, creme og {granola} lagvis i glas lige før servering. Pynt med {mint}.',
      ],
    ],
  },
  {
    title: 'Tomatsalat med basilikum',
    description: 'Frisk tomat med olivenolie og basilikum.',
    time: 8,
    active: 8,
    vegan: true,
    ingredients: { tom: 100, basil: 3, oil: 5, pep: 0.2 },
    prep: ['Skyl basilikum og tomater'],
    steps: [['Anret salaten', 'Skyl og halvér {tom}. Vend med {oil}, {basil} og {pep}.']],
  },
  {
    title: 'Bønner i tomat',
    description: 'Et hurtigt måltid fra skabet med hvide bønner og milde krydderier.',
    time: 12,
    active: 5,
    quick: true,
    vegan: true,
    ingredients: { white: 200, pass: 180, curry: 3, oil: 5, pep: 0.2 },
    optional: ['pep'],
    prep: ['Dræn bønnerne', 'Find en lille gryde frem'],
    steps: [
      ['Rist karryen', 'Varm {oil} op, og rist {curry} kort.'],
      ['Kog igennem', 'Rør {white} og {pass} i. Lad simre og rør undervejs. Krydr evt. med {pep}.', 9],
    ],
  },
  ...additions,
]
export const mainIds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, ...additions.map((_, i) => i + 12)]
export const illustration = '/food/ai.svg'
const photos: Record<number, { approved?: string; hold?: string }> = reviews
export function photo(id: number) {
  const approval = id >= 0 && id < recipes.length && photos[id]?.approved
  // The service worker caches photos by URL. Never reuse a previous review's image.
  return approval ? '/food/' + id + '.webp?v=' + approval.slice(0, 12) : illustration
}
