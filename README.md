# Weekend Five

Five personal tools in one app that runs on your own computer.

![The dashboard with sample data](docs/dashboard.png)

| Tool | What it does |
| --- | --- |
| **Dashboard** | Shows your calendar, tasks and unread email on one page. Writes a briefing every morning. |
| **Second brain** | Keeps contracts, leases, insurance and notes in one folder. Ask a question and it finds the answer and the file it came from. |
| **Review** | Asks what went well and what didn't each night. Turns the week into one review on Sunday. |
| **Brand kit** | Takes a voice, values and a colour. Makes a palette, fonts, a web page, social posts and an email. |
| **Library** | Logs books, articles, newsletters and videos. Ask what you learned across all of them. |

## Run it

You need [Node.js](https://nodejs.org) 20.12 or newer.

```bash
npm install
npm run demo     # try it with sample data
npm start        # use it for real
```

Then open http://localhost:4555.

## Connect your own accounts

Copy `.env.example` to `.env` and fill in what you want. Everything is optional.

| Setting | What it turns on |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude writes the briefings, answers, weekly reviews and brand copy. Usage is billed by Anthropic. |
| `CALENDAR_ICS` | Your calendar, through its private iCal link |
| `IMAP_USER`, `IMAP_PASSWORD` | Unread email. Gmail needs an app password. Nothing is marked as read. |

Without a Claude key the app still works. Questions show the best matching passages, and the briefing and reviews are put together from simple rules.

## Good to know

- The morning and Sunday jobs run while the app is running. If the computer was off, they run the next time you start it.
- The nightly reminder needs the app open in a browser tab.
- Scanned PDFs and photos are stored but can't be searched, because there is no text in them to read.
- The app only answers to your own computer. Your data stays in the `data` folder, which git ignores.
- With a Claude key set, the text needed for each answer is sent to Anthropic. For a question, that is the best matching passages, not the whole folder.

## Tests

```bash
npm test
```
