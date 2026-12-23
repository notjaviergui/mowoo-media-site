import { createHash, createHmac } from "node:crypto";

// Just enough of Cloudflare R2's S3 API for review links, signed with AWS Signature Version 4.
// https://developers.cloudflare.com/r2/api/s3/

const REGION = "auto";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
const encode = (value) => encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const encodePath = (path) => path.split("/").map(encode).join("/");
const amzDate = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");

function signature({ method, path, query, headers, payloadHash, date, region, secret }) {
  const names = Object.keys(headers).sort();
  const canonical = [
    method,
    path,
    Object.keys(query).sort().map((key) => `${encode(key)}=${encode(query[key])}`).join("&"),
    ...names.map((name) => `${name}:${headers[name]}`),
    "",
    names.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${date.slice(0, 8)}/${region}/s3/aws4_request`;
  const key = [date.slice(0, 8), region, "s3", "aws4_request"].reduce(hmac, `AWS4${secret}`);
  return createHmac("sha256", key).update(["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n")).digest("hex");
}

// A link that works for `expires` seconds without any key. Headers given here must be sent exactly as signed.
export function presign({ method, url, headers = {}, expires, accessKeyId, secret, region = REGION, now = Date.now() }) {
  const { origin, host, pathname } = new URL(url);
  const date = amzDate(now);
  const signed = { host, ...headers };
  const query = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${date.slice(0, 8)}/${region}/s3/aws4_request`,
    "X-Amz-Date": date,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": Object.keys(signed).sort().join(";"),
  };
  const sig = signature({ method, path: pathname, query, headers: signed, payloadHash: "UNSIGNED-PAYLOAD", date, region, secret });
  return `${origin}${pathname}?${Object.keys(query).map((key) => `${key}=${encode(query[key])}`).join("&")}&X-Amz-Signature=${sig}`;
}

// The headers for a request this server sends itself.
export function authorize({ method, url, query = {}, headers = {}, body = "", accessKeyId, secret, region = REGION, now = Date.now() }) {
  const { host, pathname } = new URL(url);
  const date = amzDate(now);
  const payloadHash = sha256(body);
  const signed = { host, ...headers, "x-amz-content-sha256": payloadHash, "x-amz-date": date };
  const sig = signature({ method, path: pathname, query, headers: signed, payloadHash, date, region, secret });
  const { host: _, ...sent } = signed;
  return {
    ...sent,
    authorization:
      `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${date.slice(0, 8)}/${region}/s3/aws4_request,` +
      `SignedHeaders=${Object.keys(signed).sort().join(";")},Signature=${sig}`,
  };
}

const unescapeXml = (value) =>
  value.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" })[name]);
const tag = (xml, name) => {
  const match = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return match ? unescapeXml(match[1]) : "";
};

export function createR2(config, { fetch: fetchImpl = fetch, now = Date.now } = {}) {
  const base = `${config.r2Endpoint || `https://${config.r2AccountId}.r2.cloudflarestorage.com`}/${encode(config.r2Bucket)}`;
  const auth = { accessKeyId: config.r2AccessKeyId, secret: config.r2SecretAccessKey };
  const urlFor = (key) => (key ? `${base}/${encodePath(key)}` : base);

  async function send(method, key, { query = {}, headers = {}, body, missing = false } = {}) {
    const url = urlFor(key);
    const search = Object.keys(query).map((name) => `${encode(name)}=${encode(query[name])}`).join("&");
    const response = await fetchImpl(search ? `${url}?${search}` : url, {
      method,
      headers: authorize({ method, url, query, headers, body, now: now(), ...auth }),
      body,
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return response;
    if (missing && response.status === 404) return null;
    // The code only ("AccessDenied", "SignatureDoesNotMatch"): the rest can quote the request.
    const code = tag(await response.text().catch(() => ""), "Code");
    throw new Error(`R2 ${method} failed: HTTP ${response.status}${code ? ` ${code}` : ""}`);
  }

  return {
    async put(key, body, type = "application/json") {
      await send("PUT", key, { body, headers: { "content-type": type } });
    },
    async get(key) {
      const response = await send("GET", key, { missing: true });
      return response ? response.text() : null;
    },
    // The file's size in bytes, or null when it isn't there.
    async size(key) {
      const response = await send("HEAD", key, { missing: true });
      return response ? Number(response.headers.get("content-length")) : null;
    },
    async delete(key) {
      await send("DELETE", key, { missing: true });
    },
    async list(prefix) {
      const found = [];
      let token = "";
      do {
        const query = { "list-type": "2", prefix, ...(token && { "continuation-token": token }) };
        const xml = await (await send("GET", "", { query })).text();
        for (const [, entry] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
          found.push({ key: tag(entry, "Key"), modified: Date.parse(tag(entry, "LastModified")) });
        }
        token = tag(xml, "IsTruncated") === "true" ? tag(xml, "NextContinuationToken") : "";
      } while (token);
      return found;
    },
    downloadUrl: (key, expires) => presign({ method: "GET", url: urlFor(key), expires, now: now(), ...auth }),
    uploadUrl: (key, type, expires) =>
      presign({ method: "PUT", url: urlFor(key), headers: { "content-type": type }, expires, now: now(), ...auth }),
  };
}
