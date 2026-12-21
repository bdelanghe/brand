// The SVG sources under svg/ paint only with design-system tokens,
// var(--bs-color-*), and hold no literal colour (test/svg-colors.test.mjs).
// A browser loads an SVG used as a favicon, an <img> or a manifest icon in
// image mode, which fetches nothing outside the file: an @import of tokens.css
// never arrives there, and every var() would fall back to black. So the files
// the package ships under mark/ and lockup/ are generated from the sources,
// with each token replaced by its value from the generated tokens/tokens.css.
// They are derived like tokens.css is, never edited by hand; the test fails
// when a shipped file differs from what its source generates.
//
//   node tools/render-svg.mjs --write    regenerate every shipped SVG
//   node tools/render-svg.mjs --check    exit 1 if any shipped SVG is stale
//   node tools/render-svg.mjs <src.svg>  print one resolved SVG to stdout
//
// The lockup PNG is a render of the shipped lockup SVG:
//   resvg --skip-system-fonts --use-fonts-dir <IBM Plex TTFs> -w 1200 lockup/lockup-accent.svg out.png
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

// shipped path → source path
export const OUTPUTS = {
  "mark/mark-accent.svg": "svg/mark/mark-accent.svg",
  "mark/mark-on-accent.svg": "svg/mark/mark-on-accent.svg",
  "lockup/lockup-accent.svg": "svg/lockup/lockup-accent.svg",
};

function tokenValues() {
  const css = readFileSync(new URL("tokens/tokens.css", root), "utf8");
  return Object.fromEntries([...css.matchAll(/(--bs-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
}

export function resolve(src, from = "the source", tokens = tokenValues()) {
  let svg = src.replace(/\s*<style>@import url\("[^"]*tokens\.css"\);<\/style>/, "");
  svg = svg.replace(/var\((--bs-[\w-]+)\)/g, (_, name) => {
    if (!(name in tokens)) throw new Error(`render-svg: ${name} in ${from} is not defined in tokens.css`);
    return tokens[name];
  });
  // Name the source right after the root element, so nobody edits the output.
  return svg.replace(/(<svg\b[^>]*>)/, `$1\n  <!-- Generated from ${from} by tools/render-svg.mjs. Edit the source, then run npm run svg. -->`);
}

export function generate(out) {
  const from = OUTPUTS[out];
  return resolve(readFileSync(new URL(from, root), "utf8"), from);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [arg] = process.argv.slice(2);
  if (arg === "--write" || arg === "--check") {
    let stale = 0;
    for (const out of Object.keys(OUTPUTS)) {
      const want = generate(out);
      let have = "";
      try { have = readFileSync(new URL(out, root), "utf8"); } catch {}
      if (have === want) continue;
      if (arg === "--write") { writeFileSync(new URL(out, root), want); console.log(`wrote ${out}`); }
      else { console.error(`stale: ${out} differs from what ${OUTPUTS[out]} generates (run npm run svg)`); stale++; }
    }
    process.exit(stale ? 1 : 0);
  } else if (arg) {
    process.stdout.write(resolve(readFileSync(arg, "utf8"), arg));
  } else {
    console.error("usage: node tools/render-svg.mjs --write | --check | <src.svg>");
    process.exit(2);
  }
}
