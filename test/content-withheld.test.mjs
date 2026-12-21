import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The tagline token held the same sentence as bdelanghe/site's basics.headline, which is
// withheld until Bobby signs his own words for it. It is withheld here at the source, so
// the brand package and every reader of content/strings.json (site build, cards.yml) drop
// it together. Re-add it only with his signed words.
test("content/strings.json carries no tagline until his words are signed", () => {
  const strings = JSON.parse(readFileSync(new URL("../content/strings.json", import.meta.url), "utf8"));
  assert.equal("tagline" in strings, false);
  const schema = JSON.parse(readFileSync(new URL("../content/strings.schema.json", import.meta.url), "utf8"));
  assert.equal(schema.required.includes("tagline"), false);
});

// description and thesis are agent-written lines with no sign from Bobby. They are
// withheld at the source for the same reason; each returns only with his signed words.
for (const key of ["description", "thesis"]) {
  test(`content/strings.json carries no ${key} until his words are signed`, () => {
    const strings = JSON.parse(readFileSync(new URL("../content/strings.json", import.meta.url), "utf8"));
    assert.equal(key in strings, false);
    const schema = JSON.parse(readFileSync(new URL("../content/strings.schema.json", import.meta.url), "utf8"));
    assert.equal(schema.required.includes(key), false);
  });
}
