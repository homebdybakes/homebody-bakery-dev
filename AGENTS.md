# homebody bakery Project Rules

## Account Isolation (Mandatory)
- **ONLY** use `homebdy.bakes@gmail.com` and GitHub account `homebdybakes` across Google Drive, Google Sheets, Google Apps Script, GitHub, GitHub Pages, and Google AI Studio.
- **NEVER** use any credentials, repos, scripts, or resources belonging to `werone.database2@gmail.com` or `werone.database@gmail.com`.
- **Free tier only** for every service. Pause and check with the user before enabling anything paid.

## Two-Environment Workflow (No Local Test Server Stack)
- Do **not** build a local dev simulator or local test server stack for this project.
- **Dev Environment (`homebdy.bakes@gmail.com` / `homebdybakes`):**
  - GitHub Repo: `https://github.com/homebdybakes/homebody-bakery-dev`
  - GitHub Pages: `https://homebdybakes.github.io/homebody-bakery-dev/`
  - Drive Root Folder (`Homebody_Bakery_Dev`): `1qUXT4HGopWmx92G4i0B0uX8u_A0FmnxF`
  - Apps Script ID: `1KOJ-a3az1HUi8KLnL70ZsQKPnxiq2HHjow2R0WVc9yWbgPHWcWNu_2PY`
  - Apps Script Deployment ID: `AKfycbwK3-Fu9qwGlXsi9nvPZQHdXaghuAQGc2uAo-QmszfT0TygYy07BYNdiChq8W119eWG`
  - `backend/config.js` must have `APP_ENV = "Dev"` in the Dev repo.
- **Prod Environment (`homebdy.bakes@gmail.com` / `homebdybakes`):**
  - GitHub Repo: `https://github.com/homebdybakes/homebody-bakery`
  - GitHub Pages: `https://homebdybakes.github.io/homebody-bakery/`
  - Drive Root Folder (`Homebody_Bakery_Prod`): `1-MqyTT9NemWy30ov9vUlqPdIELkISNC2`
  - Apps Script ID: `1svORIMgBZPQGRBOKlN5HBS7M7awAHQ7pF1PRNNiRAQTMVST0TIJzNtbg`
  - Apps Script Deployment ID: `AKfycbylPEAh6dspmpuEE2pvAJGmmUrVaqFaxoS3yT87sLtAuFcYfI8qMz2i6UtJvFhW-AJK`
  - `backend/config.js` must have `APP_ENV = "Prod"` in the Prod repo.
- After every change: push to Dev, deploy to Dev GAS + GitHub Pages + AI Studio, run live browser tests on **both Desktop (`1280×800`) and Mobile (`390×844`) viewports** against the Dev user links so the user can watch, resolve any visual/layout/functional issues observed on either viewport and retest, and **always wait for explicit user confirmation before pushing to Prod**.

## Google AI Studio GitHub Sync (In-Place Pull & Republish)
- **Dev AI Studio App (`299a1138-a851-446c-85e2-f811babc2f3c` / `homebody-bakery-dev.ai.studio`):** permanently linked to `homebdybakes/homebody-bakery-dev` (`main`).
- **Prod AI Studio App (`homebody-bakery.ai.studio`):** after initial import of `homebdybakes/homebody-bakery`, open **Settings → GitHub → More options** and bind once to `homebdybakes/homebody-bakery` (`main`).
- **For all future updates:** do **not** delete and recreate the AI Studio app. Open the existing app → **Settings → GitHub → Check sync status → Pull updates from GitHub → Republish** in place.

## Technical Guardrails
- **No Native Browser Popups:** Never call `window.alert()`, `window.confirm()`, or `window.prompt()`; always use styled modals from `frontend/js/ui.js`.
- **Dual Hosting Compatibility:** Keep all frontend asset references relative (`./css/...`, `./js/...`, `./backend/config.js`), use hash routing (`#/...`), and support both Express proxy + WebSocket live sync (AI Studio) and direct CORS-safe GAS transport (GitHub Pages).
- **Pure GAS V8 Backend:** Keep `backend/Code.js`, `backend/config.js`, and `backend/appsscript.json` 100% pure GAS V8 (`Asia/Singapore` timezone).
