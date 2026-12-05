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
  // Pick four exposed hillside points along one straight drag, clear of the earlier taps.
  const stroke = await page.evaluate(() => {
    const canvas = document.querySelector("canvas")
    const box = canvas.getBoundingClientRect()
    for (let y = Math.ceil(box.top + 8); y < box.bottom - 8; y += 8) {
      for (let x = Math.ceil(box.left + 8); x < box.right - 148; x += 8) {
        const points = []
        for (let i = 0; i < 4; i++) {
          const px = x + i * 46
          if (document.elementFromPoint(px, y) !== canvas) break
          const hit = window.__engine.pick((px - box.left) / box.width, (y - box.top) / box.height)
          if (hit?.kind !== "land") break
          points.push({ x: px, y, ground: hit.point })
        }
        const heights = points.map(point => point.ground[1])
        if (points.length === 4 && Math.max(...heights) - Math.min(...heights) > 0.5) return points
      }
    }
  })
  assert.ok(stroke, "expected a clear drag across the slope")
  const world = () => page.evaluate(() => window.__app.get().world)
  const before = await world()
  const input = await page.context().newCDPSession(page)
  async function dragStroke() {
    for (const [index, { x, y }] of stroke.entries()) {
      await input.send("Input.dispatchTouchEvent", {
        type: index === 0 ? "touchStart" : "touchMove", touchPoints: [{ x, y, id: 1 }],
      })
    }
    await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  }
  await dragStroke()
  const painted = await world()
  const copies = painted.things.slice(before.things.length)
  assert.equal(copies.length, stroke.length)
  assert.deepEqual(painted.cam, before.cam)
  copies.forEach((copy, index) => {
    const base = [copy.pos[0], copy.pos[1] - copy.size[1], copy.pos[2]]
    assert.ok(base.every((v, axis) => Math.abs(v - stroke[index].ground[axis]) < 0.01))
  })
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "hillside-stroke.png") })
  await page.getByTestId("more-menu").tap()
  await page.getByRole("menuitem", { name: "Undo", exact: true }).tap()
  assert.deepEqual(await world(), before)
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "hillside-undo.png") })
  // Leave room for two copies, then repeat the four-point gesture.
  await page.evaluate(() => window.__app.edit("near-limit fixture", world => {
    while (world.things.length < 18) {
      const copy = structuredClone(world.things.at(-1))
      copy.id = crypto.randomUUID()
      copy.pos = [100 + world.things.length, 0, 100]
      world.things.push(copy)
    }
  }))
  const nearLimit = await world()
  assert.equal(nearLimit.things.length, 18)
  await dragStroke()
  const full = await world()
  assert.equal(full.things.length, 20)
  assert.deepEqual(full.things.slice(0, 18), nearLimit.things)
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "paint-touch-limit.png") })
  await page.getByTestId("viewport").getByRole("button", { name: "Undo", exact: true }).tap()
  assert.deepEqual(await world(), nearLimit)
  // A pinch starting over exposed land should move the camera without making a copy.
  const first = { x: stroke[0].x, y: stroke[0].y, id: 1 }
  const second = { x: first.x + 48, y: first.y, id: 2 }
  await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first] })
  await input.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [first, second] })
  await input.send("Input.dispatchTouchEvent", {
    type: "touchMove", touchPoints: [first, { ...second, x: second.x + 12 }],
  })
  assert.ok((await world()).cam.dist < nearLimit.cam.dist, "first pinch movement should zoom in")
  for (const spread of [24, 32]) {
    await input.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [first, { ...second, x: second.x + spread }],
    })
  }
  await input.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
  const zoomed = await world()
  assert.ok(zoomed.cam.dist < nearLimit.cam.dist, "pinch should zoom in")
  assert.deepEqual(zoomed.things, nearLimit.things, "pinch should leave every object alone")
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "brush-pinch.png") })
  console.log("One capped touch stroke went from 18 to 20. One Undo restored the exact 18-object world.")
  console.log("One touch drag placed four copies at the terrain heights. One undo restored the world.")
} finally {
  await chromium.close()
  server.close()
}
