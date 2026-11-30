/**
 * Launches a Puppeteer browser session via Cloudflare Browser Rendering.
 *
 * Important: Never check `typeof env.BROWSER.launch === "function"` directly.
 * On Cloudflare Workers, `env.BROWSER` is a Fetcher/RPC Proxy binding where
 * accessing any property name (including `.launch`) returns an RPC stub
 * function rather than a Puppeteer launcher. Always pass `env.BROWSER` to
 * `@cloudflare/puppeteer`'s `launch(env.BROWSER)`.
 */
export async function launchCloudflareBrowser(env) {
  if (typeof env?.launchBrowser === "function") {
    return await env.launchBrowser(env.BROWSER);
  }

  if (!env?.BROWSER) {
    throw new Error(
      "Cloudflare Browser Rendering binding is unavailable in this runtime."
    );
  }

  const mod = await import("@cloudflare/puppeteer");
  const puppeteer =
    typeof mod?.default?.launch === "function"
      ? mod.default
      : typeof mod?.launch === "function"
        ? mod
        : null;

  if (!puppeteer) {
    throw new Error(
      "@cloudflare/puppeteer did not expose a launch() function."
    );
  }

  const browser = await puppeteer.launch(env.BROWSER);
  if (!browser || typeof browser.newPage !== "function") {
    throw new Error(
      "Browser Rendering launch did not return a valid Puppeteer browser instance."
    );
  }

  return browser;
}

export async function closeBrowserSafely(browser) {
  if (browser && typeof browser.close === "function") {
    try {
      await browser.close();
    } catch {
      // Ignore cleanup errors so the original error response is never masked.
    }
  }
}
