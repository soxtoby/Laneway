#!/usr/bin/env node
// laneway-tour, from Laneway's tour workspace. It carries zod, under this licence:
/*
MIT License

Copyright (c) 2025 Colin McDonnell

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
var __defProp = Object.defineProperty;
var __returnValue = (v) => v;
function __exportSetter(name, newValue) {
  this[name] = __returnValue.bind(null, newValue);
}
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, {
      get: all[name],
      enumerable: true,
      configurable: true,
      set: __exportSetter.bind(all, name)
    });
};

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/regexes.js
var exports_regexes = {};
__export(exports_regexes, {
  anyString: () => anyString,
  base64: () => base64,
  base64url: () => base64url,
  bigint: () => bigint,
  boolean: () => boolean,
  browserEmail: () => browserEmail,
  cidrv4: () => cidrv4,
  cidrv6: () => cidrv6,
  creditCard: () => creditCard,
  cuid: () => cuid,
  cuid2: () => cuid2,
  currencyCode: () => currencyCode,
  date: () => date,
  datetime: () => datetime,
  domain: () => domain,
  duration: () => duration,
  e164: () => e164,
  email: () => email,
  emoji: () => emoji,
  extendedDuration: () => extendedDuration,
  guid: () => guid,
  hex: () => hex,
  hostname: () => hostname,
  html5Email: () => html5Email,
  httpProtocol: () => httpProtocol,
  iban: () => iban,
  idnEmail: () => idnEmail,
  integer: () => integer,
  ipv4: () => ipv4,
  ipv6: () => ipv6,
  ksuid: () => ksuid,
  lowercase: () => lowercase,
  mac: () => mac,
  md5_base64: () => md5_base64,
  md5_base64url: () => md5_base64url,
  md5_hex: () => md5_hex,
  nanoid: () => nanoid,
  nanoidOfLength: () => nanoidOfLength,
  null: () => _null,
  number: () => number,
  rfc5322Email: () => rfc5322Email,
  sha1_base64: () => sha1_base64,
  sha1_base64url: () => sha1_base64url,
  sha1_hex: () => sha1_hex,
  sha256_base64: () => sha256_base64,
  sha256_base64url: () => sha256_base64url,
  sha256_hex: () => sha256_hex,
  sha384_base64: () => sha384_base64,
  sha384_base64url: () => sha384_base64url,
  sha384_hex: () => sha384_hex,
  sha512_base64: () => sha512_base64,
  sha512_base64url: () => sha512_base64url,
  sha512_hex: () => sha512_hex,
  string: () => string,
  time: () => time,
  ulid: () => ulid,
  undefined: () => _undefined,
  unicodeEmail: () => unicodeEmail,
  uppercase: () => uppercase,
  uuid: () => uuid,
  uuid4: () => uuid4,
  uuid6: () => uuid6,
  uuid7: () => uuid7,
  xid: () => xid
});

// tour/src/cli.ts
import { randomUUID } from "node:crypto";
import { chmodSync as chmodSync2, constants, copyFileSync, existsSync as existsSync2, lstatSync, mkdirSync as mkdirSync2, readdirSync, readFileSync as readFileSync3, realpathSync, renameSync, rmSync, statSync, writeFileSync as writeFileSync2 } from "node:fs";
import { basename, dirname as dirname2, extname, join as join2, resolve } from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

// tour/src/attributes.ts
function looksBinary(bytes) {
  return bytes.subarray(0, 8000).includes(0);
}
function attributeFolders(path) {
  let parts = path.split("/").slice(0, -1);
  return ["", ...parts.map((_, index) => parts.slice(0, index + 1).join("/"))];
}
function attributesPath(folder) {
  return folder ? `${folder}/.gitattributes` : ".gitattributes";
}
function diffUnset(path, files) {
  let unset = false;
  for (let folder of attributeFolders(path)) {
    let text = files.get(folder);
    if (text == undefined)
      continue;
    let relative = folder ? path.slice(folder.length + 1) : path;
    for (let line of text.split(`
`)) {
      let [pattern, ...attributes] = line.trim().split(/\s+/);
      if (!pattern || pattern.startsWith("#") || pattern.startsWith("[attr]") || !matches(pattern, relative))
        continue;
      for (let attribute of attributes) {
        if (attribute == "binary" || attribute == "-diff")
          unset = true;
        else if (attribute == "diff" || attribute == "!diff" || attribute.startsWith("diff="))
          unset = false;
      }
    }
  }
  return unset;
}
function matches(pattern, path) {
  if (pattern.endsWith("/"))
    return false;
  let anchored = pattern.includes("/");
  let glob = pattern.startsWith("/") ? pattern.slice(1) : pattern;
  return globPattern(glob).test(anchored ? path : path.slice(path.lastIndexOf("/") + 1));
}
function globPattern(glob) {
  let source = "";
  for (let index = 0;index < glob.length; index++) {
    let char = glob[index];
    if (glob.startsWith("**/", index) && (index == 0 || glob[index - 1] == "/")) {
      source += "(?:.*/)?";
      index += 2;
    } else if (glob.startsWith("**", index) && index == glob.length - 2 && glob[index - 1] == "/") {
      source += ".*";
      index++;
    } else if (char == "*")
      source += "[^/]*";
    else if (char == "?")
      source += "[^/]";
    else if (char == "[") {
      let end = glob.indexOf("]", index + 2);
      if (end < 0) {
        source += "\\[";
        continue;
      }
      let set = glob.slice(index + 1, end);
      source += `[${set.startsWith("!") ? `^${set.slice(1)}` : set.replace(/\\/g, "\\\\")}]`;
      index = end;
    } else if (char == "\\" && index + 1 < glob.length) {
      source += escape(glob[index + 1]);
      index++;
    } else {
      source += escape(char);
    }
  }
  return new RegExp(`^${source}$`);
}
function escape(char) {
  return char.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

// tour/src/focus.ts
function focusLines(file, spec, report) {
  let lines = file.newLines;
  let selected = new Set;
  let from = 0;
  let find = (text) => {
    let index = lines.findIndex((line, at) => at >= from && line.includes(text));
    if (index < 0)
      index = lines.findIndex((line) => line.includes(text));
    if (index < 0) {
      report(`anchor not found: ${text}`);
      return -1;
    }
    from = index + 1;
    return index;
  };
  for (let entry of spec) {
    if (entry == "all")
      lines.forEach((_, index) => selected.add(index + 1));
    else if (entry == "changes") {
      if (file.status == "unchanged")
        report(`"changes" on an unchanged file`);
      let next = lines.length;
      for (let index = file.rows.length - 1;index >= 0; index--) {
        let row = file.rows[index];
        next = row.newNo ?? next;
        if (row.type == "add")
          selected.add(row.newNo);
        if (row.type == "del")
          selected.add(next);
      }
    } else if (typeof entry == "string") {
      let index = find(entry);
      if (index >= 0)
        selected.add(index + 1);
    } else if ("re" in entry) {
      let pattern = new RegExp(entry.re);
      lines.forEach((line, index) => {
        if (pattern.test(line.endsWith("\r") ? line.slice(0, -1) : line))
          selected.add(index + 1);
      });
    } else {
      let index = find(entry.a);
      for (let at = index;index >= 0 && at < Math.min(index + entry.n, lines.length); at++)
        selected.add(at + 1);
      if (index >= 0)
        from = index + entry.n;
    }
  }
  let sorted = [...selected].sort((a, b) => a - b);
  for (let index = 1;index < sorted.length; index++) {
    for (let line = sorted[index - 1] + 1;line < sorted[index] && sorted[index] - sorted[index - 1] <= 3; line++)
      selected.add(line);
  }
  return selected;
}
function focusExcerpt(file, selected, report) {
  let rows = file.rows;
  let keep = [];
  let next = file.newLines.length;
  for (let index = rows.length - 1;index >= 0; index--) {
    next = rows[index].newNo ?? next;
    keep[index] = selected.has(next);
  }
  let runs = [];
  rows.forEach((_, index) => {
    if (!keep[index])
      return;
    let last = runs.at(-1);
    if (last && last.end == index - 1)
      last.end = index;
    else
      runs.push({ start: index, end: index });
  });
  if (!runs.length)
    return;
  let lastOld = (index) => rows.slice(0, index + 1).findLast((row) => row.oldNo)?.oldNo ?? 0;
  let lastNew = (index) => rows.slice(0, index + 1).findLast((row) => row.newNo)?.newNo ?? 0;
  let hides = (from, to) => {
    let slice = rows.slice(from, to);
    return { hidden: slice.filter((row) => row.type != "del").length, changed: slice.filter((row) => row.type != "ctx").length };
  };
  let marker = { add: "+", del: "-", ctx: " " };
  let hunks = [];
  let gaps = [];
  runs.forEach((run, index) => {
    let slice = rows.slice(run.start, run.end + 1);
    let oldCount = slice.filter((row) => row.type != "add").length;
    let newCount = slice.filter((row) => row.type != "del").length;
    let oldStart = oldCount ? slice.find((row) => row.oldNo).oldNo : lastOld(run.start - 1);
    let newStart = newCount ? slice.find((row) => row.newNo).newNo : lastNew(run.start - 1);
    for (let row of slice) {
      if (row.oldNo && file.oldLines[row.oldNo - 1] != row.text)
        report(`focused hunk disagrees with the old file at ${row.oldNo}`);
      if (row.newNo && file.newLines[row.newNo - 1] != row.text)
        report(`focused hunk disagrees with the new file at ${row.newNo}`);
    }
    hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@
${slice.map((row) => marker[row.type] + row.text).join(`
`)}`);
    let gap = hides(run.end + 1, runs[index + 1]?.start ?? rows.length);
    let last = slice.at(-1);
    if (gap.hidden || gap.changed)
      gaps.push({ side: last.newNo ? "additions" : "deletions", lineNumber: last.newNo ?? last.oldNo, ...gap });
  });
  let oldName = file.status == "added" ? "/dev/null" : `a/${file.path}`;
  let newName = file.status == "deleted" ? "/dev/null" : `b/${file.path}`;
  return {
    patch: `diff --git a/${file.path} b/${file.path}
--- ${oldName}
+++ ${newName}
${hunks.join(`
`)}
`,
    lead: hides(0, runs[0].start),
    gaps,
    lines: rows.filter((row, index) => keep[index] && row.newNo).map((row) => row.newNo),
    deleted: rows.filter((row, index) => keep[index] && row.type == "del").map((row) => row.oldNo)
  };
}

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/util.js
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array, separator = "|") {
  return array.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}

class Cached {
  constructor(getter) {
    this._getter = getter;
    this._value = undefined;
  }
  get value() {
    const getter = this._getter;
    if (getter !== undefined) {
      this._value = getter();
      this._getter = undefined;
    }
    return this._value;
  }
}
function cached(getter) {
  return new Cached(getter);
}
function nullish(input) {
  return input === null || input === undefined;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function rawShape(def) {
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  return desc?.get ? desc.get.raw : desc?.value;
}
function sourceShape(schema) {
  return rawShape(schema._zod.def) ?? schema._zod.def.shape;
}
function deferProp(target, key, getter) {
  Object.defineProperty(target, key, {
    get() {
      const value = getter();
      assignProp(this, key, value);
      return value;
    },
    enumerable: true,
    configurable: true
  });
}
function putProp(target, key, value) {
  if (key in target)
    assignProp(target, key, value);
  else
    target[key] = value;
}
function mirrorShape(target, source, keys, wrap) {
  const raw = sourceShape(source);
  for (const key of keys) {
    const desc = Object.getOwnPropertyDescriptor(raw, key);
    if (!desc.enumerable)
      continue;
    if (desc.get) {
      deferProp(target, key, () => {
        const value = source._zod.def.shape[key];
        return wrap ? wrap(value, key) : value;
      });
    } else
      putProp(target, key, wrap ? wrap(desc.value, key) : desc.value);
  }
}
function mirrorProps(target, source) {
  for (const key of Reflect.ownKeys(source)) {
    const desc = Object.getOwnPropertyDescriptor(source, key);
    if (!desc.enumerable)
      continue;
    if (desc.get)
      deferProp(target, key, () => source[key]);
    else
      putProp(target, key, desc.value);
  }
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === undefined)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== undefined) {
    if (params?.error !== undefined)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin !== undefined && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = /* @__PURE__ */ (() => ({
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-340282346638528860000000000000000000000, 340282346638528860000000000000000000000],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
}))();
var BIGINT_FORMAT_RANGES = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const newShape = {};
  mirrorShape(newShape, schema, maskedKeys(schema, mask));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function maskedKeys(schema, mask) {
  const raw = sourceShape(schema);
  const keys = [];
  for (const key of Reflect.ownKeys(mask)) {
    if (!Object.getOwnPropertyDescriptor(raw, key)?.enumerable) {
      throw new Error(`Unrecognized key: "${String(key)}"`);
    }
    if (mask[key])
      keys.push(key);
  }
  return keys;
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const omitted = new Set(maskedKeys(schema, mask));
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)).filter((key) => !omitted.has(key)));
  return clone(schema, mergeDefs(currDef, { shape: newShape, checks: [] }));
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = sourceShape(schema);
    for (const key of Reflect.ownKeys(shape)) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== undefined) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function extended(schema, shape) {
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)));
  mirrorProps(newShape, shape);
  return newShape;
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  return clone(schema, mergeDefs(schema._zod.def, { shape: extended(schema, shape) }));
}
function merge(a, b) {
  if (!b?._zod?.def) {
    throw new Error("Invalid input to merge: expected an object schema. To merge a plain shape, use `.extend()`.");
  }
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const newShape = {};
  mirrorShape(newShape, a, Reflect.ownKeys(sourceShape(a)));
  mirrorShape(newShape, b, Reflect.ownKeys(sourceShape(b)));
  const def = mergeDefs(a._zod.def, {
    shape: newShape,
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class, schema, mask, name = "partial") {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(`.${name}() cannot be used on object schemas containing refinements`);
  }
  const selected = mask ? new Set(maskedKeys(schema, mask)) : undefined;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), Class && ((value, key) => selected && !selected.has(key) ? value : new Class({ type: "optional", innerType: value })));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape, checks: [] }));
}
function required(Class, schema, mask) {
  const selected = mask ? new Set(maskedKeys(schema, mask)) : undefined;
  const newShape = {};
  mirrorShape(newShape, schema, Reflect.ownKeys(sourceShape(schema)), (value, key) => selected && !selected.has(key) ? value : new Class({ type: "nonoptional", innerType: value }));
  return clone(schema, mergeDefs(schema._zod.def, { shape: newShape }));
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex;i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path, issues) {
  return issues.map((iss) => {
    var _a;
    (_a = iss).path ?? (_a.path = []);
    iss.path.unshift(path);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function sizeCaps(defChecks) {
  const caps = [];
  for (const ch of defChecks ?? []) {
    const d = ch._zod.def;
    if (!/_(length|size)$|_equals$/.test(d.check))
      break;
    const max = d.maximum ?? d.length ?? d.size;
    if (max >= 0)
      caps.push([max, ch]);
  }
  return caps;
}
function attachSchema(issues, start, inst) {
  var _a;
  for (let i = start;i < issues.length; i++) {
    (_a = issues[i]).schema ?? (_a.schema = inst);
  }
}
function finalizeIssue(iss, ctx, config) {
  var _a;
  const traits = iss.inst?._zod?.traits;
  if (traits?.has("$ZodType")) {
    if (traits.has("$ZodCheck"))
      (_a = iss).schema ?? (_a.schema = iss.inst);
    else
      iss.schema = iss.inst;
  }
  const schemaError = iss.schema !== iss.inst ? iss.schema?._zod.def?.error : undefined;
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(schemaError?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config.customError?.(iss)) ?? unwrapMessage(config.localeError?.(iss)) ?? "Invalid input";
  const full = {};
  for (const k of Object.keys(iss)) {
    if (k === "inst" || k === "schema" || k === "continue" || k === "input" || k === "__proto__")
      continue;
    full[k] = iss[k];
  }
  full.path ?? (full.path = []);
  full.message = message;
  if (ctx?.reportInput) {
    full.input = iss.input;
  }
  return full;
}
var highSurrogate = /[\uD800-\uDBFF]/;
function codePointLength(str) {
  const units = str.length;
  if (!highSurrogate.test(str))
    return units;
  let count = units;
  for (let i = 0;i < units - 1; i++) {
    if ((str.charCodeAt(i) & 64512) === 55296 && (str.charCodeAt(i + 1) & 64512) === 56320) {
      count--;
      i++;
    }
  }
  return count;
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function members(proto, table) {
  for (const key in table) {
    const desc = Object.getOwnPropertyDescriptor(table, key);
    if (desc.get)
      Object.defineProperty(proto, key, { ...desc, enumerable: false });
    else
      defineBound(proto, key, desc.value);
  }
}
function own(inst, key, value, enumerable = true) {
  Object.defineProperty(inst, key, { configurable: true, writable: true, enumerable, value });
  return value;
}
function hide(inst, key, value) {
  return own(inst, key, value, false);
}
function derived(computes, table) {
  for (const key in computes) {
    const compute = computes[key];
    Object.defineProperty(table, key, {
      configurable: true,
      enumerable: true,
      get() {
        return own(this, key, compute(this));
      },
      set(value) {
        own(this, key, value);
      }
    });
  }
  return table;
}
function defineBound(proto, key, fn) {
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      return this == null ? fn : own(this, key, fn.bind(this));
    },
    set(value) {
      own(this, key, value);
    }
  });
}
function claim(inst, sentinel) {
  const proto = Object.getPrototypeOf(inst);
  return sentinel in proto ? undefined : proto;
}
var installing;
var broke = false;
var breaker = {
  configurable: true,
  get() {
    broke = true;
    return;
  }
};
function defineLazyInternal(inst, key, compute) {
  const proto = Object.getPrototypeOf(inst._zod);
  if (key in proto && installing !== inst._zod) {
    installing = undefined;
    return;
  }
  installing = inst._zod;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      Object.defineProperty(this, key, breaker);
      const outer = broke;
      broke = false;
      try {
        const value = compute(this);
        if (broke)
          delete this[key];
        else
          Object.defineProperty(this, key, { configurable: true, writable: true, value });
        broke = broke || outer;
        return value;
      } catch (err) {
        delete this[key];
        broke = broke || outer;
        throw err;
      }
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, value });
    }
  });
}
function installLazyProp(inst, key, make, enumerable) {
  const proto = claim(inst, key);
  if (!proto)
    return;
  Object.defineProperty(proto, key, {
    configurable: true,
    get() {
      const desc = { configurable: true, writable: true, enumerable, value: undefined };
      Object.defineProperty(this, key, desc);
      desc.value = make(this);
      Object.defineProperty(this, key, desc);
      return desc.value;
    },
    set(value) {
      Object.defineProperty(this, key, { configurable: true, writable: true, enumerable, value });
    }
  });
}
var CONSTANT_CATCH = "~constantCatch";
function constantCatch(value) {
  const fn = () => value;
  fn[CONSTANT_CATCH] = true;
  return fn;
}

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/core.js
var _a;
var _zodDesc = { value: undefined, enumerable: false };
var _E = "captureStackTrace" in Error ? Error : null;
function newError(Definition) {
  const E = _E;
  if (E) {
    const saved = E.stackTraceLimit;
    if (typeof saved === "number") {
      try {
        E.stackTraceLimit = 0;
      } catch {
        _E = null;
        return new Definition;
      }
      try {
        return new Definition;
      } finally {
        E.stackTraceLimit = saved;
      }
    }
  }
  return new Definition;
}
function $constructor(name, initializer, proto, params) {
  const zodProto = {};
  function Internals(def) {
    this.def = def;
    this.constr = _;
    this.traits = new Set;
  }
  Internals.prototype = zodProto;
  const protoMembers = proto;
  const initialized = protoMembers && new WeakSet;
  function init(inst, def) {
    if (!inst._zod) {
      _zodDesc.value = new Internals(def);
      try {
        Object.defineProperty(inst, "_zod", _zodDesc);
      } finally {
        _zodDesc.value = undefined;
      }
    } else if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer(inst, def);
    if (initialized) {
      const own = Object.getPrototypeOf(inst);
      const ctorProto = inst._zod.constr.prototype;
      let up = own;
      while (up && up !== ctorProto)
        up = Object.getPrototypeOf(up);
      const target = up ?? own;
      if (!initialized.has(target)) {
        initialized.add(target);
        members(target, protoMembers);
      }
    }
    const proto = _.prototype;
    for (const k in proto) {
      if (!Object.prototype.hasOwnProperty.call(proto, k))
        continue;
      if (!(k in inst)) {
        inst[k] = proto[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;

  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    const inst = params?.Parent ? newError(Definition) : this;
    init(inst, def);
    const deferred = inst._zod.deferred;
    if (deferred) {
      for (const fn of deferred) {
        fn();
      }
      inst._zod.deferred = undefined;
    }
    const pp = globalThis.__zod_globalConfig?.postProcessor;
    if (pp)
      pp(inst);
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
class $ZodAsyncError extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
}

class $ZodEncodeError extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
}
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/errors.js
function _getMessage() {
  const internals = this._zod;
  internals.message ?? (internals.message = JSON.stringify(internals.def, jsonStringifyReplacer, 2));
  return internals.message;
}
function _setMessage(value) {
  this._zod.message = value;
}
var _messageDesc = {
  get: _getMessage,
  set: _setMessage,
  enumerable: true,
  configurable: true
};
var _issuesDesc = { value: undefined, enumerable: false };
var _installedToString = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  _issuesDesc.value = def;
  Object.defineProperty(inst, "issues", _issuesDesc);
  _issuesDesc.value = undefined;
  Object.defineProperty(inst, "message", _messageDesc);
  const proto = Object.getPrototypeOf(inst);
  if (!_installedToString.has(proto)) {
    _installedToString.add(proto);
    Object.defineProperty(proto, "toString", {
      configurable: true,
      enumerable: false,
      get() {
        const value = () => this.message;
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
        return value;
      },
      set(value) {
        Object.defineProperty(this, "toString", { value, configurable: true, writable: true });
      }
    });
  }
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, undefined, {
  Parent: Error
});
function node(obj, key, make) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    if (key === "__proto__") {
      Object.defineProperty(obj, key, { value: make(), writable: true, enumerable: true, configurable: true });
    } else {
      obj[key] = make();
    }
  }
  return obj[key];
}
function flattenError(error, mapper = (issue) => issue.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error.issues) {
    if (sub.path.length > 0) {
      node(fieldErrors, sub.path[0], () => []).push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error, mapper = (issue) => issue.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error, path = []) => {
    for (const issue of error.issues) {
      if (issue.code === "invalid_union" && issue.errors.length) {
        issue.errors.map((issues) => processError({ issues }, [...path, ...issue.path]));
      } else if (issue.code === "invalid_key") {
        processError({ issues: issue.issues }, [...path, ...issue.path]);
      } else if (issue.code === "invalid_element") {
        processError({ issues: issue.issues }, [...path, ...issue.path]);
      } else {
        const fullpath = [...path, ...issue.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (el === "_errors") {
              if (terminal)
                curr._errors.push(mapper(issue));
              i++;
              continue;
            }
            if (!Object.prototype.hasOwnProperty.call(curr, el)) {
              Object.defineProperty(curr, el, {
                value: { _errors: [] },
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
            const node = curr[el];
            if (terminal) {
              node._errors.push(mapper(issue));
            }
            curr = node;
            i++;
          }
        }
      }
    }
  };
  processError(error);
  return fieldErrors;
}

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/parse.js
function finalizeParams(callee, params) {
  return { callee: params?.callee ?? callee, Err: params?.Err };
}
var _parse = (_Err) => {
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
    const result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise) {
      throw new $ZodAsyncError;
    }
    if (result.issues.length) {
      const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, _params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _parseAsync = (_Err) => {
  const fn = async (schema, value, _ctx, params) => {
    const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
    let result = schema._zod.run({ value, issues: [] }, ctx);
    if (result instanceof Promise)
      result = await result;
    if (result.issues.length) {
      const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
      captureStackTrace(e, params?.callee ?? fn);
      throw e;
    }
    return result.value;
  };
  return fn;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
function failure(Err, issues, ctx) {
  let error;
  return {
    success: false,
    get error() {
      if (!error) {
        error = new Err(issues.map((iss) => finalizeIssue(iss, ctx, config())));
        issues = undefined;
        ctx = undefined;
      }
      return error;
    },
    set error(e) {
      error = e;
      issues = undefined;
      ctx = undefined;
    }
  };
}
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? failure(_Err, result.issues, ctx) : { success: true, data: result.value };
};
var COMPILE_INVALID = /* @__PURE__ */ Symbol.for("zod.compile.invalid");
var COMPILE_FALLBACK = /* @__PURE__ */ Symbol.for("zod.compile.fallback");
var validate = (schema, value, _ctx) => {
  const validator = schema._zod.bag.validator;
  if (validator !== undefined) {
    if (validator(value) !== COMPILE_INVALID)
      return true;
    if (validator.definite === true && _ctx === undefined)
      return false;
  }
  return validateFallback(schema, value, _ctx);
};
function validateFallback(schema, value, _ctx) {
  const ctx = _ctx ? { ..._ctx, async: false, abortEarly: true } : { async: false, abortEarly: true };
  const fallbackRun = schema._zod.bag.fallbackRun;
  let result;
  if (fallbackRun) {
    ctx[COMPILE_FALLBACK] = true;
    result = fallbackRun({ value, issues: [] }, ctx);
  } else {
    result = schema._zod.run({ value, issues: [] }, ctx);
  }
  if (result instanceof Promise) {
    throw new $ZodAsyncError;
  }
  return result.issues.length === 0;
}
var validateAsync = async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true, abortEarly: true } : { async: true, abortEarly: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length === 0;
};
var _encode = (_Err) => {
  const parse = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return parse(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decode = (_Err) => {
  const parse = _parse(_Err);
  const fn = (schema, value, _ctx, _params) => {
    return parse(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _encodeAsync = (_Err) => {
  const parseAsync = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
    return await parseAsync(schema, value, ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _decodeAsync = (_Err) => {
  const parseAsync = _parseAsync(_Err);
  const fn = async (schema, value, _ctx, _params) => {
    return await parseAsync(schema, value, _ctx, finalizeParams(fn, _params));
  };
  return fn;
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-7][0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{25}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
function nanoidOfLength(length) {
  return new RegExp(`^[a-zA-Z0-9_-]{${length}}$`);
}
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var extendedDuration = /^[-+]?P(?!$)(?:(?:[-+]?\d+Y)|(?:[-+]?\d+[.,]\d+Y$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:(?:[-+]?\d+W)|(?:[-+]?\d+[.,]\d+W$))?(?:(?:[-+]?\d+D)|(?:[-+]?\d+[.,]\d+D$))?(?:T(?=[\d+-])(?:(?:[-+]?\d+H)|(?:[-+]?\d+[.,]\d+H$))?(?:(?:[-+]?\d+M)|(?:[-+]?\d+[.,]\d+M$))?(?:[-+]?\d+(?:[.,]\d+)?S)?)??$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version) => {
  if (!version)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var uuid4 = /* @__PURE__ */ uuid(4);
var uuid6 = /* @__PURE__ */ uuid(6);
var uuid7 = /* @__PURE__ */ uuid(7);
var email = /^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var html5Email = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
var rfc5322Email = /^(([^<>()\[\]\\.,;:\s@"]+(\.[^<>()\[\]\\.,;:\s@"]+)*)|(".+"))@((\[[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}\.[0-9]{1,3}])|(([a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,}))$/;
var unicodeEmail = /^[^\s@"]{1,64}@[^\s@]{1,255}$/u;
var idnEmail = unicodeEmail;
var browserEmail = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
var _emoji = `^(?=[\\s\\S]*[\\p{Extended_Pictographic}\\p{Regional_Indicator}\\u20E3])[\\p{Extended_Pictographic}\\p{Emoji_Component}]+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var mac = (delimiter) => {
  const escapedDelim = escapeRegex(delimiter ?? ":");
  return new RegExp(`^(?:[0-9A-F]{2}${escapedDelim}){5}[0-9A-F]{2}$|^(?:[0-9a-f]{2}${escapedDelim}){5}[0-9a-f]{2}$`);
};
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^(?:[A-Za-z0-9_-]{4})*(?:[A-Za-z0-9_-]{2,3})?$/;
var hostname = /^(?=.{1,253}\.?$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[-0-9a-zA-Z]{0,61}[0-9a-zA-Z])?)*\.?$/;
var domain = /^(?=.{1,253}$)([a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var creditCard = /^\d(?:[ -]?\d){11,18}$/;
var currencyCode = /^(?:AED|AFN|ALL|AMD|AOA|ARS|AUD|AWG|AZN|BAM|BBD|BDT|BHD|BIF|BMD|BND|BOB|BOV|BRL|BSD|BTN|BWP|BYN|BZD|CAD|CDF|CHE|CHF|CHW|CLF|CLP|CNY|COP|COU|CRC|CUP|CVE|CZK|DJF|DKK|DOP|DZD|EGP|ERN|ETB|EUR|FJD|FKP|GBP|GEL|GHS|GIP|GMD|GNF|GTQ|GYD|HKD|HNL|HTG|HUF|IDR|ILS|INR|IQD|IRR|ISK|JMD|JOD|JPY|KES|KGS|KHR|KMF|KPW|KRW|KWD|KYD|KZT|LAK|LBP|LKR|LRD|LSL|LYD|MAD|MDL|MGA|MKD|MMK|MNT|MOP|MRU|MUR|MVR|MWK|MXN|MXV|MYR|MZN|NAD|NGN|NIO|NOK|NPR|NZD|OMR|PAB|PEN|PGK|PHP|PKR|PLN|PYG|QAR|RON|RSD|RUB|RWF|SAR|SBD|SCR|SDG|SEK|SGD|SHP|SLE|SOS|SRD|SSP|STN|SVC|SYP|SZL|THB|TJS|TMT|TND|TOP|TRY|TTD|TWD|TZS|UAH|UGX|USD|USN|UYI|UYU|UYW|UZS|VED|VES|VND|VUV|WST|XAD|XAF|XAG|XAU|XBA|XBB|XBC|XBD|XCD|XCG|XDR|XOF|XPD|XPF|XPT|XSU|XTS|XUA|XXX|YER|ZAR|ZMW|ZWG)$/;
var iban = /^[A-Z]{2}(?!00|01|99)\d{2}[A-Z0-9]{11,30}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
function anchor(source) {
  return new RegExp(`^${source}$`);
}
var date = /* @__PURE__ */ anchor(dateSource);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : args.seconds ? `${hhmm}:[0-5]\\d(?:\\.\\d+)?` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const opts = ["Z"];
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const qualified = `${timeSource({ precision: args.precision, seconds: true })}(?:${opts.join("|")})`;
  const timeRegex = args.local ? `${qualified}|${timeSource({ precision: args.precision })}` : qualified;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var anyString = /^[\s\S]{0,}$/;
var string = (params) => {
  const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
  return new RegExp(`^${regex}$`);
};
var bigint = /^-?\d+n?$/;
var integer = /^-?\d+$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var _null = /^null$/i;
var _undefined = /^undefined$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;
var hex = /^[0-9a-fA-F]*$/;
function fixedBase64(bodyLength, padding) {
  return new RegExp(`^[A-Za-z0-9+/]{${bodyLength}}${padding}$`);
}
function fixedBase64url(length) {
  return new RegExp(`^[A-Za-z0-9_-]{${length}}$`);
}
var md5_hex = /^[0-9a-fA-F]{32}$/;
var md5_base64 = /* @__PURE__ */ fixedBase64(22, "==");
var md5_base64url = /* @__PURE__ */ fixedBase64url(22);
var sha1_hex = /^[0-9a-fA-F]{40}$/;
var sha1_base64 = /* @__PURE__ */ fixedBase64(27, "=");
var sha1_base64url = /* @__PURE__ */ fixedBase64url(27);
var sha256_hex = /^[0-9a-fA-F]{64}$/;
var sha256_base64 = /* @__PURE__ */ fixedBase64(43, "=");
var sha256_base64url = /* @__PURE__ */ fixedBase64url(43);
var sha384_hex = /^[0-9a-fA-F]{96}$/;
var sha384_base64 = /* @__PURE__ */ fixedBase64(64, "");
var sha384_base64url = /* @__PURE__ */ fixedBase64url(64);
var sha512_hex = /^[0-9a-fA-F]{128}$/;
var sha512_base64 = /* @__PURE__ */ fixedBase64(86, "==");
var sha512_base64url = /* @__PURE__ */ fixedBase64url(86);

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a = inst._zod).onattach ?? (_a.onattach = []);
});
var _whenHasLength = (payload) => {
  const val = payload.value;
  return !nullish(val) && val.length !== undefined;
};
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin: numericOriginMap[typeof payload.value] ?? origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? def.value !== BigInt(0) && payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units > def.maximum ? codePointLength(input) : units;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.minimum && units < def.minimum * 2 ? codePointLength(input) : units;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a;
  $ZodCheck.init(inst, def);
  (_a = inst._zod.def).when ?? (_a.when = _whenHasLength);
  inst._zod.check = (payload) => {
    const input = payload.value;
    const units = input.length;
    const length = typeof input === "string" && units >= def.length && units <= def.length * 2 ? codePointLength(input) : units;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a, _b;
  $ZodCheck.init(inst, def);
  if (def.pattern)
    (_a = inst._zod).check ?? (_a.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {});
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position},}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/doc.js
class Doc {
  constructor(args = [], closed = {}) {
    this.content = [];
    this.indent = 0;
    this.args = args;
    this.closed = closed;
  }
  indented(fn) {
    this.indent += 1;
    try {
      fn(this);
    } finally {
      this.indent -= 1;
    }
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split(`
`).filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const content = this?.content ?? [``];
    const factory = new F(...Object.keys(this.closed), `return function (${this.args.join(", ")}) {
${content.join(`
`)}
};`);
    return factory(...Object.values(this.closed));
  }
}

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 6,
  patch: 7
};

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const defChecks = inst._zod.def.checks;
  const checks = inst._zod.traits.has("$ZodCheck") ? [inst, ...defChecks ?? []] : defChecks?.length ? [...defChecks] : [];
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks, ctx) => {
      if (payload.memo)
        return payload;
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError;
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            attachSchema(payload.issues, currLen, inst);
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          attachSchema(payload.issues, currLen, inst);
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return checkResult.then((checkResult) => inst._zod.parse(checkResult, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary) => {
            return handleCanaryResult(canary, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError;
        return result.then((result) => runChecks(result, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
}, {
  get "~standard"() {
    return hide(this, "~standard", standardProps(this));
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  }
});
var toStandardResult = (r, ctx) => r.issues.length ? { issues: r.issues.map((iss) => finalizeIssue(iss, ctx, config())) } : { value: r.value };
async function validateAsync2(inst, value) {
  const ctx = { async: true };
  return toStandardResult(await inst._zod.run({ value, issues: [] }, ctx), ctx);
}
function standardProps(inst) {
  return {
    validate: (value) => {
      const ctx = { async: false };
      try {
        const r = inst._zod.run({ value, issues: [] }, ctx);
        if (!(r instanceof Promise))
          return toStandardResult(r, ctx);
      } catch (_) {}
      return validateAsync2(inst, value);
    },
    vendor: "zod",
    version: 1
  };
}
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = def.pattern ?? anyString;
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_) {}
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === undefined)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var URL_BAD_FORMAT = 1;
var URL_UNPARSEABLE = 2;
function canParseURL(input) {
  try {
    if (typeof URL !== "undefined" && typeof URL.canParse === "function")
      return URL.canParse(input);
    new URL(input);
    return true;
  } catch {
    return false;
  }
}
function validateURL(trimmed, def) {
  if (!("normalize" in def) && !("hostname" in def) && !("protocol" in def)) {
    return canParseURL(trimmed) || URL_UNPARSEABLE;
  }
  return parseURLObject(trimmed, def);
}
function parseURLObject(trimmed, def) {
  if (!def.normalize && def.protocol?.source === httpProtocol.source && !/^https?:\/\//i.test(trimmed)) {
    return URL_BAD_FORMAT;
  }
  try {
    if (typeof URL !== "undefined") {
      const URLStatic = URL;
      if (typeof URLStatic.parse === "function")
        return URLStatic.parse(trimmed) ?? URL_UNPARSEABLE;
    }
    return new URL(trimmed);
  } catch {
    return URL_UNPARSEABLE;
  }
}
var asciiTabOrNewline = /[\t\n\r]/g;
function stripTabAndNewline(value) {
  return value.replace(asciiTabOrNewline, "");
}
function urlHostnameOk(url, hostname) {
  hostname.lastIndex = 0;
  return hostname.test(url.hostname);
}
function urlProtocolOk(url, protocol) {
  protocol.lastIndex = 0;
  return protocol.test(url.protocol.endsWith(":") ? url.protocol.slice(0, -1) : url.protocol);
}
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      const url = validateURL(trimmed, def);
      if (url === URL_BAD_FORMAT) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid URL format",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url === URL_UNPARSEABLE) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          input: payload.value,
          inst,
          continue: !def.abort
        });
        return;
      }
      if (url === true) {
        payload.value = stripTabAndNewline(trimmed);
        return;
      }
      if (def.hostname && !urlHostnameOk(url, def.hostname)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid hostname",
          pattern: def.hostname.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      if (def.protocol && !urlProtocolOk(url, def.protocol)) {
        payload.issues.push({
          code: "invalid_format",
          format: "url",
          note: "Invalid protocol",
          pattern: def.protocol.source,
          input: payload.value,
          inst,
          continue: !def.abort
        });
      }
      payload.value = def.normalize ? url.href : stripTabAndNewline(trimmed);
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  if (def.length !== undefined && (!Number.isInteger(def.length) || def.length < 1))
    throw new Error(`Invalid nanoid length: ${def.length}`);
  def.pattern ?? (def.pattern = def.length === undefined ? nanoid : nanoidOfLength(def.length));
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
});
var ipv6Alphabet = /^[0-9a-fA-F:.]+$/;
function isValidIPv6(value) {
  if (!ipv6Alphabet.test(value))
    return false;
  return canParseURL(`http://[${value}]`);
}
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidIPv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
function isValidCIDRv6(value) {
  const parts = value.split("/");
  if (parts.length !== 2)
    return false;
  const [address, prefix] = parts;
  if (!prefix)
    return false;
  const prefixNum = Number(prefix);
  if (`${prefixNum}` !== prefix)
    return false;
  if (prefixNum < 0 || prefixNum > 128)
    return false;
  return isValidIPv6(address);
}
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (!isValidCIDRv6(payload.value)) {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var base64Charset = /^[0-9a-zA-Z+/]*={0,2}$/;
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64Charset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var base64urlCharset = /^[A-Za-z0-9_-]*$/;
function isValidBase64URL(data) {
  if (!base64urlCharset.test(data))
    return false;
  const base64 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64urlCharset);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? String(input) : undefined : undefined;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {}
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function capSize(inst, size) {
  const caps = sizeCaps(inst._zod.def.checks);
  if (!caps.length)
    return;
  const cap = Math.min(...caps.map((c) => c[0]));
  const parse = inst._zod.parse;
  inst._zod.parse = (payload, ctx) => {
    const n = size(payload.value);
    if (n > cap && !ctx?.skipChecks && ctx?.direction !== "backward") {
      for (const [max, ch] of sizeCaps(inst._zod.def.checks)) {
        if (n > max && ch._zod.def.when(payload)) {
          const start = payload.issues.length;
          ch._zod.check(payload);
          payload.issues[start].continue = false;
          attachSchema(payload.issues, start, inst);
          return payload;
        }
      }
    }
    return parse(payload, ctx);
  };
}
var arraySize = (input) => Array.isArray(input) ? input.length : -1;
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo ? memo.alloc(inst, payload, Array(input.length), ctx) : Array(input.length);
    const proms = [];
    const abortEarly = ctx?.abortEarly;
    for (let i = 0;i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result) => handleArrayResult(result, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
        if (abortEarly && result.issues.length !== 0 && aborted(result))
          break;
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
  capSize(inst, arraySize);
});
function handlePropertyResult(result, final, key, input, optin, optout) {
  const isPresent = key in input;
  const isOptionalOut = optout === "optional";
  if (!isPresent && isOptionalOut && optin === "optional") {
    return;
  }
  if (result.issues.length) {
    if (optin !== undefined && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && optin === undefined) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: undefined,
        path: [key]
      });
    }
    return;
  }
  if (result.value === undefined) {
    if (isPresent || optin === "defaulted" && !isOptionalOut) {
      final.value[key] = undefined;
    }
  } else {
    final.value[key] = result.value;
  }
}
var NO_SYMBOL_KEYS = [];
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  const ownSymbols = Object.getOwnPropertySymbols(def.shape);
  const symbolKeys = ownSymbols.length ? ownSymbols : NO_SYMBOL_KEYS;
  const allKeys = symbolKeys.length ? [...keys, ...symbolKeys] : keys;
  for (const k of allKeys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${String(k)}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    allKeys,
    symbolKeys,
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst, abortEarly) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const optin = _catchall.optin;
  const optout = _catchall.optout;
  let seen = 0;
  for (const key in input) {
    if (abortEarly && payload.issues.length !== seen) {
      if (aborted(payload, seen))
        break;
      seen = payload.issues.length;
    }
    if (keySet.has(key))
      continue;
    if (key === "__proto__") {
      if (t === "never")
        unrecognized.push(key);
      continue;
    }
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, optin, optout)));
    } else {
      handlePropertyResult(r, payload, key, input, optin, optout);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst,
      continue: true
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  const sh = desc?.get ? desc.get.raw : def.shape ?? {};
  if (sh) {
    const get = () => {
      const newSh = { ...sh };
      Object.defineProperty(def, "shape", { value: newSh });
      get.raw = newSh;
      return newSh;
    };
    get.raw = sh;
    Object.defineProperty(def, "shape", { get });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazyInternal(inst, "propValues", (zod) => {
    const shape = zod.def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        if (!Object.prototype.hasOwnProperty.call(propValues, key)) {
          assignProp(propValues, key, new Set);
        }
        for (const v of field.values)
          propValues[key].add(v);
        if (field.optin !== undefined)
          propValues[key].add(undefined);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
    const proms = [];
    const shape = value.shape;
    const abortEarly = ctx?.abortEarly;
    let seen = payload.issues.length;
    for (const key of value.allKeys) {
      if (abortEarly && payload.issues.length !== seen) {
        if (aborted(payload, seen))
          break;
        seen = payload.issues.length;
      }
      if (key === "__proto__")
        continue;
      const el = shape[key];
      const optin = el._zod.optin;
      const optout = el._zod.optout;
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r) => handlePropertyResult(r, payload, key, input, optin, optout)));
      } else {
        handlePropertyResult(r, payload, key, input, optin, optout);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst, abortEarly === true);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const memo = globalConfig.memoizer;
  const generateFastpass = (shape) => {
    const normalized = _normalized.value;
    const syms = normalized.symbolKeys;
    const doc = new Doc(["payload", "ctx"], { shape, inst, memo, syms });
    const parseStr = (k) => `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    const prefixStr = (id, k) => `
          let ${id}_ab = false;
          for (let i = 0; i < ${id}.issues.length; i++) {
            const iss = ${id}.issues[i];
            iss.path = iss.path ? [${k}, ...iss.path] : [${k}];
            payload.issues.push(iss);
            if (iss.continue !== true) ${id}_ab = true;
          }
          if (${id}_ab && ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }`;
    doc.write(`const input = payload.value;`);
    const ids = Object.create(null);
    let counter = 0;
    for (const key of normalized.allKeys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(memo ? `const newResult = memo.alloc(inst, payload, {}, ctx);` : `const newResult = {};`);
    for (const key of normalized.allKeys) {
      if (key === "__proto__")
        continue;
      const id = ids[key];
      const k = typeof key === "symbol" ? `syms[${syms.indexOf(key)}]` : esc(key);
      const isPresent = `${k} in input`;
      const schema = shape[key];
      const optin = schema?._zod?.optin;
      const isOptionalIn = optin !== undefined;
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(k)};`);
      if (isOptionalIn && isOptionalOut) {
        const assign = optin === "optional" ? `${id}_present` : `${id}.value !== undefined || ${id}_present`;
        doc.write(`
        const ${id}_present = ${isPresent};
        if (!${id}.issues.length || ${id}_present) {
          if (${id}.issues.length) {${prefixStr(id, k)}
          }

          if (${assign}) {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${isPresent};
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
          if (ctx && ctx.abortEarly) {
            payload.value = newResult;
            return payload;
          }
        }

        if (${id}_present) {
          newResult[${k}] = ${id}.value;
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {${prefixStr(id, k)}
        }
      `);
        if (optin === "defaulted") {
          doc.write(`newResult[${k}] = ${id}.value;`);
        } else {
          doc.write(`
        if (${id}.value !== undefined || ${isPresent}) {
          newResult[${k}] = ${id}.value;
        }
      `);
        }
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    return doc.compile();
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst, ctx?.abortEarly === true);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.options.some((o) => o._zod.optin === "defaulted") ? "defaulted" : zod.def.options.some((o) => o._zod.optin !== undefined) ? "optional" : undefined);
  defineLazyInternal(inst, "optout", (zod) => zod.def.options.some((o) => o._zod.optout === "optional") ? "optional" : undefined);
  defineLazyInternal(inst, "values", (zod) => {
    if (zod.def.options.every((o) => o._zod.values)) {
      return new Set(zod.def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    if (zod.def.options.every((o) => o._zod.pattern)) {
      const patterns = zod.def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results) => {
      return handleUnionResults(results, payload, inst, ctx);
    });
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left, right]) => {
        return handleIntersectionResults(payload, left, right);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    if (Object.prototype.hasOwnProperty.call(newObj, "__proto__"))
      delete newObj.__proto__;
    for (const key of sharedKeys) {
      if (key === "__proto__")
        continue;
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0;index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = new Map;
  let unrecIssue;
  const keyIssues = new Map;
  const collect = (iss, side) => {
    let keys;
    if (iss.code === "unrecognized_keys" && !iss.path?.length) {
      unrecIssue ?? (unrecIssue = iss);
      keys = iss.keys;
    } else if (iss.code === "invalid_key" && iss.origin === "record" && iss.path?.length === 1) {
      const k = String(iss.path[0]);
      if (!keyIssues.has(k))
        keyIssues.set(k, iss);
      keys = [k];
    } else {
      return false;
    }
    for (const k of keys) {
      if (!unrecKeys.has(k))
        unrecKeys.set(k, {});
      unrecKeys.get(k)[side] = true;
    }
    return true;
  };
  for (const iss of left.issues) {
    if (!collect(iss, "l"))
      result.issues.push(iss);
  }
  for (const iss of right.issues) {
    if (!collect(iss, "r"))
      result.issues.push(iss);
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length) {
    const aggregated = unrecIssue ? bothKeys.filter((k) => unrecIssue.keys.includes(k)) : [];
    if (aggregated.length)
      result.issues.push({ ...unrecIssue, keys: aggregated });
    for (const k of bothKeys) {
      if (!aggregated.includes(k) && keyIssues.has(k))
        result.issues.push(keyIssues.get(k));
    }
  }
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    if (aborted(result))
      return result;
    throw new Error(`Unmergable intersection. Error path: ` + `${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  const memo = globalConfig.memoizer;
  memo?.attach(inst);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values && !def.partial) {
      payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
      const recordKeys = new Set;
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          if (key === "__proto__")
            continue;
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          if (outKey === "__proto__")
            continue;
          const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result) => {
              if (result.issues.length) {
                payload.issues.push(...prefixIssues(key, result.issues));
              }
              payload.value[outKey] = result.value;
            }));
          } else {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[outKey] = result.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          if (def.mode === "loose") {
            if (key === "__proto__")
              continue;
            payload.value[key] = input[key];
          } else {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          }
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    } else {
      payload.value = memo ? memo.alloc(inst, payload, {}, ctx) : {};
      let unrecognized;
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key))
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else if (values) {
            unrecognized = unrecognized ?? [];
            unrecognized.push(key);
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const outKey = keyResult.value;
        if (outKey === "__proto__")
          continue;
        const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result) => {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[outKey] = result.value;
          }));
        } else {
          if (result.issues.length) {
            payload.issues.push(...prefixIssues(key, result.issues));
          }
          payload.value[outKey] = result.value;
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized,
          continue: true
        });
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  defineLazyInternal(inst, "pattern", (zod) => {
    const patternValues = getEnumValues(zod.def.entries).filter((k) => propertyKeyTypes.has(typeof k));
    return new RegExp(patternValues.length ? `^(${patternValues.map((o) => escapeRegex(o.toString())).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  const values = new Set(def.values);
  inst._zod.values = values;
  defineLazyInternal(inst, "pattern", (zod) => {
    const vals = zod.def.values;
    return new RegExp(vals.length ? `^(${vals.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$` : "^[^\\s\\S]$");
  });
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  globalConfig.memoizer?.guard(inst);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output) => {
        payload.value = output;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError;
    }
    payload.value = _out;
    return payload;
  };
});
function handleOptionalResult(payload, result) {
  payload.value = result.issues.length ? undefined : result.value;
  return payload;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  inst._zod.optout = "optional";
  defineLazyInternal(inst, "values", (zod) => {
    const values = zod.def.innerType._zod.values;
    return values ? new Set([...values, undefined]) : undefined;
  });
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === undefined) {
      if (def.innerType._zod.optin !== "defaulted")
        return payload;
      const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
      if (result instanceof Promise)
        return result.then((result) => handleOptionalResult(payload, result));
      return handleOptionalResult(payload, result);
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "pattern", (zod) => zod.def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "pattern", (zod) => {
    const pattern = zod.def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : undefined;
  });
  defineLazyInternal(inst, "values", (zod) => {
    return zod.def.innerType._zod.values ? new Set([...zod.def.innerType._zod.values, null]) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleDefaultResult(result, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === undefined) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "defaulted";
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === undefined) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => {
    const v = zod.def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== undefined)) : undefined;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleNonOptionalResult(result, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === undefined) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
function handleCatchResult(payload, result, def, ctx) {
  if (!result.issues.length) {
    payload.value = result.value;
    if (result.memo)
      payload.memo = true;
    return payload;
  }
  payload.value = def.catchValue({
    ...result,
    value: payload.value,
    error: {
      issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
    },
    input: payload.value
  });
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType._zod.optin === "defaulted" ? "defaulted" : "optional");
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType._zod.optout);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run({ value: payload.value, issues: [] }, ctx);
    if (result instanceof Promise) {
      return result.then((result) => handleCatchResult(payload, result, def, ctx));
    }
    return handleCatchResult(payload, result, def, ctx);
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "values", (zod) => zod.def.in._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.in._zod.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.out._zod.optout);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right) => handlePipeResult(right, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left) => handlePipeResult(left, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.some((iss) => iss.code !== "unrecognized_keys")) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues }, ctx);
}
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazyInternal(inst, "propValues", (zod) => zod.def.innerType._zod.propValues);
  defineLazyInternal(inst, "values", (zod) => zod.def.innerType._zod.values);
  defineLazyInternal(inst, "optin", (zod) => zod.def.innerType?._zod?.optin);
  defineLazyInternal(inst, "optout", (zod) => zod.def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  if (!payload.memo)
    payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r) => handleRefineResult(r, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      path: [...inst._zod.def.path ?? []],
      continue: !inst._zod.def.abort
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/memoizer.js
class $ZodCyclicError extends Error {
  constructor() {
    super(`Cannot parse a reference cycle that closes through a transform`);
    this.name = "ZodCyclicError";
  }
}
var STATE = "~memo";
var NO_ISSUES = [];
function isRef(value) {
  return value !== null && typeof value === "object";
}
function cloneIssues(issues) {
  return issues.map((iss) => iss.path ? { ...iss, path: iss.path.slice() } : { ...iss });
}
var recursive = /* @__PURE__ */ new WeakMap;
var NONE = 0;
var ASSUMED = 1;
var PROVEN = 2;
function isRecursive(inst, stack, resolve) {
  const cached = recursive.get(inst);
  if (cached !== undefined)
    return cached ? PROVEN : NONE;
  if (stack.has(inst))
    return PROVEN;
  stack.add(inst);
  let result = NONE;
  const check = (child) => {
    if (result !== PROVEN && child?._zod) {
      const answer = isRecursive(child, stack, resolve);
      if (answer > result)
        result = answer;
    }
  };
  const shape = (sh, spread) => {
    let answer = NONE;
    for (const key of Reflect.ownKeys(sh)) {
      const desc = Object.getOwnPropertyDescriptor(sh, key);
      if (spread && !desc.enumerable)
        continue;
      const child = desc.get ? ASSUMED : desc.value?._zod ? isRecursive(desc.value, stack, resolve) : NONE;
      if (child > answer)
        answer = child;
    }
    return answer;
  };
  const merge = (answer) => {
    if (answer > result)
      result = answer;
  };
  const def = inst._zod.def;
  const kind = def.type;
  switch (kind) {
    case "object": {
      const raw = rawShape(def);
      merge(raw ? shape(raw, true) : ASSUMED);
      check(def.catchall);
      break;
    }
    case "array":
      check(def.element);
      break;
    case "tuple":
      for (const el of def.items)
        check(el);
      check(def.rest);
      break;
    case "record":
    case "map":
      check(def.keyType);
      check(def.valueType);
      break;
    case "set":
      check(def.valueType);
      break;
    case "union":
      for (const el of def.options)
        check(el);
      break;
    case "intersection":
      check(def.left);
      check(def.right);
      break;
    case "optional":
    case "nullable":
    case "default":
    case "prefault":
    case "catch":
    case "readonly":
    case "nonoptional":
    case "promise":
    case "success":
      check(def.innerType);
      break;
    case "pipe":
      check(def.in);
      check(def.out);
      break;
    case "function":
      check(def.input);
      check(def.output);
      break;
    case "lazy": {
      const inner = def._cachedInner ?? (resolve ? inst._zod.innerType : undefined);
      merge(inner ? isRecursive(inner, stack, false) : ASSUMED);
      break;
    }
    case "template_literal":
    case "string":
    case "number":
    case "int":
    case "boolean":
    case "bigint":
    case "symbol":
    case "undefined":
    case "null":
    case "void":
    case "never":
    case "any":
    case "unknown":
    case "date":
    case "nan":
    case "enum":
    case "literal":
    case "file":
    case "transform":
    case "custom":
      break;
    default: {
      for (const key in def) {
        const desc = Object.getOwnPropertyDescriptor(def, key);
        if (!desc || desc.get)
          continue;
        const value = desc.value;
        if (!value || typeof value !== "object")
          continue;
        if (value._zod)
          check(value);
        else if (Array.isArray(value))
          for (const el of value)
            check(el);
      }
    }
  }
  stack.delete(inst);
  return settle(inst, result);
}
function settle(inst, answer) {
  if (answer !== ASSUMED)
    recursive.set(inst, answer === PROVEN);
  return answer;
}
function bucketFor(state, inst) {
  let bucket = state.buckets.get(inst);
  if (!bucket) {
    bucket = new WeakMap;
    state.buckets.set(inst, bucket);
  }
  return bucket;
}
var handoff;
var open = [];
var memo = {
  alloc(_inst, payload, empty) {
    const bucket = handoff;
    if (!bucket)
      return empty;
    handoff = undefined;
    const entry = { value: empty, issues: null };
    bucket.set(payload.value, entry);
    open.push(entry);
    return empty;
  },
  guard(inst) {
    var _a;
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (ctx.direction !== "backward" && isBackEdge(ctx, payload.value))
          throw new $ZodCyclicError;
        return base(payload, ctx);
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  },
  attach(inst) {
    var _a;
    let isRecursiveInst;
    let rechecked = false;
    let lastCtx;
    let lastBucket;
    (_a = inst._zod).deferred ?? (_a.deferred = []);
    inst._zod.deferred.push(() => {
      const base = inst._zod.parse;
      const wrapped = (payload, ctx) => {
        if (isRecursiveInst === undefined) {
          const walked = isRecursive(inst, new Set, false);
          if (walked === NONE) {
            inst._zod.parse = base;
            if (inst._zod.run === wrapped)
              inst._zod.run = base;
            return base(payload, ctx);
          }
          if (walked === PROVEN || rechecked)
            isRecursiveInst = true;
          else
            rechecked = true;
        }
        const input = payload.value;
        if (!isRef(input))
          return base(payload, ctx);
        let state = ctx[STATE];
        if (!state) {
          state = { buckets: new WeakMap, backEdges: undefined };
          ctx[STATE] = state;
        }
        let bucket;
        if (lastCtx === ctx) {
          bucket = lastBucket;
        } else {
          bucket = bucketFor(state, inst);
          lastCtx = ctx;
          lastBucket = bucket;
        }
        const hit = bucket.get(input);
        if (hit) {
          payload.value = hit.value;
          if (hit.issues) {
            if (hit.issues.length)
              payload.issues.push(...cloneIssues(hit.issues));
          } else {
            payload.memo = true;
            state.backEdges ?? (state.backEdges = new WeakSet);
            state.backEdges.add(hit.value);
          }
          return payload;
        }
        handoff = bucket;
        const depth = open.length;
        const result = base(payload, ctx);
        handoff = undefined;
        const entry = open.length > depth ? open.pop() : undefined;
        if (result instanceof Promise) {
          return result.then((r) => {
            if (entry)
              entry.issues = r.issues.length ? cloneIssues(r.issues) : NO_ISSUES;
            return r;
          });
        }
        if (entry)
          entry.issues = result.issues.length ? cloneIssues(result.issues) : NO_ISSUES;
        return result;
      };
      inst._zod.parse = wrapped;
      if (inst._zod.run === base)
        inst._zod.run = wrapped;
    });
  }
};
function memoizer() {
  return memo;
}
function isBackEdge(ctx, value) {
  const backEdges = ctx[STATE]?.backEdges;
  return backEdges !== undefined && isRef(value) && backEdges.has(value);
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    currency_code: "currency code",
    credit_card: "credit card number",
    iban: "IBAN",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    nan: "NaN"
  };
  function getTypeName(type, input) {
    if (type === "number" && typeof input === "number" && !Number.isFinite(input)) {
      return String(input);
    }
    return TypeDictionary[type] ?? type;
  }
  return (issue) => {
    switch (issue.code) {
      case "invalid_type": {
        const expected = getTypeName(issue.expected);
        const receivedType = parsedType(issue.input);
        const received = getTypeName(receivedType, issue.input);
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue.values, "|")}`;
      case "too_big": {
        const adj = issue.exact ? "exactly " : issue.inclusive ? "<=" : "<";
        const sizing = getSizing(issue.origin);
        if (sizing)
          return `Too big: expected ${issue.origin ?? "value"} to have ${adj}${issue.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue.origin ?? "value"} to be ${adj}${issue.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue.exact ? "exactly " : issue.inclusive ? ">=" : ">";
        const sizing = getSizing(issue.origin);
        if (sizing) {
          return `Too small: expected ${issue.origin} to have ${adj}${issue.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue.origin} to be ${adj}${issue.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue.keys.length > 1 ? "s" : ""}: ${joinValues(issue.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue.origin}`;
      case "invalid_union":
        if (issue.options && Array.isArray(issue.options) && issue.options.length > 0) {
          const opts = issue.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        if (issue.inclusive === false) {
          return "Invalid input: more than one option matched";
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/registries.js
var _a2;
class $ZodRegistry {
  constructor() {
    this._map = new WeakMap;
    this._idmap = new Map;
  }
  add(schema, ..._meta) {
    const meta = _meta[0];
    this._map.set(schema, meta);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.set(meta.id, schema);
    }
    return this;
  }
  clear() {
    this._map = new WeakMap;
    this._idmap = new Map;
    return this;
  }
  remove(schema) {
    const meta = this._map.get(schema);
    if (meta && typeof meta === "object" && "id" in meta) {
      this._idmap.delete(meta.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : undefined;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
}
function registry() {
  return new $ZodRegistry;
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/api.js
function snapshotChecks(def) {
  if (def.checks)
    def.checks = [...def.checks];
  return def;
}
function _string(Class, params) {
  return new Class(snapshotChecks({ type: "string", ...normalizeParams(params) }));
}
function _email(Class, params) {
  return new Class({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _guid(Class, params) {
  return new Class({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuid(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _uuidv4(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
function _uuidv6(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
function _uuidv7(Class, params) {
  return new Class({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
function _url(Class, params) {
  return new Class({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _emoji2(Class, params) {
  return new Class({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _nanoid(Class, params) {
  return new Class({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid(Class, params) {
  return new Class({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cuid2(Class, params) {
  return new Class({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ulid(Class, params) {
  return new Class({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _xid(Class, params) {
  return new Class({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ksuid(Class, params) {
  return new Class({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv4(Class, params) {
  return new Class({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _ipv6(Class, params) {
  return new Class({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv4(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _cidrv6(Class, params) {
  return new Class({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64(Class, params) {
  return new Class({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _base64url(Class, params) {
  return new Class({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _e164(Class, params) {
  return new Class({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _jwt(Class, params) {
  return new Class({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
function _isoDateTime(Class, params) {
  return new Class({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDate(Class, params) {
  return new Class({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _isoTime(Class, params) {
  return new Class({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
function _isoDuration(Class, params) {
  return new Class({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
function _number(Class, params) {
  return new Class(snapshotChecks({ type: "number", checks: [], ...normalizeParams(params) }));
}
function _int(Class, params) {
  return new Class({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
function _boolean(Class, params) {
  return new Class({
    type: "boolean",
    ...normalizeParams(params)
  });
}
function _unknown(Class) {
  return new Class({
    type: "unknown"
  });
}
function _never(Class, params) {
  return new Class({
    type: "never",
    ...normalizeParams(params)
  });
}
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
function _normalize(form) {
  return _overwrite((input) => input.normalize(form));
}
function _trim() {
  return _overwrite((input) => input.trim());
}
function _toLowerCase() {
  return _overwrite((input) => input.toLowerCase());
}
function _toUpperCase() {
  return _overwrite((input) => input.toUpperCase());
}
function _slugify() {
  return _overwrite((input) => slugify(input));
}
function _array(Class, element, params) {
  return new Class({
    type: "array",
    element,
    ...normalizeParams(params)
  });
}
function _refine(Class, fn, _params) {
  const schema = new Class({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
function _superRefine(fn, params) {
  const ch = _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/to-json-schema.js
function assignProps(target, ...sources) {
  for (const source of sources) {
    for (const key of Reflect.ownKeys(source)) {
      if (Object.prototype.propertyIsEnumerable.call(source, key)) {
        assignProp(target, key, source[key]);
      }
    }
  }
  return target;
}
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {}),
    io: params?.io ?? "output",
    counter: 0,
    seen: new Map,
    sharedDefsExtractedFor: undefined,
    sharedEmitDoneFor: undefined,
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    intersections: [],
    deferred: [],
    external: params?.external ?? undefined
  };
}
function handleUnrepresentable(schema, ctx, json, params, message) {
  const result = typeof ctx.unrepresentable === "function" ? ctx.unrepresentable({ zodSchema: schema, path: params.path, message }) : ctx.unrepresentable;
  if (result === "any")
    return false;
  if (result === undefined || result === "throw")
    throw new Error(message);
  Object.assign(json, result);
  return true;
}
function processSchema(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: undefined, path: _params.path };
  ctx.seen.set(schema, result);
  ctx.sharedDefsExtractedFor = undefined;
  ctx.sharedEmitDoneFor = undefined;
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      processSchema(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta = ctx.metadataRegistry.get(schema);
  if (meta)
    assignProps(result.schema, meta);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a = result.schema).default ?? (_a.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function encodeJSONPointerSegment(segment) {
  return segment.replace(/~/g, "~0").replace(/\//g, "~1");
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  if (ctx.external && ctx.sharedDefsExtractedFor === ctx.external)
    return;
  const idToSchema = new Map;
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id) => id);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${encodeJSONPointerSegment(id)}` };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    if (entry[1] === root && !entry[1].schema.id) {
      return { ref: uriPrefix };
    }
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + encodeJSONPointerSegment(defId) };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema = seen.schema;
    for (const key in schema) {
      delete schema[key];
    }
    schema.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error("Cycle detected: " + `#/${seen.cycle?.join("/")}/<root>` + '\n\nSet the `cycles` parameter to `"ref"` to resolve cyclical schemas with defs.');
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
      }
    }
  }
  if (ctx.external)
    ctx.sharedDefsExtractedFor = ctx.external;
}
function compactTypeUnion(schema) {
  const options = schema.anyOf;
  if (!Array.isArray(options) || options.length === 0 || schema.type !== undefined)
    return;
  const types = [];
  for (const option of options) {
    if (!option || typeof option !== "object")
      return;
    compactTypeUnion(option);
    const keys = Object.keys(option);
    if (keys.length !== 1 || keys[0] !== "type")
      return;
    const type = option.type;
    for (const member of Array.isArray(type) ? type : [type]) {
      if (typeof member !== "string")
        return;
      if (!types.includes(member))
        types.push(member);
    }
  }
  delete schema.anyOf;
  schema.type = types.length === 1 ? types[0] : types;
}
var FOLDABLE_KEYS = new Set(["type", "properties", "required", "additionalProperties"]);
var UNION_KEYS = ["oneOf", "anyOf"];
function undeclaredConstraint(member) {
  const extra = member.additionalProperties;
  if (extra === undefined || extra === false || typeof extra !== "object" || extra === null)
    return null;
  return Object.keys(extra).length ? extra : null;
}
function foldObjects(members) {
  const objects = [];
  for (const member of members) {
    if (typeof member !== "object" || member.type !== "object")
      return null;
    for (const key in member) {
      if (!FOLDABLE_KEYS.has(key))
        return null;
    }
    objects.push(member);
  }
  const properties = {};
  const required = new Set;
  for (const object of objects) {
    for (const key in object.properties) {
      if (Object.prototype.hasOwnProperty.call(properties, key))
        continue;
      const parts = [];
      for (const other of objects) {
        const part = other.properties?.[key] ?? undeclaredConstraint(other);
        if (part === null || part === undefined)
          continue;
        if (!parts.some((seen) => JSON.stringify(seen) === JSON.stringify(part)))
          parts.push(part);
      }
      const merged = parts.length === 1 ? parts[0] : foldObjects(parts) ?? { allOf: parts };
      assignProp(properties, key, merged);
    }
    for (const key of object.required ?? [])
      required.add(key);
  }
  const folded = { type: "object", properties };
  if (required.size)
    folded.required = [...required];
  if (objects.every((object) => object.additionalProperties === false)) {
    folded.additionalProperties = false;
  } else {
    const constraints = [];
    for (const object of objects) {
      const constraint = undeclaredConstraint(object);
      if (constraint && !constraints.some((seen) => JSON.stringify(seen) === JSON.stringify(constraint)))
        constraints.push(constraint);
    }
    if (constraints.length === 1)
      folded.additionalProperties = constraints[0];
    else if (constraints.length > 1)
      folded.additionalProperties = { allOf: constraints };
  }
  return folded;
}
function foldIntersection(json) {
  const allOf = json.allOf;
  if (!Array.isArray(allOf) || allOf.length < 2)
    return;
  for (const key of FOLDABLE_KEYS)
    if (key in json)
      return;
  const unions = allOf.filter((m) => UNION_KEYS.some((k) => Array.isArray(m[k])));
  let folded = null;
  if (!unions.length) {
    folded = foldObjects(allOf);
  } else {
    const union = unions[0];
    const keyword = UNION_KEYS.find((k) => Array.isArray(union[k]));
    if (Object.keys(union).length !== 1)
      return;
    const rest = allOf.filter((m) => m !== union);
    const branches = union[keyword].map((branch) => foldObjects([...rest, branch]));
    if (branches.some((b) => !b))
      return;
    folded = { [keyword]: branches };
  }
  if (!folded)
    return;
  delete json.allOf;
  assignProps(json, folded);
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema = seen.def ?? seen.schema;
    const _cached = { ...schema };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema.allOf = schema.allOf ?? [];
        schema.allOf.push(refSchema);
      } else {
        assignProps(schema, refSchema);
      }
      assignProps(schema, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema,
      path: seen.path ?? []
    });
  };
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of [...ctx.seen.entries()].reverse()) {
      flattenRef(entry[0]);
    }
    if (ctx.target !== "openapi-3.0") {
      for (const entry of ctx.seen.entries()) {
        compactTypeUnion(entry[1].def ?? entry[1].schema);
      }
    }
    for (const rewrite of ctx.deferred)
      rewrite();
    if (ctx.intersections.length) {
      const carriers = new Map;
      for (const seen of ctx.seen.values()) {
        for (const json of [seen.schema, seen.def]) {
          const allOf = json?.allOf;
          if (!Array.isArray(allOf))
            continue;
          const existing = carriers.get(allOf);
          if (existing)
            existing.push(json);
          else
            carriers.set(allOf, [json]);
        }
      }
      for (const allOf of ctx.intersections) {
        for (const json of carriers.get(allOf) ?? [])
          foldIntersection(json);
      }
    }
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {}
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  assignProps(result, root.defId ? root.schema : root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== undefined && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  if (!ctx.external || ctx.sharedEmitDoneFor !== ctx.external) {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.def && seen.defId) {
        if (seen.def.id === seen.defId)
          delete seen.def.id;
        assignProp(defs, seen.defId, seen.def);
      }
    }
  }
  if (ctx.external)
    ctx.sharedEmitDoneFor = ctx.external;
  if (ctx.external) {} else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: new Set };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault" || def.type === "catch") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  processSchema(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/core/json-schema-processors.js
var narrowMin = (agg, key, value) => {
  if (agg[key] === undefined || value > agg[key])
    agg[key] = value;
};
var narrowMax = (agg, key, value) => {
  if (agg[key] === undefined || value < agg[key])
    agg[key] = value;
};
var narrowBoth = (agg, value) => {
  narrowMin(agg, "minimum", value);
  narrowMax(agg, "maximum", value);
};
var addDivisor = (agg, value) => {
  agg.multipleOf ?? (agg.multipleOf = []);
  if (!agg.multipleOf.includes(value))
    agg.multipleOf.push(value);
};
var addPattern = (agg, pattern) => {
  agg.patterns ?? (agg.patterns = new Set);
  agg.patterns.add(pattern);
};
var intersectMime = (agg, mime) => {
  agg.mime = agg.mime ? agg.mime.filter((m) => mime.includes(m)) : [...mime];
};
var setFormat = (agg, format) => {
  agg.format = format;
  if (format.includes("int"))
    agg.isInt = true;
};
var minContributor = (agg, def) => narrowMin(agg, "minimum", def.minimum);
var maxContributor = (agg, def) => narrowMax(agg, "maximum", def.maximum);
var formatContributor = (ranges) => (agg, def) => {
  setFormat(agg, def.format);
  const [minimum, maximum] = ranges[def.format];
  narrowMin(agg, "minimum", minimum);
  narrowMax(agg, "maximum", maximum);
};
var contributors = {
  greater_than: (agg, def) => narrowMin(agg, def.inclusive ? "minimum" : "exclusiveMinimum", def.value),
  less_than: (agg, def) => narrowMax(agg, def.inclusive ? "maximum" : "exclusiveMaximum", def.value),
  multiple_of: (agg, def) => addDivisor(agg, def.value),
  number_format: formatContributor(NUMBER_FORMAT_RANGES),
  bigint_format: formatContributor(BIGINT_FORMAT_RANGES),
  min_length: minContributor,
  max_length: maxContributor,
  length_equals: (agg, def) => narrowBoth(agg, def.length),
  min_size: minContributor,
  max_size: maxContributor,
  size_equals: (agg, def) => narrowBoth(agg, def.size),
  string_format: (agg, def) => {
    setFormat(agg, def.format);
    if (def.pattern)
      addPattern(agg, def.pattern);
    if (def.format === "base64" || def.format === "base64url")
      agg.contentEncoding = def.format;
    if (def.local || def.precision === -1)
      agg.laxFormat = true;
  },
  mime_type: (agg, def) => intersectMime(agg, def.mime)
};
function aggregateChecks(schema) {
  const agg = {};
  const def = schema._zod.def;
  const list = schema._zod.traits.has("$ZodCheck") ? [schema, ...def.checks ?? []] : def.checks ?? [];
  for (const ch of list)
    contributors[ch._zod.def.check]?.(agg, ch._zod.def);
  const bag = schema._zod.bag;
  if (bag.minimum !== undefined)
    narrowMin(agg, "minimum", bag.minimum);
  if (bag.exclusiveMinimum !== undefined)
    narrowMin(agg, "exclusiveMinimum", bag.exclusiveMinimum);
  if (bag.maximum !== undefined)
    narrowMax(agg, "maximum", bag.maximum);
  if (bag.exclusiveMaximum !== undefined)
    narrowMax(agg, "exclusiveMaximum", bag.exclusiveMaximum);
  if (bag.multipleOf !== undefined)
    addDivisor(agg, bag.multipleOf);
  if (bag.format !== undefined) {
    agg.format ?? (agg.format = bag.format);
    if (bag.format.includes("int"))
      agg.isInt = true;
  }
  if (bag.mime)
    intersectMime(agg, bag.mime);
  for (const pattern of bag.patterns ?? [])
    addPattern(agg, pattern);
  return agg;
}
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
};
var exactPatterns = new Map([
  [base64Charset, base64],
  [base64urlCharset, base64url]
]);
var exactPattern = (p) => exactPatterns.get(p) ?? p;
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding, laxFormat } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time" || laxFormat) {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const patternList = [...patterns].map(exactPattern);
    if (patternList.length === 1)
      json.pattern = patternList[0].source;
    else if (patternList.length > 1) {
      json.allOf = [
        ...patternList.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const { minimum, maximum, multipleOf, exclusiveMaximum, exclusiveMinimum, isInt } = aggregateChecks(schema);
  json.type = isInt ? "integer" : "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (multipleOf) {
    const divisors = new Set;
    for (const divisor of multipleOf) {
      if (Number.isFinite(divisor) && divisor !== 0)
        divisors.add(Math.abs(divisor));
      else
        handleUnrepresentable(schema, ctx, json, params, `A multipleOf divisor of ${divisor} cannot be represented in JSON Schema`);
    }
    const [first, ...rest] = divisors;
    if (first !== undefined)
      json.multipleOf = first;
    if (rest.length)
      json.allOf = [...json.allOf ?? [], ...rest.map((m) => ({ multipleOf: m }))];
  }
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var bigintProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "BigInt cannot be represented in JSON Schema");
};
var symbolProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Symbols cannot be represented in JSON Schema");
};
var nullProcessor = (_schema, ctx, json, _params) => {
  if (ctx.target === "openapi-3.0") {
    json.type = "string";
    json.nullable = true;
    json.enum = [null];
  } else {
    json.type = "null";
  }
};
var undefinedProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Undefined cannot be represented in JSON Schema");
};
var voidProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Void cannot be represented in JSON Schema");
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var anyProcessor = (_schema, _ctx, _json, _params) => {};
var unknownProcessor = (_schema, _ctx, _json, _params) => {};
var dateProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Date cannot be represented in JSON Schema");
};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.length === 0) {
    json.not = {};
    return;
  }
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  if (def.values.length === 0) {
    json.not = {};
    return;
  }
  const vals = [];
  for (const val of def.values) {
    if (val === undefined) {
      if (handleUnrepresentable(schema, ctx, json, params, "Literal `undefined` cannot be represented in JSON Schema"))
        return;
    } else if (typeof val === "bigint") {
      if (handleUnrepresentable(schema, ctx, json, params, "BigInt literals cannot be represented in JSON Schema"))
        return;
      vals.push(Number(val));
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {} else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var nanProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "NaN cannot be represented in JSON Schema");
};
var templateLiteralProcessor = (schema, _ctx, json, _params) => {
  const _json = json;
  const pattern = schema._zod.pattern;
  if (!pattern)
    throw new Error("Pattern not found in template literal");
  _json.type = "string";
  _json.pattern = pattern.source;
};
var fileProcessor = (schema, _ctx, json, _params) => {
  const _json = json;
  _json.type = "string";
  _json.format = "binary";
  _json.contentEncoding = "binary";
  const { minimum, maximum, mime } = aggregateChecks(schema);
  if (minimum !== undefined)
    _json.minLength = minimum;
  if (maximum !== undefined)
    _json.maxLength = maximum;
  if (!mime)
    return;
  if (mime.length === 0)
    _json.not = {};
  else if (mime.length === 1)
    _json.contentMediaType = mime[0];
  else
    _json.anyOf = mime.map((m) => ({ contentMediaType: m }));
};
var successProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var customProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Custom types cannot be represented in JSON Schema");
};
var functionProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Function types cannot be represented in JSON Schema");
};
var transformProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Transforms cannot be represented in JSON Schema");
};
var mapProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Map cannot be represented in JSON Schema");
};
var setProcessor = (schema, ctx, json, params) => {
  handleUnrepresentable(schema, ctx, json, params, "Set cannot be represented in JSON Schema");
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = processSchema(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
function inputOptin(schema) {
  const def = schema._zod.def;
  if (def.type === "pipe" && def.in._zod.traits.has("$ZodTransform")) {
    return inputOptin(def.out);
  }
  if (def.type === "catch") {
    return inputOptin(def.innerType);
  }
  return schema._zod.optin;
}
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const shape = def.shape;
  const symbolKeys = Object.getOwnPropertySymbols(shape);
  if (symbolKeys.length && handleUnrepresentable(schema, ctx, json, params, "Symbol keys cannot be represented in JSON Schema")) {
    return;
  }
  json.type = "object";
  json.properties = {};
  for (const key in shape) {
    assignProp(json.properties, key, processSchema(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    }));
  }
  const requiredKeys = [];
  for (const key of Object.keys(shape)) {
    const field = def.shape[key];
    if (ctx.io === "input" ? inputOptin(field) === undefined : field._zod.optout === undefined) {
      requiredKeys.push(key);
    }
  }
  if (requiredKeys.length > 0) {
    json.required = requiredKeys;
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = processSchema(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => processSchema(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = processSchema(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = processSchema(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => ("allOf" in val) && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
  ctx.intersections.push(allOf);
};
var tupleProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "array";
  const prefixPath = ctx.target === "draft-2020-12" ? "prefixItems" : "items";
  const restPath = ctx.target === "draft-2020-12" ? "items" : ctx.target === "openapi-3.0" ? "items" : "additionalItems";
  const prefixItems = def.items.map((x, i) => processSchema(x, ctx, {
    ...params,
    path: [...params.path, prefixPath, i]
  }));
  const rest = def.rest ? processSchema(def.rest, ctx, {
    ...params,
    path: [...params.path, restPath, ...ctx.target === "openapi-3.0" ? [def.items.length] : []]
  }) : null;
  let minItems = def.items.length;
  while (minItems > 0) {
    const item = def.items[minItems - 1];
    const optional = ctx.io === "input" ? inputOptin(item) !== undefined : item._zod.optout === "optional";
    if (!optional)
      break;
    minItems--;
  }
  const maxItems = def.items.length;
  const isClosed = !def.rest;
  if (ctx.target === "draft-2020-12") {
    json.prefixItems = prefixItems;
    if (isClosed) {
      json.items = false;
    } else if (rest) {
      json.items = rest;
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  } else if (ctx.target === "openapi-3.0") {
    json.items = {
      anyOf: prefixItems
    };
    if (rest) {
      json.items.anyOf.push(rest);
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  } else {
    json.items = prefixItems;
    if (isClosed) {
      json.additionalItems = false;
    } else if (rest) {
      json.additionalItems = rest;
    }
    if (minItems > 0)
      json.minItems = minItems;
    if (isClosed)
      json.maxItems = maxItems;
  }
  const { minimum, maximum } = aggregateChecks(schema);
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
};
function stringifyKeyNames(bySchema, json, visited) {
  if (json.$ref) {
    if (visited.has(json))
      return json;
    visited.add(json);
    const def = bySchema.get(json)?.def;
    if (!def)
      return json;
    const inlined = stringifyKeyNames(bySchema, def, visited);
    return inlined === def ? json : inlined;
  }
  for (const keyword of ["anyOf", "oneOf"]) {
    const branches = json[keyword];
    if (!Array.isArray(branches))
      continue;
    const mapped = branches.map((branch) => stringifyKeyNames(bySchema, branch, visited));
    if (mapped.some((branch, i) => branch !== branches[i]))
      json = { ...json, [keyword]: mapped };
  }
  const types = Array.isArray(json.type) ? json.type : [json.type];
  const numericType = !types.includes("string") && types.some((t) => t === "number" || t === "integer");
  const values = json.enum ?? (json.const !== undefined ? [json.const] : undefined);
  if (!numericType && !values?.some((v) => typeof v === "number"))
    return json;
  const { minimum, maximum, exclusiveMinimum, exclusiveMaximum, multipleOf, format, id, ...rest } = json;
  if (rest.enum)
    rest.enum = rest.enum.map((v) => typeof v === "number" ? String(v) : v);
  else if (typeof rest.const === "number")
    rest.const = String(rest.const);
  if (!numericType)
    return rest;
  rest.type = "string";
  if (!values)
    rest.pattern = (types.includes("number") ? number : integer).source;
  return rest;
}
var pendingRecords = new WeakMap;
function rewriteKeyNames(ctx) {
  const bySchema = new Map;
  for (const entry of ctx.seen.values()) {
    if (entry.def && !bySchema.has(entry.schema))
      bySchema.set(entry.schema, entry);
  }
  const rewrites = new Map;
  for (const record of pendingRecords.get(ctx) ?? []) {
    const seen = ctx.seen.get(record);
    const names = (seen?.def ?? seen?.schema)?.propertyNames;
    if (!names || names === true || rewrites.has(names))
      continue;
    const rewritten = stringifyKeyNames(bySchema, names, new Set);
    if (rewritten !== names)
      rewrites.set(names, rewritten);
  }
  if (!rewrites.size)
    return;
  for (const entry of ctx.seen.values()) {
    for (const carrier of [entry.schema, entry.def]) {
      const rewritten = carrier && rewrites.get(carrier.propertyNames);
      if (rewritten)
        carrier.propertyNames = rewritten;
    }
  }
}
var recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const patterns = aggregateChecks(keyType).patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = processSchema(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      assignProp(json.patternProperties, exactPattern(pattern).source, valueSchema);
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = processSchema(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
      let pending = pendingRecords.get(ctx);
      if (!pending) {
        pending = [];
        pendingRecords.set(ctx, pending);
        ctx.deferred.push(() => rewriteKeyNames(ctx));
      }
      pending.push(schema);
    }
    json.additionalProperties = processSchema(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  const omittableOnInput = ctx.io === "input" && inputOptin(def.valueType) !== undefined;
  if (keyValues && !def.partial && !omittableOnInput) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues.map(String);
    }
  }
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var UNREPRESENTABLE_DEFAULT = Symbol();
function serializeDefaultValue(value, schema, ctx, json, params) {
  let unrepresentable = false;
  const serialized = JSON.stringify(value, (_, val) => {
    if (typeof val !== "bigint")
      return val;
    unrepresentable = true;
    return null;
  });
  if (!unrepresentable)
    return JSON.parse(serialized);
  handleUnrepresentable(schema, ctx, json, params, "BigInt defaults cannot be represented in JSON Schema");
  return UNREPRESENTABLE_DEFAULT;
}
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json.default = value;
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io !== "input")
    return;
  const value = serializeDefaultValue(def.defaultValue, schema, ctx, json, params);
  if (value !== UNREPRESENTABLE_DEFAULT)
    json._prefault = value;
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(undefined);
  } catch {
    handleUnrepresentable(schema, ctx, json, params, "Dynamic catch values are not supported in JSON Schema");
    return;
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  processSchema(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var promiseProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  processSchema(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var lazyProcessor = (schema, ctx, _json, params) => {
  const innerType = schema._zod.innerType;
  processSchema(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var allProcessors = {
  string: stringProcessor,
  number: numberProcessor,
  boolean: booleanProcessor,
  bigint: bigintProcessor,
  symbol: symbolProcessor,
  null: nullProcessor,
  undefined: undefinedProcessor,
  void: voidProcessor,
  never: neverProcessor,
  any: anyProcessor,
  unknown: unknownProcessor,
  date: dateProcessor,
  enum: enumProcessor,
  literal: literalProcessor,
  nan: nanProcessor,
  template_literal: templateLiteralProcessor,
  file: fileProcessor,
  success: successProcessor,
  custom: customProcessor,
  function: functionProcessor,
  transform: transformProcessor,
  map: mapProcessor,
  set: setProcessor,
  array: arrayProcessor,
  object: objectProcessor,
  union: unionProcessor,
  intersection: intersectionProcessor,
  tuple: tupleProcessor,
  record: recordProcessor,
  nullable: nullableProcessor,
  nonoptional: nonoptionalProcessor,
  default: defaultProcessor,
  prefault: prefaultProcessor,
  catch: catchProcessor,
  pipe: pipeProcessor,
  readonly: readonlyProcessor,
  promise: promiseProcessor,
  optional: optionalProcessor,
  lazy: lazyProcessor
};
function toJSONSchema(input, params) {
  if ("_idmap" in input) {
    const registry = input;
    const ctx = initializeContext({ ...params, processors: allProcessors });
    const defs = {};
    for (const entry of registry._idmap.entries()) {
      const [_, schema] = entry;
      processSchema(schema, ctx);
    }
    const schemas = {};
    const external = {
      registry,
      uri: params?.uri,
      defs
    };
    ctx.external = external;
    for (const entry of registry._idmap.entries()) {
      const [key, schema] = entry;
      extractDefs(ctx, schema);
      assignProp(schemas, key, finalize(ctx, schema));
    }
    if (Object.keys(defs).length > 0) {
      const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
      schemas.__shared = {
        [defsSegment]: defs
      };
    }
    return { schemas };
  }
  const ctx = initializeContext({ ...params, processors: allProcessors });
  processSchema(input, ctx);
  extractDefs(ctx, input);
  return finalize(ctx, input);
}
// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/classic/errors.js
var _installedErrorProtos = /* @__PURE__ */ new WeakSet([Object.prototype, Error.prototype]);
function _lazyMethod(proto, key, make) {
  Object.defineProperty(proto, key, {
    configurable: true,
    enumerable: false,
    get() {
      const value = make(this);
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
      return value;
    },
    set(value) {
      Object.defineProperty(this, key, { value, configurable: true, writable: true });
    }
  });
}
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  const proto = Object.getPrototypeOf(inst);
  if (_installedErrorProtos.has(proto))
    return;
  _installedErrorProtos.add(proto);
  _lazyMethod(proto, "format", (self) => (mapper) => formatError(self, mapper));
  _lazyMethod(proto, "flatten", (self) => (mapper) => flattenError(self, mapper));
  _lazyMethod(proto, "addIssue", (self) => (issue) => {
    self.issues.push(issue);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  _lazyMethod(proto, "addIssues", (self) => (issues) => {
    self.issues.push(...issues);
    self.message = JSON.stringify(self.issues, jsonStringifyReplacer, 2);
  });
  Object.defineProperty(proto, "isEmpty", {
    configurable: true,
    enumerable: false,
    get() {
      return this.issues.length === 0;
    }
  });
};
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, undefined, {
  Parent: Error
});

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/classic/parse.js
var parse2 = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode = /* @__PURE__ */ _encode(ZodRealError);
var decode = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// node_modules/.bun/zod@4.6.7/node_modules/zod/v4/classic/schemas.js
function _ensureDefaultLocale() {
  if (!globalConfig.localeError)
    config(en_default());
}
function _ensureDefaultMemoizer() {
  if (!globalConfig.memoizer)
    config({ memoizer: memoizer() });
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  _ensureDefaultLocale();
  $ZodType.init(inst, def);
  inst.def = def;
  inst.type = def.type;
  return inst;
}, {
  check(...chks) {
    const def = this.def;
    return this.clone(mergeDefs(def, {
      checks: [
        ...def.checks ?? [],
        ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
      ]
    }), { parent: true });
  },
  with(...chks) {
    return this.check(...chks);
  },
  clone(def, params) {
    return clone(this, def, params);
  },
  brand() {
    return this;
  },
  register(reg, meta) {
    reg.add(this, meta);
    return this;
  },
  refine(check, params) {
    return this.check(refine(check, params));
  },
  superRefine(refinement, params) {
    return this.check(superRefine(refinement, params));
  },
  overwrite(fn) {
    return this.check(_overwrite(fn));
  },
  optional() {
    return optional(this);
  },
  exactOptional() {
    return exactOptional(this);
  },
  nullable() {
    return nullable(this);
  },
  nullish() {
    return optional(nullable(this));
  },
  nonoptional(params) {
    return nonoptional(this, params);
  },
  array() {
    return array(this);
  },
  or(arg) {
    return union([this, arg]);
  },
  and(arg) {
    return intersection(this, arg);
  },
  transform(tx) {
    return pipe(this, transform(tx));
  },
  default(d) {
    return _default(this, d);
  },
  prefault(d) {
    return prefault(this, d);
  },
  catch(params) {
    return _catch(this, params);
  },
  pipe(target) {
    return pipe(this, target);
  },
  readonly() {
    return readonly(this);
  },
  describe(description) {
    const cl = this.clone();
    globalRegistry.add(cl, { description });
    return cl;
  },
  meta(...args) {
    if (args.length === 0)
      return globalRegistry.get(this);
    const cl = this.clone();
    globalRegistry.add(cl, args[0]);
    return cl;
  },
  isOptional() {
    return this.safeParse(undefined).success;
  },
  isNullable() {
    return this.safeParse(null).success;
  },
  apply(fn, ...args) {
    return args.length === 0 ? fn(this) : fn(this, ...args);
  },
  get "~standard"() {
    return hide(this, "~standard", {
      ...standardProps(this),
      jsonSchema: {
        input: createStandardJSONSchemaMethod(this, "input"),
        output: createStandardJSONSchemaMethod(this, "output")
      }
    });
  },
  set "~standard"(value) {
    own(this, "~standard", value);
  },
  parse: function _parse(data, params) {
    return parse2(this, data, params, { callee: _parse });
  },
  parseAsync: async function _parseAsync(data, params) {
    return await parseAsync(this, data, params, { callee: _parseAsync });
  },
  safeParse(data, params) {
    return safeParse(this, data, params);
  },
  async safeParseAsync(data, params) {
    return safeParseAsync(this, data, params);
  },
  get spa() {
    return this?.safeParseAsync;
  },
  set spa(value) {
    own(this, "spa", value);
  },
  validate(data, params) {
    return validate(this, data, params);
  },
  validateAsync(data, params) {
    return validateAsync(this, data, params);
  },
  encode: function _encode(data, params) {
    return encode(this, data, params, { callee: _encode });
  },
  decode: function _decode(data, params) {
    return decode(this, data, params, { callee: _decode });
  },
  encodeAsync: async function _encodeAsync(data, params) {
    return await encodeAsync(this, data, params, { callee: _encodeAsync });
  },
  decodeAsync: async function _decodeAsync(data, params) {
    return await decodeAsync(this, data, params, { callee: _decodeAsync });
  },
  safeEncode(data, params) {
    return safeEncode(this, data, params);
  },
  safeDecode(data, params) {
    return safeDecode(this, data, params);
  },
  async safeEncodeAsync(data, params) {
    return safeEncodeAsync(this, data, params);
  },
  async safeDecodeAsync(data, params) {
    return safeDecodeAsync(this, data, params);
  },
  toJSONSchema(params) {
    return createToJSONSchemaMethod(this, {})(params);
  },
  get description() {
    return globalRegistry.get(this)?.description;
  },
  get _def() {
    return this._zod.def;
  }
});
var _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
}, /* @__PURE__ */ derived({
  format: (inst) => aggregateChecks(inst).format ?? null,
  minLength: (inst) => aggregateChecks(inst).minimum ?? null,
  maxLength: (inst) => aggregateChecks(inst).maximum ?? null
}, {
  regex(...args) {
    return this.check(_regex(...args));
  },
  includes(...args) {
    return this.check(_includes(...args));
  },
  startsWith(...args) {
    return this.check(_startsWith(...args));
  },
  endsWith(...args) {
    return this.check(_endsWith(...args));
  },
  min(...args) {
    return this.check(_minLength(...args));
  },
  max(...args) {
    return this.check(_maxLength(...args));
  },
  length(...args) {
    return this.check(_length(...args));
  },
  nonempty(...args) {
    return this.check(_minLength(1, ...args));
  },
  lowercase(params) {
    return this.check(_lowercase(params));
  },
  uppercase(params) {
    return this.check(_uppercase(params));
  },
  trim() {
    return this.check(_trim());
  },
  normalize(...args) {
    return this.check(_normalize(...args));
  },
  toLowerCase() {
    return this.check(_toLowerCase());
  },
  toUpperCase() {
    return this.check(_toUpperCase());
  },
  slugify() {
    return this.check(_slugify());
  }
}));
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
}, {
  email(params) {
    return this.check(_email(ZodEmail, params));
  },
  url(params) {
    return this.check(_url(ZodURL, params));
  },
  jwt(params) {
    return this.check(_jwt(ZodJWT, params));
  },
  emoji(params) {
    return this.check(_emoji2(ZodEmoji, params));
  },
  guid(params) {
    return this.check(_guid(ZodGUID, params));
  },
  uuid(params) {
    return this.check(_uuid(ZodUUID, params));
  },
  uuidv4(params) {
    return this.check(_uuidv4(ZodUUID, params));
  },
  uuidv6(params) {
    return this.check(_uuidv6(ZodUUID, params));
  },
  uuidv7(params) {
    return this.check(_uuidv7(ZodUUID, params));
  },
  nanoid(params) {
    return this.check(_nanoid(ZodNanoID, params));
  },
  cuid(params) {
    return this.check(_cuid(ZodCUID, params));
  },
  cuid2(params) {
    return this.check(_cuid2(ZodCUID2, params));
  },
  ulid(params) {
    return this.check(_ulid(ZodULID, params));
  },
  base64(params) {
    return this.check(_base64(ZodBase64, params));
  },
  base64url(params) {
    return this.check(_base64url(ZodBase64URL, params));
  },
  xid(params) {
    return this.check(_xid(ZodXID, params));
  },
  ksuid(params) {
    return this.check(_ksuid(ZodKSUID, params));
  },
  ipv4(params) {
    return this.check(_ipv4(ZodIPv4, params));
  },
  ipv6(params) {
    return this.check(_ipv6(ZodIPv6, params));
  },
  cidrv4(params) {
    return this.check(_cidrv4(ZodCIDRv4, params));
  },
  cidrv6(params) {
    return this.check(_cidrv6(ZodCIDRv6, params));
  },
  e164(params) {
    return this.check(_e164(ZodE164, params));
  },
  datetime(params) {
    return this.check(_isoDateTime(ZodISODateTime, params));
  },
  date(params) {
    return this.check(_isoDate(ZodISODate, params));
  },
  time(params) {
    return this.check(_isoTime(ZodISOTime, params));
  },
  duration(params) {
    return this.check(_isoDuration(ZodISODuration, params));
  }
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function url(params) {
  return _url(ZodURL, params);
}
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
  inst.isFinite = true;
}, /* @__PURE__ */ derived({
  minValue: (inst) => {
    const { minimum, exclusiveMinimum } = aggregateChecks(inst);
    return Math.max(minimum ?? Number.NEGATIVE_INFINITY, exclusiveMinimum ?? Number.NEGATIVE_INFINITY);
  },
  maxValue: (inst) => {
    const { maximum, exclusiveMaximum } = aggregateChecks(inst);
    return Math.min(maximum ?? Number.POSITIVE_INFINITY, exclusiveMaximum ?? Number.POSITIVE_INFINITY);
  },
  isInt: (inst) => {
    const { isInt, multipleOf } = aggregateChecks(inst);
    return !!isInt || !!multipleOf?.some(Number.isSafeInteger);
  },
  format: (inst) => aggregateChecks(inst).format ?? null
}, {
  gt(value, params) {
    return this.check(_gt(value, params));
  },
  gte(value, params) {
    return this.check(_gte(value, params));
  },
  min(value, params) {
    return this.check(_gte(value, params));
  },
  lt(value, params) {
    return this.check(_lt(value, params));
  },
  lte(value, params) {
    return this.check(_lte(value, params));
  },
  max(value, params) {
    return this.check(_lte(value, params));
  },
  int(params) {
    return this.check(int(params));
  },
  safe(params) {
    return this.check(int(params));
  },
  positive(params) {
    return this.check(_gt(0, params));
  },
  nonnegative(params) {
    return this.check(_gte(0, params));
  },
  negative(params) {
    return this.check(_lt(0, params));
  },
  nonpositive(params) {
    return this.check(_lte(0, params));
  },
  multipleOf(value, params) {
    return this.check(_multipleOf(value, params));
  },
  step(value, params) {
    return this.check(_multipleOf(value, params));
  },
  finite() {
    return this;
  }
}));
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
}, {
  min(n, params) {
    return this.check(_minLength(n, params));
  },
  nonempty(params) {
    return this.check(_minLength(1, params));
  },
  max(n, params) {
    return this.check(_maxLength(n, params));
  },
  length(n, params) {
    return this.check(_length(n, params));
  },
  unwrap() {
    return this.element;
  }
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  installLazyProp(inst, "shape", (self) => self._zod.def.shape, false);
}, {
  keyof() {
    return _enum(Object.keys(this._zod.def.shape));
  },
  catchall(catchall) {
    return this.clone(mergeDefs(this._zod.def, { catchall }));
  },
  passthrough() {
    return this.clone(mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  loose() {
    return this.clone(mergeDefs(this._zod.def, { catchall: unknown() }));
  },
  strict() {
    return this.clone(mergeDefs(this._zod.def, { catchall: never() }));
  },
  strip() {
    return this.clone(mergeDefs(this._zod.def, { catchall: undefined }));
  },
  extend(incoming) {
    return extend(this, incoming);
  },
  safeExtend(incoming) {
    return safeExtend(this, incoming);
  },
  merge(other) {
    return merge(this, other);
  },
  pick(mask) {
    return pick(this, mask);
  },
  omit(mask) {
    return omit(this, mask);
  },
  partial(...args) {
    return partial(ZodOptional, this, args[0]);
  },
  exactPartial(...args) {
    return partial(ZodExactOptional, this, args[0], "exactPartial");
  },
  required(...args) {
    return required(ZodNonOptional, this, args[0]);
  }
});
function object(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...normalizeParams(params)
  };
  return new ZodObject(def);
}
function strictObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: never(),
    ...normalizeParams(params)
  });
}
function looseObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: unknown(),
    ...normalizeParams(params)
  });
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodRecord({
      type: "record",
      keyType: string2(),
      valueType: keyType,
      ...normalizeParams(valueType)
    });
  }
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...normalizeParams(params)
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = [...inst._zod.values];
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  _ensureDefaultMemoizer();
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        if (!("input" in _issue))
          _issue.input = payload.value;
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output) => {
        payload.value = output;
        return payload;
      });
    }
    payload.value = output;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : constantCatch(catchValue)
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
  });
}
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}
// tour/src/format.ts
var tourFormat = "laneway-tour";
var tourVersion = 2;
var id = string2().regex(/^[A-Za-z0-9][\w.-]*$/, "Use letters, digits, '_', '-' and '.', starting with a letter or digit");
var text = string2().trim().min(1);
var ref = string2().min(1).regex(/^[^-\s][^\s]*$/, "A Git ref or commit, without spaces, not starting with '-'");
var path = string2().min(1).refine((value) => !value.startsWith("/") && !value.split("/").includes(".."), "A path within the repository");
var number3 = int().positive();
var entry = union([number3, string2().min(1)]);
var https = url({ protocol: /^https$/, hostname: exports_regexes.domain });
var tier = _enum(["look", "core", "supporting"]).meta({ description: "Look closely, Core, or Supporting" });
var focusEntry = union([
  string2().min(1).meta({
    description: 'The first line containing this text after the line the last such text found, or else in the whole file; "changes" is every changed line, "all" the whole file'
  }),
  strictObject({ a: string2().min(1), n: int().positive() }).meta({ description: "`n` lines from the line containing `a`" }),
  strictObject({ re: string2().min(1) }).meta({ description: "Every line matching this regular expression" })
]);
var focus = array(focusEntry).meta({
  description: "The lines a focused diff shows; gaps of up to two lines between them show too, and a deletion shows with the line after it"
});
var pullRequest = strictObject({
  number: number3.optional().meta({ description: "Its pull request's number; a branch without one is named by its head" }),
  title: text,
  head: ref.meta({ description: "The branch or commit it proposes; for a branch without a pull request, the branch" }),
  side: text.optional().meta({ description: "Which side of the code it changes, such as client or server" }),
  note: text.optional().meta({ description: "Something a reviewer should know first, such as that it's behind the one below" }),
  url: https.optional().meta({ description: "Its page, when the repository's remote doesn't give one" })
});
var decision = strictObject({
  choice: text,
  why: text,
  tradeoff: text,
  inferred: boolean2().optional().meta({ description: "The pull request doesn't state this rationale; the author's agent inferred it" })
});
var stop = strictObject({
  id,
  title: text,
  tier,
  pr: entry.nullish().meta({ description: "The stack entry it covers, by number, or by head for one without a pull request" }),
  why: text.meta({ description: "Why this part exists and what changed in behaviour, behaviour first, then its logic as pseudo-code where it helps" }),
  points: array(text).optional().meta({ description: "What changed in behaviour, a point each" }),
  ui: text.optional().meta({ description: "What to look for in the app" }),
  screens: array(id).optional(),
  nodes: array(id).min(1).meta({ description: "Its files, as code map nodes" }),
  key: array(id).optional().meta({ description: "The files whose diffs it shows; the rest collapse to their notes" }),
  notes: record(id, text).optional().meta({ description: "What changed in each collapsed file" }),
  decisions: array(decision).optional(),
  focus: record(id, focus).optional().meta({ description: "The lines a file's diff shows in this stop, in place of its node's" })
});
var node2 = strictObject({
  id,
  label: text,
  path,
  pr: entry.nullish().meta({
    description: "The stack entry that changes it, by number, or by head for one without a pull request; none for a file shown unchanged"
  }),
  lane: id,
  row: number2().nonnegative().meta({ description: "Its place along its lane" }),
  summary: text.meta({ description: "What changed, led by what it does now" }),
  focus: focus.optional()
});
var hotspot = strictObject({
  x: number2().nonnegative(),
  y: number2().nonnegative(),
  w: number2().positive(),
  h: number2().positive(),
  label: text,
  to: id.nullish().meta({ description: "The screen it leads to; without one, it only says what it does" })
}).meta({ description: "A clickable area, in the screenshot's pixels" });
var screen = strictObject({
  id,
  title: text,
  short: text.meta({ description: "Its name in the flow of screens" }),
  image: string2().min(1).meta({ description: "A PNG or JPEG screenshot, relative to the tour source" }),
  col: number2().nonnegative().meta({ description: "Its place down the flow of screens" }),
  row: number2().nonnegative().meta({ description: "Its place across the flow of screens" }),
  entry: text.optional().meta({ description: "How a user arrives at it" }),
  requests: array(text).optional().meta({ description: "The requests it makes" }),
  path: array(id).optional().meta({ description: "The code map nodes it runs" }),
  hotspots: array(hotspot).optional()
});
var document = strictObject({
  title: text,
  path,
  pr: entry.nullish().meta({ description: "The stack entry that adds or changes it, by number, or by head for one without a pull request" }),
  label: text.optional().meta({ description: "What it is, beside its title, such as an ADR's number" })
});
var otherFile = strictObject({
  path,
  pr: entry.nullish(),
  note: text.meta({ description: "What changed, such as tests or generated code" }),
  focus: focus.optional()
});
var overview = strictObject({
  goal: text,
  risk: text.meta({ description: "How risky merging is, and why" }),
  issue: text.optional(),
  walkStart: id.optional().meta({ description: "The screen the walk through the app starts at" }),
  walkIntro: text.optional().meta({ description: "How to walk through the app, such as who to sign in as" }),
  noScreens: text.optional().meta({ description: "Why it shows no screens of the app. A tour without screens needs it" })
});
var lane = strictObject({ id, label: text });
var seam = strictObject({
  afterLane: id.meta({ description: "The last lane above the seam" }),
  left: text.meta({ description: "What lies above it, such as the client" }),
  right: text.meta({ description: "What lies below it, such as the server" })
});
var edge = strictObject({ from: id, to: id, label: text, http: boolean2().optional() });
var legacySource = strictObject({
  format: literal("laneway-tour-source"),
  version: literal(1),
  title: text,
  base: ref.meta({ description: "What the stack is built on, such as origin/main" }),
  remote: string2().min(1).optional().meta({
    description: "The remote whose GitHub pages the tour links its files and pull requests to; origin by default"
  }),
  stack: array(pullRequest).min(1).meta({ description: "The pull requests, or branches without one, from the one on the base up" }),
  overview,
  documents: array(document).optional().meta({ description: "Documents whose diffs show rendered on the overview, such as a decision record" }),
  lanes: array(lane).min(1).meta({ description: "The code map's lanes, top to bottom, such as Pages, Components, API routes" }),
  seam: seam.optional(),
  nodes: array(node2).min(1).meta({ description: "The code map's files" }),
  edges: array(edge).optional(),
  stops: array(stop).min(1),
  otherFiles: array(otherFile).optional().meta({ description: "Changed files outside the code map, shown under All files" }),
  screens: array(screen).optional()
});
var screenshot = string2().regex(/^screens\/[\w.-]+\.(png|jpg)$/).meta({ description: "A PNG or JPEG in screens/ beside tour.json, such as screens/menu.png" });
var TourSource = legacySource.extend({
  format: literal(tourFormat),
  version: literal(tourVersion),
  screens: array(screen.extend({ image: screenshot })).optional()
}).meta({
  title: "Laneway tour source",
  description: "Its overview's goal, and its whys, points, ui, summaries, notes, and decisions, are GitHub Flavored Markdown"
});
var WalkSource = looseObject({
  overview: looseObject({ walkIntro: overview.shape.walkIntro }).optional(),
  screens: array(screen.extend({ image: screenshot })).min(1)
}).meta({ title: "Laneway walk source", description: "A tour.json, or a file with only its screens and its overview's walkIntro" });
var sha = string2().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
var commit = strictObject({ ref, sha });
var stat = strictObject({ added: int().nonnegative(), removed: int().nonnegative() });
var fileKey = string2().min(1);
var gap = strictObject({
  side: _enum(["additions", "deletions"]),
  lineNumber: int().nonnegative(),
  hidden: int().nonnegative(),
  changed: int().nonnegative()
}).meta({ description: "Lines a focused diff hides after one of its hunks: `hidden` of the file as it is now, `changed` of them changed" });
var excerpt = strictObject({
  patch: string2(),
  lead: strictObject({ hidden: int().nonnegative(), changed: int().nonnegative() }),
  gaps: array(gap),
  lines: array(int().positive()).meta({ description: "The new file's lines it shows" }),
  deleted: array(int().positive()).meta({ description: "The old file's deleted lines it shows" })
});
var view = strictObject({
  file: fileKey,
  focus: excerpt.optional().meta({ description: "Only the lines that matter; without it the file shows whole" })
});
var file = strictObject({
  path,
  pr: entry.optional(),
  sha,
  url: https.optional(),
  status: _enum(["added", "modified", "deleted", "unchanged"]),
  binary: boolean2().optional(),
  stat: stat.optional(),
  patch: string2().optional().meta({ description: "The pull request's diff of the file, with three lines of context" }),
  hunkLines: array(int().positive()).meta({ description: "The new file's lines its patch shows" }),
  contents: string2().optional().meta({ description: "An unchanged file's text" })
});
var Tour = strictObject({
  format: literal(tourFormat),
  version: literal(1),
  title: text,
  repository: strictObject({ url: https.optional() }),
  base: commit,
  stack: array(strictObject({
    number: number3.optional(),
    title: text,
    head: commit,
    base: commit.meta({ description: "Where it forks from what it's built on" }),
    url: https.optional(),
    side: text.optional(),
    note: text.optional(),
    stat: stat.extend({ files: int().nonnegative() })
  })).min(1),
  overview,
  documents: array(document.omit({ path: true, pr: true }).extend({ file: fileKey, url: https.optional(), markdown: string2(), view })),
  lanes: array(lane).min(1),
  seam: seam.optional(),
  nodes: array(node2.omit({ focus: true }).extend({ pr: entry.optional(), file: fileKey, view })).min(1),
  edges: array(edge),
  stops: array(stop.omit({ focus: true }).extend({ pr: entry.optional(), views: record(id, view) })).min(1),
  otherFiles: array(otherFile.omit({ focus: true }).extend({ pr: entry.optional(), file: fileKey, view })),
  screens: array(screen.extend({
    hotspots: array(hotspot.extend({ to: id.optional() })).optional(),
    image: screenshot,
    width: int().positive(),
    height: int().positive()
  })),
  files: record(fileKey, file),
  symbols: record(string2().min(1), array(strictObject({ file: fileKey, line: int().positive() }))).meta({
    description: "Where each name the tour shows is defined, on lines it can show"
  })
}).meta({ title: "Laneway tour" });
var resolution = strictObject({
  sourceHash: int(),
  repository: Tour.shape.repository,
  base: sha,
  stack: array(strictObject({ head: sha, base: sha, url: https.optional(), stat: Tour.shape.stack.element.shape.stat })),
  documents: array(Tour.shape.documents.element.pick({ markdown: true, view: true })),
  nodes: array(view),
  stops: array(Tour.shape.stops.element.shape.views),
  otherFiles: array(view),
  screens: array(Tour.shape.screens.element.pick({ width: true, height: true })),
  files: Tour.shape.files,
  symbols: Tour.shape.symbols
});
var tourDocument = TourSource.extend({ resolved: resolution });
function stackKey(entry) {
  return entry.number ?? (typeof entry.head == "string" ? entry.head : entry.head.ref);
}
function stackLabel(key) {
  return typeof key == "number" ? `#${key}` : key;
}
function parseSource(input) {
  if (input && typeof input == "object" && "format" in input) {
    if (input.format == "laneway-tour-source")
      return parse4(input, legacySource, "laneway-tour-source", 1, "tour source");
    if (input.format == tourFormat && "version" in input && input.version === 1)
      return { ok: false, problems: ["This is a version 1 snapshot. Build the editable tour.json or the original tour-source.json instead."] };
  }
  if (input && typeof input == "object" && "resolved" in input)
    input = without(input, "resolved");
  return parse4(input, TourSource, tourFormat, tourVersion, "tour");
}
function parseWalkSource(input) {
  let result = WalkSource.safeParse(input);
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problems(result.error) };
}
function sourceHash(source) {
  let json = JSON.stringify(source);
  let hash = 2166136261;
  for (let index = 0;index < json.length; index++)
    hash = Math.imul(hash ^ json.charCodeAt(index), 16777619);
  return hash;
}
function parseTour(input, purpose = "read") {
  let header = input && typeof input == "object" ? input : {};
  if (header.version == 1)
    return parse4(input, Tour, tourFormat, 1, "tour");
  if (header.format == tourFormat && header.version != null && header.version != tourVersion)
    return { ok: false, problems: [`This tour is version ${String(header.version)}. This reader supports versions 1 and ${tourVersion}.`] };
  let parsed = parse4(input, tourDocument, tourFormat, tourVersion, "tour");
  if (!parsed.ok) {
    if (purpose == "read" && header.format == tourFormat && parseSource(input).ok)
      return { ok: false, problems: ["This tour needs to be built. Run laneway-tour build tour.json."] };
    return parsed;
  }
  let { resolved, ...source } = parsed.value;
  if (sourceHash(source) != resolved.sourceHash || !matchesSource(source, resolved))
    return { ok: false, problems: ["This tour has changed since it was built. Run laneway-tour build tour.json again."] };
  return { ok: true, value: snapshot(source, resolved) };
}
function matchesSource(source, resolved) {
  let arrays = ["stack", "documents", "nodes", "stops", "otherFiles", "screens"];
  if (arrays.some((key) => (source[key]?.length ?? 0) != resolved[key].length))
    return false;
  let matches = (item, view) => {
    let file = resolved.files[view.file];
    return view.file == `${item.pr ?? "unchanged"}:${item.path}` && file?.path == item.path && file.pr === (item.pr ?? undefined);
  };
  let nodes = new Map(source.nodes.map((node) => [node.id, node]));
  return source.nodes.every((node, i) => matches(node, resolved.nodes[i])) && resolved.documents.every(({ view }, i) => matches(source.documents[i], view)) && resolved.otherFiles.every((view, i) => matches(source.otherFiles[i], view)) && resolved.stops.every((views, i) => {
    let stop = source.stops[i];
    return Object.keys(views).length == Object.keys(stop.focus ?? {}).length && Object.entries(views).every(([id, view]) => {
      let node = nodes.get(id);
      return node && stop.nodes.includes(id) && stop.focus?.[id] && matches(node, view);
    });
  });
}
function snapshot(source, resolved) {
  let nodeById = new Map(source.nodes.map((node) => [node.id, node]));
  let laneOrder = new Map(source.lanes.map((lane, index) => [lane.id, index]));
  let byFlow = (a, b) => {
    let one = nodeById.get(a);
    let other = nodeById.get(b);
    return !one || !other ? 0 : (laneOrder.get(one.lane) ?? 0) - (laneOrder.get(other.lane) ?? 0) || one.row - other.row;
  };
  return {
    format: tourFormat,
    version: 1,
    title: source.title,
    repository: resolved.repository,
    base: { ref: source.base, sha: resolved.base },
    stack: source.stack.map(({ head, ...entry }, index) => {
      let result = resolved.stack[index];
      return {
        ...entry,
        ...result,
        head: { ref: head, sha: result.head },
        base: { ref: source.stack[index - 1]?.head ?? source.base, sha: result.base }
      };
    }),
    overview: source.overview,
    documents: (source.documents ?? []).map(({ title, label }, index) => {
      let result = resolved.documents[index];
      let file = result.view.file;
      return { title, label, ...result, file, url: resolved.files[file]?.url };
    }),
    lanes: source.lanes,
    seam: source.seam,
    edges: source.edges ?? [],
    nodes: source.nodes.map((node, index) => {
      let view = resolved.nodes[index];
      return { ...defined(without(node, "focus")), file: view.file, view };
    }),
    stops: source.stops.map((stop, index) => ({
      ...defined(without(stop, "focus")),
      nodes: [...stop.nodes].sort(byFlow),
      views: resolved.stops[index]
    })),
    otherFiles: (source.otherFiles ?? []).map((other, index) => {
      let view = resolved.otherFiles[index];
      return { ...defined(without(other, "focus")), file: view.file, view };
    }),
    screens: (source.screens ?? []).map(({ hotspots, ...screen }, index) => ({
      ...screen,
      ...resolved.screens[index],
      hotspots: hotspots?.map(defined)
    })),
    files: resolved.files,
    symbols: resolved.symbols
  };
}
function without(value, key) {
  let copy = { ...value };
  delete copy[key];
  return copy;
}
function defined(value) {
  return Object.fromEntries(Object.entries(value).filter(([, field]) => field != null));
}
function parse4(input, schema, format, version, name) {
  let header = input && typeof input == "object" ? input : {};
  if (header.format != format)
    return { ok: false, problems: [`This isn't a Laneway ${name}: its format should be "${format}".`] };
  if (header.version == undefined)
    return { ok: false, problems: [`This ${name} has no version.`] };
  if (header.version != version)
    return { ok: false, problems: [`This ${name} is version ${String(header.version)}; this reads version ${version}.`] };
  let result = schema.safeParse(input);
  return result.success ? { ok: true, value: result.data } : { ok: false, problems: problems(result.error) };
}
function problems(error) {
  return error.issues.map((issue) => `${issuePath(issue.path)}: ${issue.message}`);
}
function issuePath(path) {
  return path.reduce((text, part) => typeof part == "number" ? `${text}[${part}]` : text ? `${text}.${String(part)}` : String(part), "") || "(top)";
}
function jsonSchema(kind) {
  return toJSONSchema({ source: TourSource, tour: tourDocument, walk: WalkSource }[kind], { target: "draft-2020-12" });
}

// tour/src/patch.ts
var decoder = new TextDecoder("utf-8", { ignoreBOM: true });
function decodeText(bytes) {
  return decoder.decode(bytes);
}
function splitLines(text) {
  let lines = text.split(`
`);
  if (lines.at(-1) == "")
    lines.pop();
  return lines;
}
function parseRows(patch) {
  let rows = [];
  let oldNo = 0;
  let newNo = 0;
  let inHunk = false;
  for (let line of splitLines(patch)) {
    let hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      inHunk = true;
      oldNo = Number(hunk[1]) - 1;
      newNo = Number(hunk[2]) - 1;
      continue;
    }
    if (!inHunk || line.startsWith("\\"))
      continue;
    let marker = line[0];
    let text = line.slice(1);
    if (marker == "+")
      rows.push({ type: "add", newNo: ++newNo, text });
    else if (marker == "-")
      rows.push({ type: "del", oldNo: ++oldNo, text });
    else if (marker == " ")
      rows.push({ type: "ctx", oldNo: ++oldNo, newNo: ++newNo, text });
    else
      inHunk = false;
  }
  return rows;
}
function applyPatch(oldText, patch) {
  let old = withEnds(oldText);
  let out = [];
  let at = 0;
  let lines = patch.split(`
`);
  if (lines.at(-1) == "")
    lines.pop();
  let index = lines.findIndex((line) => line.startsWith("@@"));
  if (index < 0)
    return oldText;
  while (index < lines.length) {
    let header = lines[index].match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!header)
      return;
    let oldStart = Number(header[1]);
    let oldCount = header[2] == undefined ? 1 : Number(header[2]);
    let newCount = header[4] == undefined ? 1 : Number(header[4]);
    let from = oldCount ? oldStart - 1 : oldStart;
    if (from < at || from > old.length)
      return;
    out.push(...old.slice(at, from));
    at = from;
    index++;
    let oldSeen = 0;
    let newSeen = 0;
    while (index < lines.length && !lines[index].startsWith("@@")) {
      let line = lines[index];
      let marker = line[0];
      let ended = lines[index + 1]?.startsWith("\\") ? "" : `
`;
      let text = line.slice(1) + ended;
      if (marker == " " || marker == "-") {
        if (old[at] != text)
          return;
        at++;
        oldSeen++;
        if (marker == " ") {
          out.push(text);
          newSeen++;
        }
      } else if (marker == "+") {
        out.push(text);
        newSeen++;
      } else if (marker != "\\") {
        return;
      }
      index++;
    }
    if (oldSeen != oldCount || newSeen != newCount)
      return;
  }
  out.push(...old.slice(at));
  return out.join("");
}
function withEnds(text) {
  let lines = text.split(/(?<=\n)/);
  return lines.at(-1) == "" ? lines.slice(0, -1) : lines;
}
function wholeRows(oldLines, patch) {
  let rows = [];
  let oldNo = 0;
  let newNo = 0;
  let fill = (until) => {
    while (oldNo < until)
      rows.push({ type: "ctx", oldNo: ++oldNo, newNo: ++newNo, text: oldLines[oldNo - 1] });
  };
  for (let row of parseRows(patch)) {
    fill((row.oldNo ?? oldNo + 1) - 1);
    if (row.type == "add" && row.newNo > newNo + 1)
      fill(oldNo + row.newNo - newNo - 1);
    rows.push(row);
    oldNo = row.oldNo ?? oldNo;
    newNo = row.newNo ?? newNo;
  }
  fill(oldLines.length);
  return rows;
}

// tour/src/remote.ts
function webRepository(remote) {
  let match = remote?.trim().match(/^(?:https:\/\/(?:[^@/]+@)?|ssh:\/\/(?:[^@/]+@)?|git@)github\.com(?::\d+)?[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i);
  return match ? `https://github.com/${match[1]}/${match[2]}` : undefined;
}
function fileUrl(repository, commit, path) {
  return repository && `${repository}/blob/${commit}/${path.split("/").map(encodeURIComponent).join("/")}`;
}
function pullRequestUrl(repository, number) {
  return repository && `${repository}/pull/${number}`;
}

// tour/src/symbols.ts
var definitionPatterns = [
  /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^(?:export\s+)?(?:let|const|var)\s+([A-Za-z_$][\w$]*)\s*[=:]/,
  /^\s+(?:(?:public|private|protected|static|readonly|async|override)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\((?!\s*["'`]).*\{\s*$/
];
var notNames = new Set(["if", "for", "while", "switch", "catch", "return", "function", "constructor", "super", "await", "new", "typeof", "else"]);
function isTestPath(path) {
  return /(^|\/)(tests?|__tests__)\//.test(path) || /\.(test|spec)\.[cm]?[jt]sx?$/.test(path);
}
function definedName(line) {
  for (let pattern of definitionPatterns) {
    let name = line.match(pattern)?.[1];
    if (name && !notNames.has(name))
      return name;
  }
  return;
}

// tour/src/check.ts
var problemLimit = 20;
async function checkTour(tour, commits, options = {}) {
  let shas = [...new Set([tour.base.sha, ...tour.stack.flatMap((pr) => [pr.base.sha, pr.head.sha])])];
  let missing = await commits.missing(shas);
  if (missing.length)
    return { state: "unchecked", missing };
  let problems = [];
  let report = (message) => problems.push(message);
  let repository = tour.repository.url;
  let top = tour.stack.at(-1).head.sha;
  let prs = new Map(tour.stack.map((pr) => [stackKey(pr), pr]));
  let changes = new Map;
  await Promise.all(tour.stack.map(async (pr, index) => {
    let below = index == 0 ? tour.base.sha : tour.stack[index - 1].head.sha;
    let fork = await commits.mergeBase(below, pr.head.sha);
    if (fork != pr.base.sha)
      report(`${stackLabel(stackKey(pr))}: its diff starts at ${short(pr.base.sha)}, but it forks at ${fork ? short(fork) : "no commit"}`);
    changes.set(stackKey(pr), await commits.changes(pr.base.sha, pr.head.sha));
    if (pr.url != null && (pr.number == undefined || repository && pr.url != pullRequestUrl(repository, pr.number)))
      report(`${stackLabel(stackKey(pr))}: its link isn't its pull request's page`);
  }));
  if (problems.length)
    return mismatch(problems);
  for (let [key, changed] of changes) {
    let label = stackLabel(key);
    for (let [path, change] of changed) {
      let file = tour.files[`${key}:${path}`];
      if (change.submodule) {
        if (file)
          report(`${label} ${path}: a submodule, which a tour can't show`);
      } else if (!file)
        report(`${label} changes ${path}, which the tour doesn't show`);
      else if (file.status != change.status)
        report(`${label} ${path}: the tour shows it ${file.status}, but it's ${change.status}`);
    }
  }
  let attributes = new Map;
  let attributesAt = (commit, folder) => {
    let key = `${commit}:${folder}`;
    if (!attributes.has(key))
      attributes.set(key, commits.read(commit, attributesPath(folder)).then((bytes) => bytes && decodeText(bytes)));
    return attributes.get(key);
  };
  let binaryIn = async (commit, path) => {
    let files = new Map;
    for (let folder of attributeFolders(path)) {
      let text = await attributesAt(commit, folder);
      if (text != null)
        files.set(folder, text);
    }
    return diffUnset(path, files);
  };
  let read = new Map;
  let added = new Map;
  let removed = new Map;
  let failed = new Set;
  let failedPrs = new Set;
  await pool(Object.entries(tour.files), options.concurrency ?? 8, async ([key, file]) => {
    let where = file.pr == undefined ? file.path : `${stackLabel(file.pr)} ${file.path}`;
    let fail = (message) => {
      failed.add(key);
      if (file.pr != null)
        failedPrs.add(file.pr);
      report(message);
    };
    if (file.status == "unchanged") {
      let loaded = await unchanged(key, file, where, fail);
      if (loaded)
        read.set(key, loaded);
      return;
    }
    let pr = file.pr == undefined ? undefined : prs.get(file.pr);
    let change = pr && changes.get(stackKey(pr))?.get(file.path);
    if (!pr || key != `${stackKey(pr)}:${file.path}` || !change || change.submodule)
      return fail(`${where}: not a file its pull request changes`);
    let sha = file.status == "deleted" ? pr.base.sha : pr.head.sha;
    if (file.sha != sha)
      report(`${where}: it names commit ${short(file.sha)}, not ${short(sha)}`);
    if (file.url != (repository ? fileUrl(repository, sha, file.path) : undefined))
      report(`${where}: its link isn't its page at ${short(sha)}`);
    let [oldBytes, newBytes] = await Promise.all([
      file.status == "added" ? new Uint8Array : commits.read(pr.base.sha, file.path),
      file.status == "deleted" ? new Uint8Array : commits.read(pr.head.sha, file.path)
    ]);
    if (!oldBytes || !newBytes)
      return fail(`${where}: the commits don't hold it as the tour says`);
    let binary = await binaryIn(sha, file.path) || looksBinary(oldBytes) || looksBinary(newBytes);
    if (binary != !!file.binary)
      return fail(binary ? `${where}: the tour shows it as text, but Git diffs it as binary` : `${where}: the tour calls it binary, but it's text`);
    if (binary) {
      if (file.patch != null || file.stat || file.hunkLines.length)
        report(`${where}: a binary file with a diff`);
      return;
    }
    let oldText = decodeText(oldBytes);
    let newText = decodeText(newBytes);
    if (file.patch == undefined || applyPatch(oldText, file.patch) !== newText)
      return fail(`${where}: its patch doesn't turn ${stackLabel(stackKey(pr))}'s base into its head`);
    let rows = parseRows(file.patch);
    let stat = { added: rows.filter((row) => row.type == "add").length, removed: rows.filter((row) => row.type == "del").length };
    if (!same(file.stat, stat))
      report(`${where}: its counts aren't its patch's`);
    if (!same(file.hunkLines, rows.flatMap((row) => row.newNo ? [row.newNo] : [])))
      report(`${where}: the lines it marks as in its patch aren't`);
    added.set(stackKey(pr), (added.get(stackKey(pr)) ?? 0) + stat.added);
    removed.set(stackKey(pr), (removed.get(stackKey(pr)) ?? 0) + stat.removed);
    let oldLines = splitLines(oldText);
    read.set(key, {
      path: file.path,
      status: file.status,
      oldLines,
      newLines: splitLines(newText),
      rows: wholeRows(oldLines, file.patch),
      text: file.status == "deleted" ? oldText : newText
    });
  });
  async function unchanged(key, file, where, fail) {
    if (key != `unchanged:${file.path}` || file.pr != null)
      return fail(`${where}: shown unchanged under another name`);
    if (file.sha != top)
      report(`${where}: shown unchanged at ${short(file.sha)}, not the top of the stack`);
    if (file.url != (repository ? fileUrl(repository, top, file.path) : undefined))
      report(`${where}: its link isn't its page at ${short(top)}`);
    for (let [key, changed] of changes) {
      if (changed.has(file.path))
        report(`${where}: shown unchanged, but ${stackLabel(key)} changes it`);
    }
    let bytes = await commits.read(top, file.path);
    let text = bytes && decodeText(bytes);
    if (text == undefined || file.contents !== text)
      return fail(`${where}: its text isn't the file's at ${short(top)}`);
    let lines = splitLines(text);
    let rows = lines.map((line, index) => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text: line }));
    return { path: file.path, status: "unchanged", oldLines: lines, newLines: lines, rows, text };
  }
  for (let pr of tour.stack) {
    let key = stackKey(pr);
    let changed = changes.get(key);
    if (failedPrs.has(key))
      continue;
    if (pr.stat.files != changed.size || pr.stat.added != (added.get(key) ?? 0) || pr.stat.removed != (removed.get(key) ?? 0))
      report(`${stackLabel(key)}: its counts aren't its files'`);
  }
  let views = [
    ...tour.nodes.map((node) => [`node ${node.id}`, node.view]),
    ...tour.stops.flatMap((stop) => Object.entries(stop.views).map(([id, view]) => [`stop ${stop.id} / ${id}`, view])),
    ...tour.otherFiles.map((other) => [`other file ${other.path}`, other.view]),
    ...tour.documents.map((document) => [`document ${document.file}`, document.view])
  ];
  for (let [where, view] of views) {
    let file = read.get(view.file);
    if (!tour.files[view.file])
      report(`${where}: no such file`);
    else if (!failed.has(view.file) && view.focus && (!file || !same(excerptOf(file, view.focus), view.focus)))
      report(`${where}: its focused lines aren't the file's`);
  }
  for (let document of tour.documents) {
    let file = read.get(document.file);
    if (file && (file.text !== document.markdown || document.url != tour.files[document.file]?.url))
      report(`document ${document.file}: it isn't the file's text`);
  }
  for (let [name, definitions] of Object.entries(tour.symbols)) {
    for (let definition of definitions) {
      let file = read.get(definition.file);
      if (file && definedName(file.newLines[definition.line - 1] ?? "") != name)
        report(`${name}: ${definition.file} doesn't define it at line ${definition.line}`);
    }
  }
  return problems.length ? mismatch(problems) : { state: "checked" };
}
function excerptOf(file, focus) {
  let selected = new Set(focus.lines);
  if (!file.newLines.length && focus.deleted.length)
    selected.add(0);
  return focusExcerpt(file, selected, () => {});
}
function mismatch(problems) {
  let unique = [...new Set(problems)];
  let shown = unique.slice(0, problemLimit);
  if (unique.length > problemLimit)
    shown.push(`and ${unique.length - problemLimit} more`);
  return { state: "mismatch", problems: shown };
}
function short(sha) {
  return sha.slice(0, 7);
}
async function pool(items, size, work) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length)
      await work(items[next++]);
  }));
}
function same(one, other) {
  if (one === other)
    return true;
  if (!one || !other || typeof one != "object" || typeof other != "object" || Array.isArray(one) != Array.isArray(other))
    return false;
  let keys = Object.keys(one).filter((key) => one[key] !== undefined);
  let otherKeys = Object.keys(other).filter((key) => other[key] !== undefined);
  return keys.length == otherKeys.length && keys.every((key) => same(one[key], other[key]));
}

// tour/src/local-commits.ts
import { spawn } from "node:child_process";

// tour/src/git.ts
import { execFileSync } from "node:child_process";
var pinned = [
  "-c",
  "core.quotePath=false",
  "-c",
  "diff.noprefix=false",
  "-c",
  "diff.mnemonicPrefix=false",
  "-c",
  "diff.relative=false",
  "-c",
  "diff.suppressBlankEmpty=false",
  "-c",
  "diff.indentHeuristic=true",
  "-c",
  "log.showSignature=false",
  "-c",
  "color.ui=never"
];
var diffOptions = [
  "--no-ext-diff",
  "--no-textconv",
  "--no-color",
  "--no-renames",
  "--src-prefix=a/",
  "--dst-prefix=b/",
  "--inter-hunk-context=0",
  "--diff-algorithm=myers"
];

class GitError extends Error {
}
function openGit(repository) {
  function run(args, encoding = "utf8") {
    try {
      return execFileSync("git", ["-C", repository, ...pinned, ...args], {
        encoding,
        maxBuffer: 512 * 1024 * 1024,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1" },
        windowsHide: true
      });
    } catch (error) {
      let stderr = String(error.stderr ?? "").trim();
      throw new GitError(stderr || (error instanceof Error ? error.message : String(error)));
    }
  }
  let revision = (ref) => {
    if (ref.startsWith("-") || /\s/.test(ref))
      throw new GitError(`Not a ref: ${ref}`);
    return ref;
  };
  return {
    commit: (ref) => run(["show", "-s", "--no-patch", "--format=%H", `${revision(ref)}^{commit}`]).trim(),
    mergeBase: (one, other) => run(["merge-base", revision(one), revision(other)]).trim(),
    blob: (commit, path) => run(["show", "--no-textconv", `${revision(commit)}:${path}`], "buffer"),
    changes: (from, to) => parseRawChanges(run(["diff", ...diffOptions, "--raw", "--no-abbrev", "-z", revision(from), revision(to)])),
    diff: (from, to, path, context) => run(["diff", ...diffOptions, "--text", `-U${context}`, revision(from), revision(to), "--", path]),
    remoteUrl(name) {
      try {
        return run(["remote", "get-url", revision(name)]).trim() || undefined;
      } catch {
        return;
      }
    }
  };
}
function parseRawChanges(output) {
  let fields = output.split("\x00");
  let changes = new Map;
  for (let index = 0;index + 1 < fields.length; index += 2) {
    let [oldMode, newMode, , , status] = fields[index].replace(/^:/, "").split(" ");
    let kind = status?.[0];
    changes.set(fields[index + 1], {
      status: kind == "A" ? "added" : kind == "D" ? "deleted" : "modified",
      submodule: oldMode == "160000" || newMode == "160000"
    });
  }
  return changes;
}

// tour/src/local-commits.ts
function localCommits(repository, executable = "git") {
  let git = (args) => new Promise((resolve, reject) => {
    let child = spawn(executable, ["-C", repository, ...pinned, ...args], {
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", GIT_NO_LAZY_FETCH: "1" },
      windowsHide: true
    });
    let stdout = [];
    let stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout: Buffer.concat(stdout), stderr: Buffer.concat(stderr).toString("utf8").trim() }));
    child.stdin.end();
  });
  let succeeded = (run) => {
    if (run.code != 0)
      throw new GitError(run.stderr || `git exited with ${run.code}`);
    return run.stdout;
  };
  let sha = (value) => {
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(value))
      throw new GitError(`Not a commit: ${value}`);
    return value;
  };
  return {
    async missing(commits) {
      let found = await Promise.all(commits.map(async (commit) => {
        let run = await git(["show", "-s", "--format=%H", `${sha(commit)}^{commit}`]);
        if (run.code == 0)
          return true;
        if (/bad object|unknown revision|not a valid object|bad revision/i.test(run.stderr))
          return false;
        return succeeded(run) && true;
      }));
      return commits.filter((_, index) => !found[index]);
    },
    async mergeBase(one, other) {
      let run = await git(["merge-base", sha(one), sha(other)]);
      return run.code == 1 && !run.stderr ? undefined : succeeded(run).toString("utf8").trim();
    },
    async changes(from, to) {
      return parseRawChanges(succeeded(await git(["diff", ...diffOptions, "--raw", "--no-abbrev", "-z", sha(from), sha(to)])).toString("utf8"));
    },
    async read(commit, path) {
      let run = await git(["show", "--no-textconv", `${sha(commit)}:${path}`]);
      if (run.code != 0 && /does not exist in|exists on disk, but not in|bad object/i.test(run.stderr))
        return;
      return new Uint8Array(succeeded(run));
    }
  };
}

// tour/src/publish.ts
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

// tour/src/images.ts
function matchesScreenshot(bytes, screen) {
  let size = imageSize(bytes);
  return size != null && screen.image.endsWith(`.${size.type}`) && size.width == screen.width && size.height == screen.height;
}
function imageSize(bytes) {
  let view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let png = [137, 80, 78, 71, 13, 10, 26, 10];
  if (bytes.length >= 24 && png.every((byte, index) => bytes[index] == byte))
    return { type: "png", width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes[0] != 255 || bytes[1] != 216)
    return;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] != 255) {
      at++;
      continue;
    }
    let marker = bytes[at + 1];
    if (marker >= 192 && marker <= 207 && marker != 196 && marker != 200 && marker != 204)
      return { type: "jpg", width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    at += 2 + view.getUint16(at + 2);
  }
  return;
}

// tour/src/publish.ts
var github = "https://github.com";
var tourHost = "https://tour.laneway.dev";

class PublishError extends Error {
  problems;
  constructor(message, problems = []) {
    super(message);
    this.problems = problems;
  }
}

class PublishSignInRequired extends PublishError {
  page;
  code;
  constructor(message, page, code) {
    super(message);
    this.page = page;
    this.code = code;
  }
}
function tokensPath() {
  if (process.env.LANEWAY_TOUR_TOKENS)
    return process.env.LANEWAY_TOUR_TOKENS;
  let base = process.platform == "win32" ? process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local") : process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config");
  return join(base, "laneway-tour", "tokens.json");
}
async function signIn(address, options, publishing) {
  let instance = origin(address);
  return signedIn(instance, (await signInTo(instance, options, publishing, { choosing: true, waiting: true })).publishesTo);
}
function signedIn(instance, publishesTo) {
  if (publishesTo == instance)
    return `Signed in: tours publish to ${instance} from now on`;
  return `Signed in to ${instance}. Tours still publish to ${publishesTo}: name ${instance} with --to, adding --make-default to publish there from now on`;
}
async function publishTour(folder, to, publishing, options = {}) {
  let tour = parseTour(JSON.parse(readFileSync(join(folder, "tour.json"), "utf8")));
  if (!tour.ok)
    throw new PublishError("This isn't a tour to publish.", tour.problems);
  let instance = to == undefined ? defaultInstance(readSignIns()) : origin(to);
  let answer = await publishSnapshot(tour.value, folder, instance, publishing, options);
  record2(folder, answer.url, publishing);
  return answer;
}
async function publishSnapshot(tour, images, instance, publishing, options = {}) {
  if (!images && tour.screens.length)
    throw new PublishError("This tour is missing its screenshots.");
  let screens = Object.fromEntries(tour.screens.map((screen) => [screen.image, readScreenshot(images, screen)]));
  let body = JSON.stringify({ tour, screens });
  let response = await authorized(instance, publishing, options, (token) => fetch(`${instance}/api/tours`, {
    method: "POST",
    redirect: "error",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body
  }));
  let answer = await response.json();
  if (!response.ok || !answer.url)
    throw new PublishError(answer.error ?? `The instance answered ${response.status}.`, answer.problems);
  if (options.makeDefault) {
    let signIns = readSignIns();
    signIns.default = instance;
    writeSignIns(signIns);
  }
  return { url: answer.url, standing: answer.standing?.state ?? "checked" };
}
function readScreenshot(images, screen) {
  let bytes;
  try {
    bytes = typeof images == "string" ? readFileSync(join(images, screen.image)) : images.get(screen.image);
  } catch (error) {
    if (error.code != "ENOENT")
      throw error;
  }
  if (!bytes)
    throw new PublishError(`${screen.image} is missing. Restore it or update the tour and rebuild before publishing.`);
  if (!matchesScreenshot(bytes, screen))
    throw new PublishError(`${screen.image} has changed since the tour was built. Rebuild the tour before publishing.`);
  return Buffer.from(bytes).toString("base64");
}
async function unpublishTour(address, publishing, options = {}) {
  let id = URL.canParse(address) ? new URL(address).pathname.match(/^\/t\/([\w-]{22})$/)?.[1] : undefined;
  if (!id)
    throw new PublishError(`${address} isn't a published tour's address.`);
  let instance = origin(address);
  let response = await authorized(instance, publishing, options, (token) => fetch(`${instance}/api/tours/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${token}` } }));
  if (!response.ok) {
    let answer = await response.json().catch(() => ({}));
    throw new PublishError(answer.error ?? `The instance answered ${response.status}.`);
  }
}
function defaultInstance(signIns) {
  return signIns.default ?? tourHost;
}
function origin(address) {
  let url = URL.canParse(address) ? new URL(address) : undefined;
  if (!url || url.protocol != "https:" && url.protocol != "http:")
    throw new PublishError(`${address} isn't a web address.`);
  return url.origin;
}
function record2(folder, url, publishing) {
  let path = join(folder, "published.json");
  try {
    let kept = readJson(path);
    let addresses = Array.isArray(kept) ? kept : [];
    writeFileSync(path, `${JSON.stringify([...addresses, { url, publishedAt: new Date().toISOString() }], undefined, 2)}
`);
  } catch (error) {
    publishing.say(`Couldn't add its address to ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
async function signInTo(instance, options, publishing, { choosing, waiting }) {
  let config = await getJson(`${instance}/api/config`);
  let expected = origin(options.githubUrl ?? github);
  if (origin(config.githubUrl) != expected)
    throw new PublishError(`${instance} signs in at ${config.githubUrl}, not ${expected}. If that's your GitHub, add --github ${config.githubUrl}.`);
  let app = { clientId: config.clientId, githubUrl: expected };
  let tokens = await deviceFlow(instance, app, publishing, waiting);
  let signIns = readSignIns();
  signIns.instances[instance] = { ...app, ...tokens };
  delete signIns.begun[instance];
  writeSignIns(signIns);
  let current = defaultInstance(signIns);
  let question = `Publish tours to ${instance} from now on, instead of ${current}?`;
  let chosen = options.makeDefault || choosing && current != instance && !!publishing.ask && await publishing.ask(question, !signIns.default);
  if (chosen) {
    signIns = readSignIns();
    signIns.default = instance;
    writeSignIns(signIns);
  }
  return { access: tokens.access, publishesTo: chosen ? instance : current };
}
async function authorized(instance, publishing, options, send) {
  let response = await send(await token(instance, publishing, options, false));
  if (response.status == 401)
    response = await send(await token(instance, publishing, options, true));
  if (response.status == 401)
    response = await send(await signInAgain(instance, publishing, options));
  if (response.status == 401)
    throw new PublishError(`${instance} turned away your sign-in to GitHub.`);
  return response;
}
async function token(instance, publishing, options, renew) {
  let signIns = readSignIns();
  let kept = signIns.instances[instance];
  if (!kept?.clientId || !kept.githubUrl) {
    let { access, publishesTo } = await signInTo(instance, options, publishing, { choosing: true, waiting: !!publishing.ask });
    publishing.say(signedIn(instance, publishesTo));
    return access;
  }
  let now = Date.now();
  if (!renew && kept.expires > now + 60 * 1000)
    return kept.access;
  let renewed = kept.refresh && (kept.refreshExpires ?? 0) > now ? await exchange(kept, { grant_type: "refresh_token", refresh_token: kept.refresh }).catch(() => {
    return;
  }) : undefined;
  if (!renewed || "error" in renewed)
    return await signInAgain(instance, publishing, options);
  signIns.instances[instance] = { ...kept, ...renewed };
  writeSignIns(signIns);
  return renewed.access;
}
async function signInAgain(instance, publishing, options) {
  let kept = readSignIns().instances[instance];
  let again = { ...options, githubUrl: options.githubUrl ?? kept?.githubUrl };
  return (await signInTo(instance, again, publishing, { choosing: false, waiting: !!publishing.ask })).access;
}
async function deviceFlow(instance, app, publishing, waiting) {
  let kept = readSignIns().begun[instance];
  let begun = kept?.clientId == app.clientId && kept.githubUrl == app.githubUrl && kept.expires > Date.now() ? kept : await begin(app);
  let enter = `To publish tours to ${instance}, sign in to GitHub: open ${begun.page} and enter ${begun.code}`;
  if (begun != kept)
    keepBegun(instance, begun);
  if (waiting)
    publishing.say(enter);
  else if (begun != kept)
    throw new PublishSignInRequired(`${enter}, then run this again.`, begun.page, begun.code);
  while (begun.expires > Date.now()) {
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, begun.next - Date.now())));
    let granted = await exchange(begun, { device_code: begun.device, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
    if (!("error" in granted))
      return granted;
    if (granted.error != "authorization_pending" && granted.error != "slow_down") {
      keepBegun(instance, undefined);
      throw new PublishError(granted.error == "expired_token" ? expired(begun) : `GitHub didn't sign you in: ${granted.error}`);
    }
    if (granted.error == "slow_down")
      begun.interval = granted.interval ?? begun.interval + 5;
    begun.next = Date.now() + begun.interval * 1000;
    keepBegun(instance, begun);
    if (!waiting)
      throw new PublishSignInRequired(`GitHub is still waiting for the code. ${enter}, then run this again.`, begun.page, begun.code);
  }
  keepBegun(instance, undefined);
  throw new PublishError(expired(begun));
}
async function begin(app) {
  let code = await postForm(`${app.githubUrl}/login/device/code`, { client_id: app.clientId });
  let now = Date.now();
  let interval = code.interval ?? 5;
  return {
    ...app,
    device: code.device_code,
    code: code.user_code,
    page: code.verification_uri,
    expires: now + code.expires_in * 1000,
    interval,
    next: now + interval * 1000
  };
}
function expired(begun) {
  return `GitHub's code ${begun.code} expired before it was entered. Run this again for another.`;
}
function keepBegun(instance, begun) {
  let signIns = readSignIns();
  if (begun)
    signIns.begun[instance] = begun;
  else
    delete signIns.begun[instance];
  writeSignIns(signIns);
}
async function exchange(app, grant) {
  let granted = await postForm(`${app.githubUrl}/login/oauth/access_token`, { client_id: app.clientId, ...grant });
  if (!granted.access_token)
    return { error: granted.error ?? "no token", ...granted.interval ? { interval: granted.interval } : {} };
  let now = Date.now();
  return {
    access: granted.access_token,
    expires: granted.expires_in ? now + granted.expires_in * 1000 : Number.MAX_SAFE_INTEGER,
    ...granted.refresh_token ? { refresh: granted.refresh_token, refreshExpires: now + (granted.refresh_token_expires_in ?? 0) * 1000 } : {}
  };
}
async function getJson(url) {
  let response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok)
    throw new PublishError(`${url} answered ${response.status}: is it a tour-web instance?`);
  return await response.json();
}
async function postForm(url, fields) {
  let response = await fetch(url, { method: "POST", headers: { accept: "application/json" }, body: new URLSearchParams(fields) });
  if (!response.ok)
    throw new PublishError(`GitHub answered ${response.status} at ${url}.`);
  return await response.json();
}
function readSignIns() {
  let kept = readJson(tokensPath());
  return { default: kept?.default, instances: kept?.instances ?? {}, begun: kept?.begun ?? {} };
}
function writeSignIns(signIns) {
  let path = tokensPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(signIns), { mode: 384 });
  try {
    chmodSync(path, 384);
  } catch {}
}
function readJson(path) {
  try {
    return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  } catch {
    return;
  }
}

// tour/src/resolve.ts
import { readFileSync as readFileSync2 } from "node:fs";
import { isAbsolute, resolve as resolvePath } from "node:path";
function resolveTour(source, options) {
  if (options.web != null && !Tour.shape.repository.shape.url.safeParse(options.web).success)
    return { screenshots: [], problems: ["--web needs an HTTPS repository URL, such as https://github.com/owner/name."] };
  let git = options.git ?? openGit(options.repository);
  let problems = [];
  let screenshots = [];
  let report = (where) => (message) => problems.push(`${where}: ${message}`);
  let commit = (ref, where) => {
    try {
      return git.commit(ref);
    } catch (error) {
      report(where)(`${ref} isn't a commit here: ${message(error)}`);
      return;
    }
  };
  let baseSha = commit(source.base, "base");
  let heads = source.stack.map((pr, index) => commit(pr.head, `stack[${index}] ${stackLabel(stackKey(pr))}`));
  if (!baseSha || heads.some((head) => !head))
    return { screenshots, problems: [...new Set(problems)] };
  let web = options.web === null ? undefined : options.web ?? webRepository(git.remoteUrl(source.remote ?? "origin"));
  let entries = new Map;
  source.stack.forEach((pr, index) => {
    let key = stackKey(pr);
    let below = index == 0 ? { ref: source.base, sha: baseSha } : { ref: source.stack[index - 1].head, sha: heads[index - 1] };
    let head = { ref: pr.head, sha: heads[index] };
    if (entries.has(key))
      report(`stack[${index}]`)(`${stackLabel(key)} is in the stack twice`);
    if (pr.number == undefined) {
      if (/^(?:[0-9a-f]{7,64}|\d+|unchanged)$/i.test(pr.head) || /HEAD|[~^@:]/.test(pr.head))
        report(`stack[${index}]`)(`${pr.head}: a branch without a pull request is named by its head, so its head must be a branch's name`);
      if (pr.url)
        report(`stack[${index}]`)(`${pr.head}: a branch without a pull request has no page to link`);
    }
    try {
      let fork = git.mergeBase(below.sha, head.sha);
      entries.set(key, {
        key,
        head,
        base: { ref: below.ref, sha: fork },
        changes: git.changes(fork, head.sha)
      });
    } catch (error) {
      report(`stack[${index}] ${stackLabel(key)}`)(`its changes couldn't be read: ${message(error)}`);
    }
  });
  if (problems.length)
    return { screenshots, problems: [...new Set(problems)] };
  let top = heads.at(-1);
  let knownPr = (pr, where) => {
    if (pr != null && !entries.has(pr))
      report(where)(`${stackLabel(pr)} isn't in the stack`);
  };
  let files = new Map;
  function loadFile(path, pr, where) {
    let key = `${pr ?? "unchanged"}:${path}`;
    if (files.has(key))
      return files.get(key);
    let file;
    try {
      file = pr == undefined ? unchangedFile(key, path, where) : changedFile(key, path, pr, where);
    } catch (error) {
      report(where)(`${path} couldn't be read: ${message(error)}`);
    }
    files.set(key, file);
    return file;
  }
  function changedFile(key, path, pr, where) {
    let entry = entries.get(pr);
    if (!entry) {
      knownPr(pr, where);
      return;
    }
    let change = entry.changes.get(path);
    if (!change) {
      report(where)(`${path} isn't in ${stackLabel(pr)}'s diff`);
      return;
    }
    if (change.submodule) {
      report(where)(`${path} is a submodule, whose change a tour can't show`);
      return;
    }
    let status = change.status;
    let newBytes = status == "deleted" ? new Uint8Array : git.blob(entry.head.sha, path);
    let oldBytes = status == "added" ? new Uint8Array : git.blob(entry.base.sha, path);
    let sha = status == "deleted" ? entry.base.sha : entry.head.sha;
    let binary = diffUnset(path, attributesAt(sha, path)) || looksBinary(oldBytes) || looksBinary(newBytes);
    let newText = binary ? "" : decodeText(newBytes);
    let oldText = binary ? "" : decodeText(oldBytes);
    let newLines = splitLines(newText);
    let oldLines = splitLines(oldText);
    let rows = [];
    let patch;
    let stat;
    if (!binary) {
      rows = parseRows(git.diff(entry.base.sha, entry.head.sha, path, Math.max(oldLines.length, newLines.length, 3)));
      if (!rows.length && oldText == newText)
        rows = oldLines.map((text, index) => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text }));
      patch = git.diff(entry.base.sha, entry.head.sha, path, 3);
      stat = { added: rows.filter((row) => row.type == "add").length, removed: rows.filter((row) => row.type == "del").length };
      let rebuilt = (kept, lines) => kept.length == lines.length && kept.every((row, index) => row.text == lines[index]);
      if (!rebuilt(rows.filter((row) => row.type != "del"), newLines) || !rebuilt(rows.filter((row) => row.type != "add"), oldLines))
        report(where)(`${path}: the diff's rows don't rebuild the file`);
    }
    let record = {
      path,
      pr,
      sha,
      ...optional2("url", fileUrl(web, sha, path)),
      status,
      ...binary ? { binary } : { stat },
      ...optional2("patch", patch),
      hunkLines: patch ? parseRows(patch).flatMap((row) => row.newNo ? [row.newNo] : []) : []
    };
    return { key, path, status, oldLines, newLines, rows, record, text: status == "deleted" ? oldText : newText };
  }
  let attributeTexts = new Map;
  function attributesAt(commit, path) {
    let files = new Map;
    for (let folder of attributeFolders(path)) {
      let key = `${commit}:${folder}`;
      if (!attributeTexts.has(key)) {
        let text;
        try {
          text = decodeText(git.blob(commit, attributesPath(folder)));
        } catch {
          text = undefined;
        }
        attributeTexts.set(key, text);
      }
      let text = attributeTexts.get(key);
      if (text != null)
        files.set(folder, text);
    }
    return files;
  }
  function unchangedFile(key, path, where) {
    for (let entry of entries.values()) {
      if (entry.changes.has(path))
        report(where)(`${path} is shown unchanged, but ${stackLabel(entry.key)} changes it`);
    }
    let text = decodeText(git.blob(top, path));
    let lines = splitLines(text);
    let record = { path, sha: top, ...optional2("url", fileUrl(web, top, path)), status: "unchanged", hunkLines: [], contents: text };
    let rows = lines.map((line, index) => ({ type: "ctx", oldNo: index + 1, newNo: index + 1, text: line }));
    return { key, path, status: "unchanged", oldLines: lines, newLines: lines, rows, record, text };
  }
  let visible = new Map;
  function view(file, spec, where, defines = true) {
    let lines = visible.get(file.key) ?? new Set(file.record.hunkLines);
    if (defines)
      visible.set(file.key, lines);
    if (!spec?.length || file.record.binary)
      return { file: file.key };
    let focus = focusExcerpt(file, focusLines(file, spec, report(where)), report(where));
    if (defines) {
      for (let line of focus?.lines ?? [])
        lines.add(line);
    }
    return focus ? { file: file.key, focus } : { file: file.key };
  }
  let unique = (kind, ids) => {
    let seen = new Set;
    for (let id of ids) {
      if (seen.has(id))
        problems.push(`${kind} ${id} is defined twice`);
      seen.add(id);
    }
    return seen;
  };
  let laneIds = unique("lane", source.lanes.map((lane) => lane.id));
  let nodeIds = unique("node", source.nodes.map((node) => node.id));
  unique("stop", source.stops.map((stop) => stop.id));
  let screenIds = unique("screen", (source.screens ?? []).map((screen) => screen.id));
  let nodes = [];
  for (let { focus, ...node } of source.nodes) {
    let where = `node ${node.id}`;
    if (!laneIds.has(node.lane))
      report(where)(`unknown lane ${node.lane}`);
    knownPr(node.pr, where);
    let file = loadFile(node.path, node.pr, where);
    if (!file)
      continue;
    if (file.status != "unchanged" && /^(not changed|unchanged logic)/i.test(node.summary))
      report(where)("the summary leads with what didn't change, but the file has a diff");
    nodes.push(view(file, focus, where));
  }
  let nodeById = new Map(source.nodes.map((node) => [node.id, node]));
  let stops = [];
  for (let { focus, ...stop } of source.stops) {
    let where = `stop ${stop.id}`;
    knownPr(stop.pr, where);
    for (let id of stop.nodes) {
      if (!nodeIds.has(id))
        report(where)(`unknown node ${id}`);
      else if (!stop.key?.includes(id) && !stop.notes?.[id])
        report(where)(`${id} is collapsed but has no note`);
    }
    for (let id of stop.key ?? []) {
      if (!stop.nodes.includes(id))
        report(where)(`key file ${id} isn't one of its files`);
    }
    for (let [id, note] of Object.entries(stop.notes ?? {})) {
      let node = nodeById.get(id);
      if (!stop.nodes.includes(id))
        report(where)(`a note for ${id}, which isn't one of its files`);
      else if (node?.pr != null && /^not changed/i.test(note))
        report(where)(`the note for ${id} starts with what didn't change, but the file has a diff`);
    }
    for (let id of stop.screens ?? []) {
      if (!screenIds.has(id))
        report(where)(`unknown screen ${id}`);
    }
    let views = {};
    for (let [id, spec] of Object.entries(focus ?? {})) {
      let node = nodeById.get(id);
      if (!node || !stop.nodes.includes(id)) {
        report(where)(`focus for ${id}, which isn't one of its files`);
        continue;
      }
      let file = loadFile(node.path, node.pr, `${where} / ${id}`);
      if (file)
        views[id] = view(file, spec, `${where} / ${id}`);
    }
    stops.push(views);
  }
  let otherFiles = [];
  for (let { focus, ...other } of source.otherFiles ?? []) {
    let where = `other file ${other.path}`;
    knownPr(other.pr, where);
    let file = loadFile(other.path, other.pr, where);
    if (file)
      otherFiles.push(view(file, focus, where, false));
  }
  let documents = [];
  for (let { path, pr } of source.documents ?? []) {
    let where = `document ${path}`;
    knownPr(pr, where);
    let file = loadFile(path, pr, where);
    if (!file)
      continue;
    if (file.status == "deleted") {
      report(where)("a deleted document can't be shown");
      continue;
    }
    documents.push({ markdown: file.text, view: view(file, ["all"], where, false) });
  }
  for (let edge of source.edges ?? []) {
    if (!nodeIds.has(edge.from) || !nodeIds.has(edge.to))
      problems.push(`edge ${edge.from}→${edge.to}: unknown node`);
  }
  if (source.seam && !laneIds.has(source.seam.afterLane))
    problems.push(`seam: unknown lane ${source.seam.afterLane}`);
  if (source.overview.walkStart && !screenIds.has(source.overview.walkStart))
    problems.push(`overview: unknown screen ${source.overview.walkStart}`);
  if (!screenIds.size && !source.overview.noScreens)
    problems.push("overview: a tour without screens says why in noScreens");
  if (screenIds.size && source.overview.noScreens)
    problems.push("overview: noScreens says why there are no screens, but the tour has some");
  let screens = [];
  for (let screen of source.screens ?? []) {
    let where = `screen ${screen.id}`;
    for (let id of screen.path ?? []) {
      if (!nodeIds.has(id))
        report(where)(`unknown node ${id}`);
    }
    let from = isAbsolute(screen.image) ? screen.image : resolvePath(options.sourceDirectory, screen.image);
    let size;
    try {
      size = imageSize(readFileSync2(from));
    } catch (error) {
      report(where)(`its image couldn't be read: ${message(error)}`);
      continue;
    }
    if (!size) {
      report(where)("its image isn't a PNG or JPEG");
      continue;
    }
    if (!size.width || !size.height) {
      report(where)(`${screen.image} has zero width or height`);
      continue;
    }
    for (let hotspot of screen.hotspots ?? []) {
      if (hotspot.to && !screenIds.has(hotspot.to))
        report(where)(`unknown target ${hotspot.to}`);
      if (hotspot.x + hotspot.w > size.width || hotspot.y + hotspot.h > size.height)
        report(where)(`the hotspot "${hotspot.label}" runs past the ${size.width}×${size.height} screenshot`);
    }
    let image = source.version == 1 ? `screens/${screen.id}.${size.type}` : screen.image;
    if (!image.endsWith(`.${size.type}`))
      report(where)(`its image must end in .${size.type}`);
    screenshots.push({ from, to: image });
    screens.push({ width: size.width, height: size.height });
  }
  let symbols = {};
  for (let [key, lines] of visible) {
    let file = files.get(key);
    if (!file || isTestPath(file.path))
      continue;
    for (let line of [...lines].sort((a, b) => a - b)) {
      let name = definedName(file.newLines[line - 1] ?? "");
      if (!name)
        continue;
      let definitions = symbols[name] ??= [];
      if (!definitions.some((definition) => definition.file == key && definition.line == line))
        definitions.push({ file: key, line });
    }
  }
  for (let entry of entries.values()) {
    for (let [path, change] of entry.changes) {
      if (!change.submodule && !files.has(`${entry.key}:${path}`)) {
        let label = stackLabel(entry.key);
        problems.push(`${label} changes ${path}, which the tour doesn't show as ${label}'s: give it a node, an otherFiles entry, or a document with pr ${JSON.stringify(entry.key)}`);
      }
    }
  }
  if (problems.length)
    return { screenshots, problems: [...new Set(problems)] };
  let authored = TourSource.parse({
    ...source,
    format: tourFormat,
    version: tourVersion,
    screens: source.screens?.map((screen, index) => ({ ...screen, image: screenshots[index].to }))
  });
  let resolved = {
    sourceHash: sourceHash(authored),
    repository: optional2("url", web),
    base: baseSha,
    stack: source.stack.map(({ number, url, head }) => {
      let key = stackKey({ number, head });
      let entry = entries.get(key);
      let stats = [...files.values()].flatMap((file) => file?.record.pr == key && file.record.stat ? [file.record.stat] : []);
      return {
        head: entry.head.sha,
        base: entry.base.sha,
        ...optional2("url", number == undefined || url ? undefined : pullRequestUrl(web, number)),
        stat: {
          files: entry.changes.size,
          added: stats.reduce((sum, stat) => sum + stat.added, 0),
          removed: stats.reduce((sum, stat) => sum + stat.removed, 0)
        }
      };
    }),
    documents,
    nodes,
    stops,
    otherFiles,
    screens,
    files: Object.fromEntries([...files.values()].flatMap((file) => file ? [[file.key, file.record]] : [])),
    symbols
  };
  let document = { ...authored, resolved };
  let checked = parseTour(document, "build");
  return checked.ok ? { tour: checked.value, document, screenshots, problems } : { screenshots, problems: checked.problems.map((problem) => `resolved tour: ${problem}`) };
}
function optional2(key, value) {
  return value == undefined ? {} : { [key]: value };
}
function message(error) {
  return error instanceof Error ? error.message : String(error);
}

// tour/src/letters.ts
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

// tour/src/marks.ts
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

// tour/src/png.ts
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

// tour/src/walk.ts
var walkKeyword = "laneway-walk";
var walkVersion = 1;
var letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
var numberPattern = String.raw`\d+(?:\.\d+)?`;
var caption = new RegExp(String.raw`^\*\*(${numberPattern})\s*[·:–—-]\s*(.+?)\*\*\s*$`);
var note = new RegExp(String.raw`^\s*[-*+]\s+\*\*([A-Z])\*\*\s+(.+?)(?:\s*(?:→|->|=>)\s*\*\*(${numberPattern})\*\*)?\s*$`);
var areas = object({
  version: literal(walkVersion),
  areas: record(string2().regex(/^[A-Z]$/), object({ x: number2(), y: number2(), w: number2(), h: number2() }))
});
function writeWalk(source, read) {
  let problems = sourceProblems(source);
  let marked = problems.length ? [] : source.screens.map((screen) => markedScreenshot(screen, read));
  problems.push(...marked.flatMap((shot) => shot.ok ? [] : shot.problems));
  return problems.length ? { ok: false, problems } : {
    ok: true,
    value: {
      markdown: walkMarkdown(source),
      screenshots: marked.flatMap((shot, index) => shot.ok ? [{ fileName: fileName(source.screens[index]), bytes: shot.value }] : [])
    }
  };
}
function walkNumbers(screens) {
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
      ...hotspots.length > letters.length ? [`a walk letters at most ${letters.length} hotspots on a screen`] : [],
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
      let held = { version: walkVersion, areas: Object.fromEntries(marks.map(({ letter, ...area }) => [letter, area])) };
      return { ok: true, value: encodePng(shot, { [walkKeyword]: JSON.stringify(held) }) };
    }
  } catch (error) {
    return { ok: false, problems: [`${where}: its image couldn't be marked: ${error instanceof Error ? error.message : String(error)}`] };
  }
}
function walkMarkdown(source) {
  let numbers = walkNumbers(source.screens);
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

// tour/src/cli.ts
var usage = `Usage:
  laneway-tour build <tour.json> [--repo <dir>] [--out <dir>] [--web <url> | --no-web]
  laneway-tour check <tour.json> [--repo <dir>] [--web <url> | --no-web]
  laneway-tour verify <tour dir> [--repo <dir>]
  laneway-tour walk <tour.json> [--out <dir>]
  laneway-tour sign-in <url> [--github <url>] [--make-default]
  laneway-tour publish <tour dir> [--to <url>] [--github <url>] [--make-default]
  laneway-tour unpublish <tour url>
  laneway-tour schema [source | tour | walk]

build      Updates the resolved section of tour.json in place. Screenshots stay in screens/.
           Legacy sources still build into <source>.tour beside the source.
check      Reports what's wrong with the source, writing nothing.
verify     Checks a built tour against its commits in the repository.
walk       Writes a walk through the tour's screens for a pull request's description, into
           walk/ beside the file, or --out: walk.md, and each screen's PNG screenshot with a
           letter drawn beside every hotspot, which walk.md's notes go by. Laneway reads the
           walk back from the description. The file needs only the fields schema walk prints.
sign-in    Signs in to GitHub for a tour-web instance, such as https://tours.example.com, so
           you can publish to it: entering the code it gives at GitHub is how you agree to
           send tours there. In a terminal, it asks whether to make the instance your default.
publish    Publishes a built tour to your default tour-web instance, which is
           https://tour.laneway.dev until you choose another, or --to, prints its address,
           and adds it to published.json in the tour's folder. It signs in first to
           an instance you haven't signed in to, or whose sign-in has lapsed: in a terminal,
           as sign-in does; elsewhere, as when an agent runs it, it gives GitHub's code and
           ends, and publishes when run again once the code is entered.
unpublish  Deletes a tour you published, by its address.
schema     Prints the fields to write in tour.json, with "tour", the schema including resolved,
           or with "walk", the fields a walk is written from.

--repo          The repository the tour describes; the current directory by default.
--out           For build, exports a version 1 snapshot and its screenshots to a separate folder.
                For walk, the folder the walk is written to.
--web           The repository's page, such as https://github.com/owner/name, in place of its remote's.
--no-web        Links to no web pages, and reads no remote.
--to            The tour-web instance to publish to.
--github        The GitHub the instance signs in at, if it isn't https://github.com.
--make-default  Makes the instance your default without asking, when signing in or publishing.

Builds version ${tourVersion} tours and reads version 1 tours and sources.`;
async function main(args) {
  let parsed;
  try {
    parsed = parse5(args);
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
  if (command == "schema") {
    if (target != null && target != "source" && target != "tour" && target != "walk") {
      console.error(usage);
      return 2;
    }
    console.log(JSON.stringify(jsonSchema(target ?? "source"), undefined, 2));
    return 0;
  }
  if (command == "verify" && target && positionals.length == 2)
    return verify(target, values.repo);
  if (command == "walk" && target && positionals.length == 2)
    return walk(target, values.out);
  let signing = { githubUrl: values.github, makeDefault: values["make-default"] };
  if (command == "sign-in" && target && positionals.length == 2)
    return reported(() => signIn(target, signing, publishing));
  if (command == "publish" && target && positionals.length == 2) {
    return reported(async () => {
      let { url, standing } = await publishTour(resolve(target), values.to, publishing, signing);
      return standing == "unchecked" ? `${url}
(Not checked against its commits yet: GitHub doesn't have them all.)` : url;
    });
  }
  if (command == "unpublish" && target && positionals.length == 2) {
    return reported(async () => {
      await unpublishTour(target, publishing, signing);
      return `Deleted ${target}`;
    });
  }
  if (command != "build" && command != "check" || !target || positionals.length > 2) {
    console.error(usage);
    return 2;
  }
  let sourcePath = resolve(target);
  let sourceFile;
  let original;
  let input;
  try {
    sourceFile = realpathSync(sourcePath);
    original = readFileSync3(sourceFile, "utf8");
    input = JSON.parse(original);
  } catch (error) {
    console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  let source = parseSource(input);
  if (!source.ok)
    return failed(target, source.problems);
  let resolved = resolveTour(source.value, {
    repository: resolve(values.repo ?? "."),
    sourceDirectory: dirname2(sourcePath),
    web: values["no-web"] ? null : values.web?.replace(/\/+$/, "")
  });
  if (!resolved.tour || !resolved.document)
    return failed(target, resolved.problems);
  if (!resolved.tour.repository.url && !values["no-web"]) {
    console.error(`Note: ${target} links to no web pages, since its remote isn't on GitHub. That's fine; --web https://github.com/<owner>/<name> links them.`);
  }
  if (command == "check") {
    console.log(`${target}: no problems`);
    return 0;
  }
  try {
    let path = sourcePath;
    let json;
    if (source.value.version == tourVersion && values.out == undefined) {
      json = JSON.stringify({ ...input, resolved: resolved.document.resolved }, undefined, 2) + `
`;
      replaceFile(sourceFile, (temporary, mode) => {
        writeFileSync2(temporary, json, { flag: "wx", mode });
        if (realpathSync(path) != sourceFile || readFileSync3(sourceFile, "utf8") != original)
          throw new Error(`${path} changed during the build. Run build again.`);
      });
      if (basename(path) != "tour.json")
        console.error("Note: verify and publish look for tour.json in the folder you give them.");
    } else {
      let out = resolve(values.out ?? join2(dirname2(sourcePath), `${basename(sourcePath, extname(sourcePath))}.tour`));
      path = join2(out, "tour.json");
      json = JSON.stringify(resolved.tour);
      exportSnapshot(path, json, resolved.screenshots, dirname2(sourcePath));
    }
    let count = new Set(resolved.screenshots.map((shot) => shot.to)).size;
    console.log(`Wrote ${path}: ${Math.round(json.length / 1024)} KB, ${count} ${count == 1 ? "screenshot" : "screenshots"}`);
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
function replaceFile(path, write) {
  let existing = process.platform == "win32" ? undefined : lstatSync(path, { throwIfNoEntry: false });
  let mode = existing?.isFile() ? existing.mode & 511 : undefined;
  let temporary = join2(dirname2(path), `${randomUUID()}.tmp`);
  try {
    write(temporary, mode);
    if (mode != null)
      chmodSync2(temporary, mode);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
function exportSnapshot(path, json, screenshots, sourceDirectory) {
  let out = dirname2(path);
  let previous = readSnapshot(path);
  if (!previous && existsSync2(out) && readdirSync(out).length)
    throw new Error(`${out} holds something other than a tour snapshot. Choose an empty folder or a previous export.`);
  let screens = join2(out, "screens");
  let destination = lstatSync(screens, { bigint: true, throwIfNoEntry: false });
  let originals = statSync(join2(sourceDirectory, "screens"), { bigint: true, throwIfNoEntry: false });
  if (destination?.isSymbolicLink() || destination && originals && destination.dev == originals.dev && destination.ino == originals.ino)
    throw new Error(`${screens} must be a separate export folder to avoid replacing or deleting the original screenshots.`);
  mkdirSync2(screens, { recursive: true });
  for (let { from, to } of screenshots)
    replaceFile(join2(out, to), (temporary) => copyFileSync(from, temporary, constants.COPYFILE_EXCL));
  replaceFile(path, (temporary, mode) => writeFileSync2(temporary, json, { flag: "wx", mode }));
  let kept = new Set(screenshots.map((shot) => shot.to));
  let present = new Set(readdirSync(screens));
  for (let { image } of previous?.screens ?? []) {
    if (!kept.has(image) && present.has(basename(image)))
      rmSync(join2(out, image), { force: true });
  }
}
function readSnapshot(path) {
  try {
    let input = JSON.parse(readFileSync3(path, "utf8"));
    let parsed = input.version == 1 && parseTour(input);
    return parsed && parsed.ok ? parsed.value : undefined;
  } catch {
    return;
  }
}
function parse5(args) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      repo: { type: "string" },
      out: { type: "string" },
      web: { type: "string" },
      "no-web": { type: "boolean" },
      to: { type: "string" },
      github: { type: "string" },
      "make-default": { type: "boolean" },
      help: { type: "boolean", short: "h" }
    }
  });
}
function failed(target, problems) {
  console.error(`${target} has ${problems.length == 1 ? "a problem" : `${problems.length} problems`}:
  ${problems.join(`
  `)}`);
  return 1;
}
async function verify(target, repository = ".") {
  let tour;
  try {
    tour = parseTour(JSON.parse(readFileSync3(join2(resolve(target), "tour.json"), "utf8")));
  } catch (error) {
    console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (!tour.ok)
    return failed(target, tour.problems);
  let result = await checkTour(tour.value, localCommits(resolve(repository)));
  if (result.state == "mismatch")
    return failed(target, result.problems);
  if (result.state == "unchecked") {
    console.error(`${target}: not checked, since the repository doesn't have ${result.missing.join(", ")}`);
    return 3;
  }
  console.log(`${target}: matches its commits`);
  return 0;
}
function walk(target, out = join2(dirname2(resolve(target)), "walk")) {
  let source;
  try {
    source = parseWalkSource(JSON.parse(readFileSync3(resolve(target), "utf8")));
  } catch (error) {
    console.error(`${target}: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
  if (!source.ok)
    return failed(target, source.problems);
  let written = writeWalk(source.value, (image) => readFileSync3(resolve(dirname2(resolve(target)), image)));
  if (!written.ok)
    return failed(target, written.problems);
  let { markdown, screenshots } = written.value;
  mkdirSync2(out, { recursive: true });
  screenshots.forEach(({ fileName, bytes }) => writeFileSync2(join2(out, fileName), bytes));
  writeFileSync2(join2(out, "walk.md"), markdown);
  console.log(`Wrote ${join2(out, "walk.md")} and ${screenshots.length} marked ${screenshots.length == 1 ? "screenshot" : "screenshots"}`);
  return 0;
}
async function reported(act) {
  try {
    console.log(await act());
    return 0;
  } catch (error) {
    if (error instanceof PublishError && error.problems.length)
      return failed("The tour", [error.message, ...error.problems]);
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
var publishing = {
  say: (line) => console.error(line),
  ask: process.stdin.isTTY ? ask : undefined
};
async function ask(question, suggested) {
  let reader = createInterface({ input: process.stdin, output: process.stderr });
  reader.on("SIGINT", () => process.exit(130));
  let answer = await new Promise((resolve) => {
    reader.once("close", () => resolve(undefined));
    reader.question(`${question} ${suggested ? "[Y/n]" : "[y/N]"} `, resolve);
  });
  reader.close();
  let reply = answer?.trim();
  return reply == "" ? suggested : /^y(es)?$/i.test(reply ?? "");
}

// tour/src/main.ts
process.exitCode = await main(process.argv.slice(2));
