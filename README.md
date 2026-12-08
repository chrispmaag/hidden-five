# Hidden Five

**▶ Play now: https://chrispmaag.github.io/hidden-five/**

Hidden Five is a deduction game for 2–4 players that you play in the browser. You hold five hidden numbered tiles, one of each color, sorted in ascending order. You can see everyone else's tiles but never your own. On each turn you reveal a tile, then ask a **Sort** or **Compare** clue. You get one chance to name all five of your numbers, and the first player to get them right wins.

You can play solo against the computer (Easy or Hard), or online with up to 3 friends: open the link above, enter your name, click **Create online table**, send your friends the link it shows, and start the game once everyone has joined. The full rules are in [docs/RULES.md](docs/RULES.md).

## Development
```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit, rules and UI tests (Vitest)
npm run e2e        # end-to-end games in Chromium (Playwright)
npm run build      # static site in dist/
```
`HF_NETWORK=1 npm run e2e` also runs the online test against the public PeerJS server.

## Deploying to GitHub Pages
1. Create an empty GitHub repository and push this repo's `main` branch to it.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. Don't pick a suggested workflow such as Jekyll or Static HTML: this repo already has its own.
3. Each push to `main` runs the tests, builds the site and deploys it. The workflow is `.github/workflows/pages.yml`, and you can follow each run in the **Actions** tab.
4. The game is then live at `https://<your-username>.github.io/<repo-name>/`.

Online play is peer-to-peer through PeerJS: the host's browser runs the game, and the other players connect to it directly. No server of your own is needed.

## Project layout
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
