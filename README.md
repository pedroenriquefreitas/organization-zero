# Organization Zero

Run your own company of AI agents, and see exactly what they are doing.

This is step 1 of 7: one employee does one real job. Nina, the match scout at Stoccer Inc., finds today's football matches and picks the three most interesting.

## Start it

You need [Node.js](https://nodejs.org) 20.19 or newer and an [Anthropic API key](https://platform.claude.com).

```sh
npm install
cp .env.example .env   # then paste your key into .env
npm start
```

On a Mac you can double-click `Start.command` instead of using the terminal.

Open http://localhost:4000 and press **Run this job**.

## A company is a folder

Everything is a text file in `companies/stoccer`. Change a file and the app picks it up.

| File | What it holds |
| --- | --- |
| `company.json` | Name, AI model, time zone and daily spending limit |
| `about.md` | What every employee knows about the company |
| `employees/scout.md` | Who the employee is and how they work |
| `jobs/daily-matches.json` | The job's steps, its owner and its cost limit |
| `runs/` | A record of each time a job ran. Stays on your computer. |

## Limits that protect you

- Employees can search and read the web. They can't run commands or touch your files.
- Each job stops around its cost limit, and no job starts if it could pass the daily limit. Costs are estimates, so also set a limit in your Anthropic account.
- The app only answers on your own computer.

## Check the code

```sh
npm test       # free, uses a stand-in for the AI
npm run check
```
