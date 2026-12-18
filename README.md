# Blind Spot in Sensor Fusion

[Project page](https://jsoone24.github.io/GAP-intro/) · [Paper](https://www.usenix.org/conference/vehiclesec26/presentation/han) · [Research code](https://github.com/postech-compsec/GAP) · [Artifact](https://doi.org/10.5281/zenodo.19652756)

This repository builds the interactive project page for the USENIX VehicleSec 2026 paper. The site replays recorded flights. It builds from the files in this repository without access to a research drive.

## Run locally

Use Node.js 24, npm and Python 3. The data checks use the Python standard library.

```sh
npm ci
npm run dev
```

Astro prints the local URL. Edit the article in `src/paper.mdx`. After editing the embedded player, run `npm run explainer` and reload the page. Both dev and production builds generate the player automatically on startup.

## Where to make changes

| Change | Files |
| --- | --- |
| Article, links and citations | `src/paper.mdx`, `bibliography.bib` |
| Page shell, metadata and styling | `src/pages/index.astro`, `src/styles/global.css` |
| Diagrams and playback controls | `src/components/story/`, `src/components/learning/` |
| Flight console and shared 3D renderer | `src/components/console/`, `src/lib/flight/` |
| Evaluation figures and real flights | `src/components/eval/`, `src/components/realflight/` |
| Explainer timing, captions and mobile layout | `scripts/explainer/shots.js`, `portrait.js`, `entry.jsx` |
| Player shell and models | `public/explainer-cut/` |
| Released data and media | `public/data/`, `public/media/` |
| Tests and deployment | `scripts/qa/`, `scripts/flight/`, `.github/workflows/pages.yml` |

Keep the reported paper results and the replay counts distinct. Preserve the data used by each replay when updating its visual presentation. Anything in `public/` is downloadable. Keep raw logs, source video, credentials and private notes outside this repository.

## Verify a change

```sh
npm run verify
npx playwright install chromium --only-shell
npm run test:site
```

The first command runs the data and playback tests, checks Astro types and builds `dist/`. The browser check starts a temporary preview and checks the explainer, charts, tabs and real-flight viewer at desktop and mobile widths. To use an installed Chrome, run `CHROME_CHANNEL=chrome npm run test:site`.

To reproduce the Pages path locally, set these variables before running the checks in the same shell.

```sh
export SITE_URL=https://jsoone24.github.io
export SITE_BASE=/GAP-intro/
npm run verify
npm run test:site
npm run preview
```

Use `import.meta.env.BASE_URL` for page assets and `flightDataUrl()` for browser requests under `data/`. Files inside the player resolve relative to `explainer-cut/player.html`. The build generates `movie.js` and `studio.glb.gz`. Do not edit these generated files.

## Publish

Pull requests targeting `main` run verification without deployment permissions. A push to `main` publishes the verified build to GitHub Pages. You can also run [the workflow](https://github.com/jsoone24/GAP-intro/actions/workflows/pages.yml) manually on `main`. Keep Settings → Pages → Source set to GitHub Actions.

To check the deployed page, run `npm run test:site -- https://jsoone24.github.io/GAP-intro/`. If a later change causes a regression, revert that change on `main` and push. The workflow rebuilds and deploys the restored version.

The page uses [Roman Hauksson-Neill’s academic project template](https://research-template.roman.technology), swisstopo terrain and OpenStreetMap data. Preserve the credits in the page and maps.

## Theme and traffic

The page starts in light mode. A manual theme selection is saved in the browser.

The Pages workflow reads the repository variable `GA_MEASUREMENT_ID`. The tag loads on the canonical production URL only. To see this page separately in the shared GA4 property, filter by the path `/GAP-intro/`. The page sends the canonical page location without the query or fragment and uses only the referring origin. Local previews and automated checks do not load the tag. To disable analytics, remove the variable and run the workflow again. Keep the [privacy notice](https://jsoone24.github.io/privacy/) current.
