# Contributing

Thanks for your interest in Pajang!

## Workflow

1. Open an issue before large changes, so we agree on the direction before you start coding.
2. Fork the repo and branch off `main`.
3. Run the project locally following the [Local development](./README.md#local-development) section of the README.
4. Make sure every check passes before opening a pull request:

   ```sh
   npm run typecheck && npm run build
   ```

5. Schema changes go through `npm run db:generate`, which writes a new file under `drizzle/`. Never edit a migration that has already been released.

## Code guidelines

- Buyers are on a phone, often on weak signal. Keep store, product and order pages light, and checkout to as few taps as possible.
- The dashboard and the MCP server share the same server functions (`app/lib/*.server.ts`). Put validation there, not in a route, so both stay in step.
- UI text is in Indonesian. Keep the tone casual and short.
- Write comments only to explain _why_, not to repeat what the code does.
- Never commit secrets, `.dev.vars`, or local Wrangler state.

## License of contributions

Pajang is licensed under the AGPL-3.0-or-later. By submitting a pull request you agree that your contribution is released under the same license.

## Reporting bugs

Use the **Bug report** template when opening an issue. For security issues, follow [SECURITY.md](./SECURITY.md).
