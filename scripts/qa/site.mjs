// Run against dist/ with the build's SITE_BASE, or pass a live URL as an argument.
import assert from "node:assert/strict";
import { preview } from "astro";
import { chromium } from "playwright";

const live = process.argv[2];
const base = process.env.SITE_BASE || "/";
const server = live ? null : await preview({ server: { host: "127.0.0.1" } });
const url = new URL(live || `http://127.0.0.1:${server.port}${base}`);

async function checkPage(browser, width) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 960 },
    isMobile: mobile, hasTouch: mobile, reducedMotion: "reduce", colorScheme: "dark",
  });
  // Software rendering on CI can take longer than network and hydration combined.
  page.setDefaultTimeout(90000);
  const reveal = locator => locator.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const failures = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("response", response => {
    const asset = new URL(response.url());
    if (asset.origin !== url.origin) return;
    if (response.status() >= 400 || !asset.pathname.startsWith(url.pathname)) {
      failures.push(`${response.status()} ${asset.pathname}`);
    }
  });
  const island = async name => {
    const selector = `astro-island[component-url*="/${name}."]`;
    await reveal(page.locator(selector).locator("figure,div").first());
    await page.locator(selector + ":not([ssr])").waitFor({ state: "attached" });
    return page.locator(selector);
  };

  try {
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    await reveal(page.locator("#gap-explainer-frame"));
    const film = page.frameLocator("#gap-explainer-frame");
    await film.locator("#nav button").first().waitFor();
    await film.locator("#loading.ready").waitFor({ state: "attached" });
    await film.locator("#play").evaluate(button => {
      if (button.getAttribute("aria-label") === "Pause") button.click();
    });
    console.log(`Explainer ready at ${width}px`);
    assert.equal(await page.locator(".csl-entry").count(), 10);
    const mismatches = await page.locator('a[href^="#bib-"]').evaluateAll(links =>
      links.filter(link => {
        const target = document.getElementById(link.hash.slice(1));
        const label = link.textContent.trim();
        return !target || (/^\d+$/.test(label) && !target.textContent.trim().startsWith(label + "."));
      }).map(link => [link.textContent, link.hash]));
    assert.deepEqual(mismatches, [], "Citation numbers must match their reference links");
    await page.locator(".expressive-code pre").first().waitFor({ state: "attached" });
    for (const name of ["BlindSpot", "Hypotheses", "PredictableDrift", "DesignFlow", "ArenaFigure", "FlightConsole", "Rq1Map"]) {
      await island(name);
    }
    console.log(`Figures ready at ${width}px`);
    await page.getByRole("group", { name: "Method trajectories" }).getByText("Adaptive", { exact: true }).click();
    await page.getByText(/6 of 24 Adaptive flights/).waitFor();
    for (let i = 2; i <= 6; i++) {
      await page.locator(`.gap-rqtabs > [data-value="rq${i}"]`).click();
      await page.locator(`h3#rq${i}`).waitFor();
      if (i === 3) await island("Rq3Figure");
      if (i === 6) {
        const trials = await island("RealFlightPlayer");
        await trials.getByRole("button", { name: "Trial 7", exact: true }).click();
        await trials.locator("video").waitFor({ state: "attached" });
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `Overflow in RQ${i}`);
    }
    // Default to light even with a dark OS. Back matter must follow the same palette as the figures.
    assert.equal(await page.locator("html").getAttribute("data-theme"), "light");
    await page.locator("#theme-toggle").evaluate(button => button.click());
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    const surfaces = await page.evaluate(() => [".gap-stage", ".study-limits", "#refs"].map(selector => {
      const style = getComputedStyle(document.querySelector(selector));
      return [style.backgroundColor, style.borderTopColor];
    }));
    assert.deepEqual(surfaces[1], surfaces[0]);
    assert.deepEqual(surfaces[2], surfaces[0]);
    assert.equal(await page.locator("footer a[href$='/privacy/']").count(), 1);
    assert.deepEqual(failures, []);
    console.log(`Verified ${url.href} at ${width}px`);
  } finally {
    if (failures.length) console.error(failures);
    await page.close();
  }
}

let browser;
try {
  browser = await chromium.launch({
    channel: process.env.CHROME_CHANNEL,
    args: ["--enable-unsafe-swiftshader"],
  });
  for (const width of [1440, 390]) await checkPage(browser, width);
} finally {
  await browser?.close();
  await server?.stop();
}
