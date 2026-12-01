// The build's reading of which modules a page loads (party-kit/build/public.mjs, moduleGraph and
// roomMakingPages): small made-up sites, including the cases a regular expression got wrong.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BOT_CHECK_MODULE, moduleGraph, roomMakingPages, withModulePreloads } from "../build/public.mjs";

let out;
afterEach(() => out && rmSync(out, { recursive: true, force: true }));

/** A site in a fresh folder: the kit's bot check, plus `files` (site path -> text). */
function site(files) {
  out = mkdtempSync(join(tmpdir(), "module-graph-"));
  for (const [path, text] of Object.entries({ [BOT_CHECK_MODULE]: "export const botCheck = 1;\n", ...files })) {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), text);
  }
  return out;
}
const page = (main) => ({ "p/index.html": '<!doctype html><script type="module" src="main.js"></script>', "p/main.js": main });
const reaches = (dir, options) => moduleGraph(dir, join(dir, "p/index.html"), options).includes(join(dir, BOT_CHECK_MODULE));

describe("reading what a page loads", () => {
  it("(a) finds an import after a string holding /* and before a later */ comment", () => {
    expect(reaches(site(page('const GLOB = "/rooms/*";\nimport("/party-kit/client/bot-check.js");\n/** done */\n')))).toBe(true);
  });

  it("(b) finds a static import after a regular expression holding \\/*", () => {
    expect(reaches(site(page('const re = /a\\/*b/;\nimport { botCheck } from "/party-kit/client/bot-check.js";\n/** x */\n')))).toBe(true);
  });

  it("(c) finds import() of a template literal with no substitution", () => {
    expect(reaches(site(page("import(`/party-kit/client/bot-check.js`);\n")))).toBe(true);
  });

  it("follows re-exports, export *, relative paths, inline module scripts and the page's import map", () => {
    expect(reaches(site(page('export { botCheck } from "/party-kit/client/bot-check.js";\n')))).toBe(true);
    expect(reaches(site({ ...page('export * from "./lib.js";\n'), "p/lib.js": 'import "../party-kit/client/bot-check.js";\n' }))).toBe(true);
    expect(reaches(site({ "p/index.html": '<script type="module">import "/party-kit/client/bot-check.js"</script>' }))).toBe(true);
    const mapped = {
      "p/index.html": '<script type="importmap">{ "imports": { "kit/": "/party-kit/client/" } }</script><script type="module" src="main.js"></script>',
      "p/main.js": 'import { botCheck } from "kit/bot-check.js";\n',
    };
    expect(reaches(site(mapped))).toBe(true);
  });

  it("never takes an import named in a comment or a string for one", () => {
    expect(reaches(site(page('// import "/party-kit/client/bot-check.js";\n/* import("/party-kit/client/bot-check.js") */\nconst s = \'import "/party-kit/client/bot-check.js"\';\n')))).toBe(false);
  });

  it("cannot tell what a computed import() loads: it fails, naming the file, unless the file is on the allow list", () => {
    for (const main of ['const m = "bot-check"; import("/party-kit/client/" + m + ".js");\n', "const m = 'bot-check'; import(`/party-kit/client/${m}.js`);\n"]) {
      const dir = site(page(main));
      expect(() => reaches(dir), main).toThrow(/Cannot tell what p\/main\.js loads with import\(\)/);
      expect(() => roomMakingPages(dir)).toThrow(/p\/main\.js/);
      // On the list it is known, and not followed.
      expect(reaches(dir, { computedImports: ["p/main.js"] })).toBe(false);
    }
  });

  it("starts from a module as well as a page", () => {
    const dir = site({ "v/view.js": 'import "/party-kit/client/bot-check.js";\n' });
    expect(moduleGraph(dir, join(dir, "v/view.js")).includes(join(dir, BOT_CHECK_MODULE))).toBe(true);
  });
});

describe("module preloads", () => {
  const files = {
    "p/index.html": '<!doctype html>\n<html><head><title>x</title><script type="module" src="main.js"></script></head><body></body></html>',
    "p/main.js": 'import { a } from "./a.js";\nconst later = () => import("./later.js");\nconst computed = (n) => import("./" + n + ".js");\n',
    "p/a.js": 'import "/p/b.js";\nexport const a = 1;\n',
    "p/b.js": "export const b = 1;\n",
    "p/later.js": "export const later = 1;\n",
  };
  const names = (dir, graph) => graph.map((f) => f.slice(dir.length + 1)).sort();

  it("leaves import() out of the graph when asked, computed ones included", () => {
    const dir = site(files);
    const home = join(dir, "p/index.html");
    expect(names(dir, moduleGraph(dir, home, { computedImports: ["p/main.js"], dynamic: false }))).toEqual(["p/a.js", "p/b.js", "p/main.js"]);
    expect(names(dir, moduleGraph(dir, home, { computedImports: ["p/main.js"] }))).toEqual(["p/a.js", "p/b.js", "p/later.js", "p/main.js"]);
    // Without dynamic: false the computed one is refused, as before; with it nothing is asked.
    expect(() => moduleGraph(dir, home)).toThrow(/Cannot tell/);
    expect(() => moduleGraph(dir, home, { dynamic: false })).not.toThrow();
  });

  it("puts a modulepreload link for each module loaded for certain into the head, and nothing for the rest", () => {
    const dir = site(files);
    const html = withModulePreloads(dir, join(dir, "p/index.html"));
    const links = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)" \/>/g)].map((m) => m[1]).sort();
    expect(links).toEqual(["/p/a.js", "/p/b.js", "/p/main.js"]);
    expect(html.indexOf("modulepreload")).toBeLessThan(html.indexOf("</head>"));
    expect(html).not.toContain("later.js");
  });

  it("leaves a page with no module script as it is", () => {
    const dir = site({ "p/index.html": "<html><head></head><body></body></html>" });
    expect(withModulePreloads(dir, join(dir, "p/index.html"))).toBe("<html><head></head><body></body></html>");
  });
});
