import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from 'fflate';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORES_VAULT_ROOT = path.join(ROOT_DIR, 'cores-vault');

export const WASM_CORE_SLUGS = [
  'fceumm',
  'snes9x',
  'genesis_plus_gx',
  'gambatte',
  'mgba',
  'handy',
  'mednafen_ngp',
  'mednafen_pce_fast',
  'fbalpha2012_cps1',
  'fbalpha2012_cps2',
  'fbneo',
  'mame2003_plus',
  'pcsx_rearmed',
];

const CORE_CDN_BASE =
  'https://cdn.jsdelivr.net/gh/arianrhodsandlot/retroarch-emscripten-build@v1.22.2/retroarch';

const BROWSER_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function isValidWasmFile(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (stat.size < 1024) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const header = Buffer.alloc(4);
    fs.readSync(fd, header, 0, 4, 0);
    // WebAssembly binary magic: \0asm
    return (
      header[0] === 0x00 &&
      header[1] === 0x61 &&
      header[2] === 0x73 &&
      header[3] === 0x6d
    );
  } finally {
    fs.closeSync(fd);
  }
}

function isValidJsFile(filePath) {
  if (!fs.existsSync(filePath)) return false;
  const stat = fs.statSync(filePath);
  if (stat.size < 1024) return false;
  const fd = fs.openSync(filePath, 'r');
  try {
    const snippet = Buffer.alloc(64);
    const read = fs.readSync(fd, snippet, 0, 64, 0);
    const text = snippet.subarray(0, read).toString('utf8').trimStart();
    return !text.startsWith('<');
  } finally {
    fs.closeSync(fd);
  }
}

async function fetchCore(slug) {
  const jsPath = path.join(CORES_VAULT_ROOT, `${slug}_libretro.js`);
  const wasmPath = path.join(CORES_VAULT_ROOT, `${slug}_libretro.wasm`);

  if (isValidJsFile(jsPath) && isValidWasmFile(wasmPath)) {
    const jsMb = (fs.statSync(jsPath).size / (1024 * 1024)).toFixed(2);
    const wasmMb = (fs.statSync(wasmPath).size / (1024 * 1024)).toFixed(2);
    console.log(`SKIP  ${slug} (already valid: js=${jsMb}MB, wasm=${wasmMb}MB)`);
    return { slug, status: 'cached' };
  }

  const zipUrl = `${CORE_CDN_BASE}/${slug}_libretro.zip`;
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(zipUrl, {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching ${zipUrl}`);
      }
      const zipBytes = new Uint8Array(await res.arrayBuffer());
      const unpacked = unzipSync(zipBytes);
      let wroteJs = false;
      let wroteWasm = false;

      for (const [entryName, data] of Object.entries(unpacked)) {
        const base = entryName.split('/').pop() || '';
        if (base === `${slug}_libretro.js`) {
          fs.writeFileSync(jsPath, Buffer.from(data));
          wroteJs = true;
        } else if (base === `${slug}_libretro.wasm`) {
          fs.writeFileSync(wasmPath, Buffer.from(data));
          wroteWasm = true;
        }
      }

      if (!wroteJs || !wroteWasm || !isValidJsFile(jsPath) || !isValidWasmFile(wasmPath)) {
        throw new Error(`Archive ${zipUrl} did not contain valid .js/.wasm binaries`);
      }

      const jsMb = (fs.statSync(jsPath).size / (1024 * 1024)).toFixed(2);
      const wasmMb = (fs.statSync(wasmPath).size / (1024 * 1024)).toFixed(2);
      console.log(`OK    ${slug} (js=${jsMb}MB, wasm=${wasmMb}MB)`);
      return { slug, status: 'downloaded' };
    } catch (err) {
      lastError = err;
      if (attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
  }
  throw lastError;
}

async function main() {
  fs.mkdirSync(CORES_VAULT_ROOT, { recursive: true });
  let totalBytes = 0;

  for (const slug of WASM_CORE_SLUGS) {
    await fetchCore(slug);
    totalBytes +=
      fs.statSync(path.join(CORES_VAULT_ROOT, `${slug}_libretro.js`)).size +
      fs.statSync(path.join(CORES_VAULT_ROOT, `${slug}_libretro.wasm`)).size;
  }

  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `\nAll ${WASM_CORE_SLUGS.length} Libretro WASM cores verified in cores-vault/ (${totalMb} MB total).`,
  );
}

main().catch((err) => {
  console.error('Failed to fetch Libretro WASM cores:', err);
  process.exit(1);
});
