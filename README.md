# Blind Spot in Sensor Fusion

[Project page](https://jsoone24.github.io/GAP-intro/) · [USENIX VehicleSec 2026](https://www.usenix.org/conference/vehiclesec26/presentation/han) · [Research code](https://github.com/postech-compsec/GAP) · [Artifact](https://doi.org/10.5281/zenodo.19652756)

Jongsoo Han and Seulbae Kim · POSTECH CompSec Lab

Compare a drone’s flight path with the autopilot’s estimate, or replay seven real flights alongside their telemetry. The Astro site includes the replay data, so you can run it without the original logs.

## Run locally

Use Node.js 24 and npm. The verification scripts also need Python 3 and its standard library.

```sh
npm ci
npm run dev
```

Open the URL Astro prints. The `dev` and `build` scripts compile the player automatically. After editing the player during a dev session, run `npm run explainer` and reload the page.

## Where to edit

| What you want to change | Source |
| --- | --- |
| Text, resource links and citations | [Article](src/paper.mdx) and [bibliography](bibliography.bib) |
| Layout, metadata and styles | [Page](src/pages/index.astro), [header](src/components/Header.astro) and [CSS](src/styles/global.css) |
| Diagrams and training plots | [Story](src/components/story/) and [learning](src/components/learning/) |
| Flight replay and 3D rendering | [Console](src/components/console/) and [flight utilities](src/lib/flight/) |
| Research questions and results | [Tabs](src/components/story/RqList.astro), [figures](src/components/eval/) and [real flights](src/components/realflight/) |
| Explainer timing and captions | [Cue sheet](scripts/explainer/shots.js), [mobile layout](scripts/explainer/portrait.js) and [player logic](scripts/explainer/entry.jsx) |
| Player assets, recordings and data | [Player](public/explainer-cut/), [media](public/media/) and [data](public/data/) |

Edit the [player source](scripts/explainer/) or the [3D model](public/explainer-cut/studio.glb). The build regenerates `movie.js` and `studio.meshopt.glb.gz`.

Report paper results and replay counts separately. Keep each replay within one experimental run. Everything in `public/` is downloadable, so keep raw logs, original footage, credentials and private notes out of the repository.

## Test a change

```sh
npm run verify
npx playwright install chromium --only-shell
npm run test:site
```

`npm run verify` checks the data and playback logic, runs Astro’s type checker and builds `dist/`. The [browser tests](scripts/qa/site.mjs) check a temporary preview at desktop and mobile widths. With Chrome installed, skip the Chromium download and run `CHROME_CHANNEL=chrome npm run test:site`.

To reproduce the GitHub Pages path, export these variables before building and testing.

```sh
export SITE_URL=https://jsoone24.github.io
export SITE_BASE=/GAP-intro/
```

Use `import.meta.env.BASE_URL` for page assets and `flightDataUrl()` for requests under `data/`. The embedded player resolves files relative to `explainer-cut/player.html`.

## Publish

[GitHub Actions](.github/workflows/pages.yml) checks pull requests targeting `main`. A push to `main` publishes the site after the checks pass. Keep **Settings → Pages → Source** set to **GitHub Actions**. To redeploy, [run the workflow](https://github.com/jsoone24/GAP-intro/actions/workflows/pages.yml) on `main`. To roll back, revert the change and push the revert.

Check the published page with `npm run test:site -- https://jsoone24.github.io/GAP-intro/`.

## Theme and analytics

The site defaults to light mode and remembers theme changes. In GA4, filter by page path `/GAP-intro/` to see GAP visits.

The workflow reads the repository variable `GA_MEASUREMENT_ID`. [Analytics.astro](src/components/Analytics.astro) loads the tag only on the public page. It sends the canonical URL without query parameters or fragments and only the origin of the referring page. Local previews, embedded players and automated browser checks skip the tag. To disable analytics, remove the variable and redeploy. Keep the [privacy notice](https://jsoone24.github.io/privacy/) up to date.

## Credits

The site uses [Roman Hauksson-Neill’s Academic Project Page Template](https://research-template.roman.technology/), terrain from swisstopo and map data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). Keep the credits visible when changing the maps or page layout.
