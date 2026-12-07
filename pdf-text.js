// Reads a PDF in the browser with pdf.js and returns the text pieces with their positions:
// [{ page, items: [{ s, x, y }] }]   (the shape parser.js expects)
// Works on Rutgers transcripts that block copying: those restrictions only apply to viewers' copy/print buttons.
(function () {
  async function readPdfItems(file) {
    if (!window.pdfjsLib) throw new Error('The PDF reader (pdf.js) did not load. Check your internet connection and reload.');
    const data = new Uint8Array(await file.arrayBuffer());
    const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
    const pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p);
      const tc = await page.getTextContent();
      pages.push({
        page: p,
        items: tc.items
          .filter(it => it.str && it.str.trim())
          .map(it => ({ s: it.str.trim(), x: Math.round(it.transform[4]), y: Math.round(it.transform[5]) })),
      });
    }
    await pdf.destroy();
    return pages;
  }
  window.readPdfItems = readPdfItems;
})();
