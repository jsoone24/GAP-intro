// Run against dist/ with the build's SITE_BASE, or pass a live URL as an argument.
import assert from "node:assert/strict";
import { preview } from "astro";
import { chromium } from "playwright";

const live = process.argv[2];
const base = process.env.SITE_BASE || "/";
const server = live ? null : await preview({ server: { host: "127.0.0.1" } });
const url = new URL(live || `http://127.0.0.1:${server.port}${base}`);

const reveal = locator => locator.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));

// A "Pause" label alone doesn't prove the playhead is actually advancing.
async function advancing(slider) {
  const handle = await slider.elementHandle();
  const frame = await handle.ownerFrame();
  const start = await slider.evaluate(el => el.valueAsNumber);
  await frame.waitForFunction(({ el, start }) => el.valueAsNumber > start + 0.2, { el: handle, start }, { timeout: 15000 });
}

// Give intersection observers a rendering cycle to process the scroll.
const afterScroll = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))));

async function checkAutoplay(page, film) {
  const bar = film.locator("#bar");
  await advancing(bar);
  assert.equal(await page.evaluate(() => scrollY), 0, "Explainer must start before scrolling");

  // On a tall desktop both preliminary studies can be in view at once.
  const viewport = page.viewportSize();
  if (viewport.width >= 1200) {
    await page.setViewportSize({ width: 1504, height: 1542 });
    const roll = page.locator('astro-island[component-url*="/Hypotheses."] .gap-scrubber input[type="range"]');
    const drift = page.locator('astro-island[component-url*="/PredictableDrift."] .gap-scrubber input[type="range"]');
    await reveal(roll);
    await afterScroll(page);
    await Promise.all([advancing(roll), advancing(drift)]);
    console.log("Both visible preliminary studies are playing");
    await page.setViewportSize(viewport);
  }

  for (const [id, name, target] of [
    [1, "Rq1Map", "canvas"],
    [3, "Rq3Figure", 'svg[aria-label*="flight paths"]'],
    [6, "RealFlightPlayer", "video"],
  ]) {
    if (id !== 1) await page.locator(`.gap-rqtabs > [data-value="rq${id}"]`).click();
    const player = page.locator(`astro-island[component-url*="/${name}."]`);
    const view = player.locator(target).first();
    await reveal(view);
    const slider = player.locator('input[type="range"]:visible').first();
    await player.locator('.gap-scrubber button[aria-label^="Pause"]').waitFor({ timeout: 20000 });
    await advancing(slider);
    if (id === 6) {
      await page.waitForFunction(() => {
        const v = document.querySelector(".rf-views video");
        return v && !v.paused && v.currentTime > 0.2;
      }, null, { timeout: 15000 });
    }
    console.log(`RQ${id} playback verified`);

    if (id === 1) {
      const paused = await bar.inputValue();
      await reveal(page.locator("footer"));
      await player.locator('.gap-scrubber button[aria-label^="Play "]').waitFor();
      await reveal(view);
      await advancing(slider);
      assert.equal(await bar.inputValue(), paused, "Offscreen explainer advanced");
      await player.locator('.gap-scrubber button[aria-label^="Pause"]').evaluate(el => el.click());
      const stopped = await slider.inputValue();
      await reveal(page.locator("footer"));
      await afterScroll(page);
      await reveal(view);
      await afterScroll(page);
      assert.equal(await slider.inputValue(), stopped, "Manual pause lost on re-entry");
    }
    if (id === 3) {
      await player.getByRole("button", { name: "Example flight", exact: true }).click();
      await reveal(player.locator(".gap-scrubber:visible").locator(".."));
      await advancing(slider);
    }
  }
}

async function checkPage(browser, width, reducedMotion) {
  const mobile = width < 600;
  const page = await browser.newPage({
    viewport: { width, height: mobile ? 844 : 960 },
    isMobile: mobile, hasTouch: mobile, reducedMotion, colorScheme: "dark",
  });
  // Software rendering on CI can take longer than network and hydration combined.
  page.setDefaultTimeout(90000);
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
    const figure = page.locator(selector);
    if (["Rq1Map", "Rq3Figure", "RealFlightPlayer"].includes(name)) {
      await figure.locator(".gap-scrubber button:visible:not([aria-disabled=true])").first().waitFor();
      await afterScroll(page);
      assert.equal(await figure.locator('.gap-scrubber button[aria-label^="Pause"]').count(), 0, name);
    }
    return figure;
  };

  try {
    await page.goto(url.href, { waitUntil: "domcontentloaded" });
    const film = page.frameLocator("#gap-explainer-frame");
    await film.locator("#nav button").first().waitFor();
    await film.locator("#loading.ready").waitFor({ state: "attached" });
    if (reducedMotion === "no-preference") {
      await checkAutoplay(page, film);
      assert.deepEqual(failures, []);
      console.log(`Verified autoplay at ${width}px`);
      return;
    }
    assert.equal(await film.locator("#play").getAttribute("aria-label"), "Play");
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
  for (const width of [1440, 390]) {
    await checkPage(browser, width, "no-preference");
    await checkPage(browser, width, "reduce");
  }
} finally {
  await browser?.close();
  await server?.stop();
}
