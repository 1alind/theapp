# CharShelf

A lightweight CharHub character browser with a personal library stored in the visitor's browser.

## Features

- Browse and search public CharHub character pages.
- Open a character profile and view detected profile details.
- Save character profile data locally with IndexedDB.
- Export one profile or the entire local library as JSON.
- No application accounts and no server-side user library.

## Deploy

This project uses Cloudflare Pages and a Pages Function.

1. Connect this repository to Cloudflare Pages.
2. Use the repository's `main` branch.
3. Set the build command to none.
4. Set the build output directory to `/`.
5. Deploy. The function in `functions/api/charhub.js` is deployed automatically by Pages.

The Pages Function fetches public CharHub HTML server-side so the browser can read it without cross-origin restrictions.

## Important notes

- This first version extracts profile information from the public CharHub HTML. It does **not** claim to export CharHub's complete internal character definition, private data, or creator-only fields.
- CharHub can change its page markup or search parameters. If that happens, the parser may need updating.
- Saved profiles live only in the current browser's IndexedDB. They do not sync across devices. Clearing site data can remove them.
- The project is an independent tool and is not affiliated with CharHub.
