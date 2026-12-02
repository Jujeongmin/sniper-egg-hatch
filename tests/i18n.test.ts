import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '../src/i18n/strings.ts';
import { ANIMALS, GUNS, RARITY_ORDER, ZONES } from '../src/sim/content.ts';
import { detectLang } from '../src/i18n/i18n.ts';

const S = STRINGS as Record<string, { ko: string; en: string }>;
test('every key has ko and en non-empty', () => {
  for (const [k, v] of Object.entries(S)) {
    assert.ok(v.ko.trim().length > 0, `${k} ko`);
    assert.ok(v.en.trim().length > 0, `${k} en`);
  }
});
test('every animal/gun/zone/rarity has a name key', () => {
  for (const a of ANIMALS) assert.ok(S[`animal.${a.id}`], a.id);
  for (const g of GUNS) assert.ok(S[`gun.${g.id}`], g.id);
  for (const z of ZONES) assert.ok(S[`zone.${z.key}`], z.key);
  for (const r of RARITY_ORDER) assert.ok(S[`rarity.${r}`], r);
});
test('detectLang: saved wins, ko browser -> ko, else en', () => {
  assert.equal(detectLang('en', ['ko-KR']), 'en');
  assert.equal(detectLang(null, ['ko-KR', 'en']), 'ko');
  assert.equal(detectLang(null, ['ja-JP']), 'en');
  assert.equal(detectLang('xx', []), 'en');
});
