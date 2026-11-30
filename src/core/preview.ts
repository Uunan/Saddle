import type { ProjectFS } from '../fs/project-fs';
import { resolveLocalAssetRef } from './checker';

export const PREVIEW_ERROR_MESSAGE_TYPE = 'SADDLE_PREVIEW_ERROR';

const ERROR_CAPTURE_SNIPPET = `<script>
(function(){
  function send(msg){
    try { window.parent.postMessage({ type: '${PREVIEW_ERROR_MESSAGE_TYPE}', message: String(msg) }, '*'); } catch (e) {}
  }
  window.addEventListener('error', function(e){
    send((e.message || 'Script error') + (e.lineno ? ' (line ' + e.lineno + ')' : ''));
  });
  window.addEventListener('unhandledrejection', function(e){
    var r = e.reason;
    send('Unhandled promise rejection: ' + (r && r.message ? r.message : String(r)));
  });
  var origErr = console.error;
  console.error = function(){
    var parts = [];
    for (var i = 0; i < arguments.length; i++) { parts.push(String(arguments[i])); }
    send(parts.join(' '));
    return origErr.apply(console, arguments);
  };
})();
</script>`;

function extractAttr(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i');
  const m = attrs.match(re);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}

function escapeInlineScript(code: string): string {
  return code.replace(/<\/script/gi, '<\\/script');
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/style/gi, '<\\/style');
}

async function replaceAsync(
  input: string,
  regex: RegExp,
  replacer: (...args: string[]) => Promise<string>,
): Promise<string> {
  const matches = Array.from(input.matchAll(regex));
  if (matches.length === 0) return input;
  let out = '';
  let lastIdx = 0;
  for (const m of matches) {
    const start = m.index ?? 0;
    out += input.slice(lastIdx, start);
    out += await replacer(...m);
    lastIdx = start + m[0].length;
  }
  out += input.slice(lastIdx);
  return out;
}

export async function buildPreviewBundleHtml(
  fs: ProjectFS,
  entryHtml = 'index.html',
): Promise<{ html: string; warnings: string[] }> {
  const warnings: string[] = [];
  let html = await fs.readText(entryHtml);

  // Inline local <link rel="stylesheet" href="...">
  html = await replaceAsync(html, /<link\b([^>]*?)\/?>/gi, async (full, attrs = '') => {
    const rel = extractAttr(attrs, 'rel');
    const href = extractAttr(attrs, 'href');
    if (!href || (rel && rel.toLowerCase() !== 'stylesheet')) {
      return full;
    }
    try {
      const resolved = resolveLocalAssetRef(entryHtml, href);
      if (!resolved) return full;
      const css = await fs.readText(resolved);
      return `<style data-saddle-href="${resolved}">\n${escapeInlineStyle(css)}\n</style>`;
    } catch {
      warnings.push(`Missing stylesheet: ${href}`);
      return full;
    }
  });

  // Inline local <script src="..."></script>
  html = await replaceAsync(
    html,
    /<script\b([^>]*?)>([\s\S]*?)<\/script>/gi,
    async (full, attrs = '') => {
      const src = extractAttr(attrs, 'src');
      if (!src) return full;
      try {
        const resolved = resolveLocalAssetRef(entryHtml, src);
        if (!resolved) return full;
        const js = await fs.readText(resolved);
        const typeAttr = extractAttr(attrs, 'type');
        const typeStr = typeAttr ? ` type="${typeAttr}"` : '';
        return `<script${typeStr} data-saddle-src="${resolved}">\n${escapeInlineScript(js)}\n</script>`;
      } catch {
        warnings.push(`Missing script: ${src}`);
        return full;
      }
    },
  );

  // Inline local SVG <img src="...svg">
  html = await replaceAsync(html, /<img\b([^>]*?)>/gi, async (full, attrs = '') => {
    const src = extractAttr(attrs, 'src');
    if (!src || !src.toLowerCase().endsWith('.svg')) return full;
    try {
      const resolved = resolveLocalAssetRef(entryHtml, src);
      if (!resolved) return full;
      const svg = await fs.readText(resolved);
      const dataUri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      return full.replace(src, dataUri);
    } catch {
      warnings.push(`Missing SVG image: ${src}`);
      return full;
    }
  });

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (headTag) => `${headTag}\n${ERROR_CAPTURE_SNIPPET}`);
  } else {
    html = `${ERROR_CAPTURE_SNIPPET}\n${html}`;
  }

  return { html, warnings };
}
