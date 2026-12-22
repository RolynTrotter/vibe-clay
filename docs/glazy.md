# Glazy cross-check (T-0092)

## What runs

On each recipe and blend point, the skill starts reading a local copy of
[Derek Philip Au’s public Glazy data](https://github.com/derekphilipau/glazy-data/tree/aa81811dec9b49adfbb2041cffe13d80defa30ee)
alongside Clay’s analysis. See [skill setup](../skills/vibe-clay/SKILL.md#glazy-cross-check).
The archive and derived analyses are subject to the source’s
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) terms.
The archive stays outside the repo and skill zip. Neither calculator sends recipes anywhere.

This checks the inputs and arithmetic independently of analyzeRecipe. Glazy
supplies material analyses. The live Glazy calculator does **not** run.
The archive explicitly omits UMF. We reuse Clay’s molar masses and relative
expansion coefficients, so this check cannot catch errors in those constants.
The alternate calculation weights each material’s percentages by its share of
the entire batch (including additions), takes LOI directly from the archive,
normalizes oxide weights to fired mass, and divides oxide moles by total
alkali/alkaline-earth, ZnO and PbO moles for classic unity. The Si:Al value
is molar SiO2/Al2O3. Expansion is a mole-weighted estimate with zero contribution
from unlisted factors. Cost, body fit and Glazy’s patron CTE remain unchecked.

JSON exposes glazy.raw (as batched), mapping, rows, status and largest
(single-line oxide contribution difference in batch percentage points).
Flags compare at display precision, three decimals for UMF and two elsewhere.
Missing oxides count as zero. Undefined ratios and fluxless UMFs remain null.
Clay aliases resolve first, then an explicit ID table selects 40 of 41 materials.
Confirm the grade, especially broad aliases like OM4 → generic ball clay.
Roasted Alberta Slip has no confirmed match. Incomplete mappings block the
whole comparison. Prefer current supplier data for the actual lot. A difference
alone cannot establish which nominal analysis is closer.

## Access investigation, 2026-12-22

- [GitHub search](https://github.com/search?q=glazy+mcp&type=repositories)
  and the [official MCP registry](https://registry.modelcontextprotocol.io/v0.1/servers?search=glazy)
  returned unrelated Glazyr tooling. No supported recipe-analysis API surfaced
  in the Glazy documentation or repository search.
- The [calculator guide](https://help.glazy.org/guide/calculator) describes
  interactive entry, import and logged-in inventory. Anonymous analysis was
  not verified. [Robots rules](https://glazy.org/robots.txt) disallow
  ChatGPT-User and GPTBot. No scraping, login, private endpoints or submissions.
  [Calculated expansion](https://help.glazy.org/support) is a patron feature.
- The linked public archive requires no account. The loader verifies the exact
  compressed SHA-256 before extracting fixed-format fields. For a new export,
  audit the schema and mappings before changing the pin.

## Reproduce

After setup, run the following from the repository root.

```sh
VIBE_CLAY_GLAZY="$HOME/.cache/vibe-clay/glazy_20260531.yaml.gz" npm test
```

The integration test reads recipe #1 directly from the archive, resolves its
ingredients through the CLI and checks every published oxide and LOI to
0.00005 batch percentage points. Without the variable, offline CI runs the
synthetic arithmetic and failure tests and skips the archive test.
