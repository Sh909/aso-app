# Contributing

Issues and pull requests are welcome, in English or Spanish.

## Before you open a pull request

```bash
npm install
npm run typecheck
npm test
npm run build
```

`npm run demo` opens the app with made-up data, which helps when working on the interface.

## Guidelines

- Node runs the TypeScript directly, so use only syntax that can be erased (no `enum`, no parameter properties) and include the `.ts` extension in imports.
- Write every interface text in both languages: `t("Guardar", "Save")`. Server messages are written in Spanish and need an entry in `packages/core/src/lang.ts`; a test checks this.
- Tests use recorded responses and must not contact Apple.
- Keep the request limit in `packages/apple/src/gate.ts`. Going faster can get users blocked.
- Never turn a failed request into a rank. "Not found" and "could not check" are different results.
- Don't copy code from AGPL or Commons Clause projects. Code from MIT or Apache projects needs an entry in `THIRD_PARTY_NOTICES.md`.
- Never commit your `data/` folder, API keys or `.p8` files.
