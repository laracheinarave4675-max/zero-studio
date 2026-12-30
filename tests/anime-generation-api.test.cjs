"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const handler = require("../app/api/anime-generation.js");

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    payload: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(value) { this.statusCode = value; return this; },
    json(value) { this.payload = value; return this; }
  };
}

test("health endpoint never reveals the private Hugging Face secret", async () => {
  const previous = process.env.HF_TOKEN;
  delete process.env.HF_TOKEN;
  try {
    const res = mockResponse();
    await handler({ method: "GET", query: {}, headers: {} }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.configured, false);
    assert.equal(res.payload.authentication, "server-side");
    assert.equal(JSON.stringify(res.payload).includes("hf_"), false);
  } finally {
    if (previous === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previous;
  }
});

test("generation fails closed when the HF_TOKEN server secret is missing", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousOrigin = process.env.ZERO_STUDIO_APP_ORIGIN;
  process.env.ZERO_STUDIO_APP_ORIGIN = "https://zero-studio-flux2-preview-git-feat-anime-studio-m1-studio-37a2.vercel.app";
  delete process.env.HF_TOKEN;
  try {
    const res = mockResponse();
    await handler({
      method: "POST",
      query: { task: "image" },
      headers: {
        origin: process.env.ZERO_STUDIO_APP_ORIGIN,
        host: "zero-studio-flux2-preview-git-feat-anime-studio-m1-studio-37a2.vercel.app"
      },
      body: { prompt: "A simple anime background." }
    }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.error, "server_secret_missing");
    assert.equal(res.payload.inferenceStarted, undefined);
  } finally {
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
    if (previousOrigin === undefined) delete process.env.ZERO_STUDIO_APP_ORIGIN;
    else process.env.ZERO_STUDIO_APP_ORIGIN = previousOrigin;
  }
});


test("unique Vercel deployment URL for the same preview project is accepted", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousOrigin = process.env.ZERO_STUDIO_APP_ORIGIN;
  process.env.ZERO_STUDIO_APP_ORIGIN = "https://zero-studio-flux2-preview-git-feat-anime-studio-m1-studio-37a2.vercel.app";
  delete process.env.HF_TOKEN;
  try {
    const deploymentHost = "zero-studio-flux2-preview-1mezb8dsb-studio-37a2.vercel.app";
    const res = mockResponse();
    await handler({
      method: "POST",
      query: { task: "image" },
      headers: { origin: "https://" + deploymentHost, host: deploymentHost },
      body: { prompt: "A simple anime background." }
    }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.payload.error, "server_secret_missing");
  } finally {
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
    if (previousOrigin === undefined) delete process.env.ZERO_STUDIO_APP_ORIGIN;
    else process.env.ZERO_STUDIO_APP_ORIGIN = previousOrigin;
  }
});

test("invalid origin is rejected before any Hugging Face call", async () => {
  const previousToken = process.env.HF_TOKEN;
  const previousOrigin = process.env.ZERO_STUDIO_APP_ORIGIN;
  process.env.HF_TOKEN = "hf_test_not_real";
  process.env.ZERO_STUDIO_APP_ORIGIN = "https://zero-studio-flux2-preview-git-feat-anime-studio-m1-studio-37a2.vercel.app";
  try {
    const res = mockResponse();
    await handler({
      method: "POST",
      query: { task: "image" },
      headers: { origin: "https://attacker.example", host: "attacker.example" },
      body: { prompt: "A simple anime background." }
    }, res);
    assert.equal(res.statusCode, 403);
    assert.equal(res.payload.error, "origin_not_allowed");
  } finally {
    if (previousToken === undefined) delete process.env.HF_TOKEN;
    else process.env.HF_TOKEN = previousToken;
    if (previousOrigin === undefined) delete process.env.ZERO_STUDIO_APP_ORIGIN;
    else process.env.ZERO_STUDIO_APP_ORIGIN = previousOrigin;
  }
});
