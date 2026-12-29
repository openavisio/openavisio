"""One lock around every use of PDFium.

PDFium is not thread-safe: two threads inside it at once corrupt its heap and take
the whole process down ("double free or corruption", a segfault in libpdfium.so).
The list's preview view asks for a dozen page images at once, each rendered in a
worker thread, so every caller holds this lock while it has a document open.
"""
import threading

PDFIUM = threading.Lock()
