const UPSTREAM = "https://charhub.ai";
const ALLOWED_ORIGINS = new Set([
  "https://1alind.github.io",
  "http://localhost:8000",
  "http://127.0.0.1:8000"
]);

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function reply(body, status, origin, extra = {}) {
  return new Response(body, {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      ...extra
    }
  });
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.has(origin)) {
      return new Response("Origin not allowed.", { status: 403 });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }
    if (request.method !== "GET") {
      return reply("Only GET requests are allowed.", 405, origin);
    }

    const incoming = new URL(request.url);
    const path = incoming.searchParams.get("path") || "/";
    if (
      !path.startsWith("/") ||
      path.startsWith("//") ||
      path.includes("\\") ||
      /%2f|%5c|%2e/i.test(path) ||
      !(path === "/" || /^\/characters\/[a-zA-Z0-9_-]+\/?$/.test(path))
    ) {
      return reply("Only the CharHub discover page and public character pages are allowed.", 400, origin);
    }

    const upstreamUrl = new URL(path, UPSTREAM);
    const search = incoming.searchParams.get("search");
    const page = incoming.searchParams.get("page");
    const showNSFW = incoming.searchParams.get("show_nsfw");
    if (search) upstreamUrl.searchParams.set("search", search.slice(0, 120));
    if (page && /^\d{1,3}$/.test(page)) upstreamUrl.searchParams.set("page", page);
    if (showNSFW === "1") upstreamUrl.searchParams.set("show_nsfw", "1");

    try {
      const upstream = await fetch(upstreamUrl.toString(), {
        method: "GET",
        headers: {
          "Accept": "text/html,application/xhtml+xml",
          "User-Agent": "CharShelf/1.0 (public page viewer)"
        },
        redirect: "follow",
        cf: { cacheTtl: 60, cacheEverything: true }
      });
      if (!upstream.url.startsWith(UPSTREAM + "/") && upstream.url !== UPSTREAM + "/") {
        return reply("CharHub redirected to an unsupported host.", 502, origin);
      }
      if (!upstream.ok) {
        return reply("CharHub returned HTTP " + upstream.status + ".", upstream.status, origin);
      }
      const type = upstream.headers.get("Content-Type") || "";
      if (!type.includes("text/html")) {
        return reply("CharHub did not return an HTML page.", 502, origin);
      }
      const html = await upstream.text();
      if (html.length > 4_000_000) {
        return reply("The CharHub page is too large to proxy.", 502, origin);
      }
      return new Response(html, {
        status: 200,
        headers: {
          ...corsHeaders(origin),
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=60",
          "X-Content-Type-Options": "nosniff"
        }
      });
    } catch (error) {
      return reply("Proxy request failed: " + (error?.message || "unknown error"), 502, origin);
    }
  }
};
