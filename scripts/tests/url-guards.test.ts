import assert from "node:assert/strict";
import { getSafeExternalUrl, isSafeInternalPath } from "../../src/lib/url";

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
