# octo-docs

The source of the documentation site at [octo.quadnix.com](https://octo.quadnix.com/), built with
Docusaurus 3. Pages follow `docs/DOCUMENTATION-STANDARDS.md`. This app manages its own dependencies,
and nothing in this repository deploys it.

---

## A — Run the site locally

```sh
pnpm install
pnpm run start
```

## B — Build the site

The `typedoc-api` plugin generates the API pages from the packages' JSDoc. It needs
`octo-aws-cdk`'s index files to exist while it runs, and every package but `octo-mcp` built first
(the root `README.md` B): a type one package takes from another is read from that package's `dist`.
The `mcp-source` plugin writes `build/mcp-source.json`, every page, sidebar and SDK declaration as
the site loaded it, which `octo-mcp`'s build reads:

```sh
pnpm run plugin:pre-script
pnpm run plugin:build
pnpm run build
pnpm run plugin:post-script
```

## C — Upgrade Docusaurus

1. Update the dependencies in `package.json`.
2. Re-swizzle the theme components; each one under `src/theme/*/index.tsx` names its own reference.

## D — Check a page before it is done

The hook and CI run `pnpm run check:docs-code` (every TypeScript block parses) and the secrets spec
(no account number, credential or provider id). The rest is by hand:

```sh
# prose wraps at 100; code blocks and table rows excluded
awk '/^```/{c=!c} !c && length>100 && $0 !~ /^\|/ {print FNR": "length}' <page>

# em and en dashes, allowed only inside captured output
grep -n '—\|–' <page>

# banned phrases
grep -nE "load-bearing|under the hood|leverage|seamless|it's worth noting|simply|just " <page>

# no version of anything we publish
grep -rnE '@quadnix/[a-z-]+[`"]? *@?~?\^?[0-9]+\.[0-9]+|pre-1\.0|written against' docs

# no page-order references
grep -rnE "next page|last page|previous page|next section|the book" docs

# no absolute local paths; /home/you/ is the stand-in
grep -rn '/Users/\|/home/\|/private/tmp\|/var/folders' docs | grep -v '/home/you/'

# link text naming a page matches its title; read each hit, proper nouns over-report
python3 - <<'EOF'
import re, glob
titles = {'/docs/' + f[5:-4]: re.search(r'^title:\s*(.+)$', open(f).read(), re.M).group(1).strip()
          for f in glob.glob('docs/**/*.mdx', recursive=True)}
for f in glob.glob('docs/**/*.mdx', recursive=True):
    for m in re.finditer(r'\[([^\]]+)\]\((/docs/[a-z0-9/-]+)\)', open(f).read()):
        text, want = ' '.join(m.group(1).split()), titles.get(m.group(2))
        if want and text[0].isupper() and text.lower() != want.lower():
            print(f, text, '->', want)
EOF

# the site compiles; then grep the built HTML for each anchor a page links to
npx docusaurus build --out-dir <scratch>
```

A build does not prove a mermaid diagram parses: run `mermaid.parse(code)` under jsdom, importing
`node_modules/mermaid/dist/mermaid.core.mjs`.
