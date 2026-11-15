import { readFileSync } from 'node:fs';
import ts from 'typescript';

/**
 * A sidebar item as `sidebars.ts` declares it.
 */
export type SidebarItem = {
  id?: string;
  items?: SidebarItem[];
  label?: string;
  link?: { description?: string };
  type: string;
};

/**
 * Reads the sidebars of the docs site.
 */
export class SidebarReaderUtility {
  /**
   * The sidebars a `sidebars.ts` exports; the site's package is CommonJS, so the file is compiled here, not imported.
   */
  static read(path: string): Record<string, SidebarItem[]> {
    const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    });
    const exported: { exports: { default?: Record<string, SidebarItem[]> } } = { exports: {} };
    new Function('module', 'exports', outputText)(exported, exported.exports);
    return exported.exports.default ?? {};
  }
}
