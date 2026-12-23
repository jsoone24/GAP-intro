import { pack } from "gltfpack";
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

// Keep all triangles, named materials and animated nodes. Floating-point positions
// preserve the object space used by the carbon shader and the rotor pivots.
const asset = new URL("../../public/explainer-cut/studio.glb", import.meta.url);
const source = await readFile(asset);
let packed;
await pack(["-i", "studio.glb", "-o", "packed.glb", "-kn", "-km", "-vpf", "-vp", "16",
  "-vn", "12", "-cc", "-ce", "ext"], {
  read: () => source,
  write: (_, bytes) => { packed = Buffer.from(bytes); },
});
await writeFile(new URL("studio.meshopt.glb.gz", asset), gzipSync(packed, { level: 9 }));
