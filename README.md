# CharShelf

A browser-based catalogue browser for public CharHub.ai characters, with a local IndexedDB library.

## Features

- Browse CharHub's public catalogue page by page.
- Search all catalogue pages by character name, description, or creator.
- Save public character metadata locally, with JSON import/export.
- No CharHub login, app account, or server-side character library.

## Deploy the proxy

1. In Cloudflare, open **Workers & Pages** and create a Worker.
2. Paste the contents of `worker.js` into the Worker editor.
3. Deploy it and copy its `.workers.dev` URL.
4. Open [CharShelf](https://1alind.github.io/theapp/), paste the Worker URL into the Cloudflare Worker URL field, and connect.

For Wrangler deployment, run `npx wrangler deploy` from this folder.

## Search and pagination

CharShelf reads the public catalogue's numbered pages through the Worker. Search checks the pages one by one using two concurrent requests, and reports progress. It can take a little while because it scans the catalogue rather than relying on an undocumented search endpoint. Use **Stop** to cancel.

## Privacy

- The Worker fetches only public CharHub discover and character pages.
- It does not forward CharHub cookies, account credentials, or private data.
- The Worker only allows requests from the CharShelf GitHub Pages origin and local development origins.
- Saved records stay in this browser's IndexedDB. They are not uploaded to the Worker.

## Files

- `index.html` - page structure
- `styles.css` - responsive interface
- `app.js` - catalogue pagination, full-catalogue search, and local library
- `worker.js` - restricted Cloudflare Worker proxy
- `wrangler.toml` - deployment configuration
