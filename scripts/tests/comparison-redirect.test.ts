import assert from "node:assert/strict";
import { onRequest } from "../../functions/_middleware";

const origin = "https://dp.arasmehmet.com";
const builtPages = new Set(["/redux-vs-zustand", "/fuse.js-vs-minisearch"]);

function createContext(
  path: string,
  options: { method?: string; existing?: Set<string>; status?: number } = {}
) {
  const assetRequests: string[] = [];
  const existing = options.existing ?? builtPages;
  const context = {
    request: new Request(`${origin}${path}`, { method: options.method ?? "GET" }),
    next: async () => {
      const pathname = new URL(path, origin).pathname;
      const status = options.status ?? (existing.has(pathname) ? 200 : 404);
      return new Response(status === 200 ? "page" : "not found", {
        status,
        headers: { "content-type": "text/html" },
      });
    },
    env: {
      ASSETS: {
        fetch: async (input: Request | string | URL) => {
          const pathname = new URL(input instanceof Request ? input.url : input).pathname;
          assetRequests.push(pathname);
          return new Response(null, { status: existing.has(pathname) ? 200 : 404 });
        },
      },
    },
  };
  return { context: context as never, assetRequests };
}

const reverse = await onRequest(createContext("/zustand-vs-redux").context);
assert.equal(reverse.status, 301);
assert.equal(reverse.headers.get("location"), "/redux-vs-zustand");
assert.equal(reverse.headers.get("x-content-type-options"), "nosniff");

const trailingSlash = await onRequest(createContext("/zustand-vs-redux/").context);
assert.equal(trailingSlash.status, 301);
assert.equal(trailingSlash.headers.get("location"), "/redux-vs-zustand");

const withQuery = await onRequest(createContext("/zustand-vs-redux?ref=hn&x=1").context);
assert.equal(withQuery.status, 301);
assert.equal(withQuery.headers.get("location"), "/redux-vs-zustand?ref=hn&x=1");

const head = await onRequest(createContext("/zustand-vs-redux", { method: "HEAD" }).context);
assert.equal(head.status, 301);
assert.equal(head.headers.get("location"), "/redux-vs-zustand");

const dottedSlug = await onRequest(createContext("/minisearch-vs-fuse.js").context);
assert.equal(dottedSlug.status, 301);
assert.equal(dottedSlug.headers.get("location"), "/fuse.js-vs-minisearch");

const canonical = createContext("/redux-vs-zustand");
const canonicalResponse = await onRequest(canonical.context);
assert.equal(canonicalResponse.status, 200);
assert.equal(canonicalResponse.headers.get("location"), null);
assert.deepEqual(canonical.assetRequests, []);

const unknown = createContext("/left-pad-vs-right-pad");
const unknownResponse = await onRequest(unknown.context);
assert.equal(unknownResponse.status, 404);
assert.equal(unknownResponse.headers.get("location"), null);
assert.equal(await unknownResponse.text(), "not found");
assert.deepEqual(unknown.assetRequests, ["/right-pad-vs-left-pad"]);

const everythingExists = new Set(["/a-vs-b", "/b-vs-a", "/pkg/b-vs-a"]);
const nestedPath = createContext("/pkg/a-vs-b", { existing: everythingExists, status: 404 });
const nestedResponse = await onRequest(nestedPath.context);
assert.equal(nestedResponse.status, 404);
assert.deepEqual(nestedPath.assetRequests, []);

const packagePage = createContext("/pkg/fuse.js", { existing: everythingExists, status: 200 });
const packageResponse = await onRequest(packagePage.context);
assert.equal(packageResponse.status, 200);
assert.equal(await packageResponse.text(), "page");
assert.deepEqual(packagePage.assetRequests, []);

const tripleSlug = createContext("/a-vs-b-vs-c", { existing: everythingExists, status: 404 });
assert.equal((await onRequest(tripleSlug.context)).status, 404);
assert.deepEqual(tripleSlug.assetRequests, []);

const post = createContext("/b-vs-a", { method: "POST", existing: everythingExists, status: 404 });
assert.equal((await onRequest(post.context)).status, 404);
assert.deepEqual(post.assetRequests, []);
