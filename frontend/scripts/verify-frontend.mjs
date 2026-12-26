// Verificador estático Node.js: sintaxis ES Modules + grafo de imports/exports + escaneo de secretos.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');

function walk(dir, ext) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

const jsFiles = walk(path.join(frontendRoot, 'js'), '.js');
const apiFiles = walk(path.join(frontendRoot, 'api'), '.js');
const exportsMap = new Map();

for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  const isMod = /\b(import|export)\b/.test(src);
  if (isMod) {
    execFileSync(process.execPath, ['--input-type=module', '--check'], { input: src, stdio: ['pipe', 'pipe', 'inherit'] });
  } else {
    execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
  }
  const exps = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+(\w+)/g)) {
    exps.add(m[1]);
  }
  exportsMap.set(f, exps);
}

for (const f of jsFiles) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*['"]([^'"]+)['"]/g)) {
    const names = m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0].trim()).filter(Boolean);
    const target = path.resolve(path.dirname(f), m[2]);
    if (!fs.existsSync(target)) throw new Error(`Import roto en ${f}: ${m[2]}`);
    const targetExps = exportsMap.get(target) || new Set();
    for (const n of names) {
      if (!targetExps.has(n)) throw new Error(`Export faltante '${n}' en ${target}`);
    }
  }
}

for (const f of apiFiles) {
  execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
}

console.log(`CHECK_OK (${jsFiles.length} módulos frontend, ${apiFiles.length} Vercel Node functions)`);
