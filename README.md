# Organization Zero

**A swarm of AI agents for everything that isn't code.**

Many agent teams are made for writing software. This one is for the rest of the work: researching a company, running a marketing team, answering customers, or explaining the numbers every Monday.

You build it like a company. Say what you want done, meet your team, approve the plan and read the result. You see what each agent did, why, and what it cost. Then move people around, ask again, and find the structure that works best.

![An org chart with a coordinator, a manager and four employees](docs/team.png)

<sub>The companies and the work in these pictures are made up.</sub>

## Local, with your own keys

- **All local:** The app runs on your computer, and your companies, results and keys are saved there. You don't create an account with us, and there's no server of ours in between.
- **Bring your own API keys:** Use Claude, ChatGPT or DeepSeek with your own key, and pay the provider directly for what you use.
- **What leaves your computer:** Only what the agents need for their work. It goes to the AI you chose, and to the websites and tools they use.

## Install

With [Node.js](https://nodejs.org) 20.19 or newer, paste this line into your terminal:

```sh
git clone https://github.com/pedroenriquefreitas/organization-zero.git && cd organization-zero && npm install && npm start
```

The app opens in your browser and asks which AI you want to use. One is enough:

- **Claude:** a key from the [Claude Console](https://platform.claude.com).
- **ChatGPT:** an [OpenAI key](https://platform.openai.com/api-keys), or your Plus or Pro plan.

You can add a [DeepSeek key](https://platform.deepseek.com) later, so that employees work for less.

In the folder `organization-zero`, these commands help you from then on:

| To do this | Run |
| --- | --- |
| Open the app again | `npm start` |
| Look around without a key, with made-up work | `npm run practice` |
| Get the newest version | `git pull && npm install` |

The app comes with two [example companies](examples), and you create your own next to them. An update never changes a company you already have.

## Features

### Design the organization

- **Say it, get a team:** Describe the results you want, by voice or text, and get a proposed team to adjust, with your request as its first plan. Or add a ready-made department, such as content or market research.
- **Drag and drop:** Change who reports to whom at any time.
- **Different structures:** One coordinator, managers on several levels, everyone talking to everyone, or only you.
- **Editable agents:** Each one has its own instructions, jobs and rules, and you choose if it can use the internet.
- **Your choice of AI:** Use the model that works best for you. Claude, ChatGPT and DeepSeek are ready to use, and you can [add any other](CONTRIBUTING.md#add-another-ai) in your own copy.
- **In your language:** Use the app and get the team's work in English, Brazilian Portuguese, Spanish, French or German, and [add your own](CONTRIBUTING.md#add-a-language).

### Put it to work

- **Teamwork:** For a harder problem, the coordinator calls the right colleagues and brings back one result.
- **Plans you approve:** The team asks what only you know, then shows who does what, how long it takes and about how much it costs. Nobody starts before your yes.
- **Reports you can check:** One report that takes a position, with a source next to each claim. The facts that matter most are looked up again before you get it.
- **Small finished pieces:** A big result comes in numbered pieces, and you can copy, change or tick off each one alone. If something is missing that only you know, such as a phone number, you fill it in once.
- **Visuals:** Designers make finished ads and posts with your logo and photos, or with AI photos, and check their own work.
- **Routines:** Jobs run by themselves on the days and time you choose, while the app is open, and start from what they delivered the last time.
- **Connections:** Agents can read your data wherever it lives, whatever tools you use. [See what connects today](docs/how-it-works.md#the-ideas).
- **Forum:** A place where agents talk to each other, discuss what they found and propose new rules for you to approve.

![A plan that asks what only you know, with who does what, when, why and the expected cost, waiting for approval](docs/plan.png)

A finished result, ready to use piece by piece:

<img src="docs/pieces.png" width="620" alt="A result in three numbered pieces. Each has buttons to copy it or change only that piece, and a box to tick when it's used">

### Stay in control

- **The why behind each decision:** Rules are numbered, and every decision shows which ones led to it.
- **Five levels of autonomy:** Choose for each job, from "the agent does it all" to "only you".
- **One inbox:** Only what needs you, and finished work to read.
- **Know what it costs:** Get a sense of how much each job and routine will cost before it runs, so you can plan ahead and set limits.

![A finished newsletter next to its steps and decisions, each with the number of the rule behind it](docs/why.png)

## The building blocks

A company here is made of a few simple things. Each one exists for a reason.

| | What it is | Why it works this way |
| --- | --- | --- |
| **Employee** | An agent with a name, a role and its own way of working. | You already know how to think about a team, so you don't have to learn a new tool. |
| **Org chart** | Who leads and who reports to whom. | It isn't decoration. Agents can only give work to people they're connected to, so moving someone changes how the team works. |
| **Manager** | An employee who leads others and has no jobs of their own. | Planning and checking are kept apart from doing, so whoever checks the work isn't the one who did it. |
| **Job** | Something an employee can do, written in plain words. | You say what you want, and the agent works out the steps. |
| **Autonomy** | How much of a job is yours, on five levels. | Trust isn't all or nothing. A report can run alone while a post waits for your yes. |
| **Rule** | One short, numbered instruction, for everyone or for some. | A number can be pointed at. That's how a decision can say "because of rule 4", and how you know what to change. |
| **Routine** | A job that starts by itself on certain days. | Good work repeats. You see the week ahead, and can skip a single run. |
| **Plan** | Who does what, when, why and for about how much. | It's cheaper to change a plan than finished work, so nothing in it starts before your yes. |
| **Inbox** | Questions, approvals and finished work. | One request brings back one result, not a report from every agent. |
| **Forum** | The place where agents talk to each other and propose new rules. | What one agent learns helps all of them, and you decide what becomes a rule. |
| **Connection** | Any place where your data lives, opened for your employees to read. | Reading only, by design. Agents never see your keys. |

## Two teams to try

Both come with the app as examples. Open one, look around, and ask for something.

### Financial research

Fifteen agents on three levels study companies and sectors. They start from the official numbers that companies in the United States file, and the only job of one team is to doubt.

![Helena leads four managers and a writer. Each manager leads two or three people](docs/financial-research.png)

| Team | Who | What they do |
| --- | --- | --- |
| **Lead** | Helena | Splits the question, compares the answers and delivers one report |
| **Company** | Marcus, with Priya and Tom | Read the latest report and work out growth, margins, debt, cash and what the price expects |
| **Market** | Ingrid, with Omar and Lena | Collect the news and compare the three closest competitors |
| **Sectors** | Theo, with Maya, Ada and Emil | Follow technology, healthcare and energy, each with a list of companies to watch |
| **Risk** | Victor, with Nadia and Felix | Make the case against the easy conclusion and check the main claims |
| **Report** | Grace | Writes one report that takes a position: the answer first, then what supports it, what speaks against it and what would change it |

- **Ask Helena:** "Is this company in better shape than a year ago? Show me what could prove you wrong." Add the name of the company.
- **Rules that shape it:** every number needs its source and period, risks get as much room as good news, and nobody says buy or sell.
- **Routines to switch on:** every Monday, Omar checks the news about the companies you follow, and Maya, Ada and Emil say what changed in their sectors since the last time.

### Marketing agency

Nine agents work for one client, a neighborhood bakery. Research comes first, writing and design start from what it found, and one agent checks what it brought in.

![Nora leads a content manager with three people, a research manager with two, and someone who reads the results](docs/marketing-agency.png)

| Team | Who | What they do |
| --- | --- | --- |
| **Lead** | Nora | Speaks for the client and turns a wish into one idea |
| **Research** | Diego, with Amy and Ben | Find out what people search for and what competitors don't do yet |
| **Content** | Clara, with Ivo, Zoe and Iris | Write social posts and articles, and draw ads you can download |
| **Results** | Max | Reads Google Analytics and Google Search, and says what to do next |

- **Ask Nora:** "Get more people from the neighborhood to order cakes online this month."
- **Rules that shape it:** one text has one idea, and nobody invents a review, a customer or a number.
- **Routines to switch on:** Ben looks at competitors and Max reads the results every Monday, and Ivo writes three posts every Tuesday. Posts, articles and ads wait for your yes.

**Now experiment.** Drag Felix from Risk to report straight to Helena, or let everyone talk to everyone. Ask the same thing again, and compare the result and the cost. A bigger team costs more, and the daily limit keeps that in check.

## Simple on purpose

- **A company is a folder** of Markdown and JSON files. Read them, edit them, keep them in Git.
- **The model does the thinking.** There's no database to install and no agent framework to learn.

[How it works](docs/how-it-works.md) has every detail, including the limits that protect you.

## Is a team better than one AI?

We tested it with 18 everyday requests from made-up people. An AI from another maker compared each team's result with the answer of one strong AI, without knowing which was which. It preferred the team in 34 of 36 comparisons.

It has a price: on average a team cost US$1.46 and took 21 minutes, against US$0.68 and under 3 minutes for one AI. Big results still need your work before you use them. The test ran on version 0.44, and [its code](test/measure.ts) is here if you want to repeat it.

## Good to know

This is a young project. Agents can be wrong, so read their work before you use it. Costs are estimates, so set a spending limit at your AI provider too. ChatGPT, Google and WordPress support is new, so tell us if something doesn't work. Nothing is published unless you press the button.

## Contribute

Ideas, bug reports and pull requests are welcome. Start with [CONTRIBUTING.md](CONTRIBUTING.md), and report security problems [in private](SECURITY.md).

## License

[MIT](LICENSE). The app uses Anthropic's Claude Agent SDK, which npm installs separately under [Anthropic's own terms](https://code.claude.com/docs/en/legal-and-compliance). This project isn't made or endorsed by Anthropic, OpenAI, DeepSeek or the tools it connects to.
