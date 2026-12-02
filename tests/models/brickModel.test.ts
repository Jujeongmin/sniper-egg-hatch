import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { ANIMALS, GUNS } from '../../src/sim/content.ts';
import { validateModel, type BrickModelDef } from '../../src/models/modelDef.ts';

const load = (dir: string): BrickModelDef[] =>
  readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as BrickModelDef);

test('every model json validates', () => {
  for (const def of [...load('src/models/animals'), ...load('src/models/guns')]) assert.deepEqual(validateModel(def), [], def.id);
});
test('every M1 animal/gun in content has a json', () => {
  const animals = new Set(load('src/models/animals').map((d) => d.id));
  const guns = new Set(load('src/models/guns').map((d) => d.id));
  for (const a of ANIMALS.filter((a) => a.zone <= 2)) assert.ok(animals.has(a.model), a.id);
  for (const g of GUNS.slice(0, 3)) assert.ok(guns.has(g.model), g.id);
});
test('animals have legs in both swing groups', () => {
  for (const def of load('src/models/animals')) {
    assert.ok(def.parts.some((p) => p.group === 'legA'), def.id);
    assert.ok(def.parts.some((p) => p.group === 'legB'), def.id);
  }
});
test('validateModel catches bad parts', () => {
  assert.ok(validateModel({ id: 'x', parts: [{ brick: 'brick-2x4', x: 0.3, y: 0, z: 0, color: '#fff' } as never] }).length >= 2);
});
