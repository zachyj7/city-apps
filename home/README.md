# City Apps home page

The website at https://games.thezachjensen.com/ : a home page listing every game, and one page per game
(`www/games/<game>/`) with a description and a built-in player. The games themselves stay at their own
addresses (`/clockrate/`, `/hourfall/`, `/bigmoney/`, `/gamenight/`), so saves and old links keep working.

- `www/index.html` home page, `www/style.css` shared styles, `www/404.html` for missing addresses
- `www/play.js` the built-in player: loads the game in a frame only when Play is pressed (camera, microphone and
  full screen allowed); on phones Play opens the game on its own page instead
- `www/img/` each game's icon and a screenshot

The Pages workflow copies `www/` to the site root. Plain HTML, no build step.

## Adding a game

1. Copy one of `www/games/*/index.html` to `www/games/<newgame>/` and change the text, colors (`--accent`,
   `--deep` on `<body>`) and links.
2. Add its icon and a screenshot to `www/img/`, a card to `www/index.html`, and a link in every page's top nav
   and "More games" row.

## Local preview

The game pages point at the games one folder up, so preview the assembled site: copy each game's `www` next to
this one (as the workflow does) and serve the folder, e.g. `python -m http.server 8160`.

Screenshots were taken with headless Chrome:
`chrome --headless=new --hide-scrollbars --window-size=1280,800 --virtual-time-budget=10000 --screenshot=img/<game>.png https://games.thezachjensen.com/<game>/`
(430x860 for Clock Rate).

## Address and saves

The site is at https://games.thezachjensen.com/ (a CNAME record `games` -> `zachyj7.github.io` in the
thezachjensen.com Route 53 zone, plus the custom domain set in the repository's Pages settings). The old
https://zachyj7.github.io/city-apps/ addresses redirect there. Browsers keep saves per address, so `www/migrate.js`
(added to every page by the workflow) fetches each device's old saves once, through `migrate.html` in the
`zachyj7/zachyj7.github.io` repository. Keep both for as long as old saves may matter.
