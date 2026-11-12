/**
 * Writes what a package ships for an agent into `<package>/dist/docs/`: the pages it covers, every error
 * message its source throws, every command's help for the CLI, its changelog, and `index.md`, which names each file with
 * what it answers. An agent reads the index of each installed package first, then only the files a task
 * needs, so the pages always match the installed version.
 *
 * Usage: node apps/octo-docs/scripts/write-package-docs.mjs <package directory>
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The pages each package covers, as paths under the site. A package that covers none still ships its
 * errors.
 */
const PAGES = {
  '@quadnix/octo': ['docs/building-modules'],
  '@quadnix/octo-build': [
    'docs/introduction.mdx',
    'docs/why-octo.mdx',
    'docs/getting-started',
    'docs/using-octo',
    'docs/fundamentals',
    'docs/techniques',
    'docs/reference',
    'architectures',
  ],
};

const ERROR_PATTERN = /new (\w*Error)\(\s*(['`])((?:\\.|(?!\2)[^\\])*)\2/gs;
const SOURCE_PATTERN = /(?<!\.(?:spec|ispec|e2e-spec))\.ts$/;

const packageDirectory = resolve(process.argv[2] ?? '.');
const { name: packageName, version } = JSON.parse(readFileSync(join(packageDirectory, 'package.json'), 'utf8'));
const outputDirectory = join(packageDirectory, 'dist', 'docs');

/** Every file under `directory` whose path matches `pattern`, relative to it and sorted. */
const listFiles = (directory, pattern) =>
  readdirSync(directory, { recursive: true })
    .map((file) => String(file))
    .filter((file) => pattern.test(file))
    .sort();

/** What a page answers: its title, and the first sentence of its first paragraph. */
const describePage = (content) => {
  const title = content.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? 'Untitled';
  const body = content.replace(/^---[\s\S]*?---/, '');
  const paragraph = body
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => /^[A-Za-z`*]/.test(block) && !block.startsWith('import '));
  const sentence = paragraph?.replace(/\s+/g, ' ').match(/^.*?[.!?](?=\s|$)/)?.[0] ?? '';
  return sentence ? `${title}: ${sentence}` : title;
};

rmSync(outputDirectory, { force: true, recursive: true });
mkdirSync(outputDirectory, { recursive: true });
const entries = [];

// Copy the pages the package covers.
for (const page of PAGES[packageName] ?? []) {
  const source = join(SITE_DIRECTORY, page);
  const files = page.endsWith('.mdx') ? [''] : listFiles(source, /\.mdx$/);
  for (const file of files) {
    const target = join(outputDirectory, 'pages', page, file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(source, file), target);
    entries.push(`- \`${relative(outputDirectory, target)}\` — ${describePage(readFileSync(target, 'utf8'))}`);
  }
}

// List every error message the package's source throws, once each.
const errors = new Map();
for (const file of listFiles(join(packageDirectory, 'src'), SOURCE_PATTERN)) {
  const content = readFileSync(join(packageDirectory, 'src', file), 'utf8');
  for (const [, errorClass, , message] of content.matchAll(ERROR_PATTERN)) {
    const line = message.replace(/\s+/g, ' ');
    if (!errors.has(line)) {
      errors.set(line, `- \`${errorClass}\` in \`src/${file}\`: ${line}`);
    }
  }
}
writeFileSync(
  join(outputDirectory, 'errors.md'),
  `# Errors of ${packageName}@${version}\n\nEvery message the source throws, with its class and the file that throws it. ` +
    'A `${...}` stands for a value the message names at run time.\n\n' +
    `${[...errors.values()].join('\n')}\n`,
);
entries.unshift('- `errors.md` — every error message the package throws, with the file that throws it.');

// Write every command's help, for a package that ships the CLI.
const cli = join(packageDirectory, 'dist', 'index.js');
if (packageName === '@quadnix/octo-build' && existsSync(cli)) {
  const help = execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
  const commands = [...help.matchAll(/^ {2}octo ([a-z-]+)/gm)].map(([, command]) => command);
  const sections = commands.map(
    (command) =>
      `## octo ${command}\n\n\`\`\`\n${execFileSync(process.execPath, [cli, command, '--help'], { encoding: 'utf8' }).trim()}\n\`\`\``,
  );
  writeFileSync(
    join(outputDirectory, 'commands.md'),
    `# Commands of ${packageName}@${version}\n\n\`\`\`\n${help.trim()}\n\`\`\`\n\n${sections.join('\n\n')}\n`,
  );
  entries.unshift('- `commands.md` — every command of the CLI, with its options, as `--help` prints them.');
}

// Copy the changelog, which holds every version up to this one and how to upgrade between them.
if (existsSync(join(packageDirectory, 'CHANGELOG.md'))) {
  cpSync(join(packageDirectory, 'CHANGELOG.md'), join(outputDirectory, 'CHANGELOG.md'));
  entries.unshift('- `CHANGELOG.md` — what changed in this version and every one before it, and how to upgrade.');
}

// Write the index.
writeFileSync(
  join(outputDirectory, 'index.md'),
  `# ${packageName}@${version}\n\nWhat this version of the package documents. Open only the files a task needs.\n\n` +
    `${entries.join('\n')}\n`,
);
