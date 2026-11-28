// Exercise Save and inspect the downloaded file, including a silent GPU read failure.
import assert from "node:assert/strict"
import { readFile, copyFile } from "node:fs/promises"
import { browser, serve } from "./serve.mjs"

const server = await serve()
const chrome = await browser()
try {
  const page = await chrome.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true })
  await page.goto(server.url)
  await page.waitForFunction(() => window.__engine?.ok)
  await page.evaluate(() => {
    window.__app.edit("frame", world => { world.frame = { w: 320, h: 240 } })
  })
  async function save() {
    const event = page.waitForEvent("download", { timeout: 90000 })
    await page.getByTestId("save").click()
    const download = await event
    const path = await download.path()
    const bytes = await readFile(path)
    const stats = await page.evaluate(async base64 => {
      const image = new Image()
      image.src = "data:image/png;base64," + base64
      await image.decode()
      const canvas = document.createElement("canvas")
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext("2d")
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data
      const colors = new Set()
      let opaque = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (window.reference) {
          const stride = image.width * 4
          const src = (image.height - 1 - Math.floor(i / stride)) * stride + i % stride
          for (let c = 0; c < 4; c++) {
            if (pixels[i + c] !== window.reference[src + c]) throw new Error("Recovered pixel differs from the rendered scene")
          }
        }
        if (pixels[i+3] === 255) opaque++
        colors.add(pixels[i] * 65536 + pixels[i+1] * 256 + pixels[i+2])
      }
      return { width: image.width, height: image.height, colors: colors.size, opaque }
    }, bytes.toString("base64"))
    console.log(stats)
    assert.equal(stats.width, 320)
    assert.equal(stats.height, 240)
    assert.equal(stats.opaque, 320 * 240)
    assert.ok(stats.colors > 100)
    return path
  }
  await save()
  await page.evaluate(() => {
    const gl = window.__engine.canvas.getContext("webgl2")
    const read = gl.readPixels.bind(gl)
    gl.readPixels = (...args) => {
      if (args[2] === 320 && args[3] === 240 && args[6] instanceof Uint8Array) {
        window.reference = new Uint8Array(args[6].length)
        read(...args.slice(0, 6), window.reference)
        return
      }
      return read(...args)
    }
  })
  const recovered = await save()
  if (process.env.PNG_SAMPLE) await copyFile(recovered, process.env.PNG_SAMPLE)
  let unexpectedDownload = false
  page.on("download", () => { unexpectedDownload = true })
  await page.evaluate(() => {
    const gl = window.__engine.canvas.getContext("webgl2")
    const read = gl.readPixels.bind(gl)
    gl.readPixels = (...args) => {
      if (args[2] === 320 && args[3] === 240) return
      return read(...args)
    }
  })
  await page.getByTestId("save").click()
  await page.getByText("The browser could not read the finished picture.", { exact: false }).waitFor()
  assert.equal(unexpectedDownload, false)
} finally {
  await chrome.close()
  server.close()
}
