<img src="assets/icon.svg" width="64" height="64" alt="">

# DailyBiz Ledger

A zero-dependency static web application for tracking daily business operations, daily fixed tax (`$5,000/day` default), daily income, net profit, and payback progress toward an `$18,000,000` business purchase.

## Features
- **Mark Business Daily**: Select any date on the calendar or form, mark status (`Open` / `Closed`), enter daily income, daily tax (`$5,000` default), optional expenses, and notes.
- **Instant Profit Calculation**: Live net profit preview (`Income - Daily Tax - Expenses`) and automatic totals across all logged days.
- **$18M Investment Payback Tracker**: Tracks recovered capital, percentage recovered, remaining balance, and estimated payback timeline at your current daily profit pace.
- **Multi-Business Support**: Switch between businesses or customize purchase price, daily tax, and currency per business.
- **Charts, Export & Backup**: 14-day net profit bar chart, searchable daily ledger table, CSV export (Excel/Google Sheets), and JSON backup/restore.

## Free Hosting Options (No Paid Server Needed)

Because this app uses pure HTML, CSS, and JavaScript (`index.html`, `styles.css`, `app.js`), it can be hosted **100% free**:

1. **Netlify Drop (Fastest, no Git needed)**
   - Open [app.netlify.com/drop](https://app.netlify.com/drop)
   - Drag and drop this project folder onto the page to get a live `https://...netlify.app` URL immediately.
2. **GitHub Pages (Free forever)**
   - Create a GitHub repository and push this folder (`git init` is already set up locally).
   - Open **Settings → Pages**, select branch `master` (or `main`) and `/ (root)`, then click **Save**.
3. **Cloudflare Pages / Vercel**
   - Connect your GitHub repository or upload this folder directly for free global HTTPS hosting.

## Run Locally

Open `index.html` directly in any browser, or serve locally with Python:

```bash
python -m http.server 8080
```
