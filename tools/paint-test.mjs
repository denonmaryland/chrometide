// Exercise a real brush stroke, including a pause between pointer moves.
import assert from "node:assert/strict"
import path from "node:path"
import { browser, root, serve } from "./serve.mjs"

const server = await serve()
const chromium = await browser()
try {
  const page = await chromium.newPage({ viewport: { width: 1320, height: 860 } })
  await page.goto(process.env.PREVIEW_URL || server.url)
  await page.waitForFunction(() => window.__engine?.done)
  const welcome = page.getByRole("button", { name: "Got it", exact: true })
  if (await welcome.isVisible()) await welcome.click()
  await page.getByTestId("dock-add").click()
  await page.getByRole("menuitem", { name: "Sphere", exact: true }).click()
  const brush = page.getByRole("button", { name: "Paint copies" })
  await brush.click()
  const world = () => page.evaluate(() => window.__app.get().world)
  const before = await world()
  const canvas = await page.locator("canvas").first().boundingBox()
  const move = (x, y) => page.mouse.move(canvas.x + x * canvas.width, canvas.y + y * canvas.height)
  await move(0.12, 0.78)
  await page.mouse.down()
  await page.waitForTimeout(850)
  for (let i = 1; i <= 8; i++) await move(0.12 + i * 0.09, 0.78 - i * 0.014)
  await page.mouse.up()
  const painted = await world()
  const copies = painted.things.slice(before.things.length)
  assert.ok(copies.length >= 2)
  assert.deepEqual(painted.cam, before.cam)
  assert.equal(new Set(painted.things.map(t => t.id)).size, painted.things.length)
  for (const copy of copies) assert.deepEqual(copy.mat, before.things.at(-1).mat)
  await page.waitForFunction(() => window.__engine.done)
  await page.screenshot({ path: path.join(root, "shots", "paint-copies.png") })
  await page.keyboard.press("Control+z")
  assert.deepEqual((await world()).things, before.things)
  console.log(copies.length, "copies painted and undone in one step")
} finally {
  await chromium.close()
  server.close()
}
