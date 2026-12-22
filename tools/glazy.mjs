// Independent mass balance using Glazy's public 2026-05-31 material analyses.
// See docs/glazy.md for attribution, verification and limitations.
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { OXIDE_MOLAR_MASS, EXPANSION_FACTOR } from '../js/chemistry.js';

// Explicit IDs for canonical Clay materials. Never silently substitute raw for roasted.
const ids = new Map([
  ['Silica (Quartz)', 15400],
  ['Kaolin (EPK)', 15137],
  ['Kaolin (Calcined)', 15094],
  ['Ball Clay (generic)', 15058],
  ['Custer Feldspar (Potash)', 15131],
  ['Nepheline Syenite', 15349],
  ['Soda Feldspar (NC-4)', 15348],
  ['Minspar 200', 15470],
  ['Whiting (Calcium Carbonate)', 15457],
  ['Wollastonite', 15458],
  ['Dolomite', 15135],
  ['Talc', 15433],
  ['Magnesium Carbonate', 15331],
  ['Gerstley Borate', 15252],
  ['Frit 3134 (Ferro)', 15169],
  ['Frit 3124 (Ferro)', 15168],
  ['Frit 3195 (Ferro)', 15171],
  ['Frit 3110 (Ferro)', 15167],
  ['Frit 3249 (Ferro)', 15750],
  ['Zinc Oxide', 15467],
  ['Lithium Carbonate', 15323],
  ['Spodumene', 15422],
  ['Barium Carbonate', 15062],
  ['Strontium Carbonate', 15431],
  ['Bone Ash', 15080],
  ['Tricalcium Phosphate', 15594],
  ['Alberta Slip', 15016],
  ['Tin Oxide', 15442],
  ['Zircopax (Zircon)', 15469],
  ['Titanium Dioxide', 15443],
  ['Rutile', 15393],
  ['Red Iron Oxide', 15387],
  ['Black Iron Oxide', 15077],
  ['Cobalt Carbonate', 15114],
  ['Cobalt Oxide (Black)', 15117],
  ['Copper Carbonate', 15120],
  ['Copper Oxide (Black)', 15122],
  ['Manganese Dioxide', 15336],
  ['Chrome Oxide', 15108],
  ['Nickel Oxide (green)', 15264],
]);

const digest = 'c98330055fa3bb7a3e6863e79007a9cbdef34e25f059cd7391490d508dd8a2c3';
const defaultFile = join(homedir(), '.cache', 'vibe-clay', 'glazy_20260531.yaml.gz');

export async function loadArchive(file = process.env.VIBE_CLAY_GLAZY || defaultFile) {
  try {
    const bytes = await readFile(file);
    if (createHash('sha256').update(bytes).digest('hex') !== digest)
      return { error: 'wrong or incomplete Glazy archive (expected 2026-05-31)' };

    // Only this exact snapshot is accepted. Extract its top-level material
    // fields, ignoring descriptions, creator metadata and nested ingredient IDs.
    const materials = new Map();
    const wanted = new Set(ids.values());
    for (const record of gunzipSync(bytes).toString().split(/^-$\n/m)) {
      const id = Number(record.match(/^  ID: (\d+)$/m)?.[1]);
      if (!wanted.has(id) || !/^  Type: 'Material'$/m.test(record)) continue;
      const name = record.match(/^  Name: '(.*)'$/m)?.[1];
      const block = record.match(/^  Percent Analysis:\n((?:    .+\n?)+)/m)?.[1];
      if (!name || !block) continue;
      const analysis = {};
      for (const line of block.trim().split('\n')) {
        const [oxide, value] = line.trim().split(': ');
        if (!Number.isFinite(Number(value))) throw new Error('invalid oxide value');
        analysis[oxide] = Number(value);
      }
      materials.set(id, { id, name, analysis });
      if (materials.size === wanted.size) break;
    }
    return { materials };
  } catch (err) {
    return { error: err.code === 'ENOENT' ? 'Glazy archive missing (see skill setup)' : err.message };
  }
}

const fluxes = new Set(['Na2O','K2O','Li2O','CaO','MgO','BaO','SrO','ZnO','PbO']);
const masses = { ...OXIDE_MOLAR_MASS, FeO: 71.844 };
const sum = values => values.reduce((a,b) => a + b, 0);
const source = 'Glazy archive 2026-05-31 · local calculation';

export function crossCheck(lines, clay, archive, index) {
  const unavailable = reason => ({ source, status: 'unavailable', reason });
  if (archive.error) return unavailable(archive.error);
  const batch = lines.filter(l => l.amount > 0);
  const total = sum(batch.map(l => Number(l.amount)));
  if (!total || !Number.isFinite(total)) return unavailable('invalid batch');
  const mapping = [], raw = {};
  let largest = null;
  for (const { material, amount } of batch) {
    const entry = archive.materials.get(ids.get(material));
    if (!entry) return unavailable('no Glazy match for ' + material);
    const { id, name, analysis } = entry;
    mapping.push({ material, id, name });
    const local = index.get(material).oxides;
    for (const oxide of new Set([...Object.keys(local), ...Object.keys(analysis)])) {
      if (oxide === 'LOI') continue;
      const delta = ((analysis[oxide] || 0) - (local[oxide] || 0)) * amount / total;
      if (Math.abs(delta) > Math.abs(largest?.delta || 0))
        largest = { material, oxide, delta };
    }
    for (const [oxide, pct] of Object.entries(analysis)) {
      if (oxide !== 'LOI' && !masses[oxide]) return unavailable('unsupported oxide ' + oxide + ' in ' + name);
      raw[oxide] = (raw[oxide] || 0) + pct * (amount / total);
    }
  }
  const { LOI = 0, ...weights } = raw;
  const fired = sum(Object.values(weights));
  if (!fired) return unavailable('no fired oxides');
  const mol = Object.fromEntries(Object.entries(weights).map(([o,w]) => [o, w / masses[o]]));
  const unity = sum([...fluxes].map(o => mol[o] || 0));
  const expansion = sum(Object.keys(mol).map(o => mol[o] * (EXPANSION_FACTOR[o] || 0))) / sum(Object.values(mol));
  const rows = [];
  function add(metric, local, value, digits = 2) {
    const derived = value == null ? null : Number(value.toFixed(digits));
    rows.push({ metric, clay: local, derived, differs: local !== derived });
  }
  add('LOI %', clay.loiPct, LOI);
  add('Si:Al', clay.ratios.SiO2_Al2O3, mol.Al2O3 ? (mol.SiO2 || 0) / mol.Al2O3 : null);
  add('Expansion (rel)', clay.thermalExpansion, expansion);
  for (const o of new Set([...Object.keys(clay.oxides), ...Object.keys(weights)])) {
    add(o + ' wt%', clay.oxides[o]?.weightPct ?? 0, 100 * (weights[o] || 0) / fired);
    add(o + ' UMF', clay.hasFlux ? clay.oxides[o]?.umf ?? 0 : null, unity ? (mol[o] || 0) / unity : null, 3);
  }
  const status = rows.some(row => row.differs) ? 'differences' : 'agrees at displayed precision';
  return { source, status, mapping, rows, raw, largest, unchecked: ['cost', 'fit', 'Glazy patron CTE'] };
}

export function printCheck(check) {
  console.log(check.source + ' — ' + check.status);
  if (check.reason) return console.log('  ' + check.reason);
  console.log('  ' + check.mapping.map(m => m.name + ' #' + m.id).join(', '));
  console.log('  Metric              Clay    Derived');
  for (const { metric, clay, derived, differs } of check.rows) {
    const cell = n => String(n ?? '—').padStart(9);
    console.log('  ' + metric.padEnd(15) + cell(clay) + cell(derived) + (differs ? ' ⚠' : ''));
  }
  if (check.status === 'differences' && check.largest) {
    const { material, oxide, delta } = check.largest;
    console.log('  Largest input shift (archive minus Clay): ' + material + ', ' + oxide + ' ' + delta.toFixed(3) + ' batch percentage points.');
  }
  if (check.status === 'differences')
    console.log('  Check grades and analyses first. Prefer a matching supplier lot over either nominal value.');
  console.log('  Unchecked: ' + check.unchecked.join(', '));
}
