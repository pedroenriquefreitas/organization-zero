# Organization Zero

**Build a company of AI agents, try different ways to organize it, and see exactly what it's doing.**

One agent is easy. A whole team raises new questions. Who should lead? Who talks to whom? What runs every morning, and what waits for your yes? Organization Zero lets you try the answers with a real team: draw the org chart, give it work, and see what each agent did, why, and what it cost.

![An org chart with a coordinator, a manager and four employees](docs/team.png)

<sub>The company in these pictures is made up.</sub>

## Install

With [Node.js](https://nodejs.org) 20.19 or newer, paste this line into your terminal:

```sh
git clone https://github.com/pedroenriquefreitas/organization-zero.git && cd organization-zero && npm install && npm start
```

The app opens in your browser and asks for an Anthropic key from the [Claude Console](https://platform.claude.com). Next time, `npm start` is enough. To look around without a key, with made-up work, use `npm run practice`. The app comes with one [example company](examples/stoccer), the team of a fantasy football game, and you create your own next to it.

## Features

**Design the organization**

- **Say it, get a team.** Describe the results you want, by voice or text, and get a proposed team to adjust.
- **Drag and drop.** Change who reports to whom at any time.
- **Different structures.** One coordinator, managers on several levels, everyone talking to everyone, or only you.
- **Editable agents.** Each one has its own instructions, jobs and rules.
- **Your choice of AI.** Claude leads and DeepSeek does the cheaper work, or Claude does it all.

**Put it to work**

- **Teamwork.** For a harder problem, the coordinator calls the right colleagues and brings back one result.
- **Plans you approve.** See who does what, when and for about how much, before anyone starts.
- **Routines.** Jobs run by themselves on the days and time you choose, while the app is open.
- **Connections.** Agents read PostHog, New Relic, Gmail, MongoDB, Supabase, Neon, GitHub and [other tools](docs/how-it-works.md#the-ideas).
- **Shared learning.** Agents post what they learned in a forum, and one click turns it into a rule.

**Stay in control**

- **The why behind each decision.** Rules are numbered, and every decision shows which ones led to it.
- **Five levels of autonomy.** For each job, from "the agent does it all" to "only you".
- **One inbox.** Only what needs you, and finished work to read.
- **Costs in sight.** A price on every piece of work, and limits per job and per day.
- **Stop button.** End one piece of work, or everything.

![A finished newsletter next to its steps and decisions, each with the number of the rule behind it](docs/why.png)

## Teams to try

Paste one of these when the app asks what you want, or say it in your own words.

- **Financial research.** "Every Monday, tell me what changed at the five companies I follow. One person reads the news, one reads the reports, and one looks for what could go wrong. I want one page, with sources."
- **Marketing agency.** "Find out what people search for in our market, watch three competitors, and write two posts a week. A manager checks everything before I see it."
- **Finance back office.** "Compare the budget with what we really spent, explain the biggest differences, and prepare the checklist to close the month. Ask me when a number is missing." Connect the database with the numbers, or paste them in.

Then drag someone to another place, run the same request again, and compare the result and the cost.

![A plan with who does what, when, why and the expected cost, waiting for approval](docs/plan.png)

## Simple on purpose

- **A company is a folder** of Markdown and JSON files. Read them, edit them, keep them in Git.
- **It runs on your computer.** Your companies and keys stay there. What an agent works with goes to the AI you chose, and to the tools and pages it uses.
- **The model does the thinking.** There's no database to install and no agent framework to learn.

[How it works](docs/how-it-works.md) has every detail, including the limits that protect you.

## Good to know

This is a young project. Agents can be wrong, so read their work before you use it. Costs are estimates, so set a spending limit in the Claude Console too. The app never posts anything for you.

## Contribute

Ideas, bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems [in private](SECURITY.md).

## License

[MIT](LICENSE). The app uses Anthropic's Claude Agent SDK, which npm installs separately under [Anthropic's own terms](https://code.claude.com/docs/en/legal-and-compliance). This project isn't made or endorsed by Anthropic, DeepSeek or the tools it connects to.
