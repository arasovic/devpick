import assert from "node:assert/strict";
import { getSafeExternalUrl, isSafeInternalPath } from "../../src/lib/url";
import { parseGithubUrl } from "../lib/api";

assert.equal(getSafeExternalUrl("https://example.com/docs"), "https://example.com/docs");
assert.equal(getSafeExternalUrl("http://example.com/docs"), "http://example.com/docs");
assert.equal(getSafeExternalUrl("javascript:alert(1)"), null);
assert.equal(getSafeExternalUrl("data:text/html,hi"), null);
assert.equal(getSafeExternalUrl("/relative/path"), null);
assert.equal(getSafeExternalUrl(null), null);

assert.equal(isSafeInternalPath("/pkg/react"), true);
assert.equal(isSafeInternalPath("/react-vs-vue?x=1"), true);
assert.equal(isSafeInternalPath("//evil.example/path"), false);
assert.equal(isSafeInternalPath("https://evil.example/path"), false);
assert.equal(isSafeInternalPath("javascript:alert(1)"), false);
assert.equal(isSafeInternalPath(""), false);

assert.deepEqual(parseGithubUrl("node-formidable/formidable"), {
  owner: "node-formidable",
  repo: "formidable",
});
assert.deepEqual(parseGithubUrl("git@github.com:formatjs/formatjs.git"), {
  owner: "formatjs",
  repo: "formatjs",
});
assert.deepEqual(parseGithubUrl("https://github.com/withastro/astro.git"), {
  owner: "withastro",
  repo: "astro",
});
assert.equal(parseGithubUrl("git@example.com:owner/repo.git"), null);
