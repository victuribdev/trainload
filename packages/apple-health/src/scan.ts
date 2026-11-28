// Streaming start-tag scanner. Not a full XML parser: the Health export is
// machine-written, and we only need the attributes of a few elements.
// Skips the DOCTYPE (with its internal subset), comments, CDATA, processing
// instructions and end tags. Chunks may split a tag or a UTF-8 character.

export interface Tag {
  readonly name: string;
  readonly attrs: Readonly<Record<string, string>>;
}

export type Chunks = AsyncIterable<string | Uint8Array>;

export async function* scanTags(
  chunks: Chunks,
  names: ReadonlySet<string>,
): AsyncGenerator<Tag> {
  const decoder = new TextDecoder("utf-8");
  let buf = "";
  for await (const chunk of chunks) {
    buf +=
      typeof chunk === "string"
        ? chunk
        : decoder.decode(chunk, { stream: true });
    let i = 0;
    for (;;) {
      const open = buf.indexOf("<", i);
      if (open < 0) {
        i = buf.length;
        break;
      }
      const end = markupEnd(buf, open);
      if (end < 0) {
        i = open;
        break;
      }
      i = end;
      const c = buf.charCodeAt(open + 1);
      if (c === 47 || c === 33 || c === 63) continue; // "/", "!", "?"
      const tag = parseStartTag(buf.slice(open + 1, end - 1), names);
      if (tag) yield tag;
    }
    buf = buf.slice(i);
  }
  buf += decoder.decode();
  if (buf.trim() !== "") throw new Error("XML ends in the middle of a tag.");
}

/** Index just past the markup that starts at `open`, or -1 if incomplete. */
function markupEnd(buf: string, open: number): number {
  if (buf.startsWith("<!--", open)) return after(buf, "-->", open + 4);
  if (buf.startsWith("<![CDATA[", open)) return after(buf, "]]>", open + 9);
  if (buf.startsWith("<?", open)) return after(buf, "?>", open + 2);
  if (buf.startsWith("<!DOCTYPE", open)) return doctypeEnd(buf, open);
  // start tag, end tag or other declaration: first ">" outside quotes
  let quote = 0;
  for (let j = open + 1; j < buf.length; j++) {
    const c = buf.charCodeAt(j);
    if (quote !== 0) {
      if (c === quote) quote = 0;
    } else if (c === 34 || c === 39) quote = c;
    else if (c === 62) return j + 1;
  }
  // "<!--" or "<!DOCTYPE" may still be arriving
  return -1;
}

function after(buf: string, token: string, from: number): number {
  const k = buf.indexOf(token, from);
  return k < 0 ? -1 : k + token.length;
}

// The internal subset sits between [ and ].
function doctypeEnd(buf: string, open: number): number {
  let depth = 0;
  let quote = 0;
  for (let j = open + 9; j < buf.length; j++) {
    if (quote === 0 && buf.startsWith("<!--", j)) {
      const k = after(buf, "-->", j + 4);
      if (k < 0) return -1;
      j = k - 1;
      continue;
    }
    const c = buf.charCodeAt(j);
    if (quote !== 0) {
      if (c === quote) quote = 0;
    } else if (c === 34 || c === 39) quote = c;
    else if (c === 91) depth++;
    else if (c === 93) depth--;
    else if (c === 62 && depth === 0) return j + 1;
  }
  return -1;
}

const ATTR = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function parseStartTag(
  body: string,
  names: ReadonlySet<string>,
): Tag | undefined {
  let n = 0;
  while (n < body.length && !/[\s/]/.test(body[n] ?? "")) n++;
  const name = body.slice(0, n);
  if (!names.has(name)) return undefined;
  const attrs: Record<string, string> = {};
  for (const m of body.slice(n).matchAll(ATTR)) {
    const key = m[1];
    if (key !== undefined) attrs[key] = decodeEntities(m[2] ?? m[3] ?? "");
  }
  return { name, attrs };
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
};

function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, ref) => {
    if (ref.startsWith("#x"))
      return String.fromCodePoint(Number.parseInt(ref.slice(2), 16));
    if (ref.startsWith("#"))
      return String.fromCodePoint(Number.parseInt(ref.slice(1), 10));
    return NAMED[ref] ?? whole;
  });
}
