import { test, expect } from "@playwright/test";

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:4173";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=",
  "base64"
);

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(BASE_URL, { waitUntil: "domcontentloaded" });
});

test("mobile workspace loads and primary navigation has no horizontal overflow", async ({ page }) => {
  await expect(page).toHaveTitle(/ZERO STUDIO/);
  await expect(page.locator(".topbar")).toBeVisible();
  await expect(page.locator('[data-view="overview"]')).toBeVisible();

  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);

  const panels = [
    ["characters", "استوديو الشخصيات"],
    ["images", "استوديو الصور"],
    ["animation", "استوديو التحريك"],
    ["production", "الإنتاج والمشاهد"],
    ["library", "مكتبة الأصول"]
  ];
  for (const [panel, heading] of panels) {
    await page.locator(`[data-panel="${panel}"]`).click();
    await expect(page.locator(`[data-view="${panel}"] h1`)).toHaveText(heading);
    await expect(page.locator(`[data-view="${panel}"]`)).toHaveClass(/active/);
  }
});

test("character reference saves locally, survives reload and transfers into animation", async ({ page }) => {
  await page.locator('[data-go="characters"]').first().click();
  await page.locator("#characterName").fill("Nori test reference");
  await page.locator("#characterDescription").fill("Original test character reference.");
  await page.locator("#characterReferenceInput").setInputFiles({
    name: "nori-reference.png",
    mimeType: "image/png",
    buffer: PNG
  });
  await expect(page.locator("#characterReferencePreview")).toBeVisible();
  await page.locator("#saveCharacterButton").click();

  await expect(page.locator(".character-row")).toHaveCount(1);
  await expect(page.locator(".character-row strong")).toHaveText("Nori test reference");

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.locator('[data-panel="characters"]').click();
  await expect(page.locator(".character-row strong")).toHaveText("Nori test reference");
  await page.getByRole("button", { name: "استخدام للتحريك" }).click();

  await expect(page.locator('[data-view="animation"]')).toHaveClass(/active/);
  await expect(page.locator("#animationImagePreview")).toBeVisible();
  await expect(page.locator("#generateAnimationButton")).toBeDisabled();
});

test("private Z-Anime calls the same-origin server proxy and saves the returned image locally", async ({ page }) => {
  let requestBody = null;
  await page.route("**/api/anime-generation?task=image", async route => {
    requestBody = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: "image/webp",
      headers: { "cache-control": "no-store" },
      body: PNG
    });
  });
  await page.locator('[data-panel="images"]').click();
  await page.locator("#imagePrompt").fill("A calm original anime seaside background.");
  await expect(page.locator("#hfImageAccessToken")).toHaveCount(0);
  await expect(page.locator("#generateImageButton")).toBeEnabled();
  await page.locator("#generateImageButton").click();

  await expect(page.locator("#imageOutput img")).toBeVisible();
  await expect(page.locator("#imageStatusPill")).toHaveText("اكتمل التوليد");
  expect(requestBody.prompt).toBe("A calm original anime seaside background.");
  expect(requestBody.width).toBe(512);
  expect(requestBody.height).toBe(512);
  expect(requestBody.steps).toBe(20);

  const storedState = await page.evaluate(() => localStorage.getItem("zero-studio-anime-project-v1") || "");
  expect(storedState).not.toContain("hf_");
  await page.locator("#saveGeneratedImageButton").click();
  await page.locator('[data-panel="library"]').click();
  await expect(page.locator(".asset-card")).toHaveCount(1);
  await expect(page.locator(".asset-card strong")).toHaveText("صورة 1");
  await expect(page.locator(".asset-card img")).toBeVisible();
});

test("video generation uses the same-origin server proxy and stores a local MP4 asset", async ({ page }) => {
  let requestBody = null;
  await page.route("**/api/anime-generation?task=video", async route => {
    requestBody = route.request().postDataJSON();
    expect(route.request().headers()["authorization"]).toBeUndefined();
    return route.fulfill({
      status: 200,
      contentType: "video/mp4",
      headers: { "cache-control": "no-store" },
      body: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50])
    });
  });

  await page.locator('[data-panel="animation"]').click();
  await page.locator("#animationImageInput").setInputFiles({
    name: "test-scene.png",
    mimeType: "image/png",
    buffer: PNG
  });
  await page.locator("#animationPrompt").fill("A calm test scene with gentle motion.");
  await expect(page.locator("#hfAccessToken")).toHaveCount(0);
  await expect(page.locator("#generateAnimationButton")).toBeDisabled();
  await page.locator("#spaceConsent").check();
  await expect(page.locator("#generateAnimationButton")).toBeEnabled();
  await page.locator("#generateAnimationButton").click();

  await expect(page.locator("#videoOutput video")).toBeVisible();
  await expect(page.locator("#animationStatusPill")).toHaveText("اكتمل التوليد");
  expect(requestBody).not.toBeNull();
  expect(requestBody.prompt).toBe("A calm test scene with gentle motion.");
  expect(requestBody.seed).toBe(42);
  expect(requestBody.imageDataUrl.startsWith("data:image/")).toBeTruthy();
  expect(requestBody.imageDataUrl.length).toBeLessThan(200000);

  await page.locator("#saveClipToLibraryButton").click();
  await page.locator('[data-panel="library"]').click();
  await expect(page.locator(".asset-card")).toHaveCount(1);
  await expect(page.locator(".asset-card strong")).toHaveText("لقطة 1");
  await expect(page.locator(".asset-card video")).toBeVisible();

  await page.locator('[data-panel="production"]').click();
  await expect(page.locator(".shot-row")).toHaveCount(1);
  await expect(page.locator(".shot-row video")).toBeVisible();
});

test("missing Vercel server secret is explained without asking for a browser token or using paid fallback", async ({ page }) => {
  await page.route("**/api/anime-generation?task=video", route => route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({
      ok: false,
      error: "server_secret_missing",
      message: "لم تتم إضافة HF_TOKEN إلى Vercel بعد."
    })
  }));
  await page.locator('[data-panel="animation"]').click();
  await page.locator("#animationImageInput").setInputFiles({
    name: "server-test.png",
    mimeType: "image/png",
    buffer: PNG
  });
  await page.locator("#animationPrompt").fill("A calm original test scene.");
  await page.locator("#spaceConsent").check();
  await page.locator("#generateAnimationButton").click();
  await expect(page.locator("#videoOutput")).toContainText("إعداد الخادم غير مكتمل");
  await expect(page.locator("#hfAccessToken")).toHaveCount(0);
  await expect(page.locator("#hfImageAccessToken")).toHaveCount(0);
});

test("project export downloads a JSON manifest without embedding local media", async ({ page }) => {
  await page.locator("#projectNameInput").fill("M1 browser QA");
  const downloadPromise = page.waitForEvent("download");
  await page.locator("#exportProjectButton").click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain(".json");

  const path = await download.path();
  expect(path).toBeTruthy();
  const fs = await import("node:fs/promises");
  const manifest = JSON.parse(await fs.readFile(path, "utf8"));
  expect(manifest.format).toBe("zero-studio-anime-project");
  expect(manifest.project.name).toBe("M1 browser QA");
  expect(manifest.models.video.id).toBe("Laracheina/zero-studio-anime-video");
});
