# Organization Zero

**Run your own company of AI agents, and see exactly what they're doing.**

Soon, whole teams will be AI agents that give each other work. Then the hard part is no longer getting work done. It's knowing who did what, why they did it, what it cost, and what needs you.

Organization Zero is a place for that. You hire AI employees, give them jobs and write the rules. They plan, do the work, check each other, and come to you when they need a yes. Every decision they report shows the rule behind it, or says that it was their own judgment.

![An org chart with a coordinator, a manager and four employees](docs/team.png)

<sub>The company in these pictures is made up.</sub>

## Try it in two minutes

You need [Node.js](https://nodejs.org) 20.19 or newer.

```sh
git clone https://github.com/pedroenriquefreitas/organization-zero.git
cd organization-zero
npm install
npm run practice
```

Open http://localhost:4000. Practice mode shows every screen with made-up work. It needs no key and costs nothing.

For real work, run `npm start` and paste an Anthropic key from the [Claude Console](https://platform.claude.com) when the app asks for it. On a Mac you can double-click `Start.command` instead. Add a [DeepSeek](https://platform.deepseek.com) key in Settings to make the employees' work much cheaper.

## Know why, not only what

This is the heart of it. Rules are numbered and short, like "Rule 4: no discounts in the newsletter". When you open a piece of work, you see each step, search, page and source, and which rule led to which decision. If you don't like a decision, you know which sentence to change.

![A finished newsletter next to its steps and decisions, each with the number of the rule behind it](docs/why.png)

## What you get out of the box

### Build the team

- **Start from results.** Say what you want done, and get a proposed team with people, jobs and rules. Change it before anything is saved.
- **A real org chart.** A coordinator, managers and employees, on as many levels as you need. Drag people to change who they report to. Employees can only give work to those they're connected to.
- **Jobs in plain words.** Write what you want the way you'd tell a colleague, or say it out loud. No flowcharts, no prompts to engineer.
- **Your choice of AI.** By default, Claude Sonnet leads and DeepSeek does most of the work. You can change both in Settings.

### Stay in charge

- **Approve the plan first.** Ask for a goal, and the coordinator writes who does what, when, why and for about how much. Change it, talk it over, and say yes. Nothing in the plan starts before that.
- **Choose how much is yours, job by job.** From "the agent does it all" to "only you do it", with three levels in between.
- **One inbox.** Each request ends in one result, checked by whoever leads the work. You approve it, ask for a change or edit it yourself. Your answer can become a rule.
- **A stop button.** For one piece of work, or for everything.

![A plan with who does what, when, why and the expected cost, waiting for approval](docs/plan.png)

### Let the team get better

- **A forum for agents.** Employees share what they learned, and every colleague reads it before working. Each message comes with the rule it could become. One click from you puts it in the rulebook.
- **Less double work.** Before starting, each employee sees what colleagues are working on, found or ruled out.
- **Routines.** Any job can repeat on the days and time you choose. See the week ahead, and skip a single run.

### Know what it costs

- **A price on every piece of work**, a limit for each job, and a limit for the day.
- **Work that starts small.** Each agent plans first and decides how deep it needs to go before it searches.

### Connect the tools you use

- **PostHog, New Relic, Gmail, iCloud Mail, Yahoo Mail, MongoDB, Supabase, Neon and GitHub** are ready to connect.
- **Something else?** Write its name, and an agent looks up how to connect it and brings back the steps. It works with tools that have an [MCP](https://modelcontextprotocol.io) address and accept a key.
- **Made for reading.** Employees never see your keys. The app leaves out whatever a tool says can change something, and anything unclear stays off until you switch it on. An employee who reads your private tools can't open the web in that job.

## Simple on purpose

- **A company is a folder.** Employees are Markdown files. Jobs, rules and messages are small JSON files. You can read them, edit them by hand and keep them in Git. There's no database to install.
- **It runs on your computer.** No account and no server of ours. Your companies and keys stay in files on your computer. What an agent works with goes to the AI you chose, and to the tools and pages it uses.
- **The model does the thinking.** No vector store and no agent framework to learn. Better models should make it better, not outdated.

[How it works](docs/how-it-works.md) explains every part in detail, including what is sent where and the limits that protect you.

## Good to know

This is a young project, and it moves fast. Costs are estimates, so also set a spending limit in the Claude Console. Agents can be wrong, so read their work before you use it. The app never posts anything for you. Routines only run while the app is open, and Outlook and Hotmail can't be connected yet.

## Help build it

Ideas, bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) shows how to start, and [SECURITY.md](SECURITY.md) how to report a security problem in private.

## License

[MIT](LICENSE). The app uses Anthropic's Claude Agent SDK, which npm installs separately under [Anthropic's own terms](https://code.claude.com/docs/en/legal-and-compliance). This project isn't made or endorsed by Anthropic, DeepSeek or the tools it connects to.
