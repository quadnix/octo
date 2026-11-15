import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import type { LoadContext, Plugin } from '@docusaurus/types';
import type { McpSourceFile } from './mcp-source.type';

type LoadedDocs = {
  loadedVersions: {
    docs: { description: string; id: string; permalink: string; source: string; title: string }[];
    sidebars: { [sidebarId: string]: unknown[] };
  }[];
};

type LoadedApi = {
  loadedVersions: { packages: { entryPoints: { reflection: TypeDocReflection }[] }[] }[];
};

type TypeDocReflection = { children?: TypeDocReflection[]; id: number; permalink?: string };

/**
 * Hands `@quadnix/octo-mcp`'s builder what the site loaded, so the builder reads the site's own addresses, titles,
 * descriptions and sidebars instead of working them out again.
 */
export default function mcpSourcePlugin(context: LoadContext): Plugin {
  let file: McpSourceFile | undefined;

  return {
    async allContentLoaded({ allContent }): Promise<void> {
      // Each docs folder: its pages and its sidebars.
      const docs = allContent['docusaurus-plugin-content-docs'] as { [pluginId: string]: LoadedDocs };
      const folders = Object.entries(docs).map(([id, content]) => {
        const [version] = content.loadedVersions;
        return {
          id,
          pages: version.docs.map((doc) => ({
            description: doc.description,
            id: doc.id,
            permalink: doc.permalink,
            source: doc.source.replace(/^@site\//, ''),
            title: doc.title,
          })),
          sidebars: version.sidebars,
        };
      });

      // The SDK reference: the TypeDoc project, and every declaration's permalink.
      const api = (allContent['docusaurus-plugin-typedoc-api'] as { [pluginId: string]: LoadedApi }).default;
      const permalinks: { [reflectionId: string]: string } = {};
      const collect = (reflection: TypeDocReflection): void => {
        if (reflection.permalink) {
          permalinks[reflection.id] = reflection.permalink;
        }
        reflection.children?.forEach(collect);
      };
      for (const { entryPoints } of api.loadedVersions[0].packages) {
        entryPoints.forEach(({ reflection }) => collect(reflection));
      }
      const project = JSON.parse(
        readFileSync(join(context.generatedFilesDir, 'api-typedoc-default.json'), 'utf8'),
      ) as unknown;

      file = { folders, sdk: { permalinks, project } };
    },

    name: 'mcp-source',

    async postBuild({ outDir }): Promise<void> {
      writeFileSync(join(outDir, 'mcp-source.json'), JSON.stringify(file));
    },
  };
}
