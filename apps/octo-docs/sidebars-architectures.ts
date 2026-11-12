import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  architecturesSidebar: [
    {
      id: 'overview',
      label: 'Overview',
      type: 'doc',
    },
    {
      id: 'zero-cost-api-on-lambda',
      label: 'Zero-Cost API on Lambda',
      type: 'doc',
    },
    {
      id: 'website-on-cloudfront',
      label: 'Website on CloudFront',
      type: 'doc',
    },
  ],
};

export default sidebars;
