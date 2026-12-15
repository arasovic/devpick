import assert from "node:assert/strict";
import { readBoundedBody } from "../../functions/lib/bounded-body";

const limit = 1_024;
const url = "https://dp.arasmehmet.com/api/feedback";

function streamedRequest(chunks: Uint8Array[], onCancel: () => void = () => {}): Request {
  let index = 0;
  return new Request(url, {
    method: "POST",
    body: new ReadableStream<Uint8Array>({
      pull(controller) {
        if (index < chunks.length) controller.enqueue(chunks[index++]);
        else controller.close();
      },
      cancel: onCancel,
    }),
    duplex: "half",
  } as RequestInit);
}

const atLimit = await readBoundedBody(streamedRequest([new Uint8Array(limit)]), limit);
assert.equal(atLimit?.size, limit);

const atLimitWithLength = await readBoundedBody(
  new Request(url, {
    method: "POST",
    headers: { "content-length": String(limit) },
    body: "x".repeat(limit),
  }),
  limit
);
assert.equal(atLimitWithLength?.size, limit);

assert.equal(
  await readBoundedBody(
    new Request(url, {
      method: "POST",
      headers: { "content-length": String(limit + 1) },
      body: "x".repeat(limit + 1),
    }),
    limit
  ),
  null
);

let cancelled = false;
const overLimit = await readBoundedBody(
  streamedRequest([new Uint8Array(limit), new Uint8Array(1), new Uint8Array(limit)], () => {
    cancelled = true;
  }),
  limit
);
assert.equal(overLimit, null);
assert.equal(cancelled, true);

const missingBody = await readBoundedBody(new Request(url, { method: "POST" }), limit);
assert.notEqual(missingBody, null);
assert.equal(missingBody?.size, 0);
