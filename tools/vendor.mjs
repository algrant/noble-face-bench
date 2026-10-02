// Copy browser builds of runtime dependencies into viewer/vendor so the page
// works offline and publishes without a CDN.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'viewer', 'vendor');
mkdirSync(out, { recursive: true });
const files = [
  ['polygon-clipping', 'dist/polygon-clipping.umd.min.js'],
  ['three', 'build/three.min.js'],
];
for (const [pkg, file] of files) {
  const src = join(root, 'node_modules', pkg, file);
  copyFileSync(src, join(out, file.split('/').pop()));
}
console.log(`vendored ${files.map(f => f[0]).join(', ')} into viewer/vendor`);
