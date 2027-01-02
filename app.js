const HUB = "https://charhub.ai";
const $ = id => document.getElementById(id);
const dbName = "charshelf-local";
let db;
let currentQuery = "";
let nextPage = 1;
let currentView = "discover";
let lastCards = [];
let proxyBase = localStorage.getItem("charshelf-proxy-url") || "";
let showNSFW = localStorage.getItem("charshelf-show-nsfw") !== "false";
let totalPages = 1;
let stopCatalogSearch = false;
let searchGeneration = 0;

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
    let url;
    try { url = new URL(a.getAttribute("href"), base); } catch { continue; }
    const match = url.pathname.match(/^\/characters\/([^/?#]+)/);
    if (!match) continue;
    const id = match[1];
    if (found.has(id)) continue;

    let card = a;
    let node = a;
    for (let depth = 0; depth < 6 && node?.parentElement; depth++) {
      node = node.parentElement;
      const text = (node.innerText || node.textContent || "").trim();
      const hasMedia = !!node.querySelector("img");
      const hasSummary = !!node.querySelector("p,[class*='description'],[class*='summary']");
      if (hasMedia && hasSummary && text.length > 25 && text.length < 2500) {
        card = node;
        break;
      }
      if ((node.matches("article,li") || /character-card|character-item|character-card|listing-item/i.test(String(node.className || ""))) && text.length > 25) {
        card = node;
        break;
      }
    }

    const headings = [...card.querySelectorAll("h1,h2,h3,h4,[class*='title'],[class*='name']")];
    const titleFromHeading = headings.map(x => (x.innerText || x.textContent || "").trim()).find(x => x && !/view character|chat/i.test(x));
    const img = a.querySelector("img") || card.querySelector("img");
    const linkText = (a.getAttribute("aria-label") || a.getAttribute("title") || a.innerText || a.textContent || "").trim();
    const title = (linkText && !/view character|chat/i.test(linkText) ? linkText : "") || titleFromHeading || img?.alt || "";
    const imageNode = img || card.querySelector("picture img");
    const srcset = imageNode?.getAttribute("srcset") || imageNode?.getAttribute("data-srcset") || "";
    const largestSrcsetImage = srcset.split(",").map(candidate => {
      const parts = candidate.trim().split(/\\s+/);
      const descriptor = parts[1] || "1x";
      const amount = Number.parseFloat(descriptor);
      const score = descriptor.endsWith("w") ? amount : descriptor.endsWith("x") ? amount * 10000 : 0;
      return {url:parts[0],score};
    }).sort((x,y) => y.score - x.score)[0]?.url || "";
    const rawImage = imageNode?.getAttribute("data-original") ||
      imageNode?.getAttribute("data-full") ||
      imageNode?.getAttribute("data-image") ||
      imageNode?.getAttribute("data-lazy-src") ||
      largestSrcsetImage ||
      imageNode?.getAttribute("data-src") ||
      imageNode?.getAttribute("src") || "";
    let image = "";
    try { if (rawImage) image = new URL(rawImage, base).href; } catch {}
    const description = [...card.querySelectorAll("p,[class*='description'],[class*='summary']")]
      .map(x => (x.innerText || x.textContent || "").trim())
      .find(x => x.length > 25 && x !== title) || "";
    const text = (card.innerText || card.textContent || "").replace(/\s+/g," ").trim();
    const creator = text.match(/@([a-zA-Z0-9_.-]+)/)?.[1] || "";
    if (!title && !image && !description) continue;
    found.set(id, {
      id,
      title: title || "Untitled character",
      url: HUB + "/characters/" + id,
      image,
      description,
      creator,
      tags: []
    });
  }
  return [...found.values()];
}
function getTotalPages(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let maxPage = 1;
  for (const a of doc.querySelectorAll('a[href*="page="]')) {
    try {
      const page = Number(new URL(a.href, HUB).searchParams.get("page"));
      if (Number.isInteger(page) && page > maxPage && page < 10000) maxPage = page;
    } catch {}
  }
  const text = doc.body.innerText || "";
  const totalMatch = text.match(/([\d,]+)\s+characters?/i);
  if (totalMatch) {
    const total = Number(totalMatch[1].replace(/,/g,""));
    if (total > 0) maxPage = Math.max(maxPage, Math.ceil(total / 20));
  }
  return maxPage;
}
function matchesQuery(item, query) {
  const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [item.title,item.description,item.creator,...(item.tags || [])].join(" ").toLocaleLowerCase();
  return terms.every(term => haystack.includes(term));
}
async function fetchPage(url) {
  if (!proxyBase) throw new Error("Add your Cloudflare Worker URL in the proxy field below.");
  const target = new URL(url);
  if (target.origin !== HUB) throw new Error("Only CharHub pages are supported.");
  const endpoint = new URL(proxyBase);
  endpoint.search = "";
  endpoint.hash = "";
  endpoint.searchParams.set("path", target.pathname);
  if (showNSFW) endpoint.searchParams.set("show_nsfw", "1");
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
  $("stopSearch").hidden = true;
  setStatus("Loading public characters from CharHub.ai…");
  const params = new URLSearchParams();
  if (nextPage > 1) params.set("page", String(nextPage));
  const url = HUB + "/" + (params.toString() ? "?" + params.toString() : "");
  try {
    const html = await fetchPage(url);
    const items = parseCards(html);
    totalPages = getTotalPages(html);
    if (!items.length) {
      if (!append) $("results").innerHTML = "";
      setStatus("The page loaded, but no character cards could be read. The page markup may have changed.", "warning");
      return;
    }
    lastCards = append ? [...lastCards, ...items.filter(x => !lastCards.some(y => y.id === x.id))] : items;
    renderCards(lastCards, $("results"), "discover");
    setStatus("Page " + nextPage + " of " + totalPages + " · " + lastCards.length + " characters loaded.", "success");
    $("loadMore").hidden = nextPage >= totalPages || items.length === 0;
  } catch (error) {
    if (!append) $("results").innerHTML = "";
    setStatus("Could not load CharHub. " + (error?.message || "Check the proxy connection."), "error");
    const note = document.createElement("p");
    note.className = "cors-note";
    note.innerHTML = 'Check that your Cloudflare Worker is deployed and its URL is saved above. <a href="https://charhub.ai/" target="_blank" rel="noopener">Open CharHub.ai ↗</a>';
    $("results").append(note);
  }
}
async function searchEntireCatalog(query) {
  const generation = ++searchGeneration;
  stopCatalogSearch = false;
  $("loadMore").hidden = true;
  $("stopSearch").hidden = false;
  const results = new Map();
  const seen = new Set();
  const pages = Array.from({length:totalPages}, (_,i) => i + 1);
  let completed = 0;
  setStatus("Searching all " + totalPages + " catalogue pages…");
  const worker = async () => {
    while (pages.length && !stopCatalogSearch && generation === searchGeneration) {
      const page = pages.shift();
      if (!page) return;
      try {
        const params = new URLSearchParams();
        if (page > 1) params.set("page", String(page));
        const html = await fetchPage(HUB + "/" + (params.toString() ? "?" + params.toString() : ""));
        const items = parseCards(html);
        for (const item of items) {
          if (seen.has(item.id)) continue;
          seen.add(item.id);
          if (matchesQuery(item, query)) results.set(item.id, item);
        }
      } catch (error) {
        console.warn("Catalogue page " + page + " failed:", error);
      }
      completed++;
      setStatus("Searching catalogue… " + completed + "/" + totalPages + " pages · " + results.size + " matches found.");
      if (completed % 4 === 0) await new Promise(resolve => setTimeout(resolve, 180));
    }
  };
  await Promise.all([worker(),worker()]);
  if (generation !== searchGeneration) return;
  lastCards = [...results.values()];
  renderCards(lastCards, $("results"), "discover");
  $("stopSearch").hidden = true;
  $("loadMore").hidden = true;
  if (stopCatalogSearch) setStatus("Search stopped · " + completed + "/" + totalPages + " pages checked · " + lastCards.length + " matches.", "warning");
  else setStatus("Search complete · checked " + completed + " pages · found " + lastCards.length + " matches.", "success");
  if (!lastCards.length) $("results").innerHTML = '<div class="empty">No matching characters found in the catalogue.</div>';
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
$("searchForm").addEventListener("submit", async event => {
  event.preventDefault();
  currentQuery = [$("searchInput").value.trim(), $("searchInput2").value.trim()].filter(Boolean).join(" ");
  nextPage = 1;
  $("sectionTitle").textContent = currentQuery ? 'Search: “' + currentQuery + '”' : "Popular characters";
  if (!currentQuery) {
    await loadCharacters(false);
    return;
  }
  await searchEntireCatalog(currentQuery);
});
$("stopSearch").addEventListener("click", () => {
  stopCatalogSearch = true;
  $("stopSearch").hidden = true;
});
$("reloadBtn").addEventListener("click", () => { currentQuery = ""; $("searchInput").value = ""; $("searchInput2").value = ""; $("sectionTitle").textContent = "Popular characters"; nextPage = 1; loadCharacters(false); });
$("loadMore").addEventListener("click", () => { nextPage++; loadCharacters(true); });
$("backBtn").addEventListener("click", () => switchView(currentView));
$("proxyInput").value = proxyBase;
$("showNSFW").checked = showNSFW;
$("showNSFW").addEventListener("change", () => {
  showNSFW = $("showNSFW").checked;
  localStorage.setItem("charshelf-show-nsfw", String(showNSFW));
  nextPage = 1;
  if (currentQuery) searchEntireCatalog(currentQuery);
  else loadCharacters(false);
});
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
