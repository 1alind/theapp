# WhiteCut

A static, browser-only image background remover. It creates a pure white (#FFFFFF) background and exports a PNG.

## Privacy

- The selected photo is read locally by the browser.
- Image inference happens on the user's device. The photo is never sent to an inference server.
- The browser downloads the model and JavaScript runtime from their public hosting providers.
- The model may be cached by the browser after its first download.

## Model

- **BiRefNet full (Swin-L), fp16 ONNX**
- Model: [wonfy/BiRefNet-ONNX-webgpu](https://huggingface.co/wonfy/BiRefNet-ONNX-webgpu)
- Approximate model file size: 520 MB
- Model and code license: MIT. Review the model card's note about the training dataset before commercial use.
- WebGPU is attempted first; the app attempts a WASM fallback if WebGPU initialization fails.

## Run

This is a static website. Open `index.html` through a local static server or publish the repository with GitHub Pages. No build step, backend, API key, or account is required.

## Files

- `index.html` - page structure
- `styles.css` - responsive interface
- `app.js` - model loading, local inference, white compositing, and PNG export
