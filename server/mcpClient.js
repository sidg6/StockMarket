// A small MCP "Streamable HTTP" client with no dependencies.
// NSE specifics: both content types must be accepted, sessions are stateful
// (Mcp-Session-Id), and the server rejects DELETE, so sessions are never closed.

const PROTOCOL_VERSION = '2025-06-18';
const TRANSIENT_STATUS = [408, 429, 500, 502, 503, 504];

export class McpError extends Error {
  constructor(message, { status, code, transient = false } = {}) {
    super(message);
    this.name = 'McpError';
    this.status = status;
    this.code = code;
    this.transient = transient;
  }
}

export class McpClient {
  #url;
  #timeoutMs;
  #session = null;
  #protocol = null;
  #ready = null;
  #tools = null;
  #id = 0;

  constructor(url, { timeoutMs = 30000 } = {}) {
    this.#url = url;
    this.#timeoutMs = timeoutMs;
  }

  connect() {
    this.#ready ??= this.#handshake().catch((err) => {
      this.#ready = null;
      throw err;
    });
    return this.#ready;
  }

  async #handshake() {
    const { result, headers } = await this.#send('initialize', {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'breakout-desk', version: '1.0.0' },
    }, { fresh: true });
    this.#session = headers.get('mcp-session-id');
    this.#protocol = result.protocolVersion ?? PROTOCOL_VERSION;
    const res = await this.#post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    await res.arrayBuffer().catch(() => {});
  }

  async #post(message, { fresh = false } = {}) {
    const session = fresh ? null : this.#session;
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'User-Agent': 'breakout-desk/1.0',
    };
    if (session) headers['Mcp-Session-Id'] = session;
    if (this.#protocol && !fresh) headers['MCP-Protocol-Version'] = this.#protocol;

    let res;
    try {
      res = await fetch(this.#url, {
        method: 'POST',
        headers,
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (err) {
      const why = err.cause?.code ?? err.name;
      throw new McpError(`Could not reach ${new URL(this.#url).host} (${why})`, { transient: true });
    }
    if (res.ok) return res;

    const body = await res.text().catch(() => '');
    const error = new McpError(`NSE server returned HTTP ${res.status}`, {
      status: res.status,
      transient: TRANSIENT_STATUS.includes(res.status),
    });
    error.sessionLost = Boolean(session) && (res.status === 404 || (res.status === 400 && /session/i.test(body)));
    throw error;
  }

  async #send(method, params, options) {
    const id = ++this.#id;
    const res = await this.#post({ jsonrpc: '2.0', id, method, params }, options);
    const message = await readReply(res, id);
    if (message.error) throw new McpError(message.error.message ?? 'Request failed', { code: message.error.code });
    return { result: message.result, headers: res.headers };
  }

  async request(method, params) {
    const connection = this.connect();
    await connection;
    try {
      return (await this.#send(method, params)).result;
    } catch (err) {
      if (!err.sessionLost) throw err;
      if (this.#ready === connection) this.#ready = null; // only the first failure reconnects
      await this.connect();
      return (await this.#send(method, params)).result;
    }
  }

  listTools() {
    this.#tools ??= (async () => {
      const all = [];
      let cursor;
      do {
        const page = await this.request('tools/list', cursor ? { cursor } : {});
        all.push(...(page.tools ?? []));
        cursor = page.nextCursor;
      } while (cursor);
      return all;
    })().catch((err) => {
      this.#tools = null;
      throw err;
    });
    return this.#tools;
  }

  async callTool(name, args) {
    return parseToolResult(await this.request('tools/call', { name, arguments: args }), name);
  }
}

async function readReply(res, id) {
  try {
    if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) return await readSse(res, id);
    const body = await res.json();
    const message = Array.isArray(body) ? body.find((m) => m.id === id) : body;
    if (!message) throw new McpError('NSE reply did not match the request');
    return message;
  } catch (err) {
    if (err instanceof McpError) throw err;
    throw new McpError(`NSE reply could not be read (${err.name})`, { transient: true });
  }
}

async function readSse(res, id) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = done ? '' : events.pop();
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n');
      const message = tryJson(data);
      if (message?.id === id) {
        reader.cancel().catch(() => {});
        return message;
      }
    }
    if (done) throw new McpError('NSE closed the stream without a reply', { transient: true });
  }
}

function tryJson(text) {
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Tool replies are JSON inside a text block, sometimes followed by a disclaimer. */
export function parseToolResult(result, name = 'tool') {
  const texts = (result?.content ?? []).filter((c) => c.type === 'text').map((c) => c.text);
  if (result?.isError) throw new McpError(texts.join(' ') || `${name} failed`);

  let payload;
  for (const text of texts) {
    payload = tryJson(text);
    if (payload === undefined) {
      const start = text.search(/[[{]/);
      const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
      if (start >= 0 && end > start) payload = tryJson(text.slice(start, end + 1));
    }
    if (payload !== undefined) break;
  }
  if (payload === undefined) {
    const s = result?.structuredContent;
    payload = s && Object.keys(s).join() === 'result' ? s.result : (s ?? texts.join('\n'));
  }
  if (payload && typeof payload === 'object' && payload.error) {
    const e = payload.error;
    throw new McpError(typeof e === 'string' ? e : (e.message ?? `${name} returned an error`));
  }
  return payload;
}
