// CI-owned release versions and updater manifest metadata. Nothing here bumps a committed version file.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

export function isValidSemver(value) {
  return typeof value === 'string' && SEMVER_RE.test(value);
}

/** Dev versions come from the CI run number: <major.minor.patch>-dev.<run_number>. */
export function devVersion(baseVersion, runNumber) {
  if (typeof baseVersion !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(baseVersion)) {
    throw new Error(`Base version must be plain major.minor.patch semver, got "${baseVersion}".`);
  }
  const run = typeof runNumber === 'number' ? runNumber : Number(String(runNumber).trim());
  if (!Number.isSafeInteger(run) || run < 1) {
    throw new Error(`Invalid CI run number "${runNumber}": expected a positive integer.`);
  }
  const version = `${baseVersion}-dev.${run}`;
  if (!isValidSemver(version)) throw new Error(`Derived dev version "${version}" is not valid semver.`);
  return version;
}

/** Stable versions are full releases only: optional leading v, no prerelease tag. */
export function stableVersion(input) {
  const raw = String(input ?? '').trim().replace(/^v/, '');
  if (!isValidSemver(raw) || raw.includes('-')) {
    throw new Error(`Stable version must be a full semver release such as 1.2.3 or v1.2.3, got "${input}".`);
  }
  return raw;
}

export function tagForDev(version) {
  return `dev-${version}`;
}

export function tagForStable(version) {
  return `v${version}`;
}

export function installerName(version) {
  return `Decision-Desk_${version}_x64-setup.exe`;
}

export function buildManifest({ version, tag, repo, installer, signature, notes = '', pubDate }) {
  if (!isValidSemver(version)) throw new Error(`Manifest version "${version}" is not valid semver.`);
  if (!signature || !signature.trim()) throw new Error('Manifest needs the updater signature from the .sig file.');
  const date = pubDate ? new Date(pubDate) : new Date();
  if (Number.isNaN(date.getTime())) throw new Error(`Invalid manifest pub_date "${pubDate}".`);
  const url = `https://github.com/${repo}/releases/download/${encodeURIComponent(tag)}/${installer}`;
  return {
    version,
    notes,
    pub_date: date.toISOString(),
    platforms: {
      'windows-x86_64': {
        signature: signature.trim(),
        url,
      },
    },
  };
}

/** Changelog entries as { section, text }, with wrapped lines joined onto their entry. */
function changelogEntries(markdown) {
  const entries = [];
  let section = 'Changed';
  let open = null;
  for (const line of String(markdown ?? '').split(/\r?\n/)) {
    if (line.startsWith('### ')) {
      section = line.slice(4).trim();
      open = null;
    } else if (line.startsWith('- ')) {
      open = { section, text: line.slice(2).trim() };
      entries.push(open);
    } else if (open && /^\s+\S/.test(line)) {
      open.text += ` ${line.trim()}`;
    } else {
      open = null;
    }
  }
  return entries;
}

/**
 * Release notes: the entries in `current` that `previous` (the last release's CHANGELOG) does not have.
 * With no previous release, everything under "## Unreleased".
 */
export function releaseNotes(current, previous) {
  const hasPrevious = typeof previous === 'string';
  const source = hasPrevious ? current : (/^## Unreleased[^\n]*\n([\s\S]*?)(?=^## |$(?![\s\S]))/m.exec(current)?.[1] ?? '');
  const seen = new Set(changelogEntries(previous).map((entry) => entry.text));
  const sections = new Map();
  for (const { section, text } of changelogEntries(source)) {
    if (seen.has(text)) continue;
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push(`- ${text}`);
  }
  if (!sections.size) return 'No player-facing changes since the last release.';
  return [...sections].map(([section, lines]) => `### ${section}\n${lines.join('\n')}`).join('\n\n');
}

/** True when the live site's version.json is from a later CI run than this one. Unreadable means no. */
export function isSuperseded(buildNumber, liveVersionJson) {
  try {
    return Number(JSON.parse(liveVersionJson).number) > Number(buildNumber);
  } catch {
    return false;
  }
}

/** Minimal tauri build --config override: version and whether to sign updater artifacts. */
export function tauriConfigOverride(version, { updater = true } = {}) {
  if (!isValidSemver(version)) throw new Error(`Tauri config version "${version}" is not valid semver.`);
  return {
    version,
    bundle: { createUpdaterArtifacts: updater },
  };
}

function readBaseVersion(configPath) {
  const resolved = configPath ?? fileURLToPath(new URL('../desktop/src-tauri/tauri.conf.json', import.meta.url));
  const conf = JSON.parse(readFileSync(resolved, 'utf8'));
  if (typeof conf.version !== 'string' || !isValidSemver(conf.version)) {
    throw new Error(`Base config ${resolved} needs a plain semver version.`);
  }
  return conf.version;
}

function parseFlags(args) {
  const flags = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument "${arg}".`);
    const key = arg.slice(2);
    const next = args[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
    } else {
      flags[key] = next;
      i++;
    }
  }
  return flags;
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === 'dev-version') {
    const run = rest[0];
    const base = rest[1] ? readBaseVersion(rest[1]) : readBaseVersion();
    process.stdout.write(`${devVersion(base, run)}\n`);
    return;
  }
  if (command === 'stable-version') {
    process.stdout.write(`${stableVersion(rest.join(' '))}\n`);
    return;
  }
  if (command === 'tag') {
    const [channel, ...versionParts] = rest;
    const version = versionParts.join(' ');
    if (channel === 'dev') process.stdout.write(`${tagForDev(version)}\n`);
    else if (channel === 'stable') process.stdout.write(`${tagForStable(stableVersion(version))}\n`);
    else throw new Error(`Unknown channel "${channel}". Use dev or stable.`);
    return;
  }
  if (command === 'installer-name') {
    process.stdout.write(`${installerName(rest.join(' '))}\n`);
    return;
  }
  if (command === 'superseded') {
    process.stdout.write(`${isSuperseded(rest[0], rest[1] ?? '')}\n`);
    return;
  }
  if (command === 'tauri-config') {
    const [version, out, ...flags] = rest;
    if (!version || !out) throw new Error('Usage: release-meta.mjs tauri-config <version> <out-file> [--no-updater]');
    const noUpdater = flags.includes('--no-updater');
    writeFileSync(out, `${JSON.stringify(tauriConfigOverride(version, { updater: !noUpdater }), null, 2)}\n`);
    return;
  }
  if (command === 'notes') {
    const [current, previous] = rest;
    if (!current) throw new Error('Usage: release-meta.mjs notes <changelog> [previous-changelog]');
    const read = (file) => readFileSync(file, 'utf8');
    process.stdout.write(`${releaseNotes(read(current), previous ? read(previous) : undefined)}\n`);
    return;
  }
  if (command === 'manifest') {
    const flags = parseFlags(rest);
    const signature = readFileSync(String(flags['signature-file'] ?? ''), 'utf8');
    const manifest = buildManifest({
      version: String(flags.version ?? ''),
      tag: String(flags.tag ?? ''),
      repo: String(flags.repo ?? ''),
      installer: String(flags.installer ?? ''),
      signature,
      notes: typeof flags.notes === 'string' ? flags.notes : '',
      pubDate: typeof flags['pub-date'] === 'string' ? flags['pub-date'] : undefined,
    });
    if (flags.out) writeFileSync(String(flags.out), `${JSON.stringify(manifest, null, 2)}\n`);
    else process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }
  throw new Error('Usage: release-meta.mjs <dev-version|stable-version|tag|installer-name|tauri-config|superseded|notes|manifest> ...');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
