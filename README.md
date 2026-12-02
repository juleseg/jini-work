# Jini Work

A small private job-search assistant: a static web app (HTML + native JavaScript modules, no build step) backed by a Supabase project.

This repository contains **only the deployable site**. The database, tests, tooling and notes live in a separate private repository.

## How it works

- Static files served by GitHub Pages at `https://juleseg.github.io/jini-work/`.
- All paths are relative, so the site works under a sub-path.
- Data is read and written through Supabase with Row Level Security. Only one account is allowed to sign in (magic link).
- `config.js` holds the Supabase project URL and the **publishable** key, which is public by design. No secret of any kind is stored here.
- The interface is available in English and French (`i18n/`).
- `sw.js` is an optional service worker (offline shell). Personal data is never cached unless the owner turns on offline mode.

## Notes

- The page is marked `noindex`.
- supabase-js is loaded from a pinned version on jsDelivr; the Content Security Policy only allows this CDN and the Supabase project.
- There is no demo data in this repository.
