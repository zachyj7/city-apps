# City Apps

One repository, one folder per game. Each game is served from its own folder on GitHub Pages.

The home page, with a page per game, is `home/` and is served at the site root: https://games.thezachjensen.com/

| Game | Folder | Live at |
| --- | --- | --- |
| Clock Rate | `clockrate/` | https://games.thezachjensen.com/clockrate/ |
| Hourfall | `hourfall/` | https://games.thezachjensen.com/hourfall/ |
| Big Money | `bigmoney/` | https://games.thezachjensen.com/bigmoney/ |
| Game Night | `gamenight/` | https://games.thezachjensen.com/gamenight/ |
| Dad Trivia | `dadtrivia/` | https://games.thezachjensen.com/dadtrivia/ |
| Karaoke | `karaoke/` | https://games.thezachjensen.com/karaoke/ |

`.github/workflows/pages.yml` copies each game's `www/` into the site whenever `main` changes.
