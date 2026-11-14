/**
 * Writes the docs `@quadnix/octo-mcp` ships, `dist/docs/knowledge.json`: the site's pages cut into their
 * sections, the SDK reference the `/sdk` site renders from JSDoc cut into its declarations and members, every
 * error message the published packages throw, and the map an agent reads first, each category, page and module
 * with its description. Each chunk carries the docs-site address it lives at, so an agent and a user name the
 * same place. No chunk names a version, so the build is the same before and after `nx release` versions the
 * package. It prints every page, category and module the map has no description for.
 *
 * Usage: node --loader ts-node/esm ../../utilities/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  Application,
  type Comment,
  type CommentDisplayPart,
  Converter,
  type DeclarationReflection,
  OptionDefaults,
  ReflectionKind,
  type SignatureReflection,
} from 'typedoc';
import ts from 'typescript';
import type { KnowledgeChunk, KnowledgeFile } from '../packages/octo-mcp/src/knowledge/knowledge-index.js';

const ROOT_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_DIRECTORY = join(ROOT_DIRECTORY, 'apps', 'octo-docs');

/**
 * The site's page folders a user reads, with the route each is served under. The contributor pages are left out.
 */
const PAGE_FOLDERS = [
  { exclude: /^contributions\//, folder: 'docs', route: '/docs', sidebar: 'sidebars.ts' },
  { exclude: /^$/, folder: 'architectures', route: '/architectures', sidebar: 'sidebars-architectures.ts' },
];

/**
 * The entry points the `/sdk` site documents, as `apps/octo-docs/docusaurus.config.ts` lists them, with the
 * path each is served under.
 */
const SDK_ENTRY_POINTS = [
  { path: 'packages/octo/src/index.ts', slug: 'octo' },
  { path: 'packages/octo/src/index.type.ts', slug: 'octo-types' },
  { path: 'packages/octo-aws-cdk/src/index.ts', slug: 'octo-aws-cdk' },
  { path: 'packages/octo-event-listeners/src/index.ts', slug: 'octo-event-listeners' },
  { path: 'packages/octo-event-listeners/src/index.type.ts', slug: 'octo-event-listeners-types' },
  {
    path: 'packages/octo-event-listeners/src/utilities/wording/event-wording.utility.ts',
    slug: 'octo-event-listeners-wording',
  },
];

/**
 * The published packages whose errors ship, as directories under `packages/`.
 */
const ERROR_PACKAGES = ['octo', 'octo-aws-cdk', 'octo-build', 'octo-event-listeners', 'octo-mcp'];

/**
 * The `/sdk` path segment of each kind of declaration that gets a page of its own; the rest are a fragment of
 * their entry point's page.
 */
const SDK_KIND_SLUGS = new Map<ReflectionKind, string>([
  [ReflectionKind.Class, 'class'],
  [ReflectionKind.Enum, 'enum'],
  [ReflectionKind.Function, 'function'],
  [ReflectionKind.Interface, 'interface'],
  [ReflectionKind.Namespace, 'namespace'],
]);

/**
 * The tags a module states its facts in, with the heading each is written under.
 */
const FACT_TAGS = {
  '@cost': 'Cost',
  '@downtime': 'Downtime',
  '@limit': 'Limit',
  '@losesData': 'Loses data',
  '@replaces': 'Replaces',
};

/**
 * The opening a module's first sentence must not be: it says which model the module implements, not what it
 * gives its user.
 */
const BOILERPLATE_PATTERN = /\bimplementation for the\b/;
const ERROR_PATTERN = /new (\w*Error)\(\s*(['`])((?:\\.|(?!\2)[^\\])*)\2/gs;
const NAME_PATTERN = /^[@\w][\w@./:-]{1,79}$/;
const SOURCE_PATTERN = /(?<!\.(?:spec|ispec|e2e-spec))\.ts$/;

/**
 * A sidebar item as `sidebars.ts` declares it.
 */
type SidebarItem = {
  id?: string;
  items?: SidebarItem[];
  label?: string;
  link?: { description?: string };
  type: string;
};

/**
 * A page the map lists: its address, its title, and its `description` front matter.
 */
type MapPage = { address: string; description?: string; summary: string; title: string };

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
 * The first sentence of the first paragraph of prose in `markdown`.
 */
const summarize = (markdown: string): string => {
  let inFence = false;
  const prose: string[] = [];
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || /^\s*(#|<|import |\||!\[|:::|\{\/\*)/.test(line)) {
      if (prose.length > 0) {
        break;
      }
      continue;
    }
    if (line.trim() === '') {
      if (prose.length > 0) {
        break;
      }
      continue;
    }
    prose.push(line.trim());
  }
  return prose.join(' ').match(/^.*?[.!?:](?=\s|$)/)?.[0] ?? prose.join(' ');
};

/**
 * Every inline-code span in `markdown` that reads as a name, such as `AwsS3StorageServiceModule` or `--lockId`.
 */
const collectNames = (markdown: string): string[] =>
  [...markdown.matchAll(/`([^`\n]+)`/g)].map(([, span]) => span.trim()).filter((span) => NAME_PATTERN.test(span));

/**
 * The anchor Docusaurus gives a heading: its `{#id}`, else its text in lower case without punctuation.
 */
const anchorHeading = (heading: string): { id: string; text: string } => {
  const explicit = heading.match(/\s*\{#([\w-]+)\}\s*$/);
  const text = heading.replace(/\s*\{#[\w-]+\}\s*$/, '').trim();
  const id =
    explicit?.[1] ??
    text
      .replace(/`/g, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s/g, '-');
  return { id, text: text.replace(/`/g, '') };
};

/**
 * The sidebars a `sidebars.ts` exports; the site's package is CommonJS, so the file is compiled here, not imported.
 */
const readSidebars = (path: string): Record<string, SidebarItem[]> => {
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  });
  const exported: { exports: { default?: Record<string, SidebarItem[]> } } = { exports: {} };
  new Function('module', 'exports', outputText)(exported, exported.exports);
  return exported.exports.default ?? {};
};

/**
 * A page cut into its sections: what comes before the first `##`, then one chunk per `##` and `###` heading.
 */
const chunkPage = (content: string, address: string): KnowledgeChunk[] => {
  const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  const pageTitle = frontmatter.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? 'Untitled';
  const body = content.slice(content.match(/^---\n[\s\S]*?\n---\n/)?.[0].length ?? 0);

  // Cut the body at every `##` and `###` heading outside a code fence.
  const sections: { headings: string[]; id?: string; lines: string[] }[] = [{ headings: [], lines: [] }];
  let h2: string | undefined;
  let inFence = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
    }
    const heading = inFence ? null : line.match(/^(##|###) (.+)$/);
    if (heading) {
      const { id, text } = anchorHeading(heading[2]);
      if (heading[1] === '##') {
        h2 = text;
      }
      sections.push({ headings: heading[1] === '##' || !h2 ? [text] : [h2, text], id, lines: [line] });
      continue;
    }
    if (!inFence && /^import .* from '.*';?$/.test(line)) {
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }

  return sections
    .map(({ headings, id, lines }) => ({ headings, id, text: lines.join('\n').trim() }))
    .filter(({ text }) => text !== '')
    .map(({ headings, id, text }) => ({
      address: id ? `${address}#${id}` : address,
      content: text,
      keywords: [],
      names: [...new Set(collectNames(text))],
      source: 'page',
      summary: summarize(text),
      title: [pageTitle, ...headings].join(' › '),
    }));
};

/**
 * Display parts as markdown, a `{@link X}` as `` `X` ``.
 */
const renderParts = (parts: readonly CommentDisplayPart[] | undefined): string =>
  (parts ?? [])
    .map((part) => (part.kind === 'inline-tag' && part.tag.startsWith('@link') ? `\`${part.text}\`` : part.text))
    .join('')
    .trim();

/**
 * A comment as markdown: its summary, its facts under their headings, then each other block tag but `@group`, an
 * `@example` as written.
 */
const renderComment = (comment: Comment | undefined): string => {
  if (!comment) {
    return '';
  }
  const blocks = [renderParts(comment.summary)];
  for (const [tagName, heading] of Object.entries(FACT_TAGS)) {
    for (const tag of comment.blockTags.filter(({ tag }) => tag === tagName)) {
      blocks.push(`**${heading}:** ${renderParts(tag.content)}`);
    }
  }
  for (const tag of comment.blockTags) {
    if (tag.tag === '@group' || tag.tag in FACT_TAGS) {
      continue;
    }
    const text = renderParts(tag.content);
    blocks.push(tag.tag === '@example' ? text : `**${tag.tag.slice(1)}** ${text}`);
  }
  return blocks.filter(Boolean).join('\n\n');
};

/**
 * A signature as one line of TypeScript: `name(parameter: Type, …): Type`.
 */
const renderSignature = (name: string, signature: SignatureReflection): string => {
  const parameters = (signature.parameters ?? []).map(
    (parameter) =>
      `${parameter.flags.isRest ? '...' : ''}${parameter.name}${parameter.flags.isOptional ? '?' : ''}: ` +
      `${parameter.type?.toString() ?? 'unknown'}`,
  );
  return `${name}(${parameters.join(', ')}): ${signature.type?.toString() ?? 'void'}`;
};

/**
 * A member's declaration as one line of TypeScript, with the default its initializer gives.
 */
const renderMember = (member: DeclarationReflection, defaults: Map<DeclarationReflection, string>): string[] => {
  const prefix = member.flags.isStatic ? 'static ' : '';
  if (member.signatures) {
    return member.signatures.map((signature) => `${prefix}${renderSignature(member.name, signature)}`);
  }
  if (member.getSignature) {
    return [`${prefix}get ${member.name}: ${member.getSignature.type?.toString() ?? 'unknown'}`];
  }
  const optional = member.flags.isOptional ? '?' : '';
  const value = defaults.get(member);
  return [`${prefix}${member.name}${optional}: ${member.type?.toString() ?? 'unknown'}${value ? ` = ${value}` : ''}`];
};

/**
 * A member's comment, which a method keeps on its signature.
 */
const commentOf = (member: DeclarationReflection): Comment | undefined =>
  member.comment ?? member.signatures?.[0]?.comment ?? member.getSignature?.comment;

/**
 * Every type name a line of TypeScript names.
 */
const collectTypeNames = (lines: string[]): string[] =>
  lines.flatMap((line) => line.match(/\b[A-Z][A-Za-z0-9]{2,}\b/g) ?? []);

/**
 * The SDK reference: one chunk per documented declaration, and one per documented member, or per input of a schema.
 */
const chunkSdk = async (): Promise<KnowledgeChunk[]> => {
  // Read the packages as the `/sdk` site does, with each property's initializer and each declaration's group.
  const app = await Application.bootstrapWithPlugins({
    blockTags: [
      ...OptionDefaults.blockTags,
      ...Object.keys(FACT_TAGS),
      '@overrideProperty',
      '@reference',
    ] as `@${string}`[],
    entryPoints: SDK_ENTRY_POINTS.map(({ path }) => join(ROOT_DIRECTORY, path)),
    entryPointStrategy: 'expand',
    excludeExternals: true,
    excludeInternal: true,
    excludePrivate: true,
    excludeProtected: true,
    logLevel: 'Error',
    skipErrorChecking: true,
    tsconfig: join(ROOT_DIRECTORY, 'tsconfig.json'),
  });
  const defaults = new Map<DeclarationReflection, string>();
  const groups = new Map<DeclarationReflection, string>();
  app.converter.on(Converter.EVENT_CREATE_DECLARATION, (context, reflection) => {
    const declaration = context.getSymbolFromReflection(reflection)?.valueDeclaration;
    if (declaration && ts.isPropertyDeclaration(declaration) && declaration.initializer) {
      const initializer = declaration.initializer.getText();
      const schemaCall = initializer.match(/^Schema<[\s\S]+>\(([\s\S]*)\)$/);
      const value = schemaCall ? schemaCall[1].trim() : initializer;
      if (value) {
        defaults.set(reflection, value.replace(/\s+/g, ' '));
      }
    }
    const group = reflection.comment?.getTag('@group');
    if (group) {
      groups.set(reflection, renderParts(group.content));
    }
  });
  const project = await app.convert();
  if (!project) {
    throw new Error('TypeDoc could not read the packages!');
  }

  const chunks: KnowledgeChunk[] = [];
  for (const entry of project.children ?? []) {
    const slug = SDK_ENTRY_POINTS.find(
      ({ path }) => path.replace(/^packages\//, '').replace(/(\/index)?\.ts$/, '') === entry.name,
    )?.slug;
    if (!slug) {
      throw new Error(`Entry point "${entry.name}" has no /sdk path!`);
    }

    for (const declaration of entry.children ?? []) {
      const kindSlug = SDK_KIND_SLUGS.get(declaration.kind);
      const address = kindSlug ? `/sdk/${slug}/${kindSlug}/${declaration.name}` : `/sdk/${slug}#${declaration.name}`;
      const group = groups.get(declaration);
      const comment = commentOf(declaration);
      const isSchema = declaration.kind === ReflectionKind.Class && declaration.name.endsWith('Schema');
      const members = (declaration.children ?? []).filter((member) => !member.inheritedFrom);

      // Name it, with how it is declared.
      const kind = ReflectionKind.singularString(declaration.kind).toLowerCase();
      const extended = declaration.extendedTypes?.map((type) => type.toString()).join(', ');
      const header =
        declaration.kind === ReflectionKind.TypeAlias || declaration.kind === ReflectionKind.Variable
          ? [`${kind} ${declaration.name}: ${declaration.type?.toString() ?? 'unknown'}`]
          : declaration.signatures
            ? declaration.signatures.map((signature) => `${kind} ${renderSignature(declaration.name, signature)}`)
            : [`${kind} ${declaration.name}${extended ? ` extends ${extended}` : ''}`];

      // List its members, one line each.
      const memberLines = members.flatMap((member) => {
        const summary = summarize(renderComment(commentOf(member)));
        return renderMember(member, defaults).map((line) => `- \`${line}\`${summary ? ` — ${summary}` : ''}`);
      });

      const description = renderComment(comment);
      const content = [
        `\`\`\`ts\n${header.join('\n')}\n\`\`\``,
        description,
        memberLines.length > 0 ? `${isSchema ? 'Inputs' : 'Members'}:\n\n${memberLines.join('\n')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');
      const title = [group ?? slug, declaration.name].join(' › ');
      chunks.push({
        address,
        content,
        keywords: [],
        names: [
          ...new Set([
            declaration.name,
            ...members.map(({ name }) => name),
            ...collectTypeNames(header),
            ...collectNames(description),
          ]),
        ],
        source: group?.startsWith('Modules/') ? 'module' : 'sdk',
        summary: summarize(description),
        title,
      });

      // Give each documented member, and every input of a schema, a chunk of its own; an override is its base's.
      for (const member of members) {
        const memberDescription = renderComment(commentOf(member));
        if ((!memberDescription && !isSchema) || member.overwrites) {
          continue;
        }
        const lines = renderMember(member, defaults);
        chunks.push({
          address: `${address}#${member.name}`,
          content: [`\`\`\`ts\n${lines.join('\n')}\n\`\`\``, memberDescription].filter(Boolean).join('\n\n'),
          keywords: [],
          names: [
            ...new Set([member.name, declaration.name, ...collectTypeNames(lines), ...collectNames(memberDescription)]),
          ],
          source: 'sdk',
          summary: summarize(memberDescription) || lines[0],
          title: `${title} › ${member.name}`,
        });
      }
    }
  }
  return chunks;
};

/**
 * Every error message each package's source throws, one chunk per file that throws.
 */
const chunkErrors = (): KnowledgeChunk[] => {
  const chunks: KnowledgeChunk[] = [];
  for (const name of ERROR_PACKAGES) {
    const sourceDirectory = join(ROOT_DIRECTORY, 'packages', name, 'src');
    for (const file of listFiles(sourceDirectory, SOURCE_PATTERN)) {
      const content = readFileSync(join(sourceDirectory, file), 'utf8');
      const errors = new Map<string, string>();
      for (const [, errorClass, , message] of content.matchAll(ERROR_PATTERN)) {
        errors.set(`${errorClass}: ${message.replace(/\s+/g, ' ')}`, errorClass);
      }
      if (errors.size === 0) {
        continue;
      }
      chunks.push({
        address: `error:@quadnix/${name}/src/${file}`,
        content:
          `Errors \`@quadnix/${name}\` throws in \`src/${file}\`. A \`\${...}\` stands for a value named at run ` +
          `time.\n\n${[...errors.keys()].map((line) => `- ${line}`).join('\n')}`,
        keywords: [],
        names: [...new Set(errors.values())],
        source: 'error',
        summary: `Errors thrown in src/${file}.`,
        title: `Error messages of @quadnix/${name}`,
      });
    }
  }
  return chunks;
};

// Read the pages, keeping each one's title and description by its sidebar id.
const chunks: KnowledgeChunk[] = [];
const pages = new Map<string, MapPage>();
for (const { exclude, folder, route } of PAGE_FOLDERS) {
  const folderDirectory = join(SITE_DIRECTORY, folder);
  for (const file of listFiles(folderDirectory, /\.mdx?$/).filter((path) => !exclude.test(path))) {
    const content = readFileSync(join(folderDirectory, file), 'utf8');
    const frontmatter = content.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
    const slug = frontmatter.match(/^slug:\s*(.+)$/m)?.[1]?.trim();
    const path = slug ? slug.replace(/^\/$/, '') : `/${file.replace(/\.mdx?$/, '')}`;
    const pageChunks = chunkPage(content, `${route}${path}`);
    chunks.push(...pageChunks);
    pages.set(`${folder}/${file.replace(/\.mdx?$/, '')}`, {
      address: `${route}${path}`,
      description: frontmatter
        .match(/^description:\s*(.+)$/m)?.[1]
        ?.trim()
        .replace(/^(['"])(.*)\1$/, '$2'),
      summary: pageChunks[0]?.summary ?? '',
      title: frontmatter.match(/^title:\s*(.+)$/m)?.[1]?.trim() ?? 'Untitled',
    });
  }
}

// Read the SDK reference, with the index `octo-aws-cdk` is documented through, as the site's build does.
const awsCdkDirectory = join(ROOT_DIRECTORY, 'packages', 'octo-aws-cdk');
execFileSync('pnpm', ['run', '--silent', 'generate-index'], { cwd: awsCdkDirectory, stdio: 'ignore' });
try {
  chunks.push(...(await chunkSdk()));
} finally {
  execFileSync('pnpm', ['run', '--silent', 'generate-index', '--rm'], { cwd: awsCdkDirectory, stdio: 'ignore' });
}

// Read the errors.
chunks.push(...chunkErrors());

// Map the pages in sidebar order, under their categories, then the modules under the model each implements.
const gaps: string[] = [];
const pageLine = (folder: string, id: string): string => {
  const page = pages.get(`${folder}/${id}`);
  if (!page) {
    throw new Error(`Sidebar names "${folder}/${id}", which has no page!`);
  }
  if (!page.description) {
    gaps.push(`page ${page.address}: no description`);
  }
  return `- ${page.address} — ${page.title}: ${page.description ?? page.summary}`;
};
const map = [
  "# Octo's docs",
  'Every page and module, with what it covers. `read` an address; a page lists its sections.',
];
for (const { folder, sidebar } of PAGE_FOLDERS) {
  const items = Object.values(readSidebars(join(SITE_DIRECTORY, sidebar))).flat();
  const topLevel = items.filter((item) => item.type === 'doc' && item.id).map((item) => pageLine(folder, item.id!));
  if (folder === 'architectures') {
    map.push('', '## Architectures', ...topLevel);
  } else if (topLevel.length > 0) {
    map.push('', ...topLevel);
  }
  for (const category of items.filter((item) => item.type === 'category')) {
    const docs = (category.items ?? []).filter(
      (item) => item.type === 'doc' && item.id && pages.has(`${folder}/${item.id}`),
    );
    if (docs.length === 0) {
      continue;
    }
    if (!category.link?.description) {
      gaps.push(`category ${category.label}: no description`);
    }
    const description = category.link?.description ? `: ${category.link.description}` : '';
    map.push('', `## ${category.label}${description}`, ...docs.map((item) => pageLine(folder, item.id!)));
  }
}
const modules = chunks.filter((chunk) => chunk.source === 'module' && /Module$/.test(chunk.address));
const models = [...new Set(modules.map((chunk) => chunk.title.split('/')[1]))].sort();
map.push('', '## Modules', 'Every module `@quadnix/octo-aws-cdk` ships, under the model it implements.');
for (const model of models) {
  map.push('', `### ${model}`);
  for (const chunk of modules.filter((module) => module.title.split('/')[1] === model)) {
    if (BOILERPLATE_PATTERN.test(chunk.summary)) {
      gaps.push(`module ${chunk.address.split('/').pop()}: first sentence names its model, not what it gives`);
    }
    map.push(`- ${chunk.address} — ${chunk.summary}`);
  }
}

// Write the knowledge, refusing two chunks at one address.
const addresses = new Set<string>();
for (const { address } of chunks) {
  if (addresses.has(address)) {
    throw new Error(`Two chunks share the address "${address}"!`);
  }
  addresses.add(address);
}
rmSync(outputDirectory, { force: true, recursive: true });
mkdirSync(outputDirectory, { recursive: true });
const file: KnowledgeFile = { chunks, map: map.join('\n') };
writeFileSync(join(outputDirectory, 'knowledge.json'), JSON.stringify(file));
console.log(`Wrote ${chunks.length} chunks to ${relative(ROOT_DIRECTORY, join(outputDirectory, 'knowledge.json'))}.`);

// Name what the map has no description for.
if (gaps.length > 0) {
  console.log(`The map lacks ${gaps.length} descriptions:\n${gaps.map((gap) => `  ${gap}`).join('\n')}`);
}
