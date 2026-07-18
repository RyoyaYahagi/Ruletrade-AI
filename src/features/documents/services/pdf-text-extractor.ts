import "server-only";

export async function extractPdfText(buffer: Buffer) {
  const { default: pdf } = await import("pdf-parse");
  const result = await pdf(buffer);
  return typeof result.text === "string" ? result.text : "";
}

export function convertPdfTextToMarkdown(text: string) {
  const pages = text
    .replace(/\r\n?/g, "\n")
    .split("\f")
    .map((page) =>
      page
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
    )
    .filter(Boolean);

  return pages
    .map((page, index) => `## ${index + 1}ページ\n\n${page}`)
    .join("\n\n")
    .trim();
}
