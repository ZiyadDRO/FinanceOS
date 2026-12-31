# FinanceOS

Your accounts, spending, budgets and plans in one place. It runs on your own computer and opens in your browser.

It can fetch transactions from your banks by itself, or you can add accounts by hand.

## Set it up on Windows

1. Install [Node.js](https://nodejs.org/en/download), which is free. On that page, scroll past the commands and click the green **Windows Installer (.msi)** button. Open the file it downloads and keep the suggested settings.
2. [Download FinanceOS](https://github.com/ZiyadDRO/FinanceOS/archive/refs/heads/main.zip).
3. Right-click the ZIP file and choose **Properties**. If there is an **Unblock** box at the bottom, tick it and click OK. Without this, Windows may refuse to open the file in step 5.
4. Right-click the ZIP file again and choose **Extract All**. Open the new folder, and the one inside it, until you see **Start FinanceOS**.
5. Double-click **Start FinanceOS**. The first start takes a few minutes and asks you to choose a password.

FinanceOS then opens at http://localhost:3000. Keep the black window open while you use it, because closing it stops FinanceOS. Next time, just double-click **Start FinanceOS**.

To start it whenever you sign in to Windows, press Windows + R, type `shell:startup` and press Enter. Then hold Alt and drag **Start FinanceOS** into the folder that opens, which puts a shortcut there.

## Set it up on a Mac

1. Install [Node.js](https://nodejs.org/en/download) with the green **macOS Installer (.pkg)** button. Then [download FinanceOS](https://github.com/ZiyadDRO/FinanceOS/archive/refs/heads/main.zip) and open the ZIP file.
2. Open Terminal and type `bash` and a space. Drag the file `financeos.sh` from the `bin` folder into the window, and press Return.

On a Mac, FinanceOS runs in the background and starts by itself when you log in. The `mac` folder has **Start FinanceOS** and **Stop FinanceOS**.

On Linux, run `npm start` in this folder.

## Connect your banks

FinanceOS reads your banks through [Plaid](https://plaid.com). You need your own Plaid keys, and its Trial plan is free for up to 10 banks in the US and Canada.

1. [Make a Plaid account](https://dashboard.plaid.com/signup), then [apply for the Trial plan](https://dashboard.plaid.com/trial-plan).
2. Copy the client ID and the Production secret from [Plaid's Keys page](https://dashboard.plaid.com/developers/keys).
3. In this folder, right-click the file `.env` and open it with Notepad. Paste them between the quotes after `PLAID_CLIENT_ID=` and `PLAID_PRODUCTION_SECRET=`, and save.
4. Double-click **Start FinanceOS** again. In FinanceOS, go to **Accounts** and choose **Connect a bank**.

Plaid counts every bank you connect, even if you remove it later.

The `.env` file is made the first time FinanceOS starts. It also has settings for Kraken and for the Copilot, and [.env.example](.env.example) explains each one. It holds your password and keys, so don't share it.

## Look around first

To see FinanceOS with made-up data, run `npm run demo` in this folder. On Windows, click the folder's address bar, type `cmd` and press Enter to get a window where you can type that. Your own data isn't touched.

## Where things are

| | Windows | Mac |
| --- | --- | --- |
| Your data | `%LOCALAPPDATA%\FinanceOS\data` | `~/Library/Application Support/FinanceOS/data` |
| Backups | `%LOCALAPPDATA%\FinanceOS\backups` | `~/Library/Application Support/FinanceOS/backups` |
| Logs | `%LOCALAPPDATA%\FinanceOS\logs` | `~/Library/Logs/FinanceOS` |
| Settings | `.env` in this folder | `.env` in this folder |

On Windows, paste one of these into the address bar of any folder. On a Mac, use **Go > Go to Folder** in Finder.

- **Backups** are saved each time FinanceOS starts, and the newest 30 are kept. To go back to one, stop FinanceOS, copy the backup over `finance.db`, and start it again.
- **To update,** download FinanceOS again and start it from the new folder. Your data and settings carry over.
- **To remove it,** stop it, then delete this folder and the folder with your data. On a Mac, also delete `com.financeos.app.plist` in `~/Library/LaunchAgents`.

## What leaves your computer

Your data is stored only on your computer, and FinanceOS only answers that computer. When you connect a bank, you sign in with Plaid, so FinanceOS never sees your bank password. If you add a Groq key, each question to the Copilot also sends Groq a summary of your money: balances, income, bills, goals, and totals by category and merchant. It leaves out account numbers and the names of people you've paid. If you add Kraken keys, prices are looked up at Kraken and Yahoo Finance.

## How the numbers work

- **Available to spend** is the money in your bank accounts, minus payments that have left but haven't settled yet.
- **Net worth** is everything you have minus what you owe on cards and loans.
- **Spending** is money that left for good. Paying off a card, moving money between your own accounts and investing are not spending. Refunds lower it.
- **Cash** from an ATM counts as spending once you log what you bought with it, under Accounts.
- **The forecast** uses the paydays it finds in your deposits, your subscriptions and bills on their due dates, and your average daily spending.
- **Categories** follow the merchant. Change one transaction and the rest from there change too, now and later, unless you choose only that one.

## If something goes wrong

- **The page says FinanceOS isn't running.** Double-click Start FinanceOS.
- **Windows says it protected your PC.** Choose **More info**, then **Run anyway**. If that isn't offered, do step 3 above, delete the folder and extract the ZIP file again.
- **The black window seems stuck.** Click it once and press Enter. On Windows 10, clicking inside it pauses it.
- **It couldn't be built.** Check that you're online and try again. If that doesn't help, run `npm run rebuild` in this folder, which downloads and builds everything again.
- **A bank stopped updating.** Banks ask you to sign in again from time to time. FinanceOS shows a Sign in button on the Accounts page when that happens.
- **On a Mac it doesn't start when you log in.** In System Settings > General > Login Items, turn on FinanceOS under "Allow in the Background".

## Changing the code

Next.js 15, TypeScript, Tailwind, and SQLite through Prisma. Start FinanceOS once before the first `npm run dev`, because that makes the settings and the database it uses.

```bash
npm install
npm run dev          # your real data, reloading as you edit (stop FinanceOS first)
npm test             # the money, date, category and forecast rules
npm run typecheck
```

| Folder | |
| --- | --- |
| `src/lib` | The rules: what counts as spending, balances, forecasts, syncing |
| `src/app/api` | One file per kind of request |
| `src/app/(app)` | The pages |
| `src/components` | Shared parts of the interface |
| `bin` | Building, starting and backing up: `financeos.mjs` for Windows and Linux, `financeos.sh` for a Mac |
