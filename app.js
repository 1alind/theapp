import { pipeline, RawImage, env, ModelRegistry } from "@huggingface/transformers";

const MODEL_ID = "drodriguezgdu/pim-rmbg-birefnet-lite";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const $ = (id) => document.getElementById(id);

const fileInput = $("fileInput");
const dropzone = $("dropzone");
const editor = $("editor");
const originalPreview = $("originalPreview");
const resultPreview = $("resultPreview");
const processBtn = $("processBtn");
const downloadBtn = $("downloadBtn");
const progressPanel = $("progressPanel");
const errorMessage = $("errorMessage");

let selectedFile = null;
let originalUrl = null;
let resultUrl = null;
let segmenter = null;
let loadingPromise = null;
let busy = false;

env.allowLocalModels = false;
env.useBrowserCache = true;

function showError(message) {
  errorMessage.textContent = message;
  errorMessage.hidden = false;
}
function clearError() {
  errorMessage.hidden = true;
  errorMessage.textContent = "";
}
function setProgress(status, detail, percent = 0, hint = "") {
  progressPanel.hidden = false;
  $("statusText").textContent = status;
  $("statusDetail").textContent = detail;
  $("progressBar").style.width = Math.max(0, Math.min(100, percent)) + "%";
  $("progressText").textContent = hint || (percent ? Math.round(percent) + "%" : "Please keep this tab open");
}
function hideProgress() {
  progressPanel.hidden = true;
}
function releaseUrl(url) {
  if (url) URL.revokeObjectURL(url);
}
function openEditor(file) {
  clearError();
  if (!file || !file.type.startsWith("image/")) {
    showError("Please choose a valid image file.");
    return;
  }
  if (file.size > MAX_FILE_SIZE) {
    showError("This image is larger than 20 MB. Please choose a smaller file.");
    return;
  }
  selectedFile = file;
  releaseUrl(originalUrl);
  releaseUrl(resultUrl);
  resultUrl = null;
  originalUrl = URL.createObjectURL(file);
  originalPreview.src = originalUrl;
  resultPreview.hidden = true;
  $("resultPlaceholder").hidden = false;
  $("resultLabel").textContent = "Not processed";
  $("originalSize").textContent = "";
  originalPreview.onload = () => {
    $("originalSize").textContent = originalPreview.naturalWidth + " × " + originalPreview.naturalHeight;
  };
  dropzone.hidden = true;
  editor.hidden = false;
  downloadBtn.disabled = true;
  hideProgress();
}
function reset() {
  if (busy) return;
  selectedFile = null;
  releaseUrl(originalUrl);
  releaseUrl(resultUrl);
  originalUrl = resultUrl = null;
  originalPreview.removeAttribute("src");
  resultPreview.removeAttribute("src");
  editor.hidden = true;
  dropzone.hidden = false;
  hideProgress();
  clearError();
  fileInput.value = "";
}
async function loadModel() {
  if (segmenter) return;
  if (loadingPromise) return loadingPromise;
  loadingPromise = (async () => {
    setProgress("Loading high-quality model", "Downloading the fp16 BiRefNet Lite model (about 115 MB). Your photo is never uploaded.", 4, "First load");
    const progress_callback = (event) => {
      if (event.status === "progress" && event.total) {
        const pct = 5 + (event.progress / 100) * 75;
        setProgress("Downloading model", "The model is downloaded directly from Hugging Face and runs on your device.", pct, Math.round(event.progress) + "%");
      } else if (event.status === "done") {
        setProgress("Preparing model", "Setting up the image processor…", 82);
      }
    };
    if (!navigator.gpu) {
      throw new Error("BiRefNet Lite requires WebGPU. Please use a browser with WebGPU enabled.");
    }
    segmenter = await pipeline("image-segmentation", MODEL_ID, {
      device: "webgpu",
      dtype: "fp16",
      progress_callback
    });
  })();
  try {
    await loadingPromise;
  } catch (error) {
    segmenter = null;
    throw error;
  } finally {
    loadingPromise = null;
  }
}
async function makeWhiteBackground(file) {
  const imageUrl = URL.createObjectURL(file);
  try {
    const rawImage = await RawImage.fromURL(imageUrl);
    const segments = await segmenter(rawImage);
    if (!segments || !segments.length || !segments[0].mask) throw new Error("No foreground mask returned.");
    const mask = segments[0].mask;
    const maskWidth = mask.width;
    const maskHeight = mask.height;
    const maskChannels = mask.channels || 1;
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = maskWidth;
    maskCanvas.height = maskHeight;
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    const maskImage = maskCtx.createImageData(maskWidth, maskHeight);
    const values = mask.data;
    for (let i = 0; i < maskWidth * maskHeight; i++) {
      const alpha = maskChannels === 1 ? values[i] : values[i * maskChannels];
      const p = i * 4;
      maskImage.data[p] = 255;
      maskImage.data[p + 1] = 255;
      maskImage.data[p + 2] = 255;
      maskImage.data[p + 3] = alpha;
    }
    maskCtx.putImageData(maskImage, 0, 0);

    const bitmap = await createImageBitmap(file);
    const cutout = document.createElement("canvas");
    cutout.width = bitmap.width;
    cutout.height = bitmap.height;
    const cutCtx = cutout.getContext("2d");
    cutCtx.drawImage(bitmap, 0, 0);
    cutCtx.globalCompositeOperation = "destination-in";
    cutCtx.drawImage(maskCanvas, 0, 0, cutout.width, cutout.height);
    cutCtx.globalCompositeOperation = "source-over";

    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = bitmap.width;
    finalCanvas.height = bitmap.height;
    const finalCtx = finalCanvas.getContext("2d");
    finalCtx.fillStyle = "#FFFFFF";
    finalCtx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
    finalCtx.drawImage(cutout, 0, 0);
    bitmap.close();
    return await new Promise((resolve, reject) => {
      finalCanvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Could not create the PNG file.")), "image/png");
    });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

$("chooseBtn").addEventListener("click", () => fileInput.click());
fileInput.addEventListener("change", () => openEditor(fileInput.files?.[0]));
$("resetBtn").addEventListener("click", reset);
dropzone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropzone.classList.add("dragover");
});
dropzone.addEventListener("dragleave", () => dropzone.classList.remove("dragover"));
dropzone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropzone.classList.remove("dragover");
  openEditor(event.dataTransfer.files?.[0]);
});

processBtn.addEventListener("click", async () => {
  if (!selectedFile || busy) return;
  busy = true;
  window.whiteCutModelBusy = true;
  processBtn.disabled = true;
  downloadBtn.disabled = true;
  clearError();
  try {
    await loadModel();
    setProgress("Removing background", "Analyzing the image and creating a clean subject mask…", 90);
    const blob = await makeWhiteBackground(selectedFile);
    releaseUrl(resultUrl);
    resultUrl = URL.createObjectURL(blob);
    resultPreview.src = resultUrl;
    resultPreview.hidden = false;
    $("resultPlaceholder").hidden = true;
    $("resultLabel").textContent = "Ready";
    downloadBtn.disabled = false;
    setProgress("Finished", "Your image is ready. The background is pure white (#FFFFFF).", 100, "100%");
  } catch (error) {
    console.error(error);
    showError("Could not process this image. " + (error?.message || "Try a smaller image or a browser with WebGPU support."));
    setProgress("Something went wrong", "The image was not uploaded. You can try again.", 0);
  } finally {
    busy = false;
    processBtn.disabled = false;
    window.whiteCutModelBusy = false;
  }
});

downloadBtn.addEventListener("click", () => {
  if (!resultUrl) return;
  const link = document.createElement("a");
  link.href = resultUrl;
  link.download = (selectedFile?.name || "image").replace(/\.[^.]+$/, "") + "-white-background.png";
  document.body.appendChild(link);
  link.click();
  link.remove();
});

window.whiteCutModelBusy = false;
window.whiteCutDeleteModel = async () => {
  if (busy || loadingPromise) throw new Error("Wait until model loading or processing finishes.");
  if (segmenter && typeof segmenter.dispose === "function") await segmenter.dispose();
  segmenter = null;

  // Clear both the previously requested fp32 files and the intended fp16 files.
  const results = await Promise.all(["fp32", "fp16"].map(dtype =>
    ModelRegistry.clear_pipeline_cache("image-segmentation", MODEL_ID, {
      device: "webgpu",
      dtype
    })
  ));
  const deleted = results.reduce((sum, result) => sum + (result.filesDeleted || 0), 0);
  const cached = results.reduce((sum, result) => sum + (result.filesCached || 0), 0);
  return { deleted, cached };
};

const deleteModelBtn = $("deleteModelBtn");
const modelStorageStatus = $("modelStorageStatus");
if (deleteModelBtn && modelStorageStatus) {
  deleteModelBtn.disabled = false;
  modelStorageStatus.textContent = "Model storage controls ready.";
  deleteModelBtn.addEventListener("click", async () => {
    if (busy || loadingPromise) {
      modelStorageStatus.textContent = "Wait until model loading or processing finishes.";
      return;
    }
    if (!window.confirm("Delete WhiteCut's downloaded model files from this browser? They will download again when you process another image.")) return;
    deleteModelBtn.disabled = true;
    modelStorageStatus.textContent = "Deleting model files…";
    try {
      const result = await window.whiteCutDeleteModel();
      modelStorageStatus.textContent = result.deleted
        ? `Deleted ${result.deleted} cached model file(s) (${result.cached} found).`
        : result.cached
          ? "No model files were deleted. The browser may have already cleared them."
          : "No cached model files found for either precision.";
    } catch (error) {
      console.error("WhiteCut model deletion failed:", error);
      modelStorageStatus.textContent = "Delete failed: " + (error?.message || String(error));
    } finally {
      deleteModelBtn.disabled = false;
    }
  });
}

window.addEventListener("beforeunload", () => {
  releaseUrl(originalUrl);
  releaseUrl(resultUrl);
});