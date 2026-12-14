# Contributing

Thanks for your interest in Assistant!

## Ways to help

- **Report bugs** with the bug report template: version, provider/model, platform and screenshots.
- **Suggest features** with the feature request template or start a Discussion.
- **Share your setup** — which provider, plugins and MCP servers you use.
- **Send pull requests** for bugs, docs, translations and plugins.

## Development setup

Requirements: Node.js 22+ (tested on Node 26) and Windows for desktop builds.

```bash
npm install
npm run dev
npm run typecheck
```

Before opening a PR, please make sure:

1. `npm run typecheck` passes.
2. Relevant tests pass:
   - `npm run test:tools`
   - `npm run test:mcp`
   - `npm run test:plugins`
   - `node scripts/smoke-terminal.mjs` (after building `release/win-unpacked`)
   - `node scripts/smoke-final-answer.mjs`
3. The change is described clearly in the PR: what problem it solves and how it was tested.

## Code style

- TypeScript strict mode, no `any` where avoidable.
- Follow the structure and naming of the surrounding code.
- Keep UI strings translatable: add Russian text through `t(...)` and the English mapping in `src/shared/i18n.ts`.
- Never commit secrets, keystores, `settings.json` or `release/` artifacts.

## Adding a built-in plugin

1. Add the plugin metadata and tools to `src/shared/plugins.ts`.
2. Implement its MCP server in `src/main/plugins/servers.ts` and register it in `createPluginServer`.
3. Add an icon to `src/renderer/src/components/SettingsModal.tsx`.
4. Add tests/coverage and update both README files.

## Release

Maintainers release by bumping the version, tagging `vX.Y.Z` and pushing the tag. See [RELEASE.md](RELEASE.md).
