try {
  const playwright = await import('playwright');
  const browser = await playwright.chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setContent('<title>DevCourt Browser Agent</title><main>ready</main>');
  const title = await page.title();
  await browser.close();
  console.log(`PASS Playwright ${playwright.chromium ? 'Chromium API' : 'API'} hazır`);
  console.log(`PASS Browser smoke test: ${title}`);
} catch (error) {
  console.error(`FAIL Browser Agent: ${error.message}`);
  process.exitCode = 1;
}
