# How it works

Every part of Organization Zero in detail, and the limits that protect you. For the short version, read the [README](../README.md).

## The ideas

- **Employee.** An AI agent with a role, its own way of working, and jobs.
- **About the company.** One text that every agent reads before every job, so you explain your company once. Open it from the top of any screen.
- **Speak instead of typing.** The text boxes have a microphone. It uses the speech recognition of your browser, so it needs no key and costs nothing. Chrome sends the audio to Google to do that.
- **Job.** Plain text: write what you want, the way you'd tell a colleague. The agent plans first, decides how deep to go, and only then searches the web. If you didn't name the job, the AI gives it a short name, for less than a cent.
- **How much is yours.** Each job has a level: the agent does it all, it asks when it matters, it always asks, it prepares and you do it, or only you do it. You can also write "show me the outline before you go on" in the job itself.
- **Internet.** Every employee can use it, unless you switch it off when you edit them. Then they work only with what you, the company text and their colleagues give them. A job that reads a private tool never uses the internet, whatever this says.
- **Rule.** Numbered and short. Each decision an agent makes points to the rules behind it.
- **Terminal and audit.** While agents work, a terminal shows each thing they do. Later, any piece of work shows its steps, searches, pages, decisions and rules.
- **Start from results.** Say or write what you want done, and get a proposed team on the org chart: managers, employees, jobs and rules. You see what would change before anything is saved. The proposal comes from the app (a few cents), or for free from your own Claude or ChatGPT: copy a text, talk there, paste the answer back.
- **Org chart.** Drag people to arrange them. You alone, one coordinator, everyone talks, or a director on top. Any employee can be a manager with their own people, on as many levels as you need. Work goes down and comes back up one level at a time. The app enforces it: an employee can only give work to those it's connected to. When everyone who was asked has finished, the coordinator checks the results together, and can send each one back once with what is missing. Work you ask an employee for directly gets the same last look: the coordinator can improve the text or ask the employee for one more version before it reaches your inbox. Routines skip this, to save money.
- **Plan.** Click “Make a plan”, and whoever leads the team decides what matters most. Or say what to focus on first, such as new customers. They first decide what the result must have to be worth it, and you can read and change those tests. Then they choose the way of working that fits: picking between options, finding a cause, writing something, reaching a goal and watching something all need a different team effort. They tell you in a few words how it will work and about how much it costs, and the full list is one click below: what, who, when and why. Change it, talk it over, and approve it. Nobody starts before that. Then the work flows by itself: what needs nothing starts right away, and everything else starts when the work it builds on is done. Everyone knows what the whole is for, and not only their own part. Before the last part starts, the leader compares what came in with the tests, and can add up to two pieces of work if something important is missing. Work that reads private tools never gets such additions. What repeats becomes a routine. Asking one employee for something still starts right away.
- **Inbox.** One request gives one result: the final version, checked by whoever leads the work. Plans and earlier versions stay on the board. When something needs your yes, you see who asked for it, what you approve and what happens next. The app never posts anything, so you copy the text or email it to yourself. Your answer goes back to the agent, and can become a rule.
- **Report.** The last part of a plan joins everyone's work into one report that takes a position. Whoever writes it gets the finished results in full and uses the same AI as the leaders. The source stands right behind each claim, and tables and small charts appear where the numbers support them. The coordinator then judges it: is it better than what one AI would say, and is the strongest objection in it? Below the report you see everyone who worked on it, what each one brought and how much they looked up. “Write it again” makes a new version from the same findings, without new searches.
- **Nothing made up.** When the writer looked nothing up, the app compares the report with what they were given. A chart with other numbers or a link nobody found is taken out, and the coordinator gets a list of numbers to check.
- **No search twice.** Before starting, an employee reads one short line on what each colleague is covering, found or ruled out in the last two days. The lines come from work already done, so they need no extra AI call. What was read in a private tool is only shown to those who read the same tool.
- **Forum.** Plain messages that every agent reads before working. An agent writes each message together with the rule it could become, so "Make this a rule" adds it to the rulebook without using the AI again.
- **Connections.** Employees can read the tools you already use: PostHog, New Relic, Gmail, iCloud Mail, Yahoo Mail and other inboxes (as many as you need), Supabase, Neon, GitHub, or any other tool with an [MCP](https://modelcontextprotocol.io) address that takes a key. Only write the tool's name, and an agent finds out on the web how to connect it and comes back with simple steps. A job names the tools it needs, and waits until you connect them. New Relic is read through its normal API, because its MCP server needs a paid plan; `server/api.ts` is the place to add another tool like that. When a tool refuses, the app shows its own answer and what to check, the most likely first. Outlook and Hotmail can't be connected yet, because Microsoft only accepts its own sign-in page.
- **Database.** Connect a MongoDB database under Connections, and choose which collections and fields employees can see. A job that reads it answers with your own numbers, and the audit keeps every question it asked.
- **Routines.** A job can start by itself on the days and time you choose, while the app is open. The Routines page shows the next seven days and what comes next. Skip a single time, or delete the routine: the job stays, and the routine can come back for 20 days. If the app was closed or the computer asleep, a routine still starts within 10 minutes of its time. After that it counts as missed.
- **Stop.** While anything runs, a Stop button sits at the bottom right, for one piece of work or all of it. The AI ends at once, what it found stays, and the cost so far is an estimate.
- **Changes while people work.** Moving or removing somebody who is working asks you first, and shows exactly what would stop. Other changes, such as a new role or text, count from their next job on.
- **Delete a company.** At the end of Settings, in the danger zone. You type the company's name, its running work stops, and its folder, keys and database address are deleted, without a copy. Only your own backups can still have it.
- **Email me this.** Every report can go to your own address, from an inbox you connected or through your own email app. Only you can press the button, and it can't go to anyone else.

## A company is a folder

There's no database. Everything is a text file in `companies/<name>`, and the app picks up any change you make by hand.

| File | What it holds |
| --- | --- |
| `company.json` | Name, structure, language and daily limit |
| `about.md` | What every employee knows |
| `employees/*.md` | Who each employee is |
| `jobs/*.json` | What to do, who does it, level, routine and cost limit |
| `database.json` | Which collections and fields employees can see, without the address |
| `you.json`, `routines.json` | Your address for reports, and routines you deleted lately |
| `connections.json`, `guides.json` | Which tools are connected and what employees can look up in them, without the keys, and saved steps |
| `rules/*.json` | One numbered rule per file |
| `runs/`, `forum/` | The work done and the messages |

The folder `examples` holds two companies to look around in: a financial research desk and a marketing agency. When you start the app, each one is copied to `companies` once. An update never changes a company you already have. Create your own next to them. You can delete the folders of the examples, and they won't come back. Your own companies stay on your computer and are not part of this repository.

## Limits that protect you

- Employees can search and read the web. You can switch the internet off for each employee: the app then gives them no way to open it. Colleagues who have it can still look something up and hand over the result. Employees can't run commands, and they can't touch your files.
- An agent can't search before it has a plan. On DeepSeek, where searches have no price of their own, it can then search as much as the job needs, within the job's cost limit. On Claude it gets 1 search for a quick job, 4 for a focused one and 10 for a deep one. ChatGPT gets the same, but it can do several searches in one go, so it can pass that number a little.
- The database is read only. The app refuses an address whose user could change data, and accepts only questions that read. Fields that look personal start hidden, and the hidden ones are removed inside the database, before an employee's question runs. Each question stops after 10 seconds and brings back at most 60 rows.
- A job that reads the database can't open the web, so your data can't leave through a search. What the employee reads is sent to Claude or ChatGPT, whichever you use, like everything else it works with.
- The app itself talks to a connected tool, and employees never see its key. It offers them only what says it reads, or what you switched on, and leaves out everything that can change something. A job can do 6 lookups when it's quick, 12 when it's focused and 25 when it's deep, and long answers are cut.
- An inbox is opened in a way that can't change it: emails stay unread, and employees can't send anything. If you choose that inbox for "Email me this", the app itself uses the same app password to send your reports to your own address. Automatic emails with sign-in codes or password links are hidden, as far as their subject shows it.
- Someone who reads a connected tool, an inbox or a database has no web and can't give work to colleagues in that job. So a text inside an email can't make them send your data anywhere. That work never uses DeepSeek.
- When an agent looks up how to connect a tool, it never sees a key. The app checks if the address is on the tool's own website, and warns you before you paste a key when it isn't.
- Keys of tools and app passwords stay in `.connections.json`, and the address of the database stays in `.databases.json` on your computer, outside the company's folder.
- You choose the AI in Settings: Claude for everyone, ChatGPT for everyone, or a cheaper mix where Claude or ChatGPT leads and employees use DeepSeek. When the chosen one isn't connected, Claude or ChatGPT does the work. DeepSeek doesn't promise to keep what it receives out of its training, so jobs that read the database or a connected tool never use it, but their reports can reach colleagues who do.
- ChatGPT works with an OpenAI key, or with your ChatGPT Plus or Pro plan. If you sign in with your plan, the work counts toward the plan's limits instead of costing money, also for routines, and the app never moves to a paid key when the plan is used up. The sign-in stays in `.chatgpt.json` on your computer. OpenAI doesn't say if what goes through a plan stays out of its training, so jobs that read private tools use it only after you allow that in Settings. Anthropic doesn't let other apps sign in with a Claude plan, so Claude needs a key.
- Each job stops around its cost limit, and no job starts if it could pass the daily limit. Costs are estimates, so also set a limit where you created the key, and add only a little credit.
- Agents can pass work along at most four times in a row before it stops.
- The app only answers on your own computer. Your key stays in the `.env` file there.
