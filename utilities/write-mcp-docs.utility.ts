/**
 * Writes the docs `@quadnix/octo-mcp` ships into its `dist/docs/`: the site's pages, every error message
 * the published packages throw, every command's help for the CLI, the API reference the `/sdk` site renders
 * from JSDoc, and `index.md`, which names each file with what it answers. An agent reads the index first, then only the files a task needs. No file names
 * a version, so the build is the same before and after `nx release` versions the package.
 *
 * Usage: node --loader ts-node/esm ../../utilities/write-mcp-docs.utility.ts <octo-mcp directory>
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type JSDoc, type JSDocableNode, Node, Project, Scope } from 'ts-morph';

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

/**
 * The packages whose API ships, as directories under `packages/`: those the `/sdk` site documents.
 */
const API_PACKAGES = ['octo', 'octo-aws-cdk', 'octo-event-listeners'];

/**
 * The longest a type is written out in the API reference before it is cut.
 */
const API_TYPE_CHARACTER_LIMIT = 1_500;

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

/**
 * A node's JSDoc: its description, and its tags by name. Empty for a node with none.
 */
const readJsDoc = (node: Node): { description: string; tags: Map<string, string[]> } => {
  const jsDocs: JSDoc[] = Node.isJSDocable(node) ? (node as unknown as JSDocableNode).getJsDocs() : [];
  const tags = new Map<string, string[]>();
  for (const tag of jsDocs.flatMap((jsDoc) => jsDoc.getTags())) {
    tags.set(tag.getTagName(), [...(tags.get(tag.getTagName()) ?? []), (tag.getCommentText() ?? '').trim()]);
  }
  return { description: jsDocs.map((jsDoc) => jsDoc.getDescription().trim()).join('\n\n'), tags };
};

/**
 * Text cut to `API_TYPE_CHARACTER_LIMIT`, on one line.
 */
const shorten = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > API_TYPE_CHARACTER_LIMIT ? `${line.slice(0, API_TYPE_CHARACTER_LIMIT)}…` : line;
};

/**
 * One member of a class or interface as a list item: its signature, then its description.
 */
const renderMember = (member: Node): string | undefined => {
  const { description, tags } = readJsDoc(member);
  if (tags.has('internal')) {
    return undefined;
  }
  if (
    (Node.isPropertyDeclaration(member) || Node.isMethodDeclaration(member) || Node.isGetAccessorDeclaration(member)) &&
    (member.getScope() !== Scope.Public || member.getName().startsWith('#'))
  ) {
    return undefined;
  }

  let signature: string;
  if (Node.isPropertyDeclaration(member) || Node.isPropertySignature(member)) {
    const schema = Node.isPropertyDeclaration(member)
      ? member
          .getInitializer()
          ?.getText()
          .match(/^Schema<([\s\S]+)>\(([\s\S]*)\)$/)
      : null;
    const type = schema?.[1] ?? member.getTypeNode()?.getText() ?? 'unknown';
    const isStatic = Node.isPropertyDeclaration(member) && member.isStatic() ? 'static ' : '';
    signature = `${isStatic}${member.getName()}${member.hasQuestionToken() ? '?' : ''}: ${type}`;
    if (schema?.[2]) {
      signature += ` = ${schema[2]}`;
    }
  } else if (Node.isMethodDeclaration(member) || Node.isMethodSignature(member)) {
    const isStatic = Node.isMethodDeclaration(member) && member.isStatic() ? 'static ' : '';
    const parameters = member.getParameters().map((parameter) => parameter.getText());
    const returnType = member.getReturnTypeNode()?.getText();
    signature = `${isStatic}${member.getName()}(${parameters.join(', ')})${returnType ? `: ${returnType}` : ''}`;
  } else if (Node.isGetAccessorDeclaration(member)) {
    signature = `get ${member.getName()}: ${member.getReturnTypeNode()?.getText() ?? 'unknown'}`;
  } else if (Node.isConstructorDeclaration(member)) {
    signature = `constructor(${member
      .getParameters()
      .map((parameter) => parameter.getText())
      .join(', ')})`;
  } else {
    return undefined;
  }
  return `- \`${shorten(signature)}\`${description ? ` — ${description.replace(/\s+/g, ' ')}` : ''}`;
};

/**
 * One exported declaration as a section of the API reference, or `undefined` when it is not documented.
 */
const renderDeclaration = (declaration: Node, name: string): string | undefined => {
  const { description, tags } = readJsDoc(declaration);
  const lines: string[] = [];

  // Name it, with how it is declared.
  if (Node.isClassDeclaration(declaration)) {
    const heritage = declaration.getExtends()?.getText();
    lines.push(`## class ${name}${heritage ? ` extends ${heritage}` : ''}`);
  } else if (Node.isInterfaceDeclaration(declaration)) {
    lines.push(`## interface ${name}`);
  } else if (Node.isTypeAliasDeclaration(declaration)) {
    lines.push(`## type ${name}`, '', '```ts', shorten(declaration.getTypeNode()?.getText() ?? ''), '```');
  } else if (Node.isFunctionDeclaration(declaration)) {
    const parameters = declaration.getParameters().map((parameter) => parameter.getText());
    const returnType = declaration.getReturnTypeNode()?.getText();
    lines.push(
      `## function ${name}`,
      '',
      '```ts',
      `${name}(${parameters.join(', ')})${returnType ? `: ${returnType}` : ''}`,
      '```',
    );
  } else if (Node.isVariableStatement(declaration)) {
    const variable = declaration.getDeclarations()[0];
    const type = variable.getTypeNode()?.getText() ?? variable.getInitializer()?.getText() ?? '';
    lines.push(`## const ${name}`, '', '```ts', shorten(type), '```');
  } else if (Node.isEnumDeclaration(declaration)) {
    lines.push(
      `## enum ${name}`,
      '',
      declaration
        .getMembers()
        .map((member) => `\`${member.getName()}\``)
        .join(', '),
    );
  } else {
    return undefined;
  }

  // Say what it is, with its examples.
  if (description) {
    lines.push('', description);
  }
  for (const example of tags.get('example') ?? []) {
    lines.push('', example.includes('```') ? example : `\`\`\`ts\n${example}\n\`\`\``);
  }

  // List its members.
  const members = Node.isClassDeclaration(declaration)
    ? [...(tags.has('hideconstructor') ? [] : declaration.getConstructors().slice(0, 1)), ...declaration.getMembers()]
    : Node.isInterfaceDeclaration(declaration)
      ? declaration.getMembers()
      : [];
  const memberLines = members.map(renderMember).filter((line): line is string => !!line);
  if (memberLines.length > 0) {
    lines.push('', ...memberLines);
  }
  return lines.join('\n');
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

// Write the API reference, one file per `@group` of each package.
const project = new Project({ skipAddingFilesFromTsConfig: true, skipFileDependencyResolution: true });
const apiEntries: string[] = [];
for (const name of API_PACKAGES) {
  const sourceDirectory = join(ROOT_DIRECTORY, 'packages', name, 'src');
  const groups = new Map<string, { names: string[]; sections: string[] }>();
  for (const file of listFiles(sourceDirectory, SOURCE_PATTERN)) {
    const sourceFile = project.addSourceFileAtPath(join(sourceDirectory, file));
    for (const statement of sourceFile.getStatements()) {
      if (!Node.isExportable(statement) || !statement.isExported()) {
        continue;
      }
      const { tags } = readJsDoc(statement);
      const group = tags.get('group')?.[0];
      const declarationName = Node.isVariableStatement(statement)
        ? statement.getDeclarations()[0]?.getName()
        : (statement as unknown as { getName?: () => string | undefined }).getName?.();
      const section = declarationName ? renderDeclaration(statement, declarationName) : undefined;
      if (!group || tags.has('internal') || !section) {
        continue;
      }
      const entry = groups.get(group) ?? { names: [], sections: [] };
      entry.names.push(declarationName!);
      entry.sections.push(section);
      groups.set(group, entry);
    }
  }

  for (const [group, { names, sections }] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const path = `api/${name}/${group
      .split('/')
      .map((part) =>
        part
          .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
          .replace(/\s+/g, '-')
          .toLowerCase(),
      )
      .join('/')}.md`;
    mkdirSync(dirname(join(outputDirectory, path)), { recursive: true });
    writeFileSync(join(outputDirectory, path), `# @quadnix/${name}: ${group}\n\n${sections.join('\n\n')}\n`);
    apiEntries.push(`- \`${path}\` — ${group}: ${names.join(', ')}`);
  }
}
writeFileSync(
  join(outputDirectory, 'api', 'index.md'),
  '# API reference\n\nEvery class, schema, type and function the packages document, one file per group, as the `/sdk` ' +
    "site groups them. A module's inputs are its `…ModuleSchema` class, in the module's own file.\n\n" +
    `${apiEntries.join('\n')}\n`,
);
entries.push(
  '- `api/index.md` — the API reference, by group: every module with its inputs, and every class, schema, type ' +
    'and function a module author uses.',
);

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
