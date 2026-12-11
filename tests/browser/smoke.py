"""Browser smoke test: python3 tests/browser/smoke.py [url]   (needs: pip install playwright && playwright install chromium)

Opens every registered sim in Chromium at desktop width (1440 px) and phone width (390 px) and fails if:
  - OS.registryErrors is not empty (a sim breaks the contract in CONTRIBUTING.md),
  - a sim throws a JavaScript error while mounting or while stepping 10 times,
  - a sim has no visible "Read more:" source line,
  - the page scrolls sideways at phone width outside the sim's own scroll boxes.
Screenshots go to /tmp/sim-shots/<id>-<width>.png for a visual check.
Without a url it serves the repository on http://localhost:8765.
"""
import asyncio, os, sys, threading, http.server, functools
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHOTS = '/tmp/sim-shots'


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=ROOT)
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return 'http://127.0.0.1:8765/'


async def main(url):
    os.makedirs(SHOTS, exist_ok=True)
    problems = []
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for width, height in ((1440, 950), (390, 844)):
            page = await browser.new_page(viewport={'width': width, 'height': height}, color_scheme=os.environ.get('SCHEME', 'light'))
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            await page.goto(url)
            await page.wait_for_timeout(400)
            reg = await page.evaluate('OS.registryErrors')
            if reg:
                problems += ['contract: ' + e for e in reg]
            ids = await page.evaluate('OS.sims.map(s => s.id)')
            for sid in ids:
                errors.clear()
                await page.evaluate(f"location.hash = '#/{sid}'")
                await page.wait_for_timeout(350)
                # step forward 10 times with the player's Step button when the sim has one
                for _ in range(10):
                    btn = page.locator('button:has-text("Step")').first
                    if await btn.count() == 0 or not await btn.is_enabled():
                        break
                    await btn.click()
                    await page.wait_for_timeout(40)
                src = await page.evaluate("[...document.querySelectorAll('.source')].map(e => e.innerText).join(' ')")
                overflow = await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
                await page.screenshot(path=f'{SHOTS}/{sid}-{width}.png', full_page=True)
                if errors:
                    problems.append(f'{sid} @{width}px: JavaScript error: {errors[0]}')
                if 'Read more' not in src:
                    problems.append(f'{sid} @{width}px: no source line')
                if width < 500 and overflow > 4:
                    problems.append(f'{sid} @{width}px: page scrolls sideways by {overflow}px')
            print(f'{width}px: opened {len(ids)} sims')
            await page.close()
        await browser.close()
    for pr in problems:
        print('  \u2717 ' + pr)
    print(f'{len(problems)} problem(s); screenshots in {SHOTS}')
    return 1 if problems else 0


if __name__ == '__main__':
    target = sys.argv[1] if len(sys.argv) > 1 else serve()
    sys.exit(asyncio.run(main(target)))
