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
  { id: 2, key: 'woods', rangeNeed: 750, distFrom: 150, distTo: 350 },
  { id: 3, key: 'dunes', rangeNeed: 3000, distFrom: 350, distTo: 600 },
  { id: 4, key: 'snow', rangeNeed: 12000, distFrom: 600, distTo: 900 },
  { id: 5, key: 'volcano', rangeNeed: 50000, distFrom: 900, distTo: 1300 },
];
/** 마지막 지역 끝까지 닿는 사거리 */
export const RANGE_MAX = 200000;

export interface AnimalDef { id: string; zone: number; rarity: Rarity; weight: number; income: number; model: string }

const LADDER: ReadonlyArray<{ rarity: Rarity; weight: number; income: number }> = [
  { rarity: 'common', weight: 40, income: 1 },
  { rarity: 'common', weight: 30, income: 1.4 },
  { rarity: 'uncommon', weight: 18, income: 2.5 },
  { rarity: 'rare', weight: 8, income: 6 },
  { rarity: 'epic', weight: 3.5, income: 15 },
  { rarity: 'legendary', weight: 0.5, income: 50 },
];

const ZONE_ANIMALS: readonly (readonly string[])[] = [
  ['bunny', 'chick', 'piglet', 'fox', 'deer', 'rainbow_pony'],
  ['squirrel', 'hedgehog', 'raccoon', 'owl', 'bear', 'moon_stag'],
  ['lizard', 'meerkat', 'camel', 'fennec', 'armadillo', 'sphinx_cat'],
  ['penguin', 'seal', 'walrus', 'polar_bear', 'snow_yak', 'crystal_reindeer'],
  ['lava_toad', 'magma_beetle', 'ember_boar', 'flame_ram', 'obsidian_drake', 'jelly_dragon'],
];

export const ANIMALS: readonly AnimalDef[] = ZONE_ANIMALS.flatMap((ids, zi) =>
  ids.map((id, k) => {
    const l = LADDER[k]!;
    const rarity: Rarity = zi === 4 && k === 5 ? 'mythic' : l.rarity;
    return { id, zone: zi + 1, rarity, weight: l.weight, income: l.income * 8 ** zi, model: id };
  }),
);

const BY_ID = new Map(ANIMALS.map((a) => [a.id, a]));
export function animalById(id: string): AnimalDef | undefined {
  return BY_ID.get(id);
}

export interface GunDef { id: string; rarity: Rarity; price: number; rangePerShot: number; maxZoom: number; model: string }
const gun = (id: string, rarity: Rarity, price: number, rangePerShot: number, maxZoom: number): GunDef => ({ id, rarity, price, rangePerShot, maxZoom, model: id });
export const GUNS: readonly GunDef[] = [
  gun('cork_popper', 'common', 0, 1, 3),
  gun('pea_shooter', 'common', 150, 2, 3),
  gun('bubble_rifle', 'common', 1200, 4, 4),
  gun('twig_sniper', 'uncommon', 8000, 7, 4),
  gun('candy_carbine', 'uncommon', 40000, 12, 5),
  gun('frost_longshot', 'rare', 250000, 20, 6),
  gun('star_marksman', 'rare', 1.5e6, 35, 6),
  gun('thunder_bolt', 'epic', 1e7, 60, 7),
  gun('comet_lancer', 'epic', 7e7, 100, 8),
  gun('dragon_scope', 'legendary', 5e8, 180, 9),
  gun('galaxy_piercer', 'legendary', 4e9, 320, 10),
  gun('rainbow_ray', 'mythic', 3e10, 600, 12),
];

/** 고를 수 있는 캐릭터 (config/characters.ts의 id와 같아야 함) */
export const CHAR_IDS = ['blue', 'yellow', 'red', 'pink', 'white', 'black'] as const;
