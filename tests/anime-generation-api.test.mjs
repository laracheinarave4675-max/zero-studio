import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const handler = require("../app/api/anime-generation.js");

function makeResponse() {
  return {
    statusCode: 200,
    headers: {},
    payload: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
}

test("ZeroGPU quota endpoint returns the real total, remaining seconds and reset time without inference", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousFetch = global.fetch;
  process.env.HF_TOKEN = "test-only-token";
  let requestedUrl = "";
  global.fetch = async (url, options) => {
    requestedUrl = String(url);
    assert.equal(options.headers.Authorization, "Bearer test-only-token");
    return {
      ok: true,
      status: 200,
      async json() {
        return { base: 300, current: 72, resetsAt: "2027-01-03T04:00:00Z", overquotaUsed: 0 };
      }
    };
  };
  try {
    const res = makeResponse();
    await handler({ method: "GET", query: { task: "quota" }, headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.ok, true);
    assert.equal(res.payload.baseSeconds, 300);
    assert.equal(res.payload.remainingSeconds, 72);
    assert.equal(res.payload.usedSeconds, 228);
    assert.equal(res.payload.resetsAt, "2027-01-03T04:00:00Z");
    assert.equal(res.payload.inferenceStarted, false);
    assert.ok(requestedUrl.endsWith("/api/spaces/zero-gpu/quota"));
    assert.ok(!JSON.stringify(res.payload).includes("test-only-token"));
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("ZeroGPU quota endpoint identifies a missing billing-read permission", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousFetch = global.fetch;
  process.env.HF_TOKEN = "test-only-token";
  global.fetch = async () => ({ ok: false, status: 403 });
  try {
    const res = makeResponse();
    await handler({ method: "GET", query: { task: "quota" }, headers: {} }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.payload.error, "quota_read_permission_missing");
    assert.equal(res.payload.inferenceStarted, undefined);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("Gradio diagnostic reports missing Preview secret without making a connection", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousFetch = global.fetch;
  delete process.env.HF_TOKEN;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error("unexpected network call"); };
  try {
    const res = makeResponse();
    await handler({ method: "GET", query: { task: "diagnostic" }, headers: {} }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.diagnostic, "gradio-auth");
    assert.equal(res.payload.authenticated, false);
    assert.equal(res.payload.error, "server_secret_missing");
    assert.equal(res.payload.inferenceStarted, false);
    assert.equal(calls, 0);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("health check reports missing token without returning or requesting private data", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousFetch = global.fetch;
  delete process.env.HF_TOKEN;
  let calls = 0;
  global.fetch = async () => { calls += 1; throw new Error("unexpected network call"); };
  try {
    const res = makeResponse();
    await handler({ method: "GET", query: { task: "health" }, headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.configured, false);
    assert.equal(res.payload.privateSpacesAccessible, false);
    assert.equal(res.payload.paidFallback, false);
    assert.equal(calls, 0);
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("health check verifies both private Space metadata endpoints without starting inference", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousFetch = global.fetch;
  process.env.HF_TOKEN = "test-only-token";
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push({ url: String(url), authorization: options?.headers?.Authorization });
    return {
      ok: true,
      async json() {
        return { runtime: { stage: "SLEEPING", hardware: { requested: "zero-a10g" } } };
      }
    };
  };
  try {
    const res = makeResponse();
    await handler({ method: "GET", query: { task: "health" }, headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.configured, true);
    assert.equal(res.payload.privateSpacesAccessible, true);
    assert.equal(res.payload.verification, "space-metadata-only");
    assert.match(res.payload.message, /لا يثبت اكتمال تحميل النموذج/);
    assert.equal(res.payload.imageEngine.stage, "SLEEPING");
    assert.equal(res.payload.videoEngine.hardware, "zero-a10g");
    assert.equal(res.payload.paidFallback, false);
    assert.equal(requests.length, 2);
    assert.ok(requests.every(item => item.authorization === "Bearer test-only-token"));
    assert.ok(requests.every(item => item.url.includes("huggingface.co/api/spaces/")));
    assert.ok(!JSON.stringify(res.payload).includes("test-only-token"));
  } finally {
    global.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("image signature validation rejects non-image payloads and detects real image formats", () => {
  const { detectImageMime } = handler._test;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const webp = Buffer.from("RIFF0000WEBP", "ascii");
  const html = Buffer.from("<html>not an image</html>");
  assert.equal(detectImageMime(png), "image/png");
  assert.equal(detectImageMime(jpeg), "image/jpeg");
  assert.equal(detectImageMime(webp), "image/webp");
  assert.equal(detectImageMime(html), null);
  assert.equal(detectImageMime(Buffer.alloc(0)), null);
});

test("generation POST rejects an unapproved origin before loading the model client", async () => {
  const previousToken = process.env.HF_TOKEN;
  process.env.HF_TOKEN = "test-only-token";
  try {
    const res = makeResponse();
    await handler({
      method: "POST",
      query: { task: "image" },
      headers: { origin: "https://example.invalid", host: "example.invalid" },
      body: { prompt: "A test" }
    }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.payload.error, "origin_not_allowed");
  } finally {
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
  }
});

test("generation request body limit supports a compressed video image payload", () => {
  assert.equal(handler.config.api.bodyParser.sizeLimit, "6mb");
  assert.equal(handler.config.maxDuration, 300);
});
