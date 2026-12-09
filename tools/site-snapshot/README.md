# site-snapshot

Copies nerinefloral.com (Squarespace) into the storefront: every page's
sections and blocks with their exact grid positions, the footer, nav, all
products with variants, prices, stock and checkout fields, and every image.

```bash
cd tools/site-snapshot
npm install
npx playwright install chromium   # one-time browser download
npm run snapshot                  # ~2 min; writes ../../storefront/public/content/site.json + media/
```

Flags: `--no-media` (content only), `--serve-local` (point the site at the
downloaded images instead of Squarespace's CDN; see the note in snapshot.mjs
about why that's off by default). `CHROMIUM_PATH=/path/to/chrome` reuses an
existing Chrome.

Re-run whenever the shop edits the Squarespace site before cutover; already
downloaded images are skipped. The script logs any block type it doesn't
support yet (`unsupported block(s): …`). Those need a component in
`storefront/src/components/blocks/`.

**Keep `storefront/public/media/` somewhere safe after the final run.** Once
Squarespace is cancelled it's the only copy of their product photography at
full size.
