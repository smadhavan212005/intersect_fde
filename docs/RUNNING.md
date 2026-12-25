# Running Beat

## The short version

In the project folder, run the one command for your computer:

| Your computer | Command |
|---|---|
| macOS or Linux | `sh start.sh` |
| Windows | `start.bat` (or double-click it) |
| Node.js 20+ already installed | `npm start` |

**You do not need to install Node.js first.** `start.sh` and `start.bat` use the Node.js on your machine if it is version 20 or newer. If there is none, they download the official Node.js 22 into a `.node` folder inside the project (about 40 MB, checked against the checksum nodejs.org publishes). Nothing is installed on the system and no admin rights are needed. Delete the `.node` folder to remove it.

Everything after that is `npm start`: it installs the dependencies, builds the app, starts it, and opens **http://localhost:3000** (the next free port if 3000 is busy; it tells you). The first run takes a minute or two and needs internet. After that it starts in a few seconds. Stop with **Ctrl+C**.

Meant to work the same on Windows, macOS and Linux. It has been run on Linux; the Windows and macOS scripts follow the same steps but have not been run on those systems.

## Signing in

Everyone starts on PIN `0000`. There are three sign-ins:

| | Pick | Then |
|---|---|---|
| **BDM** | a region, then a name | PIN |
| **Store** | a region, then a shop | PIN |
| **Admin** | a member (for example Sales Head) | PIN |

[DEMO.md](DEMO.md) is a five-minute walk through all three. To fill the admin screens with generated activity, sign in as **Sales Head** and use **Setup → Load sample weeks**.

## Your data

Everything is in one file, `var/beat.db`, created on the first run from the CSVs in `database/seed-data/`.

- **Start over:** stop the app, run `npm run db:reset`, then `npm start`.
- **Back it up:** copy `var/beat.db` while the app is stopped, or while it runs with `sqlite3 var/beat.db ".backup 'backup.db'"`.
- **Upgrades:** the database upgrades itself when you start a newer version. Your visits are kept.

## Settings

All optional. `npm start` needs none of them. Put them in a `.env` file (copy [`.env.example`](../.env.example)) or set them in the terminal, for example `PORT=3100 npm start`.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | first free from `3000` | Port to listen on |
| `DEFAULT_PIN` | `0000` | The PIN every account starts with, set once when the database is created |
| `ACCESS_CODE` | none | When set, the sign-in screen lists nobody until this code is entered on the device |
| `DATA_DIR` | `./var` | Where `beat.db` lives |
| `DEMO_MODE` | on | Adds sample-data tools to the admin screens |
| `SESSION_SECRET` | generated and stored | Signs login cookies |
| `LOG_LEVEL` | `error` under `npm start` | Set to `info` to see what the server is doing |

## Letting someone else try it

On the same Wi-Fi, another computer can open `http://YOUR-COMPUTER-ADDRESS:3000`. Two things to know:

- **The sign-in lists names and every PIN is `0000`.** Anyone who can reach the address can sign in as anyone. Set `ACCESS_CODE` first if the network is not private: `ACCESS_CODE=bazaar npm start`.
- **Location needs a secure page.** Browsers only share location on `https` or on `localhost`. From another device over plain `http`, check-in still works but is recorded as "no location shared". To see location grading, use the same computer that is running Beat.

## Other commands

| Command | What it does |
|---|---|
| `npm run dev` | Development mode with live reload: API on :3000, app on http://localhost:5173 |
| `npm run serve` | Start the already-built app, with no setup steps |
| `npm test` | Unit and API tests |
| `npm run check` | Typecheck, tests, build, and the requirements check |
| `npm run test:launch` | Checks that `npm start` really goes from a folder to a running app |
| `npm run test:e2e` | A real-browser run of all three roles, including offline. Needs Google Chrome or Chromium (set `CHROME_PATH` if it is not found) |
| `npm run db:reset` | Delete the local database |
