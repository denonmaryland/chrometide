// Check touch placement at different elevations in a phone-sized viewport.
import assert from "node:assert/strict"
import path from "node:path"
import { browser, root, serve } from "./serve.mjs"

const server = await serve()
const chromium = await browser()
try {
  const page = await chromium.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.goto(server.url)
  await page.waitForFunction(() => window.__engine?.done)
  const welcome = page.getByRole("button", { name: "Got it", exact: true })
  if (await welcome.isVisible()) await welcome.tap()
  await page.evaluate(() => window.__app.edit("hill fixture", world => {
    Object.assign(world.land, { on: true, height: 5, radius: 9, mode: "island" })
  }))
  await page.getByTestId("dock-add").tap()
  await page.getByRole("menuitem", { name: "Sphere", exact: true }).tap()
  await page.getByRole("button", { name: "Paint copies" }).tap()
  const elevations = []
  for (let i = 0; i < 3; i++) {
    const target = await page.evaluate(previous => {
      const canvas = document.querySelector("canvas")
      const box = canvas.getBoundingClientRect()
      for (let y = Math.ceil(box.top + 12); y < box.bottom - 8; y += 8) {
        for (let x = Math.ceil(box.left + 8); x < box.right - 8; x += 8) {
          if (document.elementFromPoint(x, y) !== canvas) continue
          const hit = window.__engine.pick((x - box.left) / box.width, (y - box.top) / box.height)
          if (hit?.kind === "land" && previous.every(h => Math.abs(h - hit.point[1]) > 0.4))
            return { x, y, point: hit.point, count: window.__app.get().world.things.length }
        }
      }
    }, elevations)
    assert.ok(target, "expected exposed terrain at a different elevation")
    await page.touchscreen.tap(target.x, target.y)
    const things = await page.evaluate(() => window.__app.get().world.things)
    assert.equal(things.length, target.count + 1)
    const copy = things.at(-1)
    const base = [copy.pos[0], copy.pos[1] - copy.size[1], copy.pos[2]]
    assert.ok(base.every((v, axis) => Math.abs(v - target.point[axis]) < 0.01))
    elevations.push(target.point[1])
  }
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "paint-touch.png") })
  console.log("Touch placements verified at heights", elevations)
} finally {
  await chromium.close()
  server.close()
}
