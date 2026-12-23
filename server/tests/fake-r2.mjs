import { createServer } from "node:http";

// A stand-in for R2's S3 API that keeps files in memory. Also runs on its own for trying the page locally:
//   node tests/fake-r2.mjs 9100
export function createFakeR2({ now = Date.now } = {}) {
  const files = new Map();
  const requests = [];
  let failing = false;
  const xml = (value) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const key = decodeURIComponent(url.pathname).split("/").slice(2).join("/"); // /<bucket>/<key>
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    requests.push({ method: req.method, key });
    const deny = (status, code) => {
      res.writeHead(status, { "content-type": "application/xml" });
      res.end(`<Error><Code>${code}</Code></Error>`);
    };
    if (failing) return deny(500, "InternalError");
    if (!req.headers.authorization && !url.searchParams.get("X-Amz-Signature")) return deny(403, "AccessDenied");
    if (url.searchParams.get("X-Amz-SignedHeaders")?.includes("content-type") && !req.headers["content-type"]) return deny(403, "SignatureDoesNotMatch");

    if (req.method === "PUT") {
      files.set(key, { body: Buffer.concat(chunks), type: req.headers["content-type"], modified: now() });
      return res.end();
    }
    if (req.method === "DELETE") {
      files.delete(key);
      return res.writeHead(204).end();
    }
    if (!key) {
      // Two at a time, so paging is used.
      const prefix = url.searchParams.get("prefix") ?? "";
      const names = [...files.keys()].filter((name) => name.startsWith(prefix)).sort();
      const start = Number(url.searchParams.get("continuation-token") ?? 0);
      const page = names.slice(start, start + 2);
      const more = start + 2 < names.length;
      return res.end(
        `<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${start + 2}</NextContinuationToken>` : ""}` +
          page.map((n) => `<Contents><Key>${xml(n)}</Key><LastModified>${new Date(files.get(n).modified).toISOString()}</LastModified></Contents>`).join("") +
          "</ListBucketResult>",
      );
    }
    const file = files.get(key);
    if (!file) return deny(404, "NoSuchKey");
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), file.body.length - 1) : file.body.length - 1;
    res.writeHead(range ? 206 : 200, {
      "content-type": file.type,
      "content-length": end - start + 1,
      "accept-ranges": "bytes",
      ...(range && { "content-range": `bytes ${start}-${end}/${file.body.length}` }),
    });
    res.end(req.method === "HEAD" ? undefined : file.body.subarray(start, end + 1));
  });

  return {
    files,
    requests,
    fail: (value) => (failing = value),
    listen: (port = 0) => new Promise((done) => server.listen(port, "127.0.0.1", () => done(`http://127.0.0.1:${server.address().port}`))),
    close: () => new Promise((done) => (server.closeAllConnections(), server.close(done))),
  };
}

if (process.argv[1]?.endsWith("fake-r2.mjs")) console.log(await createFakeR2().listen(Number(process.argv[2] ?? 9100)));
