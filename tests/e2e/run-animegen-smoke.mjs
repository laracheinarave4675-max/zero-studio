import { Client, handle_file } from "@gradio/client";
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  extractGradioVideoOutput,
  resolveGradioFileUrl
} from "../../app/anime-studio-core.mjs";

const SPACE_ID = "aidealab/AnimeGen-I2V";
const PROMPT = "A small original paper kite gently sways in a bright summer sky. Soft breeze, subtle camera movement, calm hand-painted 2D anime scenery.";
const NEGATIVE = "photorealistic, 3d, text, watermark, logo, flicker, distorted shapes";

const HF_TOKEN = process.env.HF_TOKEN?.trim();
if (!HF_TOKEN) {
  console.log("SKIPPED: HF_TOKEN is not configured. No image was uploaded and no GPU request was sent.");
  process.exit(0);
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(name, data = Buffer.alloc(0)) {
  const type = Buffer.from(name, "ascii");
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([type, data])));
  return Buffer.concat([length, type, data, checksum]);
}
function makeTestPng() {
  const width = 256, height = 256, stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      let r=112+Math.round(y*.18), g=184+Math.round(y*.12), b=235, a=255;
      const hill = 211 + Math.round(8*Math.sin(x/34));
      if (y >= hill) { r=83; g=151+Math.round((x%41)/8); b=93; }
      if ((x-205)**2+(y-49)**2 <= 22**2) { r=255; g=224; b=112; }
      const cloud = [[48,68,15],[65,65,19],[82,70,14]];
      if (cloud.some(([cx,cy,rad]) => (x-cx)**2+(y-cy)**2 <= rad**2)) { r=248; g=251; b=255; }
      if (Math.abs(x-112)+Math.abs(y-105) <= 48) {
        const upper=y<105; r=upper?244:240; g=upper?95:185; b=upper?86:78;
        if (Math.abs(x-112)+Math.abs(y-105) >= 45) { r=57; g=58; b=80; }
      }
      const lineX=112+Math.round((y-128)*.28);
      if (y>=128 && y<=196 && Math.abs(x-lineX)<=1) { r=54; g=57; b=78; }
      const i=row+1+x*4; raw[i]=r; raw[i+1]=g; raw[i+2]=b; raw[i+3]=a;
    }
  }
  const ihdr=Buffer.alloc(13);
  ihdr.writeUInt32BE(width,0); ihdr.writeUInt32BE(height,4);
  ihdr[8]=8; ihdr[9]=6;
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]),
    chunk("IHDR",ihdr), chunk("IDAT",deflateSync(raw)), chunk("IEND")
  ]);
}

const imageBytes=makeTestPng();
const imageFile=new File([imageBytes],"zero-studio-original-test-scene.png",{type:"image/png"});
const uploadPayload=await handle_file(imageFile);
if (!uploadPayload || uploadPayload instanceof Promise) {
  throw new Error("Gradio file preprocessing did not resolve to an upload payload.");
}
console.log(JSON.stringify({phase:"upload-prepared",space:SPACE_ID,imageBytes:imageBytes.length,imageName:imageFile.name}));

const client=await Client.connect(SPACE_ID,{token:HF_TOKEN,events:["data","status"]});
const submission=client.submit("/generate_video",[uploadPayload,PROMPT,NEGATIVE]);
const statusStages=[];
let videoInfo=null, rawOutput=null, timedOut=false;
const timeout=setTimeout(()=>{ timedOut=true; try{submission.cancel();}catch{} },150000);

try {
  for await (const message of submission) {
    if (message.type==="status") {
      const stage=message.stage||"unknown";
      statusStages.push({stage,position:Number.isFinite(message.position)?message.position:null});
      console.log(JSON.stringify({phase:"space-status",stage,position:message.position??null}));
      if (stage==="error") throw new Error(message.message||"AnimeGen reported an error.");
    } else if (message.type==="error") {
      throw new Error(typeof message.data==="string"?message.data:"AnimeGen returned an error event.");
    } else if (message.type==="data") {
      rawOutput=message.data;
      videoInfo=extractGradioVideoOutput(message.data);
    }
  }
} finally {
  clearTimeout(timeout);
}
if (timedOut) throw new Error("AnimeGen exceeded 150 seconds and the smoke request was canceled.");
if (!videoInfo) throw new Error("No recognizable video output: "+JSON.stringify(rawOutput).slice(0,2500));

let videoUrl=resolveGradioFileUrl(videoInfo.url);
if (!videoUrl && videoInfo.url.startsWith("/gradio_api/file=")) {
  videoUrl="https://aidealab-animegen-i2v.hf.space"+videoInfo.url;
}
if (!videoUrl) throw new Error("Could not resolve the returned Gradio video URL: "+videoInfo.url);

const response=await fetch(videoUrl,{signal:AbortSignal.timeout(45000)});
if (!response.ok) throw new Error(`Video download failed with HTTP ${response.status}.`);
const videoBytes=Buffer.from(await response.arrayBuffer());
if (videoBytes.length<1024) throw new Error(`Video too small: ${videoBytes.length} bytes.`);
if (videoBytes.toString("ascii",4,8)!=="ftyp") throw new Error("Returned output is not an MP4 file.");

const outDir=path.resolve("artifacts/animegen-smoke");
await mkdir(outDir,{recursive:true});
const outPath=path.join(outDir,"animegen-smoke.mp4");
await writeFile(outPath,videoBytes);
const summary={
  result:"success",space:SPACE_ID,endpoint:"/generate_video",
  image:{name:imageFile.name,width:256,height:256,bytes:imageBytes.length},
  statusStages,
  output:{name:videoInfo.name,bytes:videoBytes.length,contentType:response.headers.get("content-type"),origin:new URL(videoUrl).origin},
  outputPath:outPath
};
await writeFile(path.join(outDir,"result.json"),JSON.stringify(summary,null,2));
console.log(JSON.stringify({phase:"smoke-complete",...summary},null,2));
