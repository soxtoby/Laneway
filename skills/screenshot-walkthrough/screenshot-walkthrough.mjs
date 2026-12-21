#!/usr/bin/env node
// screenshot-walkthrough, from Laneway's desktop app.

// desktop/src/tour/walkthrough-cli.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";

// desktop/src/tour/json-schema.ts
function readJson(schema, input) {
  let problems = [];
  let value = read(schema, input, "", problems);
  return problems.length ? { ok: false, problems } : { ok: true, value };
}
var names = { string: "text", number: "a number", array: "a list", object: "an object", null: "null" };
function read(schema, value, path, problems) {
  let report = (problem) => problems.push(`${path || "(top)"}: ${problem}`);
  if (schema.anyOf) {
    let attempts = schema.anyOf.map((alternative) => {
      let found = [];
      return { value: read(alternative, value, path, found), found };
    });
    let fits = attempts.find((attempt) => !attempt.found.length);
    if (!fits)
      problems.push(...attempts[0].found);
    return fits ? fits.value : value;
  }
  if (schema.type == "string" && typeof value == "string") {
    let text = schema.minLength == undefined ? value : value.trim();
    if (text.length < (schema.minLength ?? 0))
      report(atLeast(schema.minLength, "character"));
    else if (schema.pattern && !new RegExp(schema.pattern).test(text))
      report(`doesn't match ${schema.pattern}`);
    return text;
  }
  if (schema.type == "number" && typeof value == "number" && Number.isFinite(value)) {
    if (schema.minimum != null && value < schema.minimum)
      report(`must be at least ${schema.minimum}`);
    if (schema.exclusiveMinimum != null && value <= schema.exclusiveMinimum)
      report(`must be above ${schema.exclusiveMinimum}`);
    return value;
  }
  if (schema.type == "array" && Array.isArray(value)) {
    if (value.length < (schema.minItems ?? 0))
      report(atLeast(schema.minItems, "item"));
    let { items } = schema;
    return items ? value.map((item, index) => read(items, item, `${path}[${index}]`, problems)) : value;
  }
  if (schema.type == "object" && kind(value) == "object") {
    let fields = schema.properties ?? {};
    let given = Object.entries(value);
    let within = (key) => path ? `${path}.${key}` : key;
    schema.required?.filter((key) => !Object.hasOwn(value, key)).forEach((key) => problems.push(`${within(key)}: is missing`));
    if (schema.additionalProperties === false)
      given.filter(([key]) => !Object.hasOwn(fields, key)).forEach(([key]) => report(`has an unknown field "${key}"`));
    return Object.fromEntries(given.map(([key, field]) => [key, Object.hasOwn(fields, key) ? read(fields[key], field, within(key), problems) : field]));
  }
  if (schema.type == "null" && value === null)
    return value;
  report(`expected ${names[schema.type]}, not ${names[kind(value)] ?? String(value)}`);
  return value;
}
function kind(value) {
  return value === null ? "null" : Array.isArray(value) ? "array" : typeof value == "number" && !Number.isFinite(value) ? "" : typeof value;
}
function atLeast(count, unit) {
  return `needs at least ${count} ${count == 1 ? unit : `${unit}s`}`;
}

// desktop/src/tour/letters.ts
var curveSteps = 12;
function letterStrokes(letter) {
  let strokes = [];
  let pen = { x: 0, y: 0 };
  for (let [, command, numbers] of paths[letter].matchAll(/([MLC])([^MLC]*)/g)) {
    let points = pairs(numbers.trim().split(/[\s,]+/).map(Number));
    if (command == "L")
      strokes.push({ from: pen, to: points[0] });
    else if (command == "C")
      strokes.push(...curve(pen, points[0], points[1], points[2]));
    pen = points.at(-1);
  }
  return centered(strokes);
}
function pairs(numbers) {
  return Array.from({ length: numbers.length / 2 }, (_, index) => ({ x: numbers[index * 2], y: numbers[index * 2 + 1] }));
}
function curve(from, control, nextControl, to) {
  let points = Array.from({ length: curveSteps + 1 }, (_, step) => {
    let along = step / curveSteps;
    let weights = [(1 - along) ** 3, 3 * (1 - along) ** 2 * along, 3 * (1 - along) * along ** 2, along ** 3];
    return {
      x: weights[0] * from.x + weights[1] * control.x + weights[2] * nextControl.x + weights[3] * to.x,
      y: weights[0] * from.y + weights[1] * control.y + weights[2] * nextControl.y + weights[3] * to.y
    };
  });
  return points.slice(1).map((point, index) => ({ from: points[index], to: point }));
}
function centered(strokes) {
  let points = strokes.flatMap((stroke) => [stroke.from, stroke.to]);
  let middle = {
    x: (Math.min(...points.map((point) => point.x)) + Math.max(...points.map((point) => point.x))) / 2,
    y: 0.5
  };
  let moved = (point) => ({ x: point.x - middle.x, y: point.y - middle.y });
  return strokes.map((stroke) => ({ from: moved(stroke.from), to: moved(stroke.to) }));
}
var paths = {
  A: "M0,1 L0.36,0 L0.72,1 M0.13,0.66 L0.59,0.66",
  B: "M0,1 L0,0 L0.3,0 C0.43,0 0.54,0.11 0.54,0.24 C0.54,0.37 0.43,0.48 0.3,0.48 L0,0.48 M0.3,0.48 C0.46,0.48 0.58,0.6 0.58,0.74 C0.58,0.88 0.46,1 0.32,1 L0,1",
  C: "M0.64,0.2 C0.57,0.08 0.47,0 0.36,0 C0.16,0 0,0.22 0,0.5 C0,0.78 0.16,1 0.36,1 C0.47,1 0.57,0.92 0.64,0.8",
  D: "M0,0 L0,1 L0.2,1 C0.44,1 0.64,0.78 0.64,0.5 C0.64,0.22 0.44,0 0.2,0 L0,0",
  E: "M0.52,0 L0,0 L0,1 L0.52,1 M0,0.48 L0.44,0.48",
  F: "M0.5,0 L0,0 L0,1 M0,0.5 L0.42,0.5",
  G: "M0.64,0.2 C0.57,0.08 0.47,0 0.36,0 C0.16,0 0,0.22 0,0.5 C0,0.78 0.16,1 0.36,1 C0.52,1 0.66,0.88 0.66,0.72 L0.66,0.54 L0.38,0.54",
  H: "M0,0 L0,1 M0.62,0 L0.62,1 M0,0.48 L0.62,0.48",
  I: "M0,0 L0,1",
  J: "M0.42,0 L0.42,0.74 C0.42,0.9 0.33,1 0.2,1 C0.1,1 0.03,0.94 0,0.84",
  K: "M0,0 L0,1 M0.58,0 L0,0.62 M0.21,0.4 L0.6,1",
  L: "M0,0 L0,1 L0.48,1",
  M: "M0,1 L0,0 L0.39,0.62 L0.78,0 L0.78,1",
  N: "M0,1 L0,0 L0.64,1 L0.64,0",
  O: "M0.37,0 C0.574,0 0.74,0.224 0.74,0.5 C0.74,0.776 0.574,1 0.37,1 C0.166,1 0,0.776 0,0.5 C0,0.224 0.166,0 0.37,0",
  P: "M0,1 L0,0 L0.28,0 C0.426,0 0.56,0.119 0.56,0.265 C0.56,0.411 0.426,0.53 0.28,0.53 L0,0.53",
  Q: "M0.37,0 C0.574,0 0.74,0.224 0.74,0.5 C0.74,0.776 0.574,1 0.37,1 C0.166,1 0,0.776 0,0.5 C0,0.224 0.166,0 0.37,0 M0.46,0.74 L0.72,1.02",
  R: "M0,1 L0,0 L0.28,0 C0.426,0 0.54,0.115 0.54,0.26 C0.54,0.405 0.426,0.52 0.28,0.52 L0,0.52 M0.3,0.52 L0.58,1",
  S: "M0.52,0.18 C0.47,0.07 0.39,0 0.28,0 C0.14,0 0.03,0.11 0.03,0.25 C0.03,0.4 0.16,0.45 0.28,0.49 C0.42,0.53 0.55,0.58 0.55,0.74 C0.55,0.89 0.43,1 0.28,1 C0.16,1 0.06,0.93 0,0.82",
  T: "M0,0 L0.6,0 M0.3,0 L0.3,1",
  U: "M0,0 L0,0.68 C0,0.86 0.13,1 0.31,1 C0.49,1 0.62,0.86 0.62,0.68 L0.62,0",
  V: "M0,0 L0.35,1 L0.7,0",
  W: "M0,0 L0.24,1 L0.48,0.2 L0.72,1 L0.96,0",
  X: "M0,0 L0.62,1 M0.62,0 L0,1",
  Y: "M0,0 L0.33,0.52 L0.66,0 M0.33,0.52 L0.33,1",
  Z: "M0,0 L0.58,0 L0,1 L0.58,1"
};

// desktop/src/tour/marks.ts
var amber = [224, 147, 14];
var ink = [27, 18, 4];
var coversBadge = 2000000;
var touchesHotspot = 1e6;
function drawMarks(picture, marks) {
  let radius = Math.max(13, picture.width / 70);
  let centers = [];
  for (let mark of marks)
    centers.push(badgeCenter(picture, mark, marks, centers, radius, radius * 0.3));
  centers.forEach((center, index) => badge(picture, marks[index].letter, center, radius));
}
function badgeCenter(picture, mark, marks, badges, radius, gapPx) {
  let reach = radius + gapPx;
  let diagonal = reach / Math.SQRT2;
  let [left, top, right, bottom, middle] = [mark.x, mark.y, mark.x + mark.w, mark.y + mark.h, mark.y + mark.h / 2];
  let places = [
    { x: left - diagonal, y: top - diagonal },
    { x: left - reach, y: middle },
    { x: left + radius, y: top - reach },
    { x: left - diagonal, y: bottom + diagonal },
    { x: left + radius, y: bottom + reach },
    { x: right + diagonal, y: top - diagonal },
    { x: right + reach, y: middle },
    { x: right + diagonal, y: bottom + diagonal }
  ].map((place) => ({
    x: Math.max(radius, Math.min(place.x, picture.width - radius)),
    y: Math.max(radius, Math.min(place.y, picture.height - radius))
  }));
  let costs = places.map((place) => (badges.some((other) => Math.hypot(other.x - place.x, other.y - place.y) < radius * 2) ? coversBadge : 0) + (marks.some((other) => distance(place, other) < reach - 0.5) ? touchesHotspot : 0) + detail(picture, place, radius));
  return places[costs.indexOf(Math.min(...costs))];
}
function distance(point, { x, y, w, h }) {
  return Math.hypot(Math.max(x - point.x, 0, point.x - (x + w)), Math.max(y - point.y, 0, point.y - (y + h)));
}
function detail(picture, center, radius) {
  let brightnesses = [];
  for (let y = Math.floor(center.y - radius);y < center.y + radius; y++) {
    for (let x = Math.floor(center.x - radius);x < center.x + radius; x++) {
      let at = (y * picture.width + x) * 4;
      brightnesses.push(picture.pixels[at] + picture.pixels[at + 1] + picture.pixels[at + 2]);
    }
  }
  let total = 0;
  for (let brightness of brightnesses)
    total += brightness;
  let spread = 0;
  for (let brightness of brightnesses)
    spread += Math.abs(brightness - total / brightnesses.length);
  return Math.round(spread / brightnesses.length);
}
function badge(picture, letter, center, radius) {
  disc(picture, center, radius, ink);
  disc(picture, center, radius * 0.9, amber);
  letterStrokes(letter).forEach((stroke) => line(picture, center, stroke, radius, radius * 0.09));
}
function disc(picture, center, radius, color) {
  nearby(center, radius).forEach((pixel) => paint(picture, pixel, color, radius - Math.hypot(pixel.x + 0.5 - center.x, pixel.y + 0.5 - center.y) + 0.5));
}
function line(picture, center, { from, to }, heightPx, halfWidthPx) {
  let start = { x: center.x + from.x * heightPx, y: center.y + from.y * heightPx };
  let run = { x: (to.x - from.x) * heightPx, y: (to.y - from.y) * heightPx };
  let length = run.x ** 2 + run.y ** 2;
  nearby(center, heightPx).forEach((pixel) => {
    let offset = { x: pixel.x + 0.5 - start.x, y: pixel.y + 0.5 - start.y };
    let along = length ? Math.max(0, Math.min(1, (offset.x * run.x + offset.y * run.y) / length)) : 0;
    paint(picture, pixel, ink, halfWidthPx - Math.hypot(offset.x - run.x * along, offset.y - run.y * along) + 0.5);
  });
}
function nearby(center, reach) {
  let [left, top, size] = [Math.floor(center.x - reach), Math.floor(center.y - reach), Math.ceil(reach * 2) + 1];
  return Array.from({ length: size * size }, (_, index) => ({ x: left + index % size, y: top + Math.floor(index / size) }));
}
function paint(picture, { x, y }, color, cover) {
  let opacity = Math.min(1, cover);
  if (x < 0 || y < 0 || x >= picture.width || y >= picture.height || opacity <= 0)
    return;
  let at = (y * picture.width + x) * 4;
  color.forEach((channel, index) => {
    picture.pixels[at + index] = Math.round(picture.pixels[at + index] * (1 - opacity) + channel * opacity);
  });
  picture.pixels[at + 3] = Math.max(picture.pixels[at + 3], Math.round(opacity * 255));
}

// desktop/src/tour/png.ts
import { deflateSync, inflateSync } from "node:zlib";
var signature = [137, 80, 78, 71, 13, 10, 26, 10];
var keptTypes = ["sRGB", "gAMA", "cHRM", "iCCP", "pHYs"];
var samplesPerPixel = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
function decodePng(bytes) {
  let all = chunks(bytes);
  let header = all.find((chunk) => chunk.type == "IHDR")?.data;
  if (!header || header.length < 13)
    throw new Error("it isn't a PNG");
  let view = new DataView(header.buffer, header.byteOffset, header.byteLength);
  let [width, height] = [view.getUint32(0), view.getUint32(4)];
  let [depth, colorType, , , interlace] = header.subarray(8);
  let samples = samplesPerPixel[colorType];
  if (depth != 8 || samples == undefined || interlace != 0)
    throw new Error("save it as an 8-bit PNG that isn't interlaced");
  let data = Buffer.concat(all.filter((chunk) => chunk.type == "IDAT").map((chunk) => chunk.data));
  let scanlines = unfiltered(inflateSync(data), width, height, samples);
  let palette = all.find((chunk) => chunk.type == "PLTE")?.data;
  let transparency = all.find((chunk) => chunk.type == "tRNS")?.data;
  let pixels = new Uint8Array(width * height * 4);
  for (let pixel = 0;pixel < width * height; pixel++)
    pixels.set(rgba(colorType, scanlines, pixel * samples, palette, transparency), pixel * 4);
  return { width, height, pixels, kept: all.filter((chunk) => keptTypes.includes(chunk.type)) };
}
function encodePng(picture, texts = {}) {
  let header = new Uint8Array(13);
  let view = new DataView(header.buffer);
  view.setUint32(0, picture.width);
  view.setUint32(4, picture.height);
  header.set([8, 6, 0, 0, 0], 8);
  return Uint8Array.from(Buffer.concat([
    Uint8Array.from(signature),
    chunk("IHDR", header),
    ...picture.kept.map((kept) => chunk(kept.type, kept.data)),
    ...Object.entries(texts).map(([keyword, text]) => chunk("iTXt", Buffer.from(`${keyword}\x00\x00\x00\x00\x00${text}`, "utf8"))),
    chunk("IDAT", deflateSync(filtered(picture), { level: 9 })),
    chunk("IEND", new Uint8Array)
  ]));
}
function chunks(bytes) {
  let found = [];
  if (signature.every((byte, index) => bytes[index] == byte)) {
    let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = signature.length;
    while (at + 12 <= bytes.length) {
      let length = view.getUint32(at);
      found.push({ type: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), data: bytes.subarray(at + 8, at + 8 + length) });
      at += 12 + length;
    }
  }
  return found;
}
function unfiltered(data, width, height, samples) {
  let stride = width * samples;
  if (data.length < (stride + 1) * height)
    throw new Error("its image data is cut short");
  let scanlines = new Uint8Array(stride * height);
  for (let y = 0;y < height; y++) {
    let filter = data[y * (stride + 1)];
    for (let x = 0;x < stride; x++) {
      let left = x >= samples ? scanlines[y * stride + x - samples] : 0;
      let up = y > 0 ? scanlines[(y - 1) * stride + x] : 0;
      let upLeft = x >= samples && y > 0 ? scanlines[(y - 1) * stride + x - samples] : 0;
      scanlines[y * stride + x] = data[y * (stride + 1) + 1 + x] + predicted(filter, left, up, upLeft);
    }
  }
  return scanlines;
}
function predicted(filter, left, up, upLeft) {
  switch (filter) {
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return left + up >> 1;
    case 4:
      return paeth(left, up, upLeft);
    default:
      return 0;
  }
}
function paeth(left, up, upLeft) {
  let estimate = left + up - upLeft;
  let [toLeft, toUp, toUpLeft] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)];
  return toLeft <= toUp && toLeft <= toUpLeft ? left : toUp <= toUpLeft ? up : upLeft;
}
function rgba(colorType, samples, at, palette, transparency) {
  let first = samples[at];
  switch (colorType) {
    case 0:
      return [first, first, first, 255];
    case 2:
      return [first, samples[at + 1], samples[at + 2], 255];
    case 3:
      return [palette?.[first * 3] ?? 0, palette?.[first * 3 + 1] ?? 0, palette?.[first * 3 + 2] ?? 0, transparency?.[first] ?? 255];
    case 4:
      return [first, first, first, samples[at + 1]];
    default:
      return [first, samples[at + 1], samples[at + 2], samples[at + 3]];
  }
}
function filtered({ width, height, pixels }) {
  let stride = width * 4;
  let rows = new Uint8Array((stride + 1) * height);
  for (let y = 0;y < height; y++) {
    rows[y * (stride + 1)] = 2;
    for (let x = 0;x < stride; x++)
      rows[y * (stride + 1) + 1 + x] = pixels[y * stride + x] - (y > 0 ? pixels[(y - 1) * stride + x] : 0);
  }
  return rows;
}
function chunk(type, data) {
  let bytes = new Uint8Array(12 + data.length);
  let view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set([...type].map((character) => character.charCodeAt(0)), 4);
  bytes.set(data, 8);
  view.setUint32(8 + data.length, checksum(bytes.subarray(4, 8 + data.length)));
  return bytes;
}
function checksum(bytes) {
  let value = 4294967295;
  for (let byte of bytes)
    value = checksumTable[(value ^ byte) & 255] ^ value >>> 8;
  return (value ^ 4294967295) >>> 0;
}
var checksumTable = Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0;bit < 8; bit++)
    value = value & 1 ? 3988292384 ^ value >>> 1 : value >>> 1;
  return value >>> 0;
});

// desktop/src/tour/walkthrough.ts
var walkthroughKeyword = "laneway-walkthrough";
var walkthroughVersion = 1;
var id = { type: "string", pattern: String.raw`^[A-Za-z0-9][\w.-]*$` };
var text = { type: "string", minLength: 1 };
var hotspot = {
  type: "object",
  description: "A clickable area, in the screenshot's pixels",
  properties: {
    x: { type: "number", minimum: 0 },
    y: { type: "number", minimum: 0 },
    w: { type: "number", exclusiveMinimum: 0 },
    h: { type: "number", exclusiveMinimum: 0 },
    label: { ...text, description: "What it does, as its note says" },
    to: { description: "The screen it leads to; without one, its note only says what it does", anyOf: [id, { type: "null" }] }
  },
  required: ["x", "y", "w", "h", "label"],
  additionalProperties: false
};
var screen = {
  type: "object",
  properties: {
    id,
    title: text,
    image: { type: "string", pattern: String.raw`^screens/[\w.-]+\.png$`, description: "A PNG in screens/ beside the file, such as screens/menu.png" },
    col: { type: "number", minimum: 0, description: "Its step down the flow of screens, from 0" },
    row: { type: "number", minimum: 0, description: "Its place across that step, from 0" },
    entry: { ...text, description: "How a user arrives at it" },
    hotspots: { type: "array", items: hotspot }
  },
  required: ["id", "title", "image", "col", "row"],
  additionalProperties: false
};
var walkthroughSchema = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  title: "Screenshot walkthrough source",
  type: "object",
  properties: {
    overview: {
      type: "object",
      properties: { walkIntro: { ...text, description: "How to walk through the app, such as who to sign in as" } },
      additionalProperties: {}
    },
    screens: { type: "array", minItems: 1, items: screen }
  },
  required: ["screens"],
  additionalProperties: {}
};
var tourOnly = ["short", "requests", "path"];
function parseWalkthroughSource(input) {
  let screens = input && typeof input == "object" && "screens" in input ? input.screens : undefined;
  if (Array.isArray(screens)) {
    let walked = screens.map((entry) => entry && typeof entry == "object" ? Object.fromEntries(Object.entries(entry).filter(([key]) => !tourOnly.includes(key))) : entry);
    input = { ...input, screens: walked };
  }
  return readJson(walkthroughSchema, input);
}
var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
var numberPattern = String.raw`\d+(?:\.\d+)?`;
var caption = new RegExp(String.raw`^\*\*(${numberPattern})\s*[·:–—-]\s*(.+?)\*\*\s*$`);
var note = new RegExp(String.raw`^\s*[-*+]\s+\*\*([A-Z])\*\*\s+(.+?)(?:\s*(?:→|->|=>)\s*\*\*(${numberPattern})\*\*)?\s*$`);
function writeWalkthrough(source, read) {
  let problems = sourceProblems(source);
  let marked = problems.length ? [] : source.screens.map((screen) => markedScreenshot(screen, read));
  problems.push(...marked.flatMap((shot) => shot.ok ? [] : shot.problems));
  return problems.length ? { ok: false, problems } : {
    ok: true,
    value: {
      markdown: walkthroughMarkdown(source),
      screenshots: marked.flatMap((shot, index) => shot.ok ? [{ fileName: fileName(source.screens[index]), bytes: shot.value }] : [])
    }
  };
}
function walkthroughNumbers(screens) {
  let steps = [...new Set(screens.map((screen) => screen.col))].sort((a, b) => a - b);
  return new Map(steps.flatMap((col, step) => screens.filter((screen) => screen.col == col).sort((a, b) => a.row - b.row).map((screen, across) => [screen.id, across ? `${step + 1}.${across}` : `${step + 1}`])));
}
function sourceProblems({ screens }) {
  let ids = screens.map((screen) => screen.id);
  let places = screens.map((screen) => `${screen.col},${screen.row}`);
  return screens.flatMap((screen, index) => {
    let hotspots = screen.hotspots ?? [];
    return [
      ...ids.indexOf(screen.id) == index ? [] : ["another screen has its id"],
      ...places.indexOf(places[index]) == index ? [] : [`another screen is at col ${screen.col}, row ${screen.row}`],
      ...hotspots.length > letters.length ? [`a walkthrough letters at most ${letters.length} hotspots on a screen`] : [],
      ...hotspots.flatMap((hotspot) => hotspot.to && !ids.includes(hotspot.to) ? [`unknown target ${hotspot.to}`] : [])
    ].map((problem) => `screen ${screen.id}: ${problem}`);
  });
}
function markedScreenshot(screen, read) {
  let where = `screen ${screen.id}`;
  let hotspots = screen.hotspots ?? [];
  let marks = hotspots.map(({ x, y, w, h }, index) => ({ letter: letters[index], x, y, w, h }));
  try {
    let shot = decodePng(read(screen.image));
    let past = hotspots.filter((hotspot) => hotspot.x + hotspot.w > shot.width || hotspot.y + hotspot.h > shot.height);
    if (past.length) {
      let size = `${shot.width}×${shot.height}`;
      return { ok: false, problems: past.map((hotspot) => `${where}: the hotspot "${hotspot.label}" runs past the ${size} screenshot`) };
    } else {
      drawMarks(shot, marks);
      let held = { version: walkthroughVersion, areas: Object.fromEntries(marks.map(({ letter, ...area }) => [letter, area])) };
      return { ok: true, value: encodePng(shot, { [walkthroughKeyword]: JSON.stringify(held) }) };
    }
  } catch (error) {
    return { ok: false, problems: [`${where}: its image couldn't be marked: ${error instanceof Error ? error.message : String(error)}`] };
  }
}
function walkthroughMarkdown(source) {
  let numbers = walkthroughNumbers(source.screens);
  let ordered = [...source.screens].sort((a, b) => a.col - b.col || a.row - b.row);
  let paragraphs = ordered.flatMap((screen) => [
    `**${numbers.get(screen.id)} · ${line2(screen.title)}**`,
    screen.entry,
    `![${line2(screen.title)}](./${fileName(screen)})`,
    screen.hotspots?.map((hotspot, index) => {
      let leads = hotspot.to ? ` → **${numbers.get(hotspot.to)}**` : "";
      return `- **${letters[index]}** ${line2(hotspot.label)}${leads}`;
    }).join(`
`)
  ]);
  return [source.overview?.walkIntro, ...paragraphs].filter(Boolean).join(`

`) + `
`;
}
function fileName(screen) {
  return `${screen.id}.png`;
}
function line2(text) {
  return text.replace(/\s+/g, " ");
}

// desktop/src/tour/walkthrough-cli.ts
var usage = `Usage:
  screenshot-walkthrough write <walkthrough.json> [--out <dir>]
  screenshot-walkthrough schema

write   Writes a walkthrough of the file's screens for a pull request's description, into walkthrough/
        beside the file, or --out: walkthrough.md, and each screen's PNG screenshot with a letter drawn
        beside every hotspot, which walkthrough.md's notes go by.
schema  Prints the fields to write in walkthrough.json.`;
function main(args) {
  let parsed;
  try {
    parsed = parse(args);
  } catch (error) {
    console.error(`${error instanceof Error ? error.message : String(error)}

${usage}`);
    return 2;
  }
  let { values, positionals } = parsed;
  let [command, target] = positionals;
  if (values.help || !command) {
    console.log(usage);
    return command || values.help ? 0 : 2;
  }
  if (command == "schema" && positionals.length == 1) {
    console.log(JSON.stringify(walkthroughSchema, undefined, 2));
    return 0;
  }
  if (command == "write" && target && positionals.length == 2)
    return write(target, values.out);
  console.error(usage);
  return 2;
}
function parse(args) {
  return parseArgs({ args, allowPositionals: true, options: { out: { type: "string" }, help: { type: "boolean", short: "h" } } });
}
function write(target, out = join(dirname(resolve(target)), "walkthrough")) {
  let source;
  try {
    source = parseWalkthroughSource(JSON.parse(readFileSync(resolve(target), "utf8")));
  } catch (error) {
    console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (!source.ok)
    return failed(target, source.problems);
  let written = writeWalkthrough(source.value, (image) => readFileSync(resolve(dirname(resolve(target)), image)));
  if (!written.ok)
    return failed(target, written.problems);
  let { markdown, screenshots } = written.value;
  mkdirSync(out, { recursive: true });
  screenshots.forEach(({ fileName, bytes }) => writeFileSync(join(out, fileName), bytes));
  writeFileSync(join(out, "walkthrough.md"), markdown);
  console.log(`Wrote ${join(out, "walkthrough.md")} and ${screenshots.length} marked ${screenshots.length == 1 ? "screenshot" : "screenshots"}`);
  return 0;
}
function failed(target, problems) {
  console.error(`${target} has ${problems.length == 1 ? "a problem" : `${problems.length} problems`}:
  ${problems.join(`
  `)}`);
  return 1;
}

// desktop/src/tour/walkthrough-main.ts
process.exitCode = main(process.argv.slice(2));
