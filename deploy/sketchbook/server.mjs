// Standalone, loopback-only runner. No PMO assets, credentials, reverse proxy or storage.
import { createServer } from 'node:http'

export function createPreviewServer(parentOrigin) {
  const parent = new URL(parentOrigin)
  if (parent.origin !== parentOrigin || (parent.protocol !== 'https:' &&
      !(parent.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(parent.hostname)))) {
    throw new Error('PMO_ORIGIN must be one canonical HTTPS origin (HTTP loopback for development)')
  }
  const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; object-src 'none'; worker-src 'none'"
  const content = `<!doctype html><html><head><meta charset="utf-8"><title>Sketchbook</title>
<style>html,body,iframe{width:100%;height:100%;border:0;margin:0;display:block}</style></head><body><script>
const owner = ${JSON.stringify(parent.origin)};
function render(event) {
  if (window === parent || location.origin === owner || event.source !== parent || event.origin !== owner ||
      event.data?.type !== 'sketchbook:render' || typeof event.data.html !== 'string') return;
  window.removeEventListener('message', render);
  const frame = document.createElement('iframe');
  frame.title = 'Prototype';
  frame.sandbox = 'allow-scripts';
  frame.referrerPolicy = 'no-referrer';
  frame.srcdoc = \`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}; frame-src 'none'; connect-src 'none'"><meta name="referrer" content="no-referrer">\` + event.data.html;
  document.body.append(frame);
  parent.postMessage('sketchbook:mounted', owner);
}
window.addEventListener('message', render);
</script></body></html>`
  return createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== '/') { res.writeHead(404).end(); return }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), payment=()',
      'Content-Security-Policy': `${policy}; frame-src 'self'; frame-ancestors ${parent.origin}`,
    }).end(content)
  })
}

if (import.meta.main) {
  createPreviewServer(process.env.PMO_ORIGIN).listen(Number(process.env.PORT ?? 4174), '127.0.0.1')
}
