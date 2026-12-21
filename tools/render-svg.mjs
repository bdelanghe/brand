// Resolve an SVG's design-system colours for a renderer that cannot read CSS
// custom properties (resvg, image pipelines). The SVG sources hold no literal
// colours (test/svg-colors.test.mjs); this reads the values from the generated
// tokens/tokens.css, substitutes every var(--bs-…), drops the @import, and writes
// the resolved SVG to stdout. It fails on any token tokens.css does not define.
//
//   node tools/render-svg.mjs lockup/lockup-accent.svg > /tmp/lockup.svg
//   resvg --skip-system-fonts --use-fonts-dir <IBM Plex TTFs> -w 1200 /tmp/lockup.svg lockup/lockup-accent-1200.png
import { readFileSync } from "node:fs";

const [file] = process.argv.slice(2);
if (!file) { console.error("usage: node tools/render-svg.mjs <file.svg>"); process.exit(2); }
const css = readFileSync(new URL("../tokens/tokens.css", import.meta.url), "utf8");
const tokens = Object.fromEntries([...css.matchAll(/(--bs-[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
let svg = readFileSync(file, "utf8").replace(/\s*<style>@import url\("[^"]*tokens\.css"\);<\/style>/, "");
svg = svg.replace(/var\((--bs-[\w-]+)\)/g, (_, name) => {
  if (!(name in tokens)) { console.error(`render-svg: ${name} is not defined in tokens.css`); process.exit(1); }
  return tokens[name];
});
process.stdout.write(svg);
