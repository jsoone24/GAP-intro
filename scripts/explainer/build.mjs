import { gzipSync } from "node:zlib";
import { readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

await build({
  absWorkingDir: fileURLToPath(new URL("../../", import.meta.url)),
  entryPoints: ["scripts/explainer/entry.jsx"],
  outfile: "public/explainer-cut/movie.js",
  bundle: true,
  format: "esm",
  jsx: "automatic",
  minify: true,
  define: {
    "import.meta.env.DEV": "false",
    // The standalone player lives one directory below the page.
    "import.meta.env.BASE_URL": '"../"',
    "process.env.NODE_ENV": '"production"',
  },
});

const asset = new URL("../../public/explainer-cut/studio.glb",import.meta.url);
await writeFile(new URL("./studio.glb.gz",asset),gzipSync(await readFile(asset),{level:9}));
