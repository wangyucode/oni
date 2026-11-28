# ONI V4 Wiki JSON schema

V4 serves static JSON from `/upload/oni/v4/wiki/` and optimized images from
`/upload/oni/v4/images/`. The 2.2.x Wiki API, V3 images and calculator data
retain their existing paths. The TypeScript contract is in [src/types/wiki.ts](../src/types/wiki.ts).

| File | Contents |
| --- | --- |
| `manifest.json` | `schemaVersion: 4`, `buildVersion` (UTC build timestamp), `gamePath` (source data directory), `gameBuild` (Steam build ID, or `null`), `generatedAt` (ISO timestamp), `counts` (`pages`, `searchItems`, `elements`), `imageBaseUrl`, `defaultImageExt`, `tintedPngImages` (PNG basenames), and `categories` (array of `{ id, count }`). |
| `search-index.json` | Compact array of `{ slug, link, title, category, icon, style, keywords }`. There is one row per page. The Mini Program can filter titles and keyword arrays locally. Icon and style are empty strings when unavailable. |
| `pages/<slug>.json` | One `WikiPageV4` with `title`, `link`, optional `parent`, and `sections`. Each section has an optional `id`, a `grid`, `row`, or `col` layout, and a `widgets` array. |

Pages accept all the widget shapes from `src/types/data.ts` including
`title`, `subtitle`, `section-header`, `divider`, `image`, `video`,
`body`, `small-link`, `large-link`, `grid`, and `conversion`.
Optional `meta` contains `slug`, `category`, and optional `elementId`, `dlc`,
`updatedAt` (ISO timestamp), and `element`. The `element` object contains
`state` and any available `specificHeatCapacity`, `thermalConductivity`,
`lowTemp`, `highTemp`, `lowTempTransitionTarget`, `highTempTransitionTarget`,
and `molarMass`. Page temperatures are in Celsius. The C# Mod exporter
outputs element temperatures in Kelvin; `build-v4.mjs` converts them to
Celsius (subtracting 273.15). Transition targets are game element IDs.

Use `normalizeWikiLink('/entry/Electrolyzer')` to look up
`pages/electrolyzer.json`. Encode the slug as one URL path segment when
constructing the page URL. Image references use `/images/<file>`.
`resolveWikiImageUrl` maps these paths to V4 and changes PNG to WebP when
the manifest specifies WebP. JPEG images also map to WebP. It keeps the
original PNG for filenames listed in `tintedPngImages`.

## Data Source

All wiki data is sourced from the local C# Mod export in
`.cache/oni-v4-export/`. The Mod produces:

- `export-manifest.json` — build metadata and counts.
- `codex-export.json` — all codex entries (with widgets, sub-entries, DLC
  restrictions, inline markup), and element records.
- `images/*.png` — all UI sprites extracted from the game.

There is **no dependency** on `.cache/oni-v3/` or the remote V3 rsync
sources. The `sync-v3-cache.sh` script is retained for reference but is
not used by the V4 pipeline.

## Pipeline

Run the pipeline with Node 24 and the existing pnpm dependencies.

1. **build-v4** · `pnpm wiki:build` reads `.cache/oni-v4-export/export-manifest.json` and `codex-export.json`, converting all codex entries, category trees, sub-entries, widgets (text, title, image, links, grids, dividers, conversion panels, temperature transition panels, recipe panels), inline rich-text markup (`<link>`, `<b>`, `<color>`, `<style>`), DLC labels, and element metadata. Output goes to `dist-v4/wiki/`.
2. **optimize-images** · `pnpm wiki:images` uses uv and Pillow to generate `dist-v4/images/` from `.cache/oni-v4-export/images/` and `.cache/oni-v4-work/image-report.json`. Tinted PNGs fit within 256 × 256. Other PNG and JPEG files are encoded as WebP and fit within 512 × 512.
3. **validate-v4** · `pnpm wiki:validate` checks the schema, index and manifest counts, internal links, image paths and tint exceptions. Schema and consistency errors exit nonzero. Unresolved page references and missing image files are warnings. When `dist-v4/images/` exists, validation reports the exact count of missing referenced image files.
4. **diff-v4** · `pnpm wiki:diff [previous-wiki-dir] [current-wiki-dir]` reports added, removed and modified pages and element property changes. The defaults are `.cache/oni-v4-work/previous/wiki/` and `dist-v4/wiki/`.
5. **deploy-v4** · `pnpm wiki:deploy:dry` requires all referenced images to be present and previews the rsync changes. To publish both generated trees under `/upload/oni/v4/`, run `bash scripts/wiki-pipeline/deploy-v4.sh --apply`.
