// Pulls the text out of a PDF on this machine, page by page. PDFs made by scanning paper hold
// pictures of pages rather than text, and come back empty.

export interface PdfText {
  totalPages: number
  /** One entry per page read, in order. */
  pages: { page: number; text: string }[]
}

/** `first` and `last` are page numbers counted from 1; `last` is cut to the document's length. */
export async function pdfText(data: ArrayBuffer, first = 1, last = Infinity): Promise<PdfText> {
  // The library is an ES module, so it is loaded on first use rather than at start-up.
  const { extractText, getDocumentProxy } = await import('unpdf')
  const pdf = await getDocumentProxy(new Uint8Array(data))
  const { totalPages, text } = await extractText(pdf, { mergePages: false })
  const from = Math.max(1, first)
  return {
    totalPages,
    pages: text
      .slice(from - 1, last)
      .map((t, n) => ({ page: from + n, text: t.replace(/[ \t]+\n/g, '\n').trim() }))
  }
}
