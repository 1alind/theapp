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
  // Bound memory use on mobile browsers. Keep the output detailed, but avoid
  // allocating several full-resolution canvases for very large camera photos.
  const MAX_OUTPUT_EDGE = 2560;
  const sourceWidth = originalPreview.naturalWidth;
  const sourceHeight = originalPreview.naturalHeight;
  if (!sourceWidth || !sourceHeight) throw new Error("The image has not finished loading.");

  const scale = Math.min(1, MAX_OUTPUT_EDGE / Math.max(sourceWidth, sourceHeight));
  const outputWidth = Math.max(1, Math.round(sourceWidth * scale));
  const outputHeight = Math.max(1, Math.round(sourceHeight * scale));
  let bitmap;
  let resizedUrl;

  try {
    bitmap = await createImageBitmap(file, {
      resizeWidth: outputWidth,
      resizeHeight: outputHeight,
      resizeQuality: "high"
    });

    const inferenceCanvas = document.createElement("canvas");
    inferenceCanvas.width = bitmap.width;
    inferenceCanvas.height = bitmap.height;
    const inferenceCtx = inferenceCanvas.getContext("2d");
    if (!inferenceCtx) throw new Error("This browser could not prepare the image.");
    inferenceCtx.drawImage(bitmap, 0, 0);

    const inferenceBlob = await new Promise((resolve, reject) => {
      inferenceCanvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error("Could not prepare the image for analysis.")),
        "image/jpeg",
        0.94
      );
    });
    inferenceCanvas.width = 1;
    inferenceCanvas.height = 1;

    resizedUrl = URL.createObjectURL(inferenceBlob);
    const rawImage = await RawImage.fromURL(resizedUrl);
    const segments = await segmenter(rawImage);
    if (!segments || !segments.length || !segments[0].mask) {
      throw new Error("No foreground mask returned.");
    }

    const mask = segments[0].mask;
    const maskCanvas = document.createElement("canvas");
    maskCanvas.width = mask.width;
    maskCanvas.height = mask.height;
    const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });
    if (!maskCtx) throw new Error("This browser could not create the subject mask.");

    const maskImage = maskCtx.createImageData(mask.width, mask.height);
    const values = mask.data;
    const channels = mask.channels || 1;
    for (let i = 0; i < mask.width * mask.height; i++) {
      const alpha = values[i * channels];
      const p = i * 4;
      maskImage.data[p] = 255;
      maskImage.data[p + 1] = 255;
      maskImage.data[p + 2] = 255;
      maskImage.data[p + 3] = alpha;
    }
    maskCtx.putImageData(maskImage, 0, 0);

    const cutout = document.createElement("canvas");
    cutout.width = bitmap.width;
    cutout.height = bitmap.height;
    const cutCtx = cutout.getContext("2d");
    if (!cutCtx) throw new Error("This browser could not create the cutout.");
    cutCtx.drawImage(bitmap, 0, 0);
    cutCtx.globalCompositeOperation = "destination-in";
    cutCtx.drawImage(maskCanvas, 0, 0, cutout.width, cutout.height);
    cutCtx.globalCompositeOperation = "source-over";

    const finalCanvas = document.createElement("canvas");
    finalCanvas.width = bitmap.width;
    finalCanvas.height = bitmap.height;
    const finalCtx = finalCanvas.getContext("2d");
    if (!finalCtx) throw new Error("This browser could not create the final image.");
    finalCtx.fillStyle = "#FFFFFF";
    finalCtx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);
    finalCtx.drawImage(cutout, 0, 0);

    maskCanvas.width = maskCanvas.height = 1;
    cutout.width = cutout.height = 1;
    return await new Promise((resolve, reject) => {
      finalCanvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error("Could not create the PNG file.")),
        "image/png"
      );
    });
  } finally {
    if (bitmap) bitmap.close();
    if (resizedUrl) URL.revokeObjectURL(resizedUrl);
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

  // This repository contains only the fp16 ONNX file (115 MB).
  // Clear exactly the asset variant that this app loads.
  const result = await ModelRegistry.clear_pipeline_cache(
    "image-segmentation",
    MODEL_ID,
    { device: "webgpu", dtype: "fp16" }
  );
  return {
    deleted: result.filesDeleted || 0,
    cached: result.filesCached || 0
  };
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