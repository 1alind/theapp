# WhiteCut

A static, browser-only image background remover. It creates a pure white (#FFFFFF) background and exports a PNG.

## Privacy

- The selected photo is read locally by the browser.
- Image inference happens on the user's device. The photo is never sent to an inference server.
- The browser downloads the model and JavaScript runtime from their public hosting providers.
- The model may be cached by the browser after its first download.
- The interface includes a delete-model control that clears this app's cached model files from browser storage. The next use downloads the model again.

## Model

- **BiRefNet Lite, fp16 ONNX**
- Model: [drodriguezgdu/pim-rmbg-birefnet-lite](https://huggingface.co/drodriguezgdu/pim-rmbg-birefnet-lite)
- Approximate fp16 model file size: 115 MB. The app explicitly selects fp16 to avoid downloading the larger fp32 weights.
- Model and code license: MIT. Review the model card's note about the training dataset before commercial use.
- This model requires WebGPU. The app checks for WebGPU before loading and displays a clear message if unavailable.

## Run

This is a static website. Open `index.html` through a local static server or publish the repository with GitHub Pages. No build step, backend, API key, or account is required.

## Files

- `index.html` - page structure
- `styles.css` - responsive interface
- `app.js` - model loading, local inference, white compositing, and PNG export
