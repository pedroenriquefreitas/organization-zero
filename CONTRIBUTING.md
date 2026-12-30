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
| `shared/languages/` | The app's texts in each language besides English |
| `examples/` | The companies that come with the app |
| `test/` | The tests |

## What fits

- **Simple first.** Prefer a plain file and a clear instruction to a new system. If the next model would make it unnecessary, leave it out.
- **Limits live in the app**, not in what the agent is told. An agent can forget an instruction.
- **Cheap by default.** Say in the pull request if a change adds AI calls.
- **Plain words.** The screens are for people who don't write code.
- **Tests never call a real AI**, and never contain real keys, addresses or customer data.

To add a tool that has an MCP address, start in `shared/connections.ts`. For one that only has a normal API, see `server/api.ts`.

## Add another AI

Claude, ChatGPT and DeepSeek are built in. The easiest to add is a service with an address that understands Claude's API, the way DeepSeek does. For any other, put a gateway that translates in between, or write its own loop, as `server/openai.ts` does for ChatGPT. The limits and tools in `server/desk.ts` are shared. Follow what is there for `deepseek`:

1. **`shared/model.ts`**: add its name and model to `Ai` and `AIS`. In `aiFor`, decide if it may read work from private tools.
2. **`server/agent.ts`**: copy `deepseek()` with the new address, key and prices, and use it in `agent` where `deepseek()` is used. The prices matter, because the cost limits depend on them.
3. **`server/app.ts`** and **`ready` in `server/office.ts`**: add its key to `KEYS`, and say what happens when there is none.
4. **`web/src/ai.tsx`**: add it to the choices in Settings, with a field for its key.

Then search the code for `deepseek` to find the smaller places, such as error messages.

## Add a language

The English texts stay in the code, marked with `tr`. Each other language is one file in `shared/languages`, with the English text on the left and the translation on the right. The example companies are in the same file.

1. Run `npx tsx test/texts.ts it`, with the code of your language. It creates `shared/languages/it.json` with every text in English. The language then shows up in the app by itself.
2. Translate the right side. Keep marks such as `{0}`, which stand for a name or a number, and move them where your language needs them.
3. In `shared/departments.ts`, add your word for “(example)” to `EXAMPLE`. In `shared/model.ts`, add your titles for “Plan the day” and “Lead the team” to `standing`.
4. Run `npm test`. It finds missing texts and lost marks.
5. Run `npm run practice` and look at the screens. The made-up answers there stay in English.

To correct a translation, change the right side in the same file. If you add or change a text in the app, run the command from step 1 for each language, and translate what is new. A native speaker's look at the Spanish, French and German texts is very welcome.
