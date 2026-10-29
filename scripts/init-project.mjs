#!/usr/bin/env node
// init-project.mjs — Scaffolding script para skeleton_base
// Uso: node scripts/init-project.mjs --name "MiProyecto" --domain saas

import { execSync } from 'node:child_process';
import { cpSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

const SKELETON_DIR = resolve(import.meta.dirname, '..');

const VALID_DOMAINS = ['saas', 'ecommerce', 'blog', 'services', 'education'];
const VALID_FEATURES = ['cms', 'push', 'notifications'];
const VALID_DOMAIN_BLOCKS = ['profiles'];
const EXCLUDED_DIRS = ['.git', 'node_modules', '.next', 'production_artifacts', '.engram', 'coverage'];

const USAGE = `Uso: node scripts/init-project.mjs --name <nombre> [opciones]

Opciones:
  --name <string>          Nombre del proyecto (obligatorio, kebab-case o camelCase)
  --domain <pattern>       Dominio: saas | ecommerce | blog | services | education (default: none)
  --lang <code>            Idioma (default: es)
  --timezone <tz>          Timezone IANA (default: UTC)
  --features <list>        CSV de features: cms,push,notifications (default: all)
  --domain-block <name>    Domain block opcional: profiles (default: none)
  --target <path>          Directorio destino (default: ./<name>)
  --from-blueprint <json>  Archivo answers.json del blueprint
  --dry-run                Solo muestra qué haría, sin escribir
  --help                   Muestra este mensaje`;

function log(step, msg) {
  console.log(`  ${step} ${msg}`);
}

function parseArgs(argv) {
  const args = { features: 'all', lang: 'es', timezone: 'UTC', domain: 'none', explicit: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case '--help':
        args.help = true;
        break;
      case '--dry-run':
        args.dryRun = true;
        break;
      case '--name':
        args.name = argv[++i];
        args.explicit.add('name');
        break;
      case '--domain':
        args.domain = argv[++i];
        args.explicit.add('domain');
        break;
      case '--lang':
        args.lang = argv[++i];
        args.explicit.add('lang');
        break;
      case '--timezone':
        args.timezone = argv[++i];
        args.explicit.add('timezone');
        break;
      case '--features':
        args.features = argv[++i];
        args.explicit.add('features');
        break;
      case '--domain-block':
        args.domainBlock = argv[++i];
        args.explicit.add('domainBlock');
        break;
      case '--target':
        args.target = argv[++i];
        args.explicit.add('target');
        break;
      case '--from-blueprint':
        args.fromBlueprint = argv[++i];
        break;
      default:
        if (arg.startsWith('--')) {
          console.error(`❌ Argumento desconocido: ${arg}\n`);
          console.error(USAGE);
          process.exit(1);
        }
    }
  }
  return args;
}

function validateName(name) {
  if (!name || typeof name !== 'string' || name.trim() === '') {
    return 'El nombre es obligatorio y debe ser un string no vacío';
  }
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(name)) {
    return 'El nombre solo puede contener letras, números y guiones (kebab-case o camelCase)';
  }
  return null;
}

function loadBlueprint(file) {
  if (!file) return null;
  const raw = readFileSync(resolve(file), 'utf8');
  return JSON.parse(raw);
}

function applyBlueprint(args, blueprint) {
  if (!blueprint) return args;
  const out = { ...args };
  const pick = (key, value) => {
    if (value !== undefined && value !== null && value !== '' && !out.explicit.has(key)) out[key] = value;
  };
  pick('name', blueprint.Q1);
  pick('domain', blueprint.Q3);
  if (blueprint.Q5) {
    pick('lang', blueprint.Q5.lang);
    pick('timezone', blueprint.Q5.timezone);
  }
  if (Array.isArray(blueprint.Q6) && blueprint.Q6.length > 0) pick('features', blueprint.Q6.join(','));
  pick('domainBlock', blueprint.Q16);
  return out;
}

function toPackageName(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

function toTitle(name) {
  return name
    .replace(/[-_]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function copySkeleton(target) {
  const entries = readdirSafe(SKELETON_DIR);
  mkdirSync(target, { recursive: true });
  for (const entry of entries) {
    if (EXCLUDED_DIRS.includes(entry)) continue;
    const src = join(SKELETON_DIR, entry);
    const dest = join(target, entry);
    cpSync(src, dest, { recursive: true });
  }
}

function readdirSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function patchPackageJson(target, name) {
  const pkgPath = join(target, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  pkg.name = toPackageName(name);
  writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
}

function patchLayout(target, name, lang) {
  const layoutPath = join(target, 'app', 'layout.tsx');
  if (!existsSync(layoutPath)) return;
  let content = readFileSync(layoutPath, 'utf8');
  const title = toTitle(name);
  content = content.replace(/title:\s*'[^']*'/, `title: '${title}'`);
  content = content.replace(/description:\s*'[^']*'/, `description: '${title} — plataforma construida sobre skeleton_base.'`);
  content = content.replace(/<html lang="[^"]*">/, `<html lang="${lang}">`);
  writeFileSync(layoutPath, content);
}

function patchApiDocs(target, name) {
  const specPath = join(target, 'lib', 'api-docs', 'spec.ts');
  if (!existsSync(specPath)) return;
  let content = readFileSync(specPath, 'utf8');
  content = content.replace(/title:\s*'[^']*'/, `title: '${toTitle(name)} API'`);
  writeFileSync(specPath, content);
}

function generateEnvLocal(target, timezone) {
  const examplePath = join(target, '.env.example');
  const envPath = join(target, '.env.local');
  if (!existsSync(examplePath)) return;
  let content = readFileSync(examplePath, 'utf8');
  content = content.replace(/^APP_TIMEZONE=.*$/m, `APP_TIMEZONE=${timezone}`);
  content = `# Generado por init-project\n${content}`;
  writeFileSync(envPath, content);
}

function run(cmd, opts = {}) {
  try {
    return execSync(cmd, { stdio: 'pipe', ...opts }).toString();
  } catch (err) {
    if (opts.graceful) {
      console.warn(`  ⚠️  ${opts.warnMsg || 'Comando falló, continuando...'}`);
      return null;
    }
    throw err;
  }
}

function gitInit(target) {
  run(`git init -q`, { cwd: target });
  run(`git add -A`, { cwd: target });
  run(`git commit -q -m "chore: init desde skeleton_base"`, {
    cwd: target,
    graceful: true,
    warnMsg: 'git commit falló (¿git user configurado?). El proyecto se creó igualmente.',
  });
}

// ── Domain blocks inyectables (blueprint/templates/domain-blocks/<name>/) ──

const DOMAIN_BLOCKS_DIR = join(SKELETON_DIR, 'blueprint', 'templates', 'domain-blocks');

/** Inline de @@SNIPPET:archivo@@ con líneas `import ...` stripadas (op registry-schema). */
function inlineSnippet(blockDir, text) {
  return text.replace(/@@SNIPPET:([^@]+)@@/g, (_, file) => {
    const src = readFileSync(join(blockDir, file), 'utf8');
    return src.split('\n').filter((line) => !line.startsWith('import ')).join('\n');
  });
}

/** Primera línea substantiva de un snippet (marcador idempotente del op append). */
function snippetMarker(snippet) {
  return snippet.split('\n').find((line) => line.trim() && !line.trim().startsWith('//')) ?? snippet;
}

/**
 * Aplica una op de anchors.json sobre el target.
 * Semántica: replace (find exacto × expectCount), replaceAll (idem con expectCount fijo),
 * append (EOF). Find ausente + replace ya presente → skip "aplicado".
 * Find ausente + replace ausente → error fatal con id-op y archivo (drift del target).
 */
function applyDomainBlockOp(target, op, blockDir) {
  const filePath = join(target, op.file);
  if (op.type === 'append') {
    const snippet = readFileSync(join(blockDir, op.snippet), 'utf8');
    let content = existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
    if (content.includes(snippetMarker(snippet))) {
      log('⏭️ ', `op ${op.id}: ya aplicada, omitiendo`);
      return;
    }
    if (content && !content.endsWith('\n')) content += '\n';
    writeFileSync(filePath, content + snippet + (snippet.endsWith('\n') ? '' : '\n'));
    return;
  }
  if (!existsSync(filePath)) {
    console.error(`❌ Inyección abortada: falta ${op.file} (op ${op.id})`);
    process.exit(1);
  }
  const content = readFileSync(filePath, 'utf8');
  const replacement = inlineSnippet(blockDir, op.replace);
  const expect = op.expectCount ?? 1;
  const count = content.split(op.find).length - 1;
  if (count === 0) {
    if (content.includes(replacement)) {
      log('⏭️ ', `op ${op.id}: ya aplicada, omitiendo`);
      return;
    }
    console.error(`❌ Inyección abortada: ancla no encontrada en ${op.file} (op ${op.id}).`);
    console.error(`   El target no contiene el texto esperado (drift). Actualizá anchors.json o el target.`);
    process.exit(1);
  }
  if (count !== expect) {
    console.error(`❌ Inyección abortada: ancla "${op.id}" aparece ${count} veces en ${op.file} (esperaba ${expect}).`);
    process.exit(1);
  }
  writeFileSync(filePath, content.split(op.find).join(replacement));
}

/**
 * Inyecta un domain block sobre el target usando anchors.json como fuente única.
 * Idempotencia: si el registry del target ya contiene el block → skip total.
 * Tras aplicar copies+ops marca `.validation/injected` (guard del drift guard en clon).
 */
function injectDomainBlock(target, name, { dryRun = false } = {}) {
  const blockDir = join(DOMAIN_BLOCKS_DIR, name);
  const anchorsPath = join(blockDir, 'anchors.json');
  if (!existsSync(anchorsPath)) {
    console.error(`❌ Domain block desconocido: "${name}". Válidos: ${VALID_DOMAIN_BLOCKS.join(', ')}`);
    process.exit(1);
  }
  const anchors = JSON.parse(readFileSync(anchorsPath, 'utf8'));

  if (dryRun) {
    console.log(`  🔍 Dry-run: inyección de domain block "${name}":`);
    for (const copy of anchors.copies) console.log(`  🔍 Dry-run: copiar ${copy.from} → ${copy.to}`);
    for (const op of anchors.ops) console.log(`  🔍 Dry-run: op ${op.id} (${op.type}) → ${op.file}`);
    if (anchors.seed) console.log(`  🔍 Dry-run: seed graceful → npx tsx ${anchors.seed}`);
    return;
  }

  const registryPath = join(target, 'lib', 'marketing', 'schemas', 'blocks.ts');
  if (existsSync(registryPath) && readFileSync(registryPath, 'utf8').includes(name === 'profiles' ? 'profile_grid' : name)) {
    log('⏭️ ', `domain block "${name}" ya inyectado, omitiendo`);
    return;
  }

  for (const copy of anchors.copies) {
    const to = join(target, copy.to);
    mkdirSync(dirname(to), { recursive: true });
    cpSync(join(blockDir, copy.from), to);
  }
  log('✅ ', `Domain block "${name}": ${anchors.copies.length} archivos copiados`);

  for (const op of anchors.ops) {
    applyDomainBlockOp(target, op, blockDir);
  }
  log('✅ ', `Domain block "${name}": ${anchors.ops.length} operaciones aplicadas`);

  mkdirSync(join(target, '.validation'), { recursive: true });
  writeFileSync(
    join(target, '.validation', 'injected'),
    JSON.stringify({ block: name, injectedAt: new Date().toISOString() }, null, 2) + '\n'
  );
}

/** Warn (no aborta): el último entry del _journal.json es nuevo y el SQL trae enum+tabla del block. */
function verifyDomainBlockMigration(target) {
  try {
    const journal = JSON.parse(readFileSync(join(target, 'drizzle', 'meta', '_journal.json'), 'utf8'));
    const last = journal.entries[journal.entries.length - 1];
    const sql = readFileSync(join(target, 'drizzle', `${last.tag}.sql`), 'utf8');
    const ok = sql.includes("ADD VALUE 'profile_grid'") && sql.includes('CREATE TABLE "domain_profiles"');
    if (!ok) console.warn('  ⚠️  La migración generada no contiene profile_grid/domain_profiles — corré manual: pnpm run db:generate');
  } catch (err) {
    console.warn(`  ⚠️  No se pudo verificar la migración generada (${err.message}) — corré manual: pnpm run db:generate`);
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    console.log(USAGE);
    process.exit(0);
  }

  let blueprint = null;
  try {
    blueprint = loadBlueprint(args.fromBlueprint);
  } catch (err) {
    console.error(`❌ No se pudo leer --from-blueprint: ${err.message}`);
    process.exit(1);
  }

  const finalArgs = applyBlueprint(args, blueprint);

  const nameError = validateName(finalArgs.name);
  if (nameError) {
    console.error(`❌ ${nameError}\n`);
    console.error(USAGE);
    process.exit(1);
  }

  if (finalArgs.domain !== 'none' && !VALID_DOMAINS.includes(finalArgs.domain)) {
    console.error(`❌ Dominio inválido: "${finalArgs.domain}". Válidos: ${VALID_DOMAINS.join(', ')}`);
    process.exit(1);
  }

  const features = finalArgs.features === 'all'
    ? VALID_FEATURES
    : finalArgs.features.split(',').map((f) => f.trim()).filter(Boolean);
  for (const f of features) {
    if (!VALID_FEATURES.includes(f)) {
      console.error(`❌ Feature inválida: "${f}". Válidas: ${VALID_FEATURES.join(', ')}`);
      process.exit(1);
    }
  }

  if (finalArgs.domainBlock && !VALID_DOMAIN_BLOCKS.includes(finalArgs.domainBlock)) {
    console.error(`❌ Domain block inválido: "${finalArgs.domainBlock}". Válidos: ${VALID_DOMAIN_BLOCKS.join(', ')}`);
    process.exit(1);
  }

  const name = finalArgs.name.trim();
  const target = resolve(finalArgs.target || `./${name}`);

  console.log(`📋 init-project: Creando proyecto "${toTitle(name)}"...`);

  const targetPopulated = existsSync(target) && readdirSafe(target).length > 0;
  if (targetPopulated) {
    const looksLikeClone = existsSync(join(target, 'package.json')) && existsSync(join(target, 'lib', 'db', 'schema.ts'));
    if (finalArgs.domainBlock && looksLikeClone) {
      // Modo inyección-only (H8): clon existente + --domain-block explícito.
      log('💉 ', `Inyectando domain block "${finalArgs.domainBlock}" sobre el clon existente...`);
      injectDomainBlock(target, finalArgs.domainBlock, { dryRun: Boolean(finalArgs.dryRun) });
      console.log(finalArgs.dryRun ? '  ✅ Dry-run de inyección completado. Nada fue escrito.' : `  ✅ Domain block inyectado en ${target}`);
      process.exit(0);
    }
    console.error(`❌ Ya existe. Elige otro nombre o --target diferente`);
    process.exit(1);
  }

  if (finalArgs.dryRun) {
    console.log(`  🔍 Dry-run: se copiaría skeleton → ${target}`);
    console.log(`  🔍 Dry-run: package.json name → ${toPackageName(name)}`);
    console.log(`  🔍 Dry-run: layout title → ${toTitle(name)}`);
    console.log(`  🔍 Dry-run: api-docs title → ${toTitle(name)} API`);
    console.log(`  🔍 Dry-run: .env.local (APP_TIMEZONE=${finalArgs.timezone})`);
    if (finalArgs.domainBlock) injectDomainBlock(target, finalArgs.domainBlock, { dryRun: true });
    console.log(`  🔍 Dry-run: pnpm install + db:migrate + git init`);
    console.log(`  ✅ Dry-run completado. Nada fue escrito.`);
    process.exit(0);
  }

  log('✅', 'Copiando skeleton...');
  copySkeleton(target);

  log('✏️ ', 'Configurando package.json...');
  patchPackageJson(target, name);

  log('✏️ ', 'Configurando layout...');
  patchLayout(target, name, finalArgs.lang);

  log('✏️ ', 'Configurando api-docs...');
  patchApiDocs(target, name);

  log('🔑', 'Generando .env.local...');
  generateEnvLocal(target, finalArgs.timezone);

  if (finalArgs.domainBlock) {
    log('💉 ', `Inyectando domain block "${finalArgs.domainBlock}"...`);
    injectDomainBlock(target, finalArgs.domainBlock, { dryRun: false });
  }

  log('📦', 'Instalando dependencias...');
  try {
    run('pnpm install', { cwd: target });
  } catch (err) {
    console.error(`❌ pnpm no encontrado. Instalar: corepack enable`);
    process.exit(1);
  }

  if (finalArgs.domainBlock) {
    log('🧬 ', 'Generando migración del domain block (db:generate, offline)...');
    const generated = run('pnpm run db:generate', {
      cwd: target,
      graceful: true,
      warnMsg: 'db:generate falló. Corré manualmente en el clon: pnpm run db:generate',
    });
    if (generated !== null) verifyDomainBlockMigration(target);
  }

  log('🗃️ ', 'Migrando base de datos...');
  run('pnpm run db:migrate', {
    cwd: target,
    graceful: true,
    warnMsg: 'DB no disponible (¿DATABASE_URL configurada?). Se continúa sin migrar.',
  });

  if (finalArgs.domainBlock) {
    const seedScript = JSON.parse(
      readFileSync(join(DOMAIN_BLOCKS_DIR, finalArgs.domainBlock, 'anchors.json'), 'utf8')
    ).seed;
    if (seedScript) {
      log('🌱', 'Seed del domain block (graceful)...');
      run(`npx tsx ${seedScript}`, {
        cwd: target,
        graceful: true,
        warnMsg: 'Seed omitido (¿db:migrate aplicado?). Nunca aborta.',
      });
    }
  }

  log('🔍', 'Verificando...');
  const verify = [
    ['package.json', () => JSON.parse(readFileSync(join(target, 'package.json'), 'utf8')).name === toPackageName(name)],
    ['app/layout.tsx', () => readFileSync(join(target, 'app/layout.tsx'), 'utf8').includes(toTitle(name))],
    ['.env.local', () => existsSync(join(target, '.env.local'))],
  ];
  for (const [file, check] of verify) {
    try {
      if (!check()) console.warn(`  ⚠️  Verificación falló para ${file} (se continúa)`);
    } catch {
      console.warn(`  ⚠️  Verificación falló para ${file} (se continúa)`);
    }
  }

  log('🔧', 'Inicializando git...');
  gitInit(target);

  console.log(`  ✅ Proyecto creado en ${target}`);
  console.log(`\n  Siguientes pasos:`);
  console.log(`    cd ${target}`);
  console.log(`    pnpm run dev`);
}

main();