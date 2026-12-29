"""PDFium is never entered by two threads at once.

Emilia's instance, 2026-12-15: the documents list's preview view asked for a dozen
page images at once, the aiservice died with "double free or corruption" and a
segfault in libpdfium.so, restarted three times in a minute, and every tile whose
request was in flight stayed empty.
"""
import asyncio
import sys
import threading
import time
import types

from PIL import Image


class _Watch:
    def __init__(self):
        self.inside = 0
        self.most = 0
        self.guard = threading.Lock()


def _fake_pdfium(watch: _Watch):
    class Page:
        def get_width(self):
            return 600

        def render(self, scale):
            time.sleep(0.02)  # long enough for another thread to walk in
            return types.SimpleNamespace(to_pil=lambda: Image.new("RGB", (4, 4)))

    class PdfDocument:
        def __init__(self, data):
            with watch.guard:
                watch.inside += 1
                watch.most = max(watch.most, watch.inside)

        def __getitem__(self, i):
            return Page()

        def __len__(self):
            return 1

        def close(self):
            with watch.guard:
                watch.inside -= 1

    return types.SimpleNamespace(PdfDocument=PdfDocument)


def test_page_images_asked_for_at_once_are_rendered_one_at_a_time(monkeypatch):
    import main

    watch = _Watch()
    monkeypatch.setitem(sys.modules, "pypdfium2", _fake_pdfium(watch))

    class Upload:
        async def read(self):
            return b"%PDF"

    async def ask_for_twelve():
        return await asyncio.gather(*[main.render_page_endpoint(page=0, width=320, file=Upload()) for _ in range(12)])

    answers = asyncio.run(ask_for_twelve())

    assert len(answers) == 12 and all(a.media_type == "image/png" for a in answers)
    assert watch.most == 1
    assert watch.inside == 0  # every document was closed again
