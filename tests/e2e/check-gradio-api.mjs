import { Client } from "@gradio/client";

const spaceId = "aidealab/AnimeGen-I2V";
const client = await Client.connect(spaceId);
const api = await client.view_api();
const endpoints = api?.named_endpoints || {};
const endpointName = Object.keys(endpoints).find(name => (name === "/generate_video" || name === "generate_video"));

if (!endpointName) {
  throw new Error(`Live Space does not expose generate_video. Available endpoints: ${Object.keys(endpoints).join(", ") || "(none)"}`);
}

const parameters = endpoints[endpointName]?.parameters || [];
if (parameters.length !== 3) {
  throw new Error(`Expected 3 inputs for ${endpointName}, received ${parameters.length}`);
}

console.log(JSON.stringify({
  space: spaceId,
  connected: true,
  endpoint: endpointName,
  inputCount: parameters.length,
  inputs: parameters.map(parameter => parameter.label || parameter.parameter_name || "input")
}, null, 2));
