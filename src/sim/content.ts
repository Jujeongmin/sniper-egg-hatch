/**
 * 게임 데이터 표 (클라이언트·서버 공유). 이름은 i18n 키(animal.<id>, gun.<id>, zone.<key>)로만.
 * 수치는 M1 기준 (스펙 6.8: 무과금이 지역 1·2를 30분 안에, M3에서 재조정).
 */
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary' | 'mythic';
export const RARITY_ORDER: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];

export type Size = 'normal' | 'big' | 'huge' | 'colossal';
export const SIZES: Record<Size, { mult: number; weight: number }> = {
  normal: { mult: 1, weight: 0.85 },
  big: { mult: 2, weight: 0.12 },
  huge: { mult: 5, weight: 0.025 },
  colossal: { mult: 15, weight: 0.005 },
};
export const SIZE_IDS = Object.keys(SIZES) as Size[];

export type Mutation = 'none' | 'silver' | 'gold';
export const MUTATIONS: Record<Mutation, { mult: number; weight: number }> = {
  none: { mult: 1, weight: 0.88 },
  silver: { mult: 1.5, weight: 0.10 },
  gold: { mult: 3, weight: 0.02 },
};
export const MUTATION_IDS = Object.keys(MUTATIONS) as Mutation[];

export interface ZoneDef { id: number; key: string; rangeNeed: number; distFrom: number; distTo: number }
/** 거리 = 사격장에서 플레이어로부터 m. 지역 구간은 이어짐 */
export const ZONES: readonly ZoneDef[] = [
  { id: 1, key: 'meadow', rangeNeed: 0, distFrom: 20, distTo: 150 },
  { id: 2, key: 'woods', rangeNeed: 1000, distFrom: 150, distTo: 330 },
  { id: 3, key: 'dunes', rangeNeed: 4500, distFrom: 330, distTo: 540 },
  { id: 4, key: 'jungle', rangeNeed: 20000, distFrom: 540, distTo: 780 },
  { id: 5, key: 'snow', rangeNeed: 90000, distFrom: 780, distTo: 1050 },
  { id: 6, key: 'swamp', rangeNeed: 400000, distFrom: 1050, distTo: 1350 },
  { id: 7, key: 'sky', rangeNeed: 1800000, distFrom: 1350, distTo: 1700 },
  { id: 8, key: 'volcano', rangeNeed: 8000000, distFrom: 1700, distTo: 2100 },
  { id: 9, key: 'candy', rangeNeed: 36000000, distFrom: 2100, distTo: 2550 },
  { id: 10, key: 'space', rangeNeed: 160000000, distFrom: 2550, distTo: 3050 },
];
/** 마지막 지역 끝까지 닿는 사거리 */
export const RANGE_MAX = 720000000;

export interface AnimalDef { id: string; zone: number; rarity: Rarity; weight: number; income: number; model: string }

/** 지역마다 8칸 등급 사다리 (출현 가중치 합 100) */
const LADDER: ReadonlyArray<{ rarity: Rarity; weight: number; income: number }> = [
  { rarity: 'common', weight: 36, income: 1 },
  { rarity: 'common', weight: 27, income: 1.3 },
  { rarity: 'uncommon', weight: 15, income: 2.2 },
  { rarity: 'uncommon', weight: 11, income: 2.8 },
  { rarity: 'rare', weight: 7, income: 6 },
  { rarity: 'epic', weight: 3.2, income: 15 },
  { rarity: 'legendary', weight: 0.7, income: 50 },
  { rarity: 'mythic', weight: 0.1, income: 250 },
];

const ZONE_ANIMALS: readonly (readonly string[])[] = [
  ['bunny', 'chick', 'piglet', 'lamb', 'fox', 'deer', 'rainbow_pony', 'golden_goose'],
  ['squirrel', 'hedgehog', 'raccoon', 'badger', 'owl', 'bear', 'moon_stag', 'crown_moose'],
  ['lizard', 'meerkat', 'camel', 'fennec', 'scorpion', 'armadillo', 'sphinx_cat', 'sand_wyrm'],
  ['frog', 'parrot', 'monkey', 'sloth', 'elephant', 'tiger', 'peacock', 'emerald_serpent'],
  ['penguin', 'seal', 'arctic_hare', 'walrus', 'polar_bear', 'snow_yak', 'crystal_reindeer', 'frost_mammoth'],
  ['newt', 'duck', 'turtle', 'beaver', 'heron', 'crocodile', 'hippo', 'swamp_hydra'],
  ['cloud_sheep', 'bluebird', 'cloud_bat', 'star_bunny', 'pegasus', 'griffin', 'thunder_eagle', 'sky_whale'],
  ['lava_toad', 'magma_beetle', 'ember_boar', 'fire_salamander', 'flame_ram', 'obsidian_drake', 'sun_lion', 'jelly_dragon'],
  ['gummy_bear', 'lolli_bird', 'cookie_turtle', 'cotton_lamb', 'donut_pig', 'mint_fox', 'candy_unicorn', 'gummy_king'],
  ['moon_rabbit', 'comet_bird', 'ufo_frog', 'astro_pup', 'meteor_beetle', 'nebula_cat', 'planet_turtle', 'star_whale'],
];

export const ANIMALS: readonly AnimalDef[] = ZONE_ANIMALS.flatMap((ids, zi) =>
  ids.map((id, k) => {
    const l = LADDER[k]!;
    return { id, zone: zi + 1, rarity: l.rarity, weight: l.weight, income: l.income * 6 ** zi, model: id };
  }),
);

const BY_ID = new Map(ANIMALS.map((a) => [a.id, a]));
export function animalById(id: string): AnimalDef | undefined {
  return BY_ID.get(id);
}

/** hands: 1 = 한 손 권총 (훈련 때 책상 없이 서서 쏨), 2 = 두 손 총 (책상이 솟아오름) */
/** dice: 쏠 때 굴리는 주사위 (g = 금 [1,2,2,3,3,5], w = 흰 [1,1,1,2,2,3]). 참고작: 첫 권총은 흰 1개, 좋은 총일수록 늘어남. 행운 = 곱 */
export interface GunDef { id: string; rarity: Rarity; price: number; rangePerShot: number; maxZoom: number; model: string; hands: 1 | 2; dice: string }
const DICE_BY_GUN = ['w', 'g', 'gw', 'gg', 'ggw', 'ggw', 'ggg', 'ggg', 'gggw', 'gggw', 'gggg', 'gggg', 'ggggw', 'ggggg'];
let gunNo = 0;
const gun = (id: string, rarity: Rarity, price: number, rangePerShot: number, maxZoom: number, hands: 1 | 2 = 2): GunDef => ({ id, rarity, price, rangePerShot, maxZoom, model: id, hands, dice: DICE_BY_GUN[gunNo++] ?? 'ggggg' });
// 최대 확대: 예전 값의 약 1.7배 (사용자 2026-12-03 "더 확대")
export const GUNS: readonly GunDef[] = [
  gun('cork_popper', 'common', 0, 1, 5, 1),
  gun('pea_shooter', 'common', 200, 2, 5, 1),
  gun('bubble_rifle', 'common', 2000, 3, 6),
  gun('twig_sniper', 'uncommon', 15000, 5, 7),
  gun('candy_carbine', 'uncommon', 120000, 8, 8),
  gun('frost_longshot', 'rare', 1e+06, 13, 10),
  gun('star_marksman', 'rare', 8e+06, 21, 11),
  gun('thunder_bolt', 'epic', 6.5e+07, 34, 12),
  gun('comet_lancer', 'epic', 5e+08, 55, 14),
  gun('dragon_scope', 'legendary', 4e+09, 89, 16),
  gun('galaxy_piercer', 'legendary', 3.2e+10, 144, 18),
  gun('rainbow_ray', 'mythic', 3e+11, 233, 21),
  gun('candy_cannon', 'mythic', 3e+12, 377, 26),
  gun('nova_blaster', 'mythic', 3e+13, 610, 30),
];

/** 고를 수 있는 캐릭터 (config/characters.ts의 id와 같아야 함) */
export const CHAR_IDS = ['blue', 'yellow', 'red', 'pink', 'white', 'black'] as const;
