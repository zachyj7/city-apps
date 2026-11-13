# City Apps

One git repository, one folder per game. The `CityApps` folder itself is the repository only (a bare repo in `.git`); work happens in the game folders, each a git worktree on its own branch and showing only that game's files:

| Folder | Branch | Game files | Live at |
| --- | --- | --- | --- |
| `ClockRate` | `clock-rate` | `clockrate/` | https://games.thezachjensen.com/clockrate/ |
| `Hourfall` | `hourfall` | `hourfall/` | https://games.thezachjensen.com/hourfall/ |
| `BigMoney` | `big-money` | `bigmoney/` | https://games.thezachjensen.com/bigmoney/ |
| `Home` (the City Apps website: home page + a page per game at `/games/<game>/`) | `home-page` | `home/` | https://games.thezachjensen.com/ |
| `FamilyTiles` (Game Night; the folder may be renamed `GameNight`) | `game-night` | `gamenight/` | https://games.thezachjensen.com/gamenight/ (the old `/jensengames/` and `/familytiles/` redirect there) |
| `DadTrivia` | `dad-trivia` | `dadtrivia/` | https://games.thezachjensen.com/dadtrivia/ (not published yet) |

Every worktree also has the shared top-level files (`README.md`, `.gitignore`, `.github/workflows/pages.yml`, `package.json`, `capacitor.config.json`).

## Rules

- Work and commit only inside your game's folder, on its branch. Do not switch branches or check out another game's branch there.
- Do not run git from the `CityApps` folder itself.
- The site deploys whenever `main` changes. To publish from a game folder:
  1. `git fetch origin`
  2. `git merge origin/main` (brings in the other games' latest work; there should be no conflicts because each game touches only its own folder)
  3. `git push origin HEAD:main` and `git push origin HEAD`
- A new game gets its own folder: `git worktree add --no-checkout NewGame -b new-game origin/main`, then inside it `git sparse-checkout init --cone`, `git sparse-checkout set newgame .github`, `git reset --hard HEAD`, and add a copy line for it in `.github/workflows/pages.yml`.
