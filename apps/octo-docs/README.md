# octo-docs

The source of the documentation site at [octo.quadnix.com](https://octo.quadnix.com/), built with
Docusaurus 3. Pages follow `docs/DOCUMENTATION-STANDARDS.md` at the repository root. Nothing in this
repository deploys it.

This app manages its own dependencies.

---

## A — Run the site locally

```sh
pnpm install
pnpm run start
```

## B — Build the API reference

The API pages are generated from the packages' JSDoc by the ported `typedoc-api` plugin, which needs
`octo-aws-cdk`'s index files to exist while it runs:

```sh
pnpm run plugin:pre-script
pnpm run plugin:build
pnpm run build
pnpm run plugin:post-script
```

## C — Upgrade Docusaurus

1. Update the dependencies in `package.json`.
2. Re-swizzle the theme components; each one under `src/theme/*/index.tsx` names its own reference.

## D — Ship the pages inside `octo-mcp`

`octo-mcp`'s `build` runs `utilities/write-mcp-docs.utility.ts`, which writes `dist/docs/knowledge.json`
into the package: every page under `docs/` but `docs/contributions/`, and under `architectures/`, cut at
each `##` and `###`; the API reference, read by TypeDoc from the entry points `docusaurus.config.ts`
lists, one chunk per declaration and per documented member or schema input, an error class with the kinds of
failure its `@throws` tags state. Each chunk carries the site address it is served at, so a page's own links
are addresses the agent reads. It also writes the map an agent reads first: each sidebar category with its
`link.description`, each page with its `description` frontmatter, and each module with the first sentence of its
JSDoc. The build fails on any of them without a description, or on a module whose first sentence names the
model it implements instead of what it gives.
The script's `SDK_ENTRY_POINTS` must match the plugin's packages.
