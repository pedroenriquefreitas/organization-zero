# Contributing

Thanks for helping. For anything bigger than a small fix, open an issue first, so nobody builds something that doesn't fit.

## Start

```sh
npm install
npm run practice   # every screen with made-up work, no key, no cost
npm test           # free, uses a stand-in for the AI
npm run check      # checks the types
```

Two tests are skipped by default. One needs a real MongoDB, and the comment above it in `test/database.test.ts` shows how to run it. The other needs a test mail server, and its setup isn't in the repository yet.

## Where things are

| Folder | What it holds |
| --- | --- |
| `server/` | The app on your computer: files, agents, plans, connections and limits |
| `web/` | The screens |
| `shared/` | What both use: what a company is made of, and the list of tools |
| `examples/` | The company people see first |
| `test/` | The tests |

## What fits

- **Simple first.** Prefer a plain file and a clear instruction to a new system. If the next model would make it unnecessary, leave it out.
- **Limits live in the app**, not in what the agent is told. An agent can forget an instruction.
- **Cheap by default.** Say in the pull request if a change adds AI calls.
- **Plain words.** The screens are for people who don't write code.
- **Tests never call a real AI**, and never contain real keys, addresses or customer data.

To add a tool that has an MCP address, start in `shared/connections.ts`. For one that only has a normal API, see `server/api.ts`.
