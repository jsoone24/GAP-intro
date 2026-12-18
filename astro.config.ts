import { defineConfig, fontProviders } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import icon from "astro-icon";
import mdx from "@astrojs/mdx";
import { unified } from "@astrojs/markdown-remark";
import rehypeCitation from "rehype-citation";
import react from "@astrojs/react";
import astroExpressiveCode from "astro-expressive-code";

// Pages serves the site under the repository name. Local previews default to /.
const base = process.env.SITE_BASE || "/";

export default defineConfig({
  base,
  trailingSlash: "always",
  site: process.env.SITE_URL || undefined,
  vite: {
    plugins: [tailwindcss()],
    // The three.js engine chunk (~565 kB raw, ~146 kB gzipped) loads lazily, only when a flight
    // console scrolls into view, so its size does not delay the page.
    build: { chunkSizeWarningLimit: 600 },
    // Pre-bundle React up front so Vite does not re-optimize mid-session,
    // which leaves the browser holding stale dependency chunks in dev.
    optimizeDeps: {
      include: ["react", "react-dom", "react-dom/client", "react/jsx-dev-runtime"],
    },
  },
  markdown: {
    processor: unified({
      rehypePlugins: [
        [rehypeCitation, {
          bibliography: "bibliography.bib",
          csl: "vancouver",
          linkCitations: true,
          showTooltips: true,
        }],
      ],
    }),
  },
  integrations: [
    icon(),
    astroExpressiveCode({
      styleOverrides: {
        borderRadius: "0.25rem",
        borderWidth: "0",
        codeBackground: ({ theme }) =>
          `var(--color-zinc-${theme.type === "dark" ? "800" : "200"})`,
        frames: {
          shadowColor: "transparent",
        },
      },
      // Dark is the base theme (applied at :root); with useDarkModeMediaQuery the light theme is
      // applied under prefers-color-scheme: light unless data-theme="dark" is set. The selectors
      // below make an explicit data-theme="light" | "dark" win over the OS scheme, so the three
      // states (device, light, dark) work in both OS schemes.
      themes: ["github-dark", "github-light"],
      useDarkModeMediaQuery: true,
      themeCssSelector: (theme) =>
        theme.type === "dark" ? `[data-theme="dark"]` : `[data-theme="light"]`,
    }),
    mdx(),
    react(),
  ],
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Noto Sans",
      cssVariable: "--font-noto-sans",
      weights: ["100 900"],
    },
  ],
  image: {
    responsiveStyles: true,
  },
});
