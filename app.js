const API = "/api/charhub";
const DB_NAME = "charshelf";
const STORE = "characters";
const state = { page: 1, query: "", view: "discover", saved: [], current: null, loading: false };
const $ = (selector) => document.querySelector(selector);

function escapeText(value = "") { return String(value).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function cleanText(node) { return (node?.textContent || "").replace(/\s+/g, " ").trim(); }
function showToast(message) { const el = $("#toast"); el.textContent = message; el.classList.add("show"); clearTimeout(showToast.timer); showToast.timer = setTimeout(() => el.classList.remove("show"), 2300); }
function setStatus(message) { $("#status").textContent = message; $("#status").classList.toggle("hidden", !message); }

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function dbRequest(mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = action(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}
const getSaved = () => dbRequest("readonly", store => store.getAll());
const saveCharacter = item => dbRequest("readwrite", store => store.put(item));
const deleteCharacter = id => dbRequest("readwrite", store => store.delete(id));

function idFromUrl(url) { return url.match(/\/characters\/(\d+)/)?.[1] || ""; }
function absoluteUrl(url) { try { return new URL(url, "https://charhub.ai").href; } catch { return ""; } }

async function fetchCharHub(path = "/") {
  const response = await fetch(API + "?path=" + encodeURIComponent(path));
  if (!response.ok) throw new Error("CharHub could not be reached (" + response.status + ").");
  return response.text();
}
function parseListing(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const seen = new Set();
  return [...doc.querySelectorAll('a[href*="/characters/"]')].map(link => {
    const url = absoluteUrl(link.getAttribute("href"));
    const id = idFromUrl(url);
    if (!id || seen.has(id)) return null;
    seen.add(id);
    let card = link.closest("article") || link.closest('[class*="card"]') || link.parentElement?.parentElement || link.parentElement;
    const image = card?.querySelector("img");
    const title = cleanText(link) || cleanText(card?.querySelector("h2,h3,h4"));
    const text = cleanText(card);
    const author = card?.querySelector('a[href*="/users/"],a[href*="/user/"]');
    return { id, url, title: title || "Untitled character", author: cleanText(author), description: text.slice(0, 420), image: absoluteUrl(image?.getAttribute("src") || image?.getAttribute("data-src") || "") };
  }).filter(Boolean);
}
function parseDetail(html, fallback) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const heading = doc.querySelector("main h1") || doc.querySelector("h1");
  const title = cleanText(heading) || fallback.title;
  const main = doc.querySelector("main") || doc.body;
  const images = [...main.querySelectorAll("img")];
  const image = images.map(x => x.getAttribute("src") || x.getAttribute("data-src")).find(Boolean) || fallback.image;
  const authorLink = [...main.querySelectorAll("a")].find(a => cleanText(a).startsWith("@"));
  const tags = [...main.querySelectorAll('a[href*="tag"],a[href*="tags"]')].map(cleanText).filter(Boolean);
  const paragraphs = [...main.querySelectorAll("p")].map(cleanText).filter(Boolean);
  const description = paragraphs.find(p => p.length > 45) || fallback.description || "";
  const sceneHeading = [...main.querySelectorAll("h2,h3,h4")].find(h => /opening scene/i.test(cleanText(h)));
  const scene = sceneHeading?.parentElement?.querySelector("p")?.textContent?.trim() || "";
  const stats = cleanText(main).match(/[\d,.]+\s+messages[^\n]*/i)?.[0] || "";
  return { ...fallback, title, author: cleanText(authorLink) || fallback.author || "", image: absoluteUrl(image), description, tags: [...new Set(tags)], openingScene: scene, stats, pageUrl: fallback.url, fetchedAt: new Date().toISOString() };
}

function cardMarkup(item, savedIds) {
  const isSaved = savedIds.has(item.id);
  const title = escapeText(item.title || "Untitled character");
  const author = escapeText(item.author || "CharHub creator");
  const description = escapeText(item.description || "Open this character to view the full profile.");
  const image = item.image ? '<img loading="lazy" src="' + escapeText(item.image) + '" alt="" onerror="this.remove()">' : '<div class="fallback">' + title.charAt(0) + '</div>';
  return '<article class="character-card"><div class="card-image">' + image + '</div><div class="card-body"><h3 class="card-title">' + title + '</h3><div class="card-author">' + author + '</div><div class="card-description">' + description + '</div><div class="card-meta"><span>CHARHUB</span><span>#' + escapeText(item.id) + '</span></div><div class="card-actions"><button class="small-button" data-open="' + escapeText(item.id) + '">View profile</button><button class="small-button ' + (isSaved ? "saved" : "save") + '" data-save="' + escapeText(item.id) + '">' + (isSaved ? "✓ Saved" : "+ Save") + '</button></div></div></article>';
}
function renderGrid(target, items) {
  const savedIds = new Set(state.saved.map(x => x.id));
  $(target).innerHTML = items.map(item => cardMarkup(item, savedIds)).join("");
  $(target).querySelectorAll("[data-open]").forEach(btn => btn.addEventListener("click", () => openDetail(btn.dataset.open, items)));
  $(target).querySelectorAll("[data-save]").forEach(btn => btn.addEventListener("click", () => toggleSave(btn.dataset.save, items)));
}
async function loadDiscover() {
  if (state.loading) return;
  state.loading = true; setStatus("Loading characters…"); $("#character-grid").innerHTML = "";
  $("#results-title").textContent = state.query ? "Search results" : "Discover characters";
  $("#page-label").textContent = "Page " + state.page;
  $("#prev-page").disabled = state.page <= 1;
  try {
    const params = new URLSearchParams();
    params.set("page", String(state.page));
    if (state.query) params.set("Search", state.query);
    const html = await fetchCharHub("/?" + params.toString());
    const items = parseListing(html);
    if (!items.length) { setStatus("No characters were found on this page. Try another search."); $("#result-meta").textContent = ""; }
    else { setStatus(""); renderGrid("#character-grid", items); $("#result-meta").textContent = items.length + " profiles found"; }
  } catch (error) { setStatus(error.message + " You can still open CharHub directly."); }
  finally { state.loading = false; }
}
async function openDetail(id, list = []) {
  const fallback = [...list, ...state.saved].find(x => x.id === id) || { id, url: "https://charhub.ai/characters/" + id, title: "Character " + id };
  switchView("detail");
  $("#detail-content").innerHTML = '<div class="status">Loading character profile…</div>';
  try {
    const html = await fetchCharHub("/characters/" + encodeURIComponent(id));
    const item = parseDetail(html, fallback);
    state.current = item;
    const isSaved = state.saved.some(x => x.id === id);
    const tags = (item.tags || []).map(tag => '<span class="tag">' + escapeText(tag) + '</span>').join("");
    $("#detail-content").innerHTML = '<div class="detail-panel"><div>' + (item.image ? '<img class="detail-portrait" src="' + escapeText(item.image) + '" alt="' + escapeText(item.title) + '">' : '<div class="detail-portrait"></div>') + '</div><div class="detail-main"><h2>' + escapeText(item.title) + '</h2><div class="detail-author">' + escapeText(item.author || "CharHub creator") + '</div><div class="detail-description">' + escapeText(item.description || "No description was detected.") + '</div><div class="tag-list">' + tags + '</div><div class="detail-stats">' + escapeText(item.stats) + '</div>' + (item.openingScene ? '<div class="opening-scene"><h3>Opening scene</h3><p>' + escapeText(item.openingScene) + '</p></div>' : '') + '<div class="detail-actions"><button id="detail-save" class="primary-button">' + (isSaved ? "✓ Saved to my library" : "+ Save to my library") + '</button><a class="outline-button" href="' + escapeText(item.url) + '" target="_blank" rel="noopener">Open on CharHub ↗</a><button id="detail-export" class="outline-button">Export JSON ↓</button></div></div></div>';
    $("#detail-save").addEventListener("click", async () => { await toggleSave(id, [item]); openDetail(id, [item]); });
    $("#detail-export").addEventListener("click", () => downloadJson(item, safeFilename(item.title) + ".json"));
  } catch (error) { $("#detail-content").innerHTML = '<div class="status">' + escapeText(error.message) + '</div><a class="outline-button" href="' + escapeText(fallback.url) + '" target="_blank" rel="noopener">Open on CharHub ↗</a>'; }
}
async function toggleSave(id, list) {
  let item = [...list, ...state.saved].find(x => x.id === id);
  if (state.saved.some(x => x.id === id)) {
    await deleteCharacter(id); state.saved = await getSaved(); showToast("Removed from your library");
  } else {
    if (!item) { const html = await fetchCharHub("/characters/" + encodeURIComponent(id)); item = parseDetail(html, { id, url: "https://charhub.ai/characters/" + id, title: "Character " + id }); }
    else if (!item.openingScene && !item.fetchedAt) { try { const html = await fetchCharHub("/characters/" + encodeURIComponent(id)); item = parseDetail(html, item); } catch {} }
    await saveCharacter({ ...item, savedAt: new Date().toISOString() }); state.saved = await getSaved(); showToast("Saved in this browser");
  }
  updateCount();
  if (state.view === "library") renderLibrary();
  else if (state.view === "discover") loadDiscover();
}
function updateCount() { $("#saved-count").textContent = state.saved.length; }
function renderLibrary() {
  $("#library-empty").classList.toggle("hidden", state.saved.length > 0);
  renderGrid("#library-grid", state.saved);
}
function safeFilename(name) { return String(name || "character").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "character"; }
function downloadJson(data, filename) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}
function switchView(view) {
  state.view = view;
  $("#discover-view").classList.toggle("hidden", view !== "discover");
  $("#library-view").classList.toggle("hidden", view !== "library");
  $("#detail-view").classList.toggle("hidden", view !== "detail");
  document.querySelectorAll(".nav-link").forEach(btn => btn.classList.toggle("active", btn.dataset.view === view));
  if (view === "library") renderLibrary();
}
async function init() {
  try { state.saved = await getSaved(); } catch { showToast("Browser storage is unavailable in this session"); }
  updateCount();
  document.querySelectorAll(".nav-link").forEach(btn => btn.addEventListener("click", () => switchView(btn.dataset.view)));
  document.querySelectorAll("[data-go-discover]").forEach(btn => btn.addEventListener("click", () => switchView("discover")));
  $("#search-form").addEventListener("submit", event => { event.preventDefault(); state.query = $("#search-input").value.trim(); state.page = 1; switchView("discover"); loadDiscover(); });
  $("#refresh-btn").addEventListener("click", loadDiscover);
  $("#prev-page").addEventListener("click", () => { if (state.page > 1) { state.page--; loadDiscover(); } });
  $("#next-page").addEventListener("click", () => { state.page++; loadDiscover(); });
  $("#back-btn").addEventListener("click", () => switchView("discover"));
  $("#export-all").addEventListener("click", () => { if (state.saved.length) downloadJson(state.saved, "charshelf-library.json"); else showToast("Your library is empty"); });
  loadDiscover();
}
init();
