import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import type * as Preset from '@docusaurus/preset-classic';
import type { Config } from '@docusaurus/types';
import { themes as prismThemes } from 'prism-react-renderer';
import mcpSourcePlugin from './plugins/mcp-source/index';

const __dirname = dirname(fileURLToPath(import.meta.url));

const config: Config = {
  baseUrl: '/',
  favicon: 'img/favicons/favicon.ico',
  i18n: {
    defaultLocale: 'en',
    locales: ['en'],
  },
  markdown: {
    mermaid: true,
  },
  onBrokenLinks: 'warn',
  onBrokenMarkdownLinks: 'warn',
  plugins: [
    'docusaurus-plugin-sass',
    mcpSourcePlugin,
    [
      '@docusaurus/plugin-content-docs',
      {
        editUrl: (params: { docPath: string }): string => {
          const body = `Doc+Path:+\`${params.docPath}\``;
          return `https://github.com/quadnix/octo/issues/new?labels=octo-docs,documentation&body=${body}`;
        },
        id: 'architectures',
        path: 'architectures',
        routeBasePath: 'architectures',
        sidebarCollapsed: false,
        sidebarPath: './sidebars-architectures.ts',
      },
    ],
    [
      require.resolve('./plugins/typedoc-api/lib'),
      {
        gitRefName: 'main',
        packages: [
          {
            entry: {
              index: 'src/index.ts',
              types: { label: 'Types', path: 'src/index.type.ts' },
            },
            includeProjectDocuments: true,
            path: 'packages/octo',
            watchPattern: 'src/**/*.*',
          },
          {
            entry: {
              index: 'src/index.ts',
            },
            includeProjectDocuments: true,
            path: 'packages/octo-aws-cdk',
            watchPattern: 'src/**/*.*',
          },
          {
            entry: {
              index: 'src/index.ts',
              types: { label: 'Types', path: 'src/index.type.ts' },
              wording: { label: 'Wording', path: 'src/utilities/wording/event-wording.utility.ts' },
            },
            includeProjectDocuments: true,
            path: 'packages/octo-event-listeners',
            watchPattern: 'src/**/*.*',
          },
        ],
        projectDocuments: ['docs/contributions/**/*.md'],
        projectRoot: join(__dirname, '..', '..'),
        routeBasePath: 'sdk',
        typedocOptions: { useTsLinkResolution: true, watch: true },
      },
    ],
  ],
  presets: [
    [
      'classic',
      {
        blog: {
          blogSidebarCount: 'ALL',
          blogSidebarTitle: 'All Posts',
          editUrl: (params): string => {
            const body = `Doc+Path:+\`${params.blogPath}\``;
            return `https://github.com/quadnix/octo/issues/new?labels=octo-docs,documentation&body=${body}`;
          },
          showReadingTime: true,
        },
        docs: {
          editUrl: (params): string => {
            const body = `Doc+Path:+\`${params.docPath}\``;
            return `https://github.com/quadnix/octo/issues/new?labels=octo-docs,documentation&body=${body}`;
          },
          sidebarCollapsed: false,
          sidebarPath: './sidebars.ts',
        },
        theme: {
          customCss: './src/css/custom.scss',
        },
      } satisfies Preset.Options,
    ],
  ],
  projectName: 'Octo',
  themeConfig: {
    footer: {
      // eslint-disable-next-line no-restricted-syntax
      copyright: `Copyright © ${new Date().getFullYear()} Quadnix.`,
      links: [
        {
          items: [
            {
              label: 'Docs',
              to: '/docs/introduction',
            },
            {
              label: 'Architectures',
              to: '/architectures',
            },
            {
              label: 'Blog',
              to: '/blog',
            },
            {
              href: 'https://octo.quadnix.com/ui/',
              label: 'Octo App',
            },
          ],
          title: 'Resources',
        },
        {
          items: [
            {
              href: 'https://stackoverflow.com/questions/tagged/octo',
              label: 'Stack Overflow',
            },
            {
              href: 'https://discord.gg/n8rjuwXy',
              label: 'Discord Invitation',
            },
          ],
          title: 'Community',
        },
        {
          items: [
            {
              href: 'https://github.com/quadnix/octo',
              label: 'GitHub',
            },
          ],
          title: 'More',
        },
      ],
      style: 'dark',
    },
    // Replace with your project's social card
    image: 'img/docusaurus-social-card.jpg',
    mermaid: {
      options: {},
    },
    navbar: {
      items: [
        {
          label: 'Docs',
          position: 'left',
          sidebarId: 'docsSidebar',
          type: 'docSidebar',
        },
        {
          docsPluginId: 'architectures',
          label: 'Architectures',
          position: 'left',
          sidebarId: 'architecturesSidebar',
          type: 'docSidebar',
        },
        {
          label: 'SDK',
          position: 'left',
          to: '/sdk',
        },
        {
          label: 'Blog',
          position: 'left',
          to: '/blog',
        },
        {
          href: 'https://github.com/quadnix/octo',
          label: 'GitHub',
          position: 'right',
        },
        {
          className: 'navbar-app-button',
          href: 'https://octo.quadnix.com/ui/',
          label: 'Sign in',
          position: 'right',
        },
      ],
      logo: {
        alt: 'Octo Logo',
        src: 'img/logo.svg',
      },
      title: 'Octo',
    },
    prism: {
      additionalLanguages: ['bash'],
      darkTheme: prismThemes.oneDark,
      theme: prismThemes.oneDark,
    },
  } satisfies Preset.ThemeConfig,
  themes: ['@docusaurus/theme-mermaid'],
  title: 'Quadnix Octo',
  // Set the production url of your site here
  url: 'https://octo.quadnix.com',
};

export default config;
