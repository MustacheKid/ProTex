import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

interface Hook {
  protexTest: { types: string[]; probe(t: string): { error?: string; glError: number; range: [number, number] } }
}
async function open(page: Page) {
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.goto('/')
  await page.locator('.node').first().waitFor()
  return problems
}
const newGraph = (page: Page, value: string) => page.locator('#examples').selectOption(value)
async function add(page: Page, name: string) {
  await page.getByRole('button', { name: 'Add a node' }).click()
  await page.locator('#quick-search').fill(name)
  await page.keyboard.press('Enter')
}

test('every node compiles and gives finite values', async ({ page }) => {
  await open(page)
  const types = await page.evaluate(() => (window as unknown as Hook).protexTest.types)
  expect(types.length).toBeGreaterThan(55)
  const bad: string[] = []
  for (const t of types) {
    const r = await page.evaluate((x) => (window as unknown as Hook).protexTest.probe(x), t)
    if (r.error || r.glError || !Number.isFinite(r.range[0]) || !Number.isFinite(r.range[1]) || (r.range[0] === r.range[1])) bad.push(`${t}: ${JSON.stringify(r)}`)
  }
  // Only the flat-colour nodes are allowed to be uniform.
  expect(bad.filter((b) => !b.startsWith('value:'))).toEqual([])
})

test('slope blur blends its warps like Substance Designer', async ({ page }) => {
  await open(page)
  // A left-to-right ramp as both picture and map: every warp moves the same distance up the slope,
  // so each expected value can be worked out by hand.
  const value = (mode: number, strength: number) => page.evaluate(([mode, strength]) => {
    type Draw = (n: { id: string; type: string; params: object }[], e: { from: string; to: string; in: string }[], size: number, px: number) => HTMLCanvasElement
    const { draw } = (window as unknown as { protexTest: { draw: Draw } }).protexTest
    const c = draw([{ id: 's', type: 'slopeblur', params: { samples: 4, strength, mode } }, { id: 'g', type: 'gradient', params: {} }], [{ from: 'g', to: 's', in: 'src' }, { from: 'g', to: 's', in: 'map' }], 256, 256)
    return c.getContext('2d')!.getImageData(128, 128, 1, 1).data[0]
  }, [mode, strength])
  const start = 128, step = 16 // 64 / 256 of the width, over 4 samples, in 8-bit levels.
  const near = async (mode: number, strength: number, steps: number) => expect(Math.abs((await value(mode, strength)) - (start + steps * step))).toBeLessThanOrEqual(2)
  await near(0, 64, 2.5)
  await near(1, 64, 1)
  await near(2, 64, 2.5)
  await near(1, -64, -2.5)
  await near(2, -64, -1)
})

test('nodes can be added, linked, undone and restored after a reload', async ({ page }) => {
  const problems = await open(page)
  await newGraph(page, '0')
  await expect(page.locator('.node')).toHaveCount(0)
  await add(page, 'voronoi')
  await expect(page.locator('.node')).toHaveCount(1)
  // With a node selected, the library adds the next one already connected.
  await page.locator('.library').getByRole('button', { name: 'Invert', exact: true }).click()
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.node')).toHaveCount(1)
  await page.keyboard.press('Control+Shift+z')
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
  await page.waitForTimeout(1000)
  await page.reload()
  await expect(page.locator('.node')).toHaveCount(2)
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
  expect(problems).toEqual([])
})

test('dragging a link onto empty space offers a connected node', async ({ page }) => {
  await open(page)
  await newGraph(page, '0')
  await add(page, 'fractal')
  const h = (await page.locator('.react-flow__handle-right').boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + 120, h.y + 60, { steps: 6 })
  await page.mouse.up()
  await page.locator('#quick-search').fill('normal map')
  await page.keyboard.press('Enter')
  await expect(page.locator('.react-flow__edge')).toHaveCount(1)
})

test('flood fill nodes link to shape data on their own', async ({ page }) => {
  const problems = await open(page)
  await newGraph(page, '0')
  await add(page, 'bricks')
  const library = page.locator('.library')
  await library.getByRole('button', { name: 'Flood fill', exact: true }).last().click()
  await library.getByRole('button', { name: 'Flood fill to gradient', exact: true }).click()
  await expect(page.locator('.react-flow__edge')).toHaveCount(2)
  await expect(page.locator('.react-flow__edge').last()).toHaveAttribute('data-id', /\.data-.*\.fill$/)
  // Shape data dropped on empty space offers only the nodes that can read it.
  await page.locator('.node').filter({ hasText: 'Flood fill' }).first().hover()
  const h = (await page.locator('.react-flow__handle-right.data').boundingBox())!
  await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await page.mouse.down()
  await page.mouse.move(h.x + 60, h.y + 160, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.quick .list button')).toHaveCount(8)
  await page.locator('#quick-search').fill('mapper')
  await page.keyboard.press('Enter')
  await expect(page.locator('.react-flow__edge')).toHaveCount(3)
  expect(problems).toEqual([])
})

test('a base material feeds a full set of Output nodes', async ({ page }) => {
  const problems = await open(page)
  await newGraph(page, '0')
  await add(page, 'base material')
  await expect(page.locator('#p-tint')).toBeVisible()
  await page.locator('#p-preset').selectOption({ label: 'Gold' })
  await expect(page.locator('#p-tint')).toHaveCount(0)
  await page.getByRole('button', { name: 'Connect to Output nodes' }).click()
  for (const u of ['basecolor', 'normal', 'roughness', 'metallic', 'height', 'ao']) await expect(page.locator(`.node[data-usage=${u}]`)).toHaveCount(1)
  await expect(page.locator('.react-flow__edge')).toHaveCount(6)
  // A second press finds everything in place, and one undo removes the lot.
  await page.getByRole('button', { name: 'Connect to Output nodes' }).click()
  await expect(page.locator('.node')).toHaveCount(7)
  await page.keyboard.press('Control+z')
  await expect(page.locator('.node')).toHaveCount(1)
  expect(problems).toEqual([])
})

test('a broken custom shader reports its error and recovers', async ({ page }) => {
  await open(page)
  await newGraph(page, '0')
  await add(page, 'custom glsl')
  await page.locator('#p-code').fill('vec4 pixel(vec2 uv) { return oops; }')
  await page.locator('#p-code').blur()
  await expect(page.locator('.props .error')).toContainText('oops')
  await page.locator('#p-code').fill('vec4 pixel(vec2 uv) { return vec4(uv, 0.0, 1.0); }')
  await page.locator('#p-code').blur()
  await expect(page.locator('.props .error')).toHaveCount(0)
})

test('a flipbook exports as a PNG of the right size', async ({ page }) => {
  await open(page)
  await newGraph(page, '2')
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.locator('#x-frame').selectOption('64')
  await page.locator('#x-cols').fill('4')
  await page.locator('#x-rows').fill('2')
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.export footer .primary').click()])
  expect(file.suggestedFilename()).toBe('Explosion_explosion_4x2.png')
  const png = await readFile((await file.path())!)
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([256, 128])
})

test('a picture keeps its colours and orientation through upload and export', async ({ page }) => {
  await open(page)
  await newGraph(page, '0')
  await add(page, 'image')
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const x = c.getContext('2d')!
    x.fillStyle = '#ff0000'
    x.fillRect(0, 0, 64, 32)
    x.fillStyle = '#0000ff'
    x.fillRect(0, 32, 64, 32)
    return c.toDataURL('image/png')
  })
  await page.locator('#p-url').setInputFiles({ name: 'flag.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') })
  await expect(page.getByRole('button', { name: 'Remove picture' })).toBeVisible()
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await page.locator('#x-size').selectOption('256')
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('.export footer .primary').click()])
  const png = (await readFile((await file.path())!)).toString('base64')
  const px = await page.evaluate(async (b64) => {
    const i = new Image()
    i.src = `data:image/png;base64,${b64}`
    await i.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 256
    const x = c.getContext('2d')!
    x.drawImage(i, 0, 0)
    return [i.width, ...x.getImageData(128, 20, 1, 1).data.slice(0, 3), ...x.getImageData(128, 236, 1, 1).data.slice(0, 3)]
  }, png)
  expect(px).toEqual([256, 255, 0, 0, 0, 0, 255])
})

for (const kind of ['mouse', 'touch'] as const) {
  test.describe(`sliders with ${kind}`, () => {
    test.use({ hasTouch: kind === 'touch' })
    test('double-tapping resets the value, and undo brings it back', async ({ page }) => {
      await open(page)
      await newGraph(page, '0')
      await add(page, 'voronoi')
      const slider = page.locator('.props .slide input[type=range]').first(), field = page.locator('.props .slide .num').first()
      const initial = await field.inputValue(), max = (await slider.getAttribute('max'))!
      expect(max).not.toBe(initial)
      const set = async () => { await field.fill(max); await field.press('Enter'); await expect(field).toHaveValue(max); await page.waitForTimeout(1000) }
      const box = (await slider.boundingBox())!, y = box.y + box.height / 2
      // Sent with explicit times, because software rendering is too slow to tap twice quickly in real time.
      const cdp = await page.context().newCDPSession(page)
      const taps = async (...at: [f: number, ms: number][]) => {
        const start = Date.now() / 1000
        await Promise.all(at.flatMap(([f, ms]) => {
          const x = box.x + box.width * f, t = start + ms / 1000
          return kind === 'touch'
            ? [cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }], timestamp: t }), cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], timestamp: t + 0.05 })]
            : (['mousePressed', 'mouseReleased'] as const).map((type, i) => cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, timestamp: t + i * 0.05 }))
        }))
        await page.waitForTimeout(600)
      }

      await set()
      await taps([0.7, 0], [0.7, 150])
      await expect(field).toHaveValue(initial)
      await page.keyboard.press('Control+z')
      await expect(field).toHaveValue(max)

      // A slow device can take over a second to draw the first tap. The pair is still one undo step.
      await page.waitForTimeout(1000)
      await page.evaluate(() => addEventListener('input', () => { const end = performance.now() + 1200; while (performance.now() < end); }, { once: true }))
      await taps([0.7, 0], [0.7, 150])
      await expect(field).toHaveValue(initial)
      await page.keyboard.press('Control+z')
      await expect(field).toHaveValue(max)

      // Two quick taps in different places, or two slow ones in the same place, only move the slider.
      await taps([0.3, 0], [0.8, 150])
      const moved = await field.inputValue()
      expect([initial, max]).not.toContain(moved)
      await taps([0.8, 0], [0.8, 900])
      await expect(field).toHaveValue(moved)
    })
  })
}
