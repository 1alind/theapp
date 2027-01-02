const HUB = "https://charhub.ai";
const $ = id => document.getElementById(id);
const dbName = "charshelf-local";
let db;
let currentQuery = "";
let nextPage = 1;
let currentView = "discover";
let lastCards = [];
let proxyBase = localStorage.getItem("charshelf-proxy-url") || "";

function setStatus(message, kind = "") {
  const el = $("status");
  el.textContent = message;
  el.className = "status " + kind;
}
function escapeHtml(value = "") {
  return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
}
function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore("characters", {keyPath:"id"});
      store.createIndex("savedAt", "savedAt");
    };
    request.onsuccess = () => { db = request.result; resolve(db); };
    request.onerror = () => reject(request.error);
  });
}
function storeRequest(mode, action) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction("characters", mode);
    const req = action(tx.objectStore("characters"));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
const getAllSaved = () => storeRequest("readonly", s => s.getAll());
const getSaved = id => storeRequest("readonly", s => s.get(id));
const putSaved = item => storeRequest("readwrite", s => s.put({...item, savedAt:Date.now()}));
const deleteSaved = id => storeRequest("readwrite", s => s.delete(id));

function parseCards(html, base = HUB) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const found = new Map();
  for (const a of doc.querySelectorAll('a[href*="/characters/"]')) {
    const url = new URL(a.getAttribute("href"), base);
    const match = url.pathname.match(/^\/characters\/([^/?#]+)/);
    if (!match) continue;
    const id = match[1];
    if (found.has(id)) continue;
    const card = a.closest("article,li,[class*='card'],[class*='Card']") || a;
    const img = card.querySelector("img");
    const title = (a.innerText || a.textContent || img?.alt || "").trim().replace(/\s+/g," ");
    const image = img?.getAttribute("src") || img?.getAttribute("data-src") || img?.getAttribute("srcset")?.split(",")[0]?.trim().split(" ")[0] || "";
    if (!title && !image) continue;
    found.set(id, {id, title:title || "Untitled character", url: HUB + "/characters/" + id, image: image ? new URL(image, base).href : "", description:"", creator:"", tags:[]});
  }
  return [...found.values()];
}
async function fetchPage(url) {
  if (!proxyBase) throw new Error("Add your Cloudflare Worker URL in the proxy field below.");
  const target = new URL(url);
  if (target.origin !== HUB) throw new Error("Only CharHub pages are supported.");
  const endpoint = new URL(proxyBase);
  endpoint.search = "";
  endpoint.hash = "";
  endpoint.searchParams.set("path", target.pathname);
  for (const key of ["search", "page"]) {
    const value = target.searchParams.get(key);
    if (value) endpoint.searchParams.set(key, value);
  }
  const response = await fetch(endpoint.toString(), {headers:{"Accept":"text/html"}});
  if (!response.ok) throw new Error("Proxy returned HTTP " + response.status + ": " + (await response.text()).slice(0,180));
  return response.text();
}
async function loadCharacters(append = false) {
  $("loadMore").hidden = true;
  setStatus("Loading public characters from CharHub.ai…");
  const params = new URLSearchParams();
  if (currentQuery) params.set("search", currentQuery);
  if (nextPage > 1) params.set("page", String(nextPage));
  const url = HUB + "/" + (params.toString() ? "?" + params.toString() : "");
  try {
    const html = await fetchPage(url);
    const items = parseCards(html);
    if (!items.length) {
      if (!append) $("results").innerHTML = "";
      setStatus("The page loaded, but no character cards could be read. CharHub may have changed its page structure.", "warning");
      return;
    }
    lastCards = append ? [...lastCards, ...items.filter(x => !lastCards.some(y => y.id === x.id))] : items;
    renderCards(lastCards, $("results"), "discover");
    setStatus("Showing " + lastCards.length + " public characters.", "success");
    $("loadMore").hidden = items.length < 8;
  } catch (error) {
    if (!append) $("results").innerHTML = "";
    setStatus("Could not read CharHub directly from this browser. " + (error?.message || "The request may be blocked by CharHub's CORS policy."), "error");
    const note = document.createElement("p");
    note.className = "cors-note";
    note.innerHTML = 'Check that your Cloudflare Worker is deployed and its URL is saved above. You can also <a href="https://charhub.ai/" target="_blank" rel="noopener">open CharHub.ai ↗</a>.';
    $("results").append(note);
  }
}
function cardMarkup(item, mode) {
  const image = item.image ? '<img loading="lazy" src="' + escapeHtml(item.image) + '" alt="">' : '<div class="no-image">✦</div>';
  const desc = item.description ? '<p>' + escapeHtml(item.description.slice(0,150)) + '</p>' : "";
  const button = mode === "library" ? '<button class="save-btn remove" data-remove="' + escapeHtml(item.id) + '">Remove</button>' : '<button class="save-btn" data-save="' + escapeHtml(item.id) + '">＋ Save</button>';
  return '<article class="character-card" data-id="' + escapeHtml(item.id) + '"><button class="cover" data-open="' + escapeHtml(item.id) + '" aria-label="Open ' + escapeHtml(item.title) + '">' + image + '</button><div class="card-body"><h3><button class="title-btn" data-open="' + escapeHtml(item.id) + '">' + escapeHtml(item.title) + '</button></h3>' + desc + '<div class="card-actions">' + button + '<a href="' + escapeHtml(item.url) + '" target="_blank" rel="noopener">View on CharHub ↗</a></div></div></article>';
}
function renderCards(items, target, mode) {
  target.innerHTML = items.length ? items.map(item => cardMarkup(item, mode)).join("") : '<div class="empty">No saved characters yet.</div>';
}
async function showLibrary() {
  const items = await getAllSaved();
  items.sort((a,b) => b.savedAt - a.savedAt);
  $("savedCount").textContent = items.length;
  $("libraryEmpty").hidden = items.length > 0;
  renderCards(items, $("libraryResults"), "library");
}
async function refreshCount() {
  $("savedCount").textContent = (await getAllSaved()).length;
}
async function showDetail(id, from = "discover") {
  const known = [...lastCards, ...(await getAllSaved())].find(x => x.id === id);
  const url = known?.url || HUB + "/characters/" + encodeURIComponent(id);
  $("detailView").hidden = false;
  $("discoverView").hidden = true;
  $("libraryView").hidden = true;
  $("detailContent").innerHTML = '<div class="status">Loading character details…</div>';
  try {
    const html = await fetchPage(url);
    const doc = new DOMParser().parseFromString(html, "text/html");
    const meta = selector => doc.querySelector(selector)?.content?.trim() || "";
    const title = doc.querySelector("h1")?.textContent?.trim() || meta('meta[property="og:title"]') || known?.title || "Character";
    const description = meta('meta[property="og:description"]') || doc.querySelector("main p")?.textContent?.trim() || known?.description || "";
    const image = meta('meta[property="og:image"]') || known?.image || "";
    const text = doc.body.innerText || "";
    const creatorMatch = text.match(/(?:by|creator)\s+([^\n]+)/i);
    const item = {...known, id, title, description, image, creator:creatorMatch?.[1]?.trim() || known?.creator || "", url};
    const tags = [...doc.querySelectorAll('a[href*="tag"],[class*="tag"],[class*="Tag"]')].map(x => x.textContent.trim()).filter(x => x && x.length < 50).slice(0,20);
    item.tags = [...new Set([...(known?.tags || []), ...tags])];
    const saved = await getSaved(id);
    $("detailContent").innerHTML = '<div class="detail-layout">' + (image ? '<img class="detail-image" src="' + escapeHtml(image) + '" alt="">' : '<div class="detail-image blank">✦</div>') + '<div class="detail-copy"><p class="eyebrow">CHARHUB CHARACTER</p><h1>' + escapeHtml(title) + '</h1>' + (item.creator ? '<p class="creator">by ' + escapeHtml(item.creator) + '</p>' : '') + '<p class="description">' + escapeHtml(description || "No public description was found.") + '</p>' + (item.tags.length ? '<div class="tags">' + item.tags.map(t => '<span>' + escapeHtml(t) + '</span>').join("") + '</div>' : '') + '<div class="detail-actions"><button id="detailSave" class="primary">' + (saved ? "Saved ✓" : "＋ Save to my characters") + '</button><a class="secondary" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">Open on CharHub ↗</a></div><p class="fine-print">This saves the public information available on this page. It does not retrieve private prompts, hidden character definitions, or chat history.</p></div></div>';
    $("detailSave").addEventListener("click", async () => {
      if (await getSaved(id)) await deleteSaved(id); else await putSaved(item);
      await refreshCount();
      $("detailSave").textContent = await getSaved(id) ? "Saved ✓" : "＋ Save to my characters";
    });
  } catch (error) {
    $("detailContent").innerHTML = '<div class="empty error">Could not load this character directly. ' + escapeHtml(error?.message || "The browser request may be blocked by CORS.") + '<p><a href="' + escapeHtml(url) + '" target="_blank" rel="noopener">Open the character on CharHub.ai ↗</a></p></div>';
  }
}
function switchView(view) {
  currentView = view;
  $("discoverView").hidden = view !== "discover";
  $("libraryView").hidden = view !== "library";
  $("detailView").hidden = true;
  document.querySelectorAll(".nav-btn").forEach(btn => btn.classList.toggle("active", btn.dataset.view === view));
  if (view === "library") showLibrary();
}
document.addEventListener("click", async event => {
  const open = event.target.closest("[data-open]");
  if (open) return showDetail(open.dataset.open);
  const save = event.target.closest("[data-save]");
  if (save) {
    const item = lastCards.find(x => x.id === save.dataset.save);
    if (item) { await putSaved(item); await refreshCount(); save.textContent = "Saved ✓"; save.disabled = true; }
  }
  const remove = event.target.closest("[data-remove]");
  if (remove) { await deleteSaved(remove.dataset.remove); showLibrary(); refreshCount(); }
});
document.querySelectorAll(".nav-btn").forEach(btn => btn.addEventListener("click", () => switchView(btn.dataset.view)));
$("searchForm").addEventListener("submit", event => {
  event.preventDefault();
  currentQuery = $("searchInput").value.trim();
  nextPage = 1;
  $("sectionTitle").textContent = currentQuery ? 'Results for “' + currentQuery + '”' : "Popular characters";
  loadCharacters(false);
});
$("reloadBtn").addEventListener("click", () => { nextPage = 1; loadCharacters(false); });
$("loadMore").addEventListener("click", () => { nextPage++; loadCharacters(true); });
$("backBtn").addEventListener("click", () => switchView(currentView));
$("proxyInput").value = proxyBase;
$("saveProxyBtn").addEventListener("click", () => {
  const value = $("proxyInput").value.trim();
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") throw new Error("Use an HTTPS Worker URL.");
    proxyBase = parsed.origin + (parsed.pathname.endsWith("/") ? parsed.pathname.slice(0, -1) : parsed.pathname);
    localStorage.setItem("charshelf-proxy-url", proxyBase);
    $("proxyStatus").textContent = "Proxy URL saved.";
    $("proxyStatus").className = "proxy-status success";
    nextPage = 1;
    loadCharacters(false);
  } catch (error) {
    $("proxyStatus").textContent = error.message || "Enter a valid HTTPS URL.";
    $("proxyStatus").className = "proxy-status error";
  }
});
$("exportBtn").addEventListener("click", async () => {
  const data = await getAllSaved();
  const blob = new Blob([JSON.stringify({format:"charshelf-export",version:1,characters:data},null,2)], {type:"application/json"});
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "charshelf-characters.json"; a.click(); URL.revokeObjectURL(url);
});
$("importBtn").addEventListener("click", () => $("importFile").click());
$("importFile").addEventListener("change", async () => {
  const file = $("importFile").files?.[0]; if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const items = Array.isArray(parsed) ? parsed : parsed.characters;
    if (!Array.isArray(items)) throw new Error("This JSON file does not contain a characters array.");
    for (const item of items) if (item?.id && item?.title) await putSaved(item);
    await showLibrary();
  } catch (error) { alert("Import failed: " + error.message); }
  $("importFile").value = "";
});
(async () => {
  try { await openDB(); await refreshCount(); if (proxyBase) { $("proxyInput").value = proxyBase; loadCharacters(false); } else { setStatus("Deploy the Cloudflare Worker, then paste its URL below to load CharHub."); } }
  catch (error) { setStatus("Local browser storage is unavailable: " + error.message, "error"); }
})();
