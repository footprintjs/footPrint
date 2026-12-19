/** Source-only checkouts borrow the app's whole dependency tree, as its own CI does.
 * They are not package installations. Never hide an existing install or alias a single package.
 */
import { lstatSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function installedBelow(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git') continue;
    const path = join(dir, entry.name);
    if (entry.name === 'node_modules') return path;
    if (entry.isSymbolicLink()) return `symbolic link ${path}`;
    if (entry.isDirectory()) {
      const nested = installedBelow(path);
      if (nested) return nested;
    }
  }
  return null;
}

/** Refuse ambiguous ownership BEFORE npm installs anything, including on a fallback leg. */
export function sourceWorkspaceProblem(consumer, sourceOnly) {
  if (!sourceOnly.length) return null;
  const home = dirname(consumer);
  for (const dir of sourceOnly) {
    if (dirname(dir) !== home || resolve(dir) === resolve(consumer))
      return `source-only checkout is not a sibling: ${dir}`;
    const installed = installedBelow(dir);
    if (installed) return `source-only checkout contains a separate install or link: ${installed}`;
  }
  const ancestor = join(home, 'node_modules');
  if (exists(ancestor)) {
    try {
      if (
        !lstatSync(ancestor).isSymbolicLink() ||
        realpathSync(ancestor) !== realpathSync(join(consumer, 'node_modules'))
      ) {
        return `source workspace already has a different dependency tree: ${ancestor}`;
      }
    } catch {
      return `source workspace has a broken dependency link: ${ancestor}`;
    }
  }
  return null;
}

function resolvedPackage(root, name) {
  try {
    return realpathSync(createRequire(join(root, '__audit__.cjs')).resolve(`${name}/package.json`));
  } catch (error) {
    if (error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
}

/** Connect the complete installed app tree, then prove module lookup uses its canonical owners. */
export function connectSourceWorkspace(consumer, sourceOnly) {
  const problem = sourceWorkspaceProblem(consumer, sourceOnly);
  if (problem || !sourceOnly.length) return problem;
  const ancestor = join(dirname(consumer), 'node_modules');
  if (!exists(ancestor)) symlinkSync(join(consumer, 'node_modules'), ancestor, 'dir');
  for (const name of ['footprintjs', 'foottrace']) {
    const owner = resolvedPackage(consumer, name);
    if (!owner && name === 'footprintjs') return 'source workspace is missing the installed footprintjs';
    for (const sibling of sourceOnly) {
      if (resolvedPackage(sibling, name) !== owner)
        return `${sibling}: ${name} does not resolve to the consumer's owner`;
    }
  }
  return null;
}

/**
 * A separately locked demo links shared packages to the audited root. Check Node resolution from
 * the host and its private packages. Running npm ls inside a file-linked host also traverses the
 * linked libraries' development tools, which are not dependencies of the demo. The complete npm ls
 * of the consumer itself still runs, as does its normal one-Foottrace check.
 */
export function privateInstallProblem(consumer, install, notes) {
  if (!install) return null;
  const dir = join(consumer, install.dir);
  const read = (file) => JSON.parse(readFileSync(join(dir, file), 'utf8'));
  try {
    const manifest = read('package.json');
    const lock = read('package-lock.json').packages;
    const installed = read('node_modules/.package-lock.json').packages;
    if (manifest.private !== true || !isDeepStrictEqual(lock[''].dependencies, manifest.dependencies))
      return `${install.dir}: expected a private host with a matching dependency lock`;
    // Entries outside node_modules describe the linked parent. Their metadata belongs to the
    // candidate (or the published fallback), not the version that was linked at lock creation.
    const local = (packages) => Object.keys(packages).filter((path) => path.startsWith('node_modules/'));
    const roots = [dir];
    for (const path of new Set([...local(lock), ...local(installed)])) {
      // A platform-specific optional dependency may be in the lock without landing on this host.
      if (!installed[path] && lock[path]?.optional) continue;
      if (!isDeepStrictEqual(lock[path], installed[path]))
        return `${install.dir}: ${path} differs from the private lock`;
      if (installed[path].link) continue;
      if (read(join(path, 'package.json')).version !== installed[path].version)
        return `${install.dir}: wrong installed version of ${path}`;
      roots.push(join(dir, path));
    }
    for (const name of ['footprintjs', 'foottrace']) {
      const location = join('node_modules', name);
      const owner = realpathSync(join(consumer, location));
      if (realpathSync(join(dir, location)) !== owner)
        return `${install.dir}: ${name} must link to the consumer's owner`;
      const entry = (root) => realpathSync(createRequire(join(root, 'package.json')).resolve(name));
      const expected = entry(consumer);
      // Node may cache resolution across legs. Also inspect newly installed shadows directly.
      for (const root of roots) {
        const direct = join(root, location);
        if ((exists(direct) && realpathSync(direct) !== owner) || entry(root) !== expected)
          return `${install.dir}: a private package resolves a different ${name}`;
      }
    }
    notes.add(`${install.dir}: private lock verified, footprintjs and foottrace resolve to the consumer's owners`);
    return null;
  } catch (error) {
    return `${install.dir}: cannot verify private installation: ${error.message}`;
  }
}
