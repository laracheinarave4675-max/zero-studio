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

test("private Z-Anime image generation and local asset save use the expected engine", async ({ page }) => {
  const gradioMock = `
    export async function handle_file(file) {
      return { name: file.name, type: file.type, size: file.size };
    }
    export class Client {
      static async connect(spaceId, options) {
        window.__imageSpace = spaceId;
        window.__imageToken = options?.token || "";
        return new Client();
      }
      submit(endpoint, inputs) {
        window.__imageEndpoint = endpoint;
        window.__imageInputs = inputs;
        return {
          cancel() {},
          async *[Symbol.asyncIterator]() {
            yield { type: "status", stage: "pending", position: 0 };
            yield { type: "status", stage: "generating" };
            yield { type: "data", data: [
              { url: "https://laracheina-zero-studio-z-anime-image.hf.space/file=/tmp/mock-image.webp", orig_name: "mock-image.webp" },
              "نجح التوليد | 6.0 ثانية"
            ] };
          }
        };
      }
    }
  `;
  await page.route("https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/index.min.js", route =>
    route.fulfill({ status: 200, contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: gradioMock })
  );
  await page.route("https://laracheina-zero-studio-z-anime-image.hf.space/file=/tmp/mock-image.webp", async route => {
    if (route.request().method() === "OPTIONS") return route.fulfill({
      status: 204, headers: {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, OPTIONS",
        "access-control-allow-headers": "Authorization"
      }
    });
    return route.fulfill({ status: 200, contentType: "image/webp", headers: { "access-control-allow-origin": "*" }, body: PNG });
  });

  await page.locator('[data-panel="images"]').click();
  await page.locator("#imagePrompt").fill("A calm original anime seaside background.");
  await expect(page.locator("#generateImageButton")).toBeDisabled();
  await page.locator("#hfImageAccessToken").fill("hf_test_token_not_real");
  await expect(page.locator("#hfAccessToken")).toHaveValue("hf_test_token_not_real");
  await expect(page.locator("#generateImageButton")).toBeEnabled();
  await page.locator("#generateImageButton").click();
  await expect(page.locator("#imageOutput img")).toBeVisible();
  await expect(page.locator("#imageStatusPill")).toHaveText("اكتمل التوليد");
  expect(await page.evaluate(() => window.__imageSpace)).toBe("Laracheina/zero-studio-z-anime-image");
  expect(await page.evaluate(() => window.__imageToken)).toBe("hf_test_token_not_real");
  expect(await page.evaluate(() => window.__imageEndpoint)).toBe("/generate_image");
  expect(await page.evaluate(() => window.__imageInputs.length)).toBe(7);
  expect(await page.evaluate(() => window.__imageInputs[2])).toBe(512);
  expect(await page.evaluate(() => window.__imageInputs[3])).toBe(512);
  expect(await page.evaluate(() => localStorage.getItem("zero-studio-anime-project-v1") || "")).not.toContain("hf_test_token_not_real");
  await page.locator("#saveGeneratedImageButton").click();
  await page.locator('[data-panel="library"]').click();
  await expect(page.locator(".asset-card")).toHaveCount(1);
  await expect(page.locator(".asset-card strong")).toHaveText("صورة 1");
  await expect(page.locator(".asset-card img")).toBeVisible();
});

test("I2V UI validates consent, handles Gradio job events and saves a generated clip", async ({ page }) => {
  const gradioMock = `
    export async function handle_file(file) {
      return { name: file.name, type: file.type, size: file.size };
    }
    export class Client {
      static async connect(spaceId, options) {
        window.__testGradioSpace = spaceId;
        window.__testGradioEvents = options?.events || [];
        window.__testGradioToken = options?.token || "";
        window.__testGradioConnectCalls = (window.__testGradioConnectCalls || 0) + 1;
        return new Client();
      }
      submit(endpoint, inputs) {
        window.__testGradioEndpoint = endpoint;
        window.__testGradioInputs = inputs.length;
        window.__testGradioSeed = inputs[3];
        window.__testGradioInputIsPromise = inputs[0] instanceof Promise;
        window.__testGradioInputName = inputs[0]?.name || "";
        return {
          cancel() {},
          async *[Symbol.asyncIterator]() {
            yield { type: "status", stage: "pending", position: 0 };
            yield { type: "status", stage: "generating" };
            yield {
              type: "data",
              data: [{ url: "https://media.example.test/mock-anime-clip.mp4", orig_name: "mock-anime-clip.mp4" }]
            };
          }
        };
      }
    }
  `;

  await page.route("https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/index.min.js", route =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: gradioMock
    })
  );
  await page.route("https://media.example.test/**", route => route.abort());

  await page.locator('[data-panel="animation"]').click();
  await page.locator("#animationImageInput").setInputFiles({
    name: "test-scene.png",
    mimeType: "image/png",
    buffer: PNG
  });
  await page.locator("#animationPrompt").fill("A calm test scene with a gentle camera movement.");
  await expect(page.locator("#generateAnimationButton")).toBeDisabled();

  await page.locator("#hfAccessToken").fill("hf_test_token_not_real");
  await expect(page.locator("#hfImageAccessToken")).toHaveValue("hf_test_token_not_real");
  await page.locator("#spaceConsent").check();
  await expect(page.locator("#generateAnimationButton")).toBeEnabled();
  await page.locator("#generateAnimationButton").click();

  await expect(page.locator("#videoOutput video")).toBeVisible();
  await expect(page.locator("#animationStatusPill")).toHaveText("اكتمل التوليد");
  expect(await page.evaluate(() => window.__testGradioSpace)).toBe("Laracheina/zero-studio-anime-video");
  expect(await page.evaluate(() => window.__testGradioEvents)).toEqual([]);
  expect(await page.evaluate(() => window.__testGradioToken)).toBe("hf_test_token_not_real");
  expect(await page.evaluate(() => window.__testGradioEndpoint)).toBe("/generate_video");
  expect(await page.evaluate(() => window.__testGradioInputs)).toBe(4);
  expect(await page.evaluate(() => window.__testGradioSeed)).toBe(42);
  expect(await page.evaluate(() => window.__testGradioInputIsPromise)).toBe(false);
  expect(await page.evaluate(() => window.__testGradioInputName)).toBe("test-scene.png");

  await page.locator("#generateAnimationButton").click();
  await expect(page.locator("#animationStatusPill")).toHaveText("اكتمل التوليد");
  expect(await page.evaluate(() => window.__testGradioConnectCalls)).toBe(2);

  await page.locator("#saveClipToLibraryButton").click();
  await page.locator('[data-panel="library"]').click();
  await expect(page.locator(".asset-card")).toHaveCount(1);
  await expect(page.locator(".asset-card strong")).toHaveText("لقطة 1");

  await page.locator('[data-panel="production"]').click();
  await expect(page.locator(".shot-row")).toHaveCount(1);
});

test("AuthenticationError is explained and does not trigger a paid fallback", async ({ page }) => {
  const gradioMock = `
    export async function handle_file(file) {
      return { name: file.name, type: file.type, size: file.size };
    }
    export class Client {
      static async connect() { return new Client(); }
      submit() {
        return {
          cancel() {},
          async *[Symbol.asyncIterator]() {
            yield { type: "status", stage: "error", message: "AuthenticationError" };
          }
        };
      }
    }
  `;
  await page.route("https://cdn.jsdelivr.net/npm/@gradio/client@2.9.0/dist/index.min.js", route =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      headers: { "access-control-allow-origin": "*" },
      body: gradioMock
    })
  );
  await page.locator('[data-panel="animation"]').click();
  await page.locator("#animationImageInput").setInputFiles({
    name: "auth-test.png",
    mimeType: "image/png",
    buffer: PNG
  });
  await page.locator("#animationPrompt").fill("A calm original test scene.");
  await page.locator("#hfAccessToken").fill("hf_test_token_not_real");
  await page.locator("#spaceConsent").check();
  await page.locator("#generateAnimationButton").click();
  await expect(page.locator("#videoOutput")).toContainText("المصادقة مطلوبة");
  await expect(page.locator("#videoOutput")).toContainText("لا يُحفظ الرمز في بيانات المشروع");
  await expect(page.locator('#videoOutput a[href="https://huggingface.co/settings/tokens"]')).toBeVisible();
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
