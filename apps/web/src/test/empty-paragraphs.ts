/** Paragraphs that a reader sees as an empty line. A status is empty until it has news. */
export const emptyParagraphs = (container: HTMLElement): Element[] =>
  [...container.querySelectorAll('p:not([role="status"])')].filter(
    (paragraph) => !paragraph.textContent.trim(),
  );
