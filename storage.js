(() => {
  const status = document.getElementById("modelStorageStatus");
  const button = document.getElementById("deleteModelBtn");
  if (!status || !button) return;

  const refresh = () => {
    if (!("caches" in window)) {
      status.textContent = "This browser does not support model cache controls.";
      button.disabled = true;
      return;
    }
    status.textContent = "Model cache controls ready.";
    button.disabled = Boolean(window.whiteCutModelBusy);
  };

  button.addEventListener("click", async () => {
    if (window.whiteCutModelBusy) {
      status.textContent = "Wait until model processing finishes.";
      return;
    }
    if (!window.confirm("Delete the downloaded AI model from this browser? It will download again next time.")) return;

    button.disabled = true;
    status.textContent = "Finding model cache…";
    try {
      if (typeof window.whiteCutDisposeModel === "function") {
        await window.whiteCutDisposeModel();
      }
      const names = await caches.keys();
      const targets = names.filter(name => /transformers|huggingface/i.test(name));
      if (!targets.length) {
        status.textContent = names.length
          ? "No Transformers.js cache found. Browser caches: " + names.join(", ")
          : "No browser caches found for this site.";
        return;
      }
      const deleted = await Promise.all(targets.map(name => caches.delete(name)));
      const count = deleted.filter(Boolean).length;
      status.textContent = count
        ? "Deleted " + count + " model cache(s). The model will download again next time."
        : "The browser refused to delete the model cache.";
    } catch (error) {
      console.error("WhiteCut cache deletion failed:", error);
      status.textContent = "Delete failed: " + (error && error.message ? error.message : String(error));
    } finally {
      button.disabled = Boolean(window.whiteCutModelBusy);
    }
  });

  refresh();
  window.addEventListener("pageshow", refresh);
})();