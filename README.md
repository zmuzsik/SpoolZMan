# SpoolZMan

SpoolZMan is a local filament inventory and usage tracking application for 3D printing. It manages filaments and individual spools, records print usage across one or multiple filaments, and keeps remaining-weight, cost, and print-history data in a local SQLite database.

## Features

### Usage
- Record a print job for one or more filaments.
- Choose active spools and enter the measured weight used for each filament.
- Add an optional print-job note shared by the usage entries.
- Apply per-filament flow compensation; the first filament starts with the configured default compensation.
- Adjust compensation for each filament independently.
- View print-history jobs grouped by hour and print note, one server-paginated page at a time.
- Choose 10, 25, 50, 100, or All jobs per page for the current visit.
- Expand multi-filament print-history jobs to inspect their individual entries.
- Calculate estimated filament cost from weight, spool price, and initial spool weight.

### Spools
- Create, edit, archive, unarchive, and delete spools.
- Link a spool to a filament and override its price or initial weight.
- Track used weight, remaining weight, registration date, and first/last-used dates.
- Weigh a spool to correct its remaining weight without adding a usage-history record.
- Store an optional spool comment or inherit a grey italic comment from the filament definition.
- Spools with usage records are protected from deletion and must be archived instead.

### Filaments
- Create and edit reusable filament definitions for name, vendor, material, spool weight, price, density, and diameter.
- Add an optional comment to a filament definition.
- Configure single, multicolor, or no color.
- Add, remove, and reorder the colors of multicolor filaments.
- Choose coaxial or longitudinal multicolor presentation.
- Import filament details from a configurable SpoolmanDB JSON catalog.
- Identify catalog entries that are already in the local filament database.
- Filaments linked to spools are protected from deletion.

### Settings
- Set a default flow-compensation value from 0 to 20 grams.
- Set the default print-history page size to 10, 25, 50, 100, or All jobs.
- Configure the SpoolmanDB catalog URL.
- Settings are persisted in the local SQLite database.

## Requirements

- Node.js 18 or newer
- npm
- A modern web browser

SpoolZMan does not require a running Spoolman server. The optional catalog integration downloads its data directly from SpoolmanDB.

## Installation

Install the backend and frontend dependencies:

```powershell
cd backend
npm install

cd ../frontend
npm install
```

## Development

Start the API server:

```powershell
cd backend
npm run server
```

The API listens on `http://localhost:4000` by default. Set `PORT` to use another port:

```powershell
$env:PORT=4001
npm run server
```

In another terminal, start the Vite development server:

```powershell
cd frontend
npm run dev
```

Vite proxies `/api` requests to `http://localhost:4000`.

## Production build

Build the React application:

```powershell
cd frontend
npm run build
```

For production, copy the contents of `frontend/dist` to `backend/frontend/dist`, then start the backend with `npm run server` from the `backend` directory.

The Express server serves the built frontend and API from port `4000` (or `PORT`).

## Configuration

Open the **Settings** tab to change:

- **Default flow compensation**: Pre-filled grams for compensation-enabled filament entries.
- **Default print jobs per page**: The print-history page size used when the Usage tab is opened.
- **SpoolmanDB catalog URL**: The JSON catalog used when importing filament details.

The catalog is cached locally for 24 hours in `backend/spoolmandb-cache.json`. Refreshing the catalog in the Filaments tab forces a download; if downloading fails, SpoolZMan can use a matching cached catalog as a stale fallback.

## Data storage

SQLite data is stored in:

- `backend/usage.db`: filaments, spools, usage records, and settings
- `backend/spoolmandb-cache.json`: cached SpoolmanDB catalog and download timestamp

The database and tables are created automatically on server startup.

## API overview

- `GET/POST /api/config`
- `GET/POST/PUT/DELETE /api/filaments`
- `GET /api/spoolmandb`
- `GET/POST/PUT/DELETE /api/spools`
- `POST /api/spools/:id/remaining`
- `POST /api/usage`
- `GET /api/usage`
- `GET /api/usage/:spoolId`
- `GET /api/print-jobs?page=<n>&page_size=<n|all>`

Every API endpoint returns JSON, including validation and server errors.
