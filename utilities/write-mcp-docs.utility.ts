/**
 * Writes the docs `@quadnix/octo-mcp` ships into its `dist/docs/`: the site's pages, every error message
 * the published packages throw, every command's help for the CLI, and `index.md`, which names each file
 * with what it answers. An agent reads the index first, then only the files a task needs. No file names
 * a version, so the build is the same before and after `nx release` versions the package.
 *
 * Usage: node --loader ts-node/esm ../../utilities/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');

/**
 * The site's pages a user reads, as paths under the site. The contributor pages are left out.
 */
const PAGES = [
  'docs/introduction.mdx',
  'docs/why-octo.mdx',
  'docs/getting-started',
  'docs/using-octo',
  'docs/fundamentals',
  'docs/techniques',
  'docs/building-modules',
  'docs/reference',
  'architectures',
];

/**
 * The published packages whose errors ship, as directories under `packages/`.
 */
const PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners', 'octo-mcp'];

const ERROR_PATTERN = /new (\w*Error)\(\s*(['`])((?:\\.|(?!\2)[^\\])*)\2/gs;
const SOURCE_PATTERN = /(?<!\.(?:spec|ispec|e2e-spec))\.ts$/;

const packageDirectory = resolve(process.argv[2] ?? '.');
const outputDirectory = join(packageDirectory, 'dist', 'docs');

/**
 * Every file under `directory` whose path matches `pattern`, relative to it and sorted.
 */
const listFiles = (directory: string, pattern: RegExp): string[] =>
  readdirSync(directory, { recursive: true })
    .map((file) => String(file))
    .filter((file) => pattern.test(file))
    .sort();

/**
 * What a page answers: its title, and the first sentence of its first paragraph.
 */
const describePage = (content: string): string => {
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
const entries: string[] = [];

// Write every command's help, from the built CLI.
const cli = join(ROOT_DIRECTORY, 'packages', 'octo-build', 'dist', 'index.js');
if (!existsSync(cli)) {
  console.error(`Build @quadnix/octo-build first, "${cli}" is missing!`);
  process.exit(1);
}
const help = execFileSync(process.execPath, [cli, '--help'], { encoding: 'utf8' });
const commands = [...help.matchAll(/^ {2}octo ([a-z-]+)/gm)].map(([, command]) => command);
const sections = commands.map(
  (command) =>
    `## octo ${command}\n\n\`\`\`\n${execFileSync(process.execPath, [cli, command, '--help'], { encoding: 'utf8' }).trim()}\n\`\`\``,
);
writeFileSync(
  join(outputDirectory, 'commands.md'),
  `# Commands\n\n\`\`\`\n${help.trim()}\n\`\`\`\n\n${sections.join('\n\n')}\n`,
);
entries.push('- `commands.md` — every command of the CLI, with its options, as `--help` prints them.');

// List every error message each package's source throws, once each.
const errorSections: string[] = [];
for (const name of PACKAGES) {
  const sourceDirectory = join(ROOT_DIRECTORY, 'packages', name, 'src');
  const errors = new Map<string, string>();
  for (const file of listFiles(sourceDirectory, SOURCE_PATTERN)) {
    const content = readFileSync(join(sourceDirectory, file), 'utf8');
    for (const [, errorClass, , message] of content.matchAll(ERROR_PATTERN)) {
      const line = message.replace(/\s+/g, ' ');
      if (!errors.has(line)) {
        errors.set(line, `- \`${errorClass}\` in \`src/${file}\`: ${line}`);
      }
    }
  }
  errorSections.push(`## @quadnix/${name}\n\n${[...errors.values()].join('\n')}`);
}
writeFileSync(
  join(outputDirectory, 'errors.md'),
  `# Errors\n\nEvery message the packages throw, with its class and the file that throws it. ` +
    'A `${...}` stands for a value the message names at run time.\n\n' +
    `${errorSections.join('\n\n')}\n`,
);
entries.push('- `errors.md` — every error message the packages throw, with the package and file that throw it.');

// Copy the pages.
for (const page of PAGES) {
  const source = join(SITE_DIRECTORY, page);
  const files = page.endsWith('.mdx') ? [''] : listFiles(source, /\.mdx$/);
  for (const file of files) {
    const target = join(outputDirectory, 'pages', page, file);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(source, file), target);
    entries.push(`- \`${relative(outputDirectory, target)}\` — ${describePage(readFileSync(target, 'utf8'))}`);
  }
}

// Write the index.
writeFileSync(
  join(outputDirectory, 'index.md'),
  `What this version of Octo documents. Open only the files a task needs.\n\n` + `${entries.join('\n')}\n`,
);
