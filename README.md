# CharShelf

A static, browser-only companion for browsing public character pages on [CharHub.ai](https://charhub.ai/) and saving a local collection.

## Features

- Attempts to load public character listings and details directly from CharHub.ai, with no proxy or backend.
- Saves the public information that can be read from a character page into IndexedDB in the current browser.
- Local library with remove, JSON export, and JSON import.
- Links back to the original CharHub character page.

## Important limitations

- CharHub.ai does not currently document a public API for this app to use. This version reads the public website HTML, so it may need updates if CharHub changes its page structure.
- Direct browser requests require CharHub.ai to permit cross-origin access (CORS). If CharHub blocks these requests, live search and detail loading will show an error. A proxy is intentionally not included.
- Saving a character stores the public page information exposed to the browser, such as title, description, creator when detectable, tags, image URL, and original URL. It does **not** download hidden prompts, private character definitions, or chat history.
- Saved character records remain in this browser's IndexedDB. They are not uploaded to this project or a server. Export a JSON backup before clearing browser site data.

## Run

Open the GitHub Pages site or serve this folder as static files. No build step, account, API key, or backend is required.

## Files

- `index.html` - page structure
- `styles.css` - responsive interface
- `app.js` - direct CharHub page retrieval, parsing, and local library
