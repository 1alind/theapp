# CharShelf

A static browser app for browsing public character pages on [CharHub.ai](https://charhub.ai/) and keeping a personal collection in IndexedDB.

## Features

- Reads public CharHub discover and character pages through a small Cloudflare Worker proxy.
- Saves public page metadata to this browser only.
- Local library with remove, JSON export, and JSON import.
- No CharHub login, app account, database, or server-side user library.

## Deploy the proxy

1. Sign in to the Cloudflare dashboard and open **Workers & Pages**.
2. Create a Worker named `charshelf-proxy`.
3. Replace its starter code with the contents of `worker.js` in this repository.
4. Deploy it. The Worker URL will look like `https://charshelf-proxy.<your-subdomain>.workers.dev`.
5. Open [CharShelf](https://1alind.github.io/theapp/), paste that URL into **Cloudflare Worker URL**, and press **Connect**.

You can also deploy from a local clone with Wrangler: `npx wrangler deploy`. The included `wrangler.toml` is already configured.

## Proxy scope and privacy

- The Worker only fetches the CharHub discover page and public URLs matching `/characters/<id>`. It cannot proxy arbitrary websites or accept POST requests.
- It does not forward your CharHub cookies, login, or credentials. Use it only for public pages.
- The Worker is publicly reachable, but CORS allows the CharShelf GitHub Pages origin and localhost development origins only.
- It caches public HTML responses for 60 seconds.
- Saved character data stays in the current browser's IndexedDB. It is not sent to the Worker or stored by this app.
- The proxy only solves browser cross-origin access. It does not guarantee CharHub's current search query format or page markup will remain unchanged.

## Files

- `index.html` - page structure and proxy URL setting
- `styles.css` - responsive interface
- `app.js` - proxy requests, page parsing, and local library
- `worker.js` - restricted Cloudflare Worker proxy
- `wrangler.toml` - Wrangler deployment configuration
