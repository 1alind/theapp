const ORIGIN = "https://charhub.ai";

export async function onRequestGet({ request }) {
  const incoming = new URL(request.url);
  const path = incoming.searchParams.get("path") || "/";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("://")) {
    return new Response("Invalid path", { status: 400 });
  }

  const target = new URL(path, ORIGIN);
  if (target.origin !== ORIGIN) return new Response("Invalid destination", { status: 400 });

  try {
    const upstream = await fetch(target.toString(), {
      headers: {
        "Accept": "text/html,application/xhtml+xml",
        "User-Agent": "Mozilla/5.0 (compatible; CharShelf/0.1)"
      },
      redirect: "follow"
    });
    const contentType = upstream.headers.get("content-type") || "";
    if (!upstream.ok) return new Response("CharHub returned " + upstream.status, { status: upstream.status });
    if (!contentType.includes("text/html")) return new Response("Unexpected response from CharHub", { status: 502 });
    return new Response(await upstream.text(), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "public, max-age=120",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch {
    return new Response("Unable to reach CharHub", { status: 502 });
  }
}
