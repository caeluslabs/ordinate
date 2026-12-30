# Ordinate documentation

[Build your first chart](handbook/introduction.md) · [Choose a chart type](handbook/charts.md) · [Look up a method](handbook/chart.md)

Open the [interactive handbook](https://ordinate-playground.pages.dev/docs/) or run `pnpm install` and `pnpm dev` from the repository root and visit `/docs/`. Search with **⌘ K** or **Ctrl K**. Each chart page includes a working preview, copyable JavaScript and a link to the matching editor.

## Published releases

Find your installed version in the [release archive](https://ordinate-playground.pages.dev/docs/releases/). **Next** follows the checkout and includes live previews. The header picker appears with the first stable major release and lists only **Next** and published major milestones such as v1.0.0 and v2.0.0. Other versions show a static version badge. Archived examples are static, and search stays within the selected version.

- Open [the latest stable release](https://ordinate-playground.pages.dev/docs.html?version=latest) to follow updates. For a release candidate, select its exact version in the archive.
- Share a pinned URL such as [v0.16.0 · Live SVG](https://ordinate-playground.pages.dev/docs/v/0.16.0/live-svg/) to keep the same instructions. The same path works under `pnpm dev`. Earlier `/docs.html` bookmarks still work.
- Releases through 0.16.0 predate this handbook. Their usage guides come from the package README at each Git tag. Check the release notes on the overview for changes since the guide was written.

## Handbook

| Get started                                                  | Build a chart                             | Add interaction                                                |
| ------------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------- |
| [Introduction](handbook/introduction.md)                     | [Chart types](handbook/charts.md)         | [Tooltips, selection and drill-down](handbook/interactions.md) |
| [Installation and package entries](handbook/installation.md) | [Data and series](handbook/data.md)       | [Zoom, pan and linked views](handbook/zoom.md)                 |
| [TypeScript](handbook/typescript.md)                         | [Axes and scales](handbook/axes.md)       | [Streaming data](handbook/streaming.md)                        |
| [Renderers](handbook/renderers.md)                           | [Styling and themes](handbook/styling.md) | [Accessibility](handbook/accessibility.md)                     |

| Integrate and export                                                           | API reference                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------ |
| [React component, refs and hook](handbook/react.md)                            | [Chart API](handbook/chart.md)                   |
| [Server rendering](handbook/server.md)                                         | [Chart options](handbook/options.md)             |
| [React and SSR framework recipes](guides/react-and-ssr.md#5-framework-recipes) | [Events](handbook/events.md)                     |
| [Exporting images and data](handbook/export.md)                                | [Errors and troubleshooting](handbook/errors.md) |

## Contributing

- Read [project status](STATUS.md), [testing instructions](TESTING.md), [benchmarks](BENCHMARKS.md) and the [accessibility audit](accessibility-audit.md).
- Check the [public contract](../packages/core/src/api/ordinate-api.d.ts), [amendments](design/v0.4-amendments.md), [architecture](design/architecture.md) and [decision records](decisions/README.md).
- See [adding a chart type](guides/adding-a-chart-type.md), [task briefs](tasks/README.md), the [glossary](GLOSSARY.md) and [lessons learned](LEARNINGS.md).

### Updating the handbook

Edit the Markdown in `docs/handbook/`. For live updates while writing, run `pnpm --filter playground dev:docs` and open the Astro server’s `/docs/` URL. For the full site, `pnpm dev` builds the handbook once at startup and serves it alongside the gallery and React demo. Restart that command after editing a guide.

Use one H1 and a short lead per page, H2 sections, and relative links like `[Zoom](zoom.md#choose-axes)`. Register new guides in `sections` in [prepare.mjs](../apps/playground/handbook/prepare.mjs). This script converts the guides and release snapshots into a Starlight collection and builds a search index per edition. The generated directories `src/content/docs/` and `.generated/` under `apps/playground/handbook/` are disposable.

In `charts.md`, use an H3 for each chart, followed by a one-paragraph summary and the data and option notes. Match its name to the public series type, ignoring spaces and case. Connect it to a gallery example in [demos.ts](../apps/playground/src/docs/demos.ts) and add its illustration in [thumbnails.ts](../apps/playground/src/docs/thumbnails.ts).

Astro and Starlight provide static HTML, heading navigation and syntax highlighting from the same Markdown readers see on GitHub. The handbook and playgrounds share [local variable fonts](../apps/playground/src/fonts.css) from Fontsource. Geist is used for text and controls, and Geist Mono for code and keyboard shortcuts. This avoids third-party font requests. These are development dependencies of the playground only. The workspace pins Starlight 0.43.4’s MDX dependency to the 8.1 series for compatibility with its Markdown compiler.

### Maintaining the release archive

`pnpm version-packages` runs Changesets and freezes the handbook alongside the new package version and changelog entry. Commit the generated `docs/releases/index.json` and new Markdown with the version bump. Unchanged pages reuse earlier snapshots. Keep prior revisions intact and edit the working handbook for new releases.

To backfill released versions, fetch the package tags and run `pnpm docs:archive`. It reads the tags named `@caelushq/ordinate@<version>` for missing changelog entries. Normal builds and checks use only committed files. The temporary npm staging placeholder has no release tag or changelog entry.

See [handbook checks](TESTING.md#handbook-checks) before submitting.
