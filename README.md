# Forge

An iOS workout tracker with wave-loaded periodization (Garage Strength / Peak Strength style), built with Tauri v2.

## Features

- Wave-loaded periodization: 3 working weeks + 1 deload per block
- Training max progression by estimated 1RM, fixed weight or percentage; Athletic carries maxes forward for manual review
- Pounds or kilograms for display and entry, with separate plate inventories and exact per-side loads. Workout weights are stored in pounds.
- Log weights and reps for every set with per-exercise and per-workout notes
- Lift history charts (e1RM trends, volume, all-lifts overlay)
- Program builder with customizable days, exercises, and wave configs
- Strength goals use completed sets and reflect corrections and deletions in the app and JSON backups.
- If a workout cannot be saved, retry the save or use Settings to export only the data already saved.
- Three built-in templates: Wave Periodization, Wendler's 5/3/1, and 5/3/1 Athletic
- Switch between saved programs without losing history; export the selected program before resetting all programs
- Local-only SQLite database (no cloud sync, no accounts)
- Native iOS app built with Tauri 2, not a PWA

## Tech Stack

- **Runtime:** Tauri v2 (Rust + native iOS WebView)
- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS
- **State:** Zustand (UI state) + SQLite (persistent data via `@tauri-apps/plugin-sql`)
- **Charts:** Recharts

## Prerequisites

- Node.js 22.13+ (with `node:sqlite` support) or Node.js 24+
- Rust (via rustup)
- Xcode 15+ with iOS 14+ SDK
- Apple Developer account (for device builds)

## Development

```bash
# Install dependencies
npm install

# Run in the iOS Simulator with native SQLite
npm run tauri ios dev

# Build for local installation (see documents/distribution.md for App Store export)
npm run tauri -- ios build --export-method debugging --target aarch64

# Frontend only with Vite (for quick React component iteration)
npm run dev
```

## Project Structure

```
src/
  components/       # React components (layout, workout, history, programs, goals, dashboard, ui)
  hooks/            # Custom React hooks (useWorkout, useHistory, useGoals, etc.)
  lib/              # Pure logic (calc, wave sets, constants, templates, db, seed)
  types/            # TypeScript interfaces
  store/            # Zustand stores
src-tauri/
  src/lib.rs        # Tauri app setup with SQL plugin + migrations
  migrations/       # SQLite migration files
  gen/apple/        # Xcode project config
```

Vite alone does not provide Tauri's SQLite bridge. Use the iOS simulator to exercise persistence.
