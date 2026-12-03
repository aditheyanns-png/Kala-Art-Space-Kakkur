# Kala Art Space Kakkur — Student & Fee Management System

A modern, responsive web application for managing students, art categories, admission fees, and monthly fees at **Kala Art Space Kakkur**.

## Features

- **Separated Art Categories**: `Music`, `Drawing`, `Flute`, `Tabla`, `Mridangam`, and `Harmonium`
  - Quick category strip & sidebar filters with live student counts
  - **Separated Categories** board view showing all 6 disciplines side by side
- **Student Management**: Add, edit, search, and delete students with auto-generated IDs (`KAK-001`, `KAK-002`, ...)
- **Admission Fees & Monthly Fees**:
  - Track admission fee amount, paid amount (`Paid`, `Partial`, `Pending`), payment mode (`Cash`, `UPI`, `Bank Transfer`, `Card`), and payment date
  - Track monthly fees for any month with 1-click **Mark Paid**, full payment history, **Fees & Ledger** breakdown, and printable **Official Fee Receipts**
- **Admin Login & Password Management**:
  - Default login: `admin` / `kala@123`
  - Change password anytime from **🔑 Password** in the sidebar
- **Export & Backups**:
  - **Export CSV** for spreadsheets
  - **💾 Backup** / **📂 Restore** full JSON backups anytime (important when running on static/browser storage)

## Deploy to Netlify (Static Hosting)

This project is 100% static-ready and stores data in browser `localStorage` via `public/store.js`.

- **Netlify Drop (Drag & Drop)**: Drag the **`public`** folder (`C:\Users\Chinnan\.gemini\antigravity\scratch\kala-art-space\public`) directly into Netlify Drop — `index.html`, `styles.css`, `app.js`, `store.js`, and `logo.jpg` are all inside `public/`.
- **Git / Netlify CLI**: [netlify.toml](netlify.toml) is already configured with `publish = "public"` and SPA redirects.

## Run Locally

- Open `public/index.html` directly, or double-click `start.bat` (or run `npm start`) and visit `http://127.0.0.1:3456`.

## Running Tests

```powershell
npm test
```
