import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { loadArchive, crossCheck } from '../tools/glazy.mjs';
import { analyzeRecipe, indexMaterials } from '../js/chemistry.js';

const index = indexMaterials(JSON.parse(readFileSync(new URL('../data/materials.json', import.meta.url))));
const silica = { material: 'Silica (Quartz)', amount: 60.08 };
const zinc = { material: 'Zinc Oxide', amount: 81.38, additive: true };
const fixture = { materials: new Map([
  [15400, { name: 'Quartz', id: 15400, analysis: { SiO2: 100 } }],
  [15467, { name: 'Zinc', id: 15467, analysis: { ZnO: 100 } }],
]) };
const check = lines => crossCheck(lines, analyzeRecipe(lines, index), fixture, index);

test('independent unity includes additions and flags differing input analyses', () => {
  const result = check([silica, zinc]);
  const row = metric => result.rows.find(r => r.metric === metric);
  assert.equal(row('SiO2 UMF').derived, 1);
  assert.equal(row('ZnO UMF').derived, 1);
  assert.equal(row('SiO2 wt%').derived, 42.47);
  assert.equal(row('LOI %').differs, true);
  assert.equal(result.largest.material, silica.material);
  assert.equal(row('Si:Al').derived, null);
  assert.equal(check([silica]).rows.find(r => r.metric === 'SiO2 UMF').derived, null);
  assert.equal(check([zinc]).status, 'agrees at displayed precision');
});

test('never compares a partial recipe or an unverified archive', async () => {
  assert.equal(check([silica, { material: 'Alberta Slip 1000F Roasted', amount: 1 }]).status, 'unavailable');
  assert.match((await loadArchive(new URL(import.meta.url))).error, /incomplete/);
  const result = run([silica], '/missing/glazy.gz');
  assert.equal(result.analysis.oxides.SiO2.weightPct, 100);
  assert.equal(result.glazy.status, 'unavailable');
});

function run(lines, file) {
  return JSON.parse(execFileSync(process.execPath, ['tools/analyze.mjs', '--json'], {
    input: JSON.stringify({ lines }), env: { ...process.env, VIBE_CLAY_GLAZY: file },
  }))[0];
}

const file = process.env.VIBE_CLAY_GLAZY;
test('pinned Glazy export reproduces every archived batch percentage of recipe #1', { skip: !file }, async () => {
  const archive = await loadArchive(file);
  assert.equal(archive.materials?.size, 40, archive.error);
  const recipe = gunzipSync(readFileSync(file)).toString().split('\n-\n', 1)[0];
  assert.match(recipe, /^  ID: 1$/m);
  const lines = [...recipe.matchAll(/^      Name: '(.+)'\n      Percentage: ([\d.]+)/gm)]
    .map(([, material, amount]) => ({ material, amount: Number(amount) }));
  assert.equal(lines.length, 5);
  const { glazy } = run(lines, file);
  const expected = [...recipe.matchAll(/^    (\w+): ([\d.]+)$/gm)].filter(([, key]) => key !== 'ID');
  assert.equal(expected.length, 11);
  for (const [, oxide, pct] of expected)
    assert.ok(Math.abs(glazy.raw[oxide] - Number(pct)) <= 0.00005, oxide);
});
