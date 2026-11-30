import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MAX_BODY_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 128 * 1024;
const DEFAULT_PORT = 4319;
const DEFAULT_TIMEOUT_MS = 60_000;
const MAX_TIMEOUT_MS = 300_000;

function parseArgs(argv) {
  let dir = process.cwd();
  let port = DEFAULT_PORT;
  let token = '';

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dir' && argv[i + 1]) {
      dir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--port' && argv[i + 1]) {
      const parsed = Number(argv[i + 1]);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < 65536) {
        port = parsed;
      }
      i += 1;
    } else if (arg === '--token' && argv[i + 1]) {
      token = argv[i + 1];
      i += 1;
    }
  }

  return {
    dir,
    port,
    token: token || crypto.randomBytes(24).toString('hex'),
  };
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function isAuthorized(req, expectedToken) {
  const header = req.headers.authorization || '';
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const provided = header.slice(prefix.length);
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expectedToken, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function runShellCommand(cmd, cwd, timeoutMs) {
  return new Promise((resolve) => {
    const start = Date.now();
    const isWin = process.platform === 'win32';
    const shell = isWin ? process.env.ComSpec || 'cmd.exe' : process.env.SHELL || '/bin/sh';
    const shellArgs = isWin ? ['/d', '/s', '/c', cmd] : ['-lc', cmd];

    const child = spawn(shell, shellArgs, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PAGER: 'cat', CI: 'true' },
    });

    const outChunks = [];
    const errChunks = [];
    let outLen = 0;
    let errLen = 0;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
      setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already exited.
        }
      }, 1500);
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      if (outLen < MAX_OUTPUT_BYTES) {
        const slice = chunk.subarray(0, MAX_OUTPUT_BYTES - outLen);
        outChunks.push(slice);
        outLen += slice.length;
      }
    });

    child.stderr.on('data', (chunk) => {
      if (errLen < MAX_OUTPUT_BYTES) {
        const slice = chunk.subarray(0, MAX_OUTPUT_BYTES - errLen);
        errChunks.push(slice);
        errLen += slice.length;
      }
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        cmd,
        exitCode: code,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
        durationMs: Date.now() - start,
        timedOut,
      });
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        cmd,
        exitCode: 1,
        stdout: '',
        stderr: err.message,
        durationMs: Date.now() - start,
        timedOut: false,
      });
    });
  });
}

export function startBridgeServer(opts) {
  const cwd = path.resolve(opts.dir);
  if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
    throw new Error(`Directory does not exist: ${cwd}`);
  }

  const server = http.createServer(async (req, res) => {
    if (!isAuthorized(req, opts.token)) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      return;
    }

    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, cwd, pid: process.pid });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/exec') {
      try {
        const body = await readJsonBody(req);
        const cmd = typeof body.cmd === 'string' ? body.cmd.trim() : '';
        if (!cmd) {
          sendJson(res, 400, { ok: false, error: 'Missing cmd' });
          return;
        }
        const timeoutMs = Math.min(
          MAX_TIMEOUT_MS,
          Math.max(1000, Number(body.timeoutMs) || DEFAULT_TIMEOUT_MS),
        );
        const result = await runShellCommand(cmd, cwd, timeoutMs);
        sendJson(res, 200, { ok: true, result });
      } catch (err) {
        sendJson(res, 400, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    sendJson(res, 404, { ok: false, error: 'Not found' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, '127.0.0.1', () => {
      const addr = server.address();
      const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
      resolve({
        server,
        port: actualPort,
        url: `http://127.0.0.1:${actualPort}`,
        token: opts.token,
        cwd,
      });
    });
  });
}

const isCli =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  path.basename(process.argv[1]) === 'saddle-bridge.mjs';

if (isCli) {
  const parsed = parseArgs(process.argv.slice(2));
  startBridgeServer(parsed)
    .then((info) => {
      console.log('Saddle Terminal Bridge running:');
      console.log(`  URL:   ${info.url}`);
      console.log(`  Dir:   ${info.cwd}`);
      console.log(`  Token: ${info.token}`);
    })
    .catch((err) => {
      console.error('Failed to start Saddle Bridge:', err);
      process.exit(1);
    });
}
