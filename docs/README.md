# Ordinate documentation

[Build your first chart](handbook/introduction.md) · [Choose a chart type](handbook/charts.md) · [Look up a method](handbook/chart.md)

For the interactive edition, run `pnpm install` and `pnpm dev` from the repository root. Open **Documentation** in the playground or append `/docs.html` to the local URL. Search with **⌘ K** or **Ctrl K**. Each chart page includes a working preview, copyable JavaScript and a link to the matching editor.

## Published releases

Select your installed version next to the Ordinate logo. **Next** follows the checkout and includes live previews. The archived guides use static examples so that running a newer chart engine cannot change what a reader sees. Search and navigation stay within the selected version.

- Open [the latest release](https://ordinate-playground.pages.dev/docs.html?version=latest) to follow updates.
- Share a pinned URL such as [v0.16.0 · Live SVG](https://ordinate-playground.pages.dev/docs.html?version=0.16.0#live-svg) to keep the same instructions. The same path works under `pnpm dev`.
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

Edit the Markdown in `docs/handbook/`. The playground uses `marked` as a development dependency to compile these same files into HTML for Vite. This keeps tables and code fences readable on GitHub and avoids maintaining a second guide or a custom Markdown parser. The chart package has no dependency on the renderer.

Use one H1 and a short lead per page, H2 sections, and relative links like `[Zoom](zoom.md#choose-axes)`. Register new pages in `apps/playground/src/docs/pages.ts`. In `charts.md`, use an H3 for each chart, followed by a one-paragraph summary and the data and option notes. Match its name to the public series type, ignoring spaces and case. Connect it to a gallery example and thumbnail in the docs app.

### Maintaining the release archive

`pnpm version-packages` runs Changesets and freezes the handbook alongside the new package version and changelog entry. Commit the generated `docs/releases/index.json` and new Markdown with the version bump. Unchanged pages reuse earlier snapshots. Keep prior revisions intact and edit the working handbook for new releases.

To backfill released versions, fetch the package tags and run `pnpm docs:archive`. It reads the tags named `@caelushq/ordinate@<version>` for missing changelog entries. Normal builds and checks use only committed files. The temporary npm staging placeholder has no release tag or changelog entry.

See [handbook checks](TESTING.md#handbook-checks) before submitting.
