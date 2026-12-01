// The build's `minify` option (party-kit/build/public.mjs, buildPublic): the .js files of a listed
// folder are minified as they are copied, the license comment stays, other files are untouched.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildPublic } from "../build/public.mjs";

let dir;
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));

const SOURCE = `/**
 * @license
 * Copyright Somebody
 * SPDX-License-Identifier: MIT
 */
// a long explanation
export function  add( first,  second ) {
  const total = first + second;
  return total;
}
`;

function make() {
  dir = mkdtempSync(join(tmpdir(), "build-minify-"));
  const from = join(dir, "from");
  mkdirSync(join(from, "vendor"), { recursive: true });
  writeFileSync(join(from, "vendor", "lib.js"), SOURCE);
  writeFileSync(join(from, "vendor", "LICENSE"), "MIT\n");
  writeFileSync(join(from, "app.js"), SOURCE);
  return { from, out: join(dir, "out") };
}

describe("minify", () => {
  it("minifies the .js files of the listed folder only, and keeps the license comment", () => {
    const { from, out } = make();
    buildPublic({ out, entries: [{ from, to: "site" }], minify: ["site/vendor"] });
    const lib = readFileSync(join(out, "site/vendor/lib.js"), "utf8");
    expect(lib.length).toBeLessThan(SOURCE.length);
    expect(lib).toContain("SPDX-License-Identifier: MIT");
    expect(lib).not.toContain("a long explanation");
    expect(lib).toMatch(/export\{|export function/);
    expect(readFileSync(join(out, "site/vendor/LICENSE"), "utf8")).toBe("MIT\n");
    expect(readFileSync(join(out, "site/app.js"), "utf8")).toBe(SOURCE);
  });

  it("refuses a folder that is not in the build", () => {
    const { from, out } = make();
    expect(() => buildPublic({ out, entries: [{ from, to: "site" }], minify: ["site/nope"] })).toThrow(/Not a folder to minify/);
  });
});
